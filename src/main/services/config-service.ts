import { rm } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import type {
  ApplySelectionPayload,
  BackupMeta,
  CodexRunningInfo,
  CodexSnapshot,
  DesktopDraft,
  DiffResult,
  ExtraConfig,
  HealthCheck,
  McpServerDraft,
  ModelCatalog,
  ModelDraft,
  ModelImportPayload,
  MutationOptions,
  MutationResult,
  PluginDraft,
  ProjectDraft,
  ProviderDraft,
  ProviderModelTestRequest,
  ProviderModelTestResult,
  ProviderRecord,
  ProviderTestRequest,
  ProviderTestResult,
  RawFileKind,
  RawFileResult,
  RawPreviewResult,
  SnapshotMeta,
  SnapshotCreatePayload,
  SnapshotRenamePayload
} from '../../shared/types'
import {
  MANAGED_TOP_LEVEL_KEYS,
  RESERVED_PROVIDER_IDS,
  SENSITIVE_KEY_PATTERN,
  TOP_LEVEL_VIEW_KEYS
} from '../../shared/constants'
import type { SettingsService } from './app-settings'
import type { BackupService } from './backup-service'
import type { SnapshotService } from './snapshot-service'
import { checkCodexProcess } from './process-check'
import { AppError } from './errors'
import {
  emptyHash,
  readTextFile,
  TextFile,
  writeTextFileAtomic
} from './file-utils'
import {
  CatalogShape,
  importModels as importModelsIntoCatalog,
  normalizeLevels,
  parseCatalog,
  removeModel as removeModelFromCatalog,
  serializeCatalog,
  upsertModel,
  validateCatalog,
  validateModelDraft
} from './catalog-service'
import {
  compareUnrelatedSections,
  parseToml,
  stringifyTomlEntry,
  stringifyTomlTable,
  TomlDocument,
  tomlString,
  toPlainJson
} from './toml-service'
import {
  maskTokenPreview,
  redactTomlSecrets,
  unifiedDiff
} from './diff-service'
import { testProvider as runProviderTestService } from './connection-test'
import { testResponseModel as runResponseModelTestService } from './connection-test'

interface LoadedState {
  codexHome: string
  configPath: string
  catalogPath: string
  configFile: TextFile | null
  catalogFile: TextFile | null
  configText: string
  catalogText: string
  config: Record<string, unknown>
  configParseError?: string
  catalog: ModelCatalog
  catalogShape: CatalogShape
  catalogFinalNewline: boolean
  catalogParseError?: string
}

interface CommitChanges {
  configText?: string
  catalogText?: string
}

export interface ConfigServiceDeps {
  settings: SettingsService
  backups: BackupService
  snapshots: SnapshotService
  checkProcess?: typeof checkCodexProcess
}

const BASE_MANAGED_PATHS = MANAGED_TOP_LEVEL_KEYS.map((key) => [key])

const PROVIDER_KNOWN_KEYS = new Set([
  'name',
  'base_url',
  'wire_api',
  'experimental_bearer_token',
  'env_key',
  'requires_openai_auth',
  'http_headers',
  'query_params',
  'env_http_headers',
  'request_max_retries',
  'stream_max_retries',
  'stream_idle_timeout_ms',
  'supports_websockets',
  'supports_standalone_web_search',
  'auth',
  'gateway_oauth',
  'aws',
  'gcp'
])

export class ConfigService {
  private readonly checkProcess: typeof checkCodexProcess

  constructor(private readonly deps: ConfigServiceDeps) {
    this.checkProcess = deps.checkProcess ?? checkCodexProcess
  }

  async getSnapshot(): Promise<CodexSnapshot> {
    return this.buildSnapshot(await this.readState())
  }

  async checkCodexRunning(force = true): Promise<CodexRunningInfo> {
    return this.checkProcess(force)
  }

  async testProvider(request: ProviderTestRequest): Promise<ProviderTestResult> {
    return runProviderTestService(request, (id: string) => this.resolveProviderAuth(id))
  }

  async testProviderModel(
    request: ProviderModelTestRequest
  ): Promise<ProviderModelTestResult> {
    return runResponseModelTestService(request, (id: string) =>
      this.resolveProviderAuth(id)
    )
  }

  async saveProvider(
    draft: ProviderDraft,
    options?: MutationOptions
  ): Promise<MutationResult> {
    const state = await this.readState()
    this.assertConfigUsable(state)
    const doc = this.createDoc(state)
    const id = draft.id.trim()

    if (id === 'openai') {
      const baseUrl = draft.baseUrl.trim()
      if (baseUrl) {
        assertHttpUrl(baseUrl, 'OpenAI Base URL')
        doc.setTopLevelKeys([{ key: 'openai_base_url', value: tomlString(baseUrl) }])
      } else {
        doc.removeTopLevelKey('openai_base_url')
      }
      if (draft.setActive) {
        doc.setTopLevelKeys([{ key: 'model_provider', value: tomlString('openai') }])
      }
      const backup = await this.commit(
        state,
        { configText: doc.toString() },
        `保存供应商：OpenAI（内置）`,
        options,
        [...BASE_MANAGED_PATHS, ['openai_base_url'], ['model_provider']]
      )
      return { snapshot: await this.getSnapshot(), backup, warnings: [] }
    }

    assertProviderId(id)
    if ((RESERVED_PROVIDER_IDS as readonly string[]).includes(id)) {
      throw new AppError('VALIDATION', `供应商 ID ${id} 是 Codex 内置保留 ID，不能自定义`)
    }

    const providers = asRecord(state.config.model_providers) ?? {}
    const existing = asRecord(providers[id])
    if (existing && hasAdvancedProviderAuth(existing)) {
      throw new AppError(
        'UNSUPPORTED',
        '该供应商包含 auth / gateway_oauth 等高级鉴权表，请使用原始 TOML 编辑器修改，避免破坏鉴权配置'
      )
    }

    const merged = existing ? (toPlainJson(existing) as Record<string, unknown>) : {}
    const existingToken =
      typeof merged.experimental_bearer_token === 'string'
        ? merged.experimental_bearer_token
        : ''

    delete merged.experimental_bearer_token
    delete merged.env_key
    const existingRequiresOpenaiAuth = merged.requires_openai_auth === true

    const name = draft.name.trim()
    if (!name) throw new AppError('VALIDATION', '显示名称不能为空')
    const baseUrl = draft.baseUrl.trim()
    assertHttpUrl(baseUrl, 'Base URL')

    merged.name = name
    merged.base_url = baseUrl
    merged.wire_api = 'responses'

    if (draft.authMode === 'token') {
      const newToken = draft.token?.trim()
      if (newToken) {
        merged.experimental_bearer_token = newToken
      } else if (!draft.clearToken && existingToken) {
        merged.experimental_bearer_token = existingToken
      } else if (!draft.clearToken) {
        throw new AppError('VALIDATION', '请填写 API Key，或切换到 env_key 模式')
      }
    } else if (draft.authMode === 'env') {
      const envKey = draft.envKey?.trim()
      if (!envKey) throw new AppError('VALIDATION', 'env_key 模式下必须填写环境变量名')
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(envKey)) {
        throw new AppError('VALIDATION', '环境变量名只能包含字母、数字和下划线，且不能以数字开头')
      }
      merged.env_key = envKey
    }

    if (draft.requiresOpenaiAuth === true) {
      merged.requires_openai_auth = true
    } else if (draft.requiresOpenaiAuth === false || !existingRequiresOpenaiAuth) {
      delete merged.requires_openai_auth
    }

    setOptionalMap(merged, 'http_headers', draft.httpHeaders)
    setOptionalMap(merged, 'query_params', draft.queryParams)
    setOptionalNumber(merged, 'request_max_retries', draft.requestMaxRetries)
    setOptionalNumber(merged, 'stream_max_retries', draft.streamMaxRetries)
    setOptionalNumber(merged, 'stream_idle_timeout_ms', draft.streamIdleTimeoutMs)
    setOptionalBoolean(merged, 'supports_websockets', draft.supportsWebsockets)
    setOptionalBoolean(
      merged,
      'supports_standalone_web_search',
      draft.supportsStandaloneWebSearch
    )

    doc.replaceSection(
      ['model_providers', id],
      stringifyTomlEntry('model_providers', id, merged)
    )
    if (draft.setActive) {
      doc.setTopLevelKeys([{ key: 'model_provider', value: tomlString(id) }])
    }

    const backup = await this.commit(
      state,
      { configText: doc.toString() },
      `保存供应商：${name}`,
      options,
      [...BASE_MANAGED_PATHS, ['model_providers', id]]
    )
    return { snapshot: await this.getSnapshot(), backup, warnings: [] }
  }

  async deleteProvider(id: string, options?: MutationOptions): Promise<MutationResult> {
    if (id === 'openai') throw new AppError('VALIDATION', '内置 OpenAI 供应商不能删除')
    if ((RESERVED_PROVIDER_IDS as readonly string[]).includes(id)) {
      throw new AppError('VALIDATION', 'Codex 内置供应商不能删除')
    }
    const state = await this.readState()
    this.assertConfigUsable(state)
    if (asString(state.config.model_provider) === id) {
      throw new AppError('VALIDATION', '该供应商正在使用中，请先切换到其他供应商')
    }

    const doc = this.createDoc(state)
    const removed = doc.removeSection(['model_providers', id])
    if (!removed) throw new AppError('NOT_FOUND', `供应商不存在：${id}`)

    const backup = await this.commit(
      state,
      { configText: doc.toString() },
      `删除供应商：${id}`,
      options,
      [...BASE_MANAGED_PATHS, ['model_providers', id]]
    )
    return { snapshot: await this.getSnapshot(), backup, warnings: [] }
  }

  async applySelection(payload: ApplySelectionPayload): Promise<MutationResult> {
    const state = await this.readState()
    this.assertConfigUsable(state)
    const providerId = payload.providerId
    const modelSlug = payload.modelSlug

    if (providerId !== 'openai') {
      const providers = asRecord(state.config.model_providers) ?? {}
      if (!asRecord(providers[providerId])) {
        throw new AppError('NOT_FOUND', `供应商不存在：${providerId}`)
      }
    }

    const model = state.catalog.models.find((item) => item.slug === modelSlug)
    if (!model) {
      throw new AppError(
        'VALIDATION',
        `模型目录中不存在 ${modelSlug}。请先在“模型目录”中添加，或重新导入。`
      )
    }

    const levels = normalizeLevels(model.supported_reasoning_levels)
    const reasoning =
      payload.reasoningEffort?.trim() ||
      (model.default_reasoning_level as string | undefined) ||
      undefined
    if (reasoning && levels.length > 0 && !levels.some((level) => level.effort === reasoning)) {
      throw new AppError(
        'VALIDATION',
        `模型 ${modelSlug} 不支持推理等级 ${reasoning}，可选：${levels
          .map((level) => level.effort)
          .join(' / ')}`
      )
    }

    const doc = this.createDoc(state)
    const entries = [
      { key: 'model', value: tomlString(modelSlug) },
      { key: 'model_provider', value: tomlString(providerId) },
      { key: 'model_catalog_json', value: tomlString(state.catalogPath) }
    ]
    if (reasoning) {
      entries.push({ key: 'model_reasoning_effort', value: tomlString(reasoning) })
    }
    if (payload.verbosity && payload.verbosity.trim() !== '') {
      entries.push({ key: 'model_verbosity', value: tomlString(payload.verbosity.trim()) })
    }
    doc.setTopLevelKeys(entries)

    const warnings: string[] = []
    if (!state.catalog.models.length) {
      warnings.push('模型目录为空，Codex 可能无法识别所选模型')
    }

    const backup = await this.commit(
      state,
      { configText: doc.toString() },
      `切换模型：${providerId} / ${modelSlug}`,
      payload.options,
      [...BASE_MANAGED_PATHS]
    )
    return { snapshot: await this.getSnapshot(), backup, warnings }
  }

  async saveModel(draft: ModelDraft, options?: MutationOptions): Promise<MutationResult> {
    const state = await this.readState()
    if (state.catalogParseError) {
      throw new AppError('VALIDATION', state.catalogParseError)
    }
    const errors = validateModelDraft(draft)
    if (errors.length > 0) throw new AppError('VALIDATION', errors[0])

    const next = cloneJson(state.catalog)
    upsertModel(next, draft, state.catalogShape)
    const catalogText = serializeCatalog(next, {
      indent: state.catalogShape.indent,
      finalNewline: state.catalogFinalNewline
    })

    const backup = await this.commit(
      state,
      { catalogText },
      draft.originalSlug ? `编辑模型：${draft.slug}` : `新增模型：${draft.slug}`,
      options,
      []
    )
    const warnings: string[] = []
    if (!asString(state.config.model_catalog_json)) {
      warnings.push('当前 config.toml 未设置 model_catalog_json，请在“概览”中应用一次切换以启用模型目录')
    }
    return { snapshot: await this.getSnapshot(), backup, warnings }
  }

  async deleteModel(slug: string, options?: MutationOptions): Promise<MutationResult> {
    const state = await this.readState()
    if (state.catalogParseError) {
      throw new AppError('VALIDATION', state.catalogParseError)
    }
    if (asString(state.config.model) === slug) {
      throw new AppError('VALIDATION', '该模型正在使用中，请先切换到其他模型')
    }
    const next = cloneJson(state.catalog)
    removeModelFromCatalog(next, slug)
    const catalogText = serializeCatalog(next, {
      indent: state.catalogShape.indent,
      finalNewline: state.catalogFinalNewline
    })
    const backup = await this.commit(
      state,
      { catalogText },
      `删除模型：${slug}`,
      options,
      []
    )
    return { snapshot: await this.getSnapshot(), backup, warnings: [] }
  }

  async importModels(
    payload: ModelImportPayload,
    options?: MutationOptions
  ): Promise<MutationResult> {
    const state = await this.readState()
    if (state.catalogParseError) {
      throw new AppError('VALIDATION', state.catalogParseError)
    }
    const next = cloneJson(state.catalog)
    const result = importModelsIntoCatalog(next, payload, state.catalogShape)
    const catalogText = serializeCatalog(next, {
      indent: state.catalogShape.indent,
      finalNewline: state.catalogFinalNewline
    })
    const backup = await this.commit(
      state,
      { catalogText },
      `导入模型：新增 ${result.added.length} 个`,
      options,
      []
    )
    return {
      snapshot: await this.getSnapshot(),
      backup,
      warnings: [
        `已导入 ${result.added.length} 个模型` +
          (result.skipped.length > 0 ? `，跳过 ${result.skipped.length} 个重复项` : '')
      ]
    }
  }

  async createBackup(reason: string): Promise<BackupMeta> {
    const state = await this.readState()
    const meta = await this.deps.backups.create({
      codexHome: state.codexHome,
      configPath: state.configPath,
      catalogPath: state.catalogPath,
      reason
    })
    await this.deps.backups.prune(this.deps.settings.get().backupRetention)
    return meta
  }

  async backupDiff(id: string): Promise<DiffResult> {
    const backup = await this.deps.backups.read(id)
    const state = await this.readState()
    return combineDiffs([
      backup.configText !== undefined
        ? unifiedDiff(
            backup.configText,
            state.configText,
            '备份/config.toml',
            '当前/config.toml'
          )
        : null,
      backup.catalogText !== undefined
        ? unifiedDiff(
            backup.catalogText,
            state.catalogText,
            '备份/models.json',
            '当前/models.json'
          )
        : null
    ], `备份 ${id}`, '当前配置')
  }

  async restoreBackup(id: string, options?: MutationOptions): Promise<MutationResult> {
    const backup = await this.deps.backups.read(id)
    const changes: CommitChanges = {}
    if (backup.configText !== undefined) {
      parseToml(backup.configText)
      changes.configText = backup.configText
    }
    if (backup.catalogText !== undefined) {
      parseCatalog(backup.catalogText)
      changes.catalogText = backup.catalogText
    }
    if (changes.configText === undefined && changes.catalogText === undefined) {
      throw new AppError('VALIDATION', '该备份不包含可恢复的文件')
    }

    const state = await this.readState()
    const backupMeta = await this.commit(
      state,
      changes,
      `恢复备份：${backup.meta.reason}`,
      options,
      []
    )
    return { snapshot: await this.getSnapshot(), backup: backupMeta, warnings: [] }
  }

  async deleteBackup(id: string): Promise<void> {
    await this.deps.backups.remove(id)
  }

  async rawRead(kind: RawFileKind, revealSecrets: boolean): Promise<RawFileResult> {
    const state = await this.readState()
    const isConfig = kind === 'config'
    const original = isConfig ? state.configText : state.catalogText
    const hash = isConfig
      ? (state.configFile?.hash ?? emptyHash())
      : (state.catalogFile?.hash ?? emptyHash())
    const secretsFound = isConfig
      ? SENSITIVE_KEY_PATTERN.test(original) || /experimental_bearer_token/.test(original)
      : false
    const redacted = isConfig && !revealSecrets && secretsFound

    return {
      kind,
      text: redacted ? redactTomlSecrets(original) : original,
      hash,
      redacted,
      secretsFound
    }
  }

  async rawPreview(kind: RawFileKind, text: string): Promise<RawPreviewResult> {
    const state = await this.readState()
    const errors: string[] = []
    const warnings: string[] = []
    if (kind === 'config') {
      try {
        parseToml(text)
      } catch (error) {
        errors.push(errorMessage(error))
      }
    } else {
      try {
        const parsed = parseCatalog(text)
        warnings.push(...validateCatalog(parsed.catalog).warnings)
      } catch (error) {
        errors.push(errorMessage(error))
      }
    }

    const current = kind === 'config' ? state.configText : state.catalogText
    const label = kind === 'config' ? 'config.toml' : 'models.json'
    const diff = unifiedDiff(current, text, `当前/${label}`, `编辑后/${label}`)
    return {
      valid: errors.length === 0,
      errors,
      warnings,
      diff: diff.diff,
      changed: diff.changed
    }
  }

  async rawSave(
    kind: RawFileKind,
    text: string,
    expectedHash?: string,
    options?: MutationOptions
  ): Promise<MutationResult> {
    const state = await this.readState()
    if (kind === 'config') {
      if (text.includes('"••••••"')) {
        throw new AppError(
          'VALIDATION',
          '当前文本包含掩码占位符，请先在原始编辑器中“显示明文”后再保存'
        )
      }
      parseToml(text)
      const backup = await this.commit(
        state,
        { configText: text },
        '原始编辑器保存 config.toml',
        { ...options, expectedConfigHash: expectedHash },
        []
      )
      return { snapshot: await this.getSnapshot(), backup, warnings: [] }
    }

    parseCatalog(text)
    const backup = await this.commit(
      state,
      { catalogText: text },
      '原始编辑器保存 models.json',
      { ...options, expectedCatalogHash: expectedHash },
      []
    )
    return { snapshot: await this.getSnapshot(), backup, warnings: [] }
  }

  async saveMcpServer(
    draft: McpServerDraft,
    options?: MutationOptions
  ): Promise<MutationResult> {
    const state = await this.readState()
    this.assertConfigUsable(state)
    const id = draft.id.trim()
    assertEntryId(id, 'MCP 服务 ID')
    const originalId = draft.originalId?.trim()
    const value = toPlainJson(draft.value)
    if (!asRecord(value)) throw new AppError('VALIDATION', 'MCP 服务配置必须是对象')

    const existingServers = asRecord(state.config.mcp_servers) ?? {}
    if (originalId && originalId !== id && asRecord(existingServers[id])) {
      throw new AppError('VALIDATION', `MCP 服务 ID 已存在：${id}`)
    }

    const doc = this.createDoc(state)
    if (originalId && originalId !== id) {
      doc.removeSection(['mcp_servers', originalId])
    }
    doc.replaceSection(
      ['mcp_servers', id],
      stringifyTomlEntry('mcp_servers', id, value)
    )

    const managedPaths = [...BASE_MANAGED_PATHS, ['mcp_servers', id]]
    if (originalId && originalId !== id) {
      managedPaths.push(['mcp_servers', originalId])
    }
    const backup = await this.commit(
      state,
      { configText: doc.toString() },
      `保存 MCP 服务：${id}`,
      options,
      managedPaths
    )
    return { snapshot: await this.getSnapshot(), backup, warnings: [] }
  }

  async deleteMcpServer(id: string, options?: MutationOptions): Promise<MutationResult> {
    const state = await this.readState()
    this.assertConfigUsable(state)
    const doc = this.createDoc(state)
    if (!doc.removeSection(['mcp_servers', id])) {
      throw new AppError('NOT_FOUND', `MCP 服务不存在：${id}`)
    }
    const backup = await this.commit(
      state,
      { configText: doc.toString() },
      `删除 MCP 服务：${id}`,
      options,
      [...BASE_MANAGED_PATHS, ['mcp_servers', id]]
    )
    return { snapshot: await this.getSnapshot(), backup, warnings: [] }
  }

  async savePlugin(draft: PluginDraft, options?: MutationOptions): Promise<MutationResult> {
    const state = await this.readState()
    this.assertConfigUsable(state)
    const id = draft.id.trim()
    if (!id) throw new AppError('VALIDATION', '插件 ID 不能为空')
    const plugins = asRecord(state.config.plugins) ?? {}
    const existing = asRecord(plugins[id]) ?? {}
    const merged = { ...(toPlainJson(existing) as Record<string, unknown>), enabled: draft.enabled }

    const doc = this.createDoc(state)
    doc.replaceSection(['plugins', id], stringifyTomlEntry('plugins', id, merged))
    const backup = await this.commit(
      state,
      { configText: doc.toString() },
      `${draft.enabled ? '启用' : '停用'}插件：${id}`,
      options,
      [...BASE_MANAGED_PATHS, ['plugins', id]]
    )
    return { snapshot: await this.getSnapshot(), backup, warnings: [] }
  }

  async saveProject(draft: ProjectDraft, options?: MutationOptions): Promise<MutationResult> {
    const state = await this.readState()
    this.assertConfigUsable(state)
    const projectPath = draft.path.trim()
    if (!projectPath) throw new AppError('VALIDATION', '项目路径不能为空')
    if (!isAbsolute(projectPath)) {
      throw new AppError('VALIDATION', '项目路径必须是绝对路径')
    }
    if (draft.trustLevel !== 'trusted' && draft.trustLevel !== 'untrusted') {
      throw new AppError('VALIDATION', 'trust_level 只能是 trusted 或 untrusted')
    }

    const projects = asRecord(state.config.projects) ?? {}
    const originalPath = draft.originalPath?.trim()
    if (originalPath && originalPath !== projectPath && asRecord(projects[projectPath])) {
      throw new AppError('VALIDATION', `项目已存在：${projectPath}`)
    }
    const existing = asRecord(projects[projectPath]) ?? {}
    const merged = {
      ...(toPlainJson(existing) as Record<string, unknown>),
      trust_level: draft.trustLevel
    }

    const doc = this.createDoc(state)
    if (originalPath && originalPath !== projectPath) {
      doc.removeSection(['projects', originalPath])
    }
    doc.replaceSection(
      ['projects', projectPath],
      stringifyTomlEntry('projects', projectPath, merged)
    )
    const managedPaths = [...BASE_MANAGED_PATHS, ['projects', projectPath]]
    if (originalPath && originalPath !== projectPath) {
      managedPaths.push(['projects', originalPath])
    }
    const backup = await this.commit(
      state,
      { configText: doc.toString() },
      `保存项目信任：${projectPath}`,
      options,
      managedPaths
    )
    return { snapshot: await this.getSnapshot(), backup, warnings: [] }
  }

  async deleteProject(path: string, options?: MutationOptions): Promise<MutationResult> {
    const state = await this.readState()
    this.assertConfigUsable(state)
    const doc = this.createDoc(state)
    if (!doc.removeSection(['projects', path])) {
      throw new AppError('NOT_FOUND', `项目不存在：${path}`)
    }
    const backup = await this.commit(
      state,
      { configText: doc.toString() },
      `删除项目信任：${path}`,
      options,
      [...BASE_MANAGED_PATHS, ['projects', path]]
    )
    return { snapshot: await this.getSnapshot(), backup, warnings: [] }
  }

  async saveDesktop(draft: DesktopDraft, options?: MutationOptions): Promise<MutationResult> {
    const state = await this.readState()
    this.assertConfigUsable(state)
    const existing = asRecord(state.config.desktop) ?? {}
    const patch = toPlainJson(draft.values) as Record<string, unknown>
    const merged: Record<string, unknown> = {
      ...(toPlainJson(existing) as Record<string, unknown>),
      ...patch
    }
    for (const [key, value] of Object.entries(merged)) {
      if (value === null || value === undefined) delete merged[key]
    }

    const doc = this.createDoc(state)
    doc.replaceSection(['desktop'], stringifyTomlTable('desktop', merged))
    const backup = await this.commit(
      state,
      { configText: doc.toString() },
      '保存桌面设置',
      options,
      [...BASE_MANAGED_PATHS, ['desktop']]
    )
    return { snapshot: await this.getSnapshot(), backup, warnings: [] }
  }

  async createSnapshot(payload: SnapshotCreatePayload): Promise<SnapshotMeta> {
    const state = await this.readState()
    this.assertConfigUsable(state)
    if (state.catalogParseError) throw new AppError('VALIDATION', state.catalogParseError)
    return this.deps.snapshots.create({
      name: payload.name,
      description: payload.description,
      codexHome: state.codexHome,
      provider: asString(state.config.model_provider) ?? 'openai',
      model: asString(state.config.model),
      configText: state.configText,
      catalogText: state.catalogText,
      configHash: state.configFile?.hash ?? emptyHash(),
      catalogHash: state.catalogFile?.hash ?? emptyHash()
    })
  }

  async snapshotDiff(id: string): Promise<DiffResult> {
    const snapshot = await this.deps.snapshots.read(id)
    const state = await this.readState()
    return combineDiffs(
      [
        unifiedDiff(
          snapshot.configText,
          state.configText,
          '方案/config.toml',
          '当前/config.toml'
        ),
        unifiedDiff(
          snapshot.catalogText,
          state.catalogText,
          '方案/models.json',
          '当前/models.json'
        )
      ],
      `方案：${snapshot.meta.name}`,
      '当前配置'
    )
  }

  async applySnapshot(id: string, options?: MutationOptions): Promise<MutationResult> {
    const snapshot = await this.deps.snapshots.read(id)
    parseToml(snapshot.configText)
    parseCatalog(snapshot.catalogText)
    const state = await this.readState()
    const warnings: string[] = []
    if (snapshot.meta.codexHome !== state.codexHome) {
      warnings.push(
        `该方案保存自 ${snapshot.meta.codexHome}，当前 CODEX_HOME 是 ${state.codexHome}`
      )
    }
    const backup = await this.commit(
      state,
      { configText: snapshot.configText, catalogText: snapshot.catalogText },
      `应用配置方案：${snapshot.meta.name}`,
      options,
      []
    )
    return { snapshot: await this.getSnapshot(), backup, warnings }
  }

  async renameSnapshot(payload: SnapshotRenamePayload): Promise<SnapshotMeta> {
    return this.deps.snapshots.rename(payload.id, payload.name, payload.description)
  }

  async deleteSnapshot(id: string): Promise<void> {
    await this.deps.snapshots.remove(id)
  }

  private async resolveProviderAuth(
    providerId: string
  ): Promise<{
    baseUrl?: string
    token?: string
    envKey?: string
    httpHeaders?: Record<string, string>
    queryParams?: Record<string, string>
  } | null> {
    const config = await this.readConfig()
    if (providerId === 'openai') {
      return {
        baseUrl: asString(config.openai_base_url) ?? 'https://api.openai.com/v1',
        token: process.env.OPENAI_API_KEY,
        httpHeaders: {}
      }
    }
    const providers = asRecord(config.model_providers)
    const raw = asRecord(providers?.[providerId])
    if (!raw) return null
    return {
      baseUrl: asString(raw.base_url),
      token: asString(raw.experimental_bearer_token),
      envKey: asString(raw.env_key),
      httpHeaders: toStringMap(raw.http_headers),
      queryParams: toStringMap(raw.query_params)
    }
  }

  private async readConfig(): Promise<Record<string, unknown>> {
    const configPath = join(this.deps.settings.getCodexHome(), 'config.toml')
    const file = await readTextFile(configPath)
    if (!file || file.text.trim() === '') return {}
    try {
      return parseToml(file.text)
    } catch {
      return {}
    }
  }

  private async readState(): Promise<LoadedState> {
    const codexHome = this.deps.settings.getCodexHome()
    const configPath = join(codexHome, 'config.toml')
    const defaultCatalogPath = join(codexHome, 'models.json')

    const configFile = await readTextFile(configPath)
    const configText = configFile?.text ?? ''
    let config: Record<string, unknown> = {}
    let configParseError: string | undefined
    if (configText.trim() !== '') {
      try {
        config = parseToml(configText)
      } catch (error) {
        configParseError = errorMessage(error)
      }
    }

    const configuredCatalog = asString(config.model_catalog_json)
    const catalogPath = configuredCatalog
      ? isAbsolute(configuredCatalog)
        ? configuredCatalog
        : resolve(codexHome, configuredCatalog)
      : defaultCatalogPath

    const catalogFile = await readTextFile(catalogPath)
    const catalogText = catalogFile?.text ?? ''
    let catalog: ModelCatalog = { models: [] }
    let catalogShape: CatalogShape = { reasoningFormat: 'none', indent: 2 }
    let catalogFinalNewline = true
    let catalogParseError: string | undefined
    if (catalogText.trim() !== '') {
      try {
        const parsed = parseCatalog(catalogText)
        catalog = parsed.catalog
        catalogShape = parsed.shape
        catalogFinalNewline = parsed.finalNewline
      } catch (error) {
        catalogParseError = errorMessage(error)
      }
    }

    return {
      codexHome,
      configPath,
      catalogPath,
      configFile,
      catalogFile,
      configText,
      catalogText,
      config,
      configParseError,
      catalog,
      catalogShape,
      catalogFinalNewline,
      catalogParseError
    }
  }

  private async buildSnapshot(state: LoadedState): Promise<CodexSnapshot> {
    const processInfo = await this.checkProcess()
    const providers = buildProviders(state)
    const currentProvider = asString(state.config.model_provider) ?? 'openai'
    const currentModel = asString(state.config.model) ?? ''
    const currentReasoning = asString(state.config.model_reasoning_effort)
    const health = buildHealth(state, providers, currentProvider, processInfo)
    const extra = buildExtra(state)
    const [backups, snapshots] = await Promise.all([
      this.deps.backups.list(),
      this.deps.snapshots.list()
    ])

    return {
      codexHome: state.codexHome,
      configPath: state.configPath,
      catalogPath: state.catalogPath,
      catalogExists: state.catalogFile !== null,
      configExists: state.configFile !== null,
      configHash: state.configFile?.hash ?? emptyHash(),
      catalogHash: state.catalogFile?.hash ?? emptyHash(),
      configEol: state.configFile?.eolLabel ?? 'lf',
      catalogEol: state.catalogFile?.eolLabel ?? 'lf',
      current: {
        model: currentModel,
        provider: currentProvider,
        reasoningEffort: currentReasoning,
        verbosity: asString(state.config.model_verbosity),
        catalogPath: asString(state.config.model_catalog_json)
      },
      providers,
      models: state.catalog.models,
      catalogShape: {
        reasoningFormat: state.catalogShape.reasoningFormat,
        indent: state.catalogShape.indent
      },
      extra,
      health,
      codexRunning: processInfo,
      backups,
      snapshots,
      app: this.deps.settings.getAppInfo(),
      loadedAt: new Date().toISOString()
    }
  }

  private assertConfigUsable(state: LoadedState): void {
    if (state.configParseError) {
      throw new AppError('VALIDATION', `config.toml 解析失败：${state.configParseError}`)
    }
  }

  private createDoc(state: LoadedState): TomlDocument {
    if (state.configFile) return TomlDocument.fromFile(state.configFile)
    return new TomlDocument(state.configText, {
      eol: '\n',
      bom: false,
      finalNewline: true
    })
  }

  private async commit(
    state: LoadedState,
    changes: CommitChanges,
    reason: string,
    options?: MutationOptions,
    managedPaths: string[][] = []
  ): Promise<BackupMeta | undefined> {
    if (changes.configText === undefined && changes.catalogText === undefined) {
      return undefined
    }

    if (changes.configText !== undefined) {
      parseToml(changes.configText)
      if (managedPaths.length > 0) {
        const guard = compareUnrelatedSections(
          state.configText,
          changes.configText,
          managedPaths
        )
        if (!guard.ok) {
          throw new AppError('VALIDATION', guard.message ?? '受管段落以外的配置发生变化')
        }
      }
      await this.assertCodexStopped(options)
    }
    if (changes.catalogText !== undefined) {
      parseCatalog(changes.catalogText)
    }

    this.assertExpectedHashes(state, options)
    const hasOriginals = state.configFile !== null || state.catalogFile !== null
    const backup = hasOriginals
      ? await this.deps.backups.create({
          codexHome: state.codexHome,
          configPath: state.configPath,
          catalogPath: state.catalogPath,
          reason
        })
      : undefined

    try {
      if (changes.catalogText !== undefined) {
        await writeTextFileAtomic(state.catalogPath, changes.catalogText, {
          eol: state.catalogFile?.eol ?? '\n',
          bom: state.catalogFile?.bom ?? false
        })
      }
      if (changes.configText !== undefined) {
        await writeTextFileAtomic(state.configPath, changes.configText, {
          eol: state.configFile?.eol ?? '\n',
          bom: state.configFile?.bom ?? false
        })
      }
    } catch (error) {
      await this.restoreOriginals(state, changes)
      throw new AppError(
        'WRITE_FAILED',
        `写入失败，已尝试回滚：${errorMessage(error)}`
      )
    }

    await this.deps.backups.prune(this.deps.settings.get().backupRetention).catch(() => undefined)
    return backup
  }

  private async restoreOriginals(state: LoadedState, changes: CommitChanges): Promise<void> {
    if (changes.catalogText !== undefined) {
      if (state.catalogFile) {
        await writeTextFileAtomic(state.catalogPath, state.catalogFile.text, {
          eol: state.catalogFile.eol,
          bom: state.catalogFile.bom
        }).catch(() => undefined)
      } else {
        await rm(state.catalogPath, { force: true }).catch(() => undefined)
      }
    }
    if (changes.configText !== undefined) {
      if (state.configFile) {
        await writeTextFileAtomic(state.configPath, state.configFile.text, {
          eol: state.configFile.eol,
          bom: state.configFile.bom
        }).catch(() => undefined)
      } else {
        await rm(state.configPath, { force: true }).catch(() => undefined)
      }
    }
  }

  private assertExpectedHashes(state: LoadedState, options?: MutationOptions): void {
    if (
      options?.expectedConfigHash &&
      options.expectedConfigHash !== (state.configFile?.hash ?? emptyHash())
    ) {
      throw new AppError('CONFLICT', 'config.toml 已被外部修改，请重新加载后再操作', {
        configHash: state.configFile?.hash ?? emptyHash(),
        catalogHash: state.catalogFile?.hash ?? emptyHash()
      })
    }
    if (
      options?.expectedCatalogHash &&
      options.expectedCatalogHash !== (state.catalogFile?.hash ?? emptyHash())
    ) {
      throw new AppError('CONFLICT', 'models.json 已被外部修改，请重新加载后再操作', {
        configHash: state.configFile?.hash ?? emptyHash(),
        catalogHash: state.catalogFile?.hash ?? emptyHash()
      })
    }
  }

  private async assertCodexStopped(options?: MutationOptions): Promise<void> {
    if (options?.force) return
    const info = await this.checkProcess(true)
    if (info.running) {
      throw new AppError(
        'CODEX_RUNNING',
        '检测到 Codex 正在运行。请先退出 Codex，再应用配置；退出后可点击“重新检测”。',
        info
      )
    }
  }
}

function buildProviders(state: LoadedState): ProviderRecord[] {
  const currentProvider = asString(state.config.model_provider) ?? 'openai'
  const providers = asRecord(state.config.model_providers) ?? {}
  const result: ProviderRecord[] = []

  const openaiBase = asString(state.config.openai_base_url) ?? 'https://api.openai.com/v1'
  result.push({
    id: 'openai',
    name: 'OpenAI（内置）',
    baseUrl: openaiBase,
    wireApi: 'responses',
    authMode: 'openai',
    hasToken: false,
    hasAuthCommand: false,
    hasAdvancedAuth: false,
    extraKeys: [],
    isBuiltin: true,
    isCurrent: currentProvider === 'openai'
  })

  for (const [id, value] of Object.entries(providers)) {
    const raw = asRecord(value)
    if (!raw) continue
    if (id === 'openai') continue
    const token = asString(raw.experimental_bearer_token)
    const envKey = asString(raw.env_key)
    const auth = asRecord(raw.auth)
    const hasAuthCommand = Boolean(auth && typeof auth.command === 'string')
    const hasAdvancedAuth = hasAuthCommand || Boolean(asRecord(raw.gateway_oauth))
    const hasToken = Boolean(token && token.length > 0)
    const requiresOpenaiAuth = raw.requires_openai_auth === true
    const authMode: ProviderRecord['authMode'] = hasAuthCommand
      ? 'command'
      : hasToken
        ? 'token'
        : envKey
          ? 'env'
          : requiresOpenaiAuth
            ? 'openai'
            : 'none'

    result.push({
      id,
      name: asString(raw.name) ?? id,
      baseUrl: asString(raw.base_url),
      wireApi: asString(raw.wire_api) ?? 'responses',
      authMode,
      envKey,
      tokenPreview: maskTokenPreview(token),
      hasToken,
      hasAuthCommand,
      hasAdvancedAuth,
      requiresOpenaiAuth,
      httpHeaders: toStringMap(raw.http_headers),
      queryParams: toStringMap(raw.query_params),
      requestMaxRetries: asNumber(raw.request_max_retries),
      streamMaxRetries: asNumber(raw.stream_max_retries),
      streamIdleTimeoutMs: asNumber(raw.stream_idle_timeout_ms),
      supportsWebsockets: raw.supports_websockets === true,
      supportsStandaloneWebSearch: raw.supports_standalone_web_search === true,
      extraKeys: Object.keys(raw).filter((key) => !PROVIDER_KNOWN_KEYS.has(key)),
      isBuiltin: (RESERVED_PROVIDER_IDS as readonly string[]).includes(id),
      isCurrent: currentProvider === id
    })
  }

  return result.sort(
    (a, b) =>
      Number(b.isCurrent) - Number(a.isCurrent) ||
      Number(b.isBuiltin) - Number(a.isBuiltin) ||
      a.name.localeCompare(b.name, 'zh-CN')
  )
}

function buildHealth(
  state: LoadedState,
  providers: ProviderRecord[],
  currentProvider: string,
  processInfo: CodexRunningInfo
): HealthCheck[] {
  const checks: HealthCheck[] = []
  const push = (
    id: string,
    level: HealthCheck['level'],
    title: string,
    detail?: string,
    action?: string
  ): void => {
    checks.push({ id, level, title, detail, action })
  }

  if (!state.configFile) {
    push('config-missing', 'warn', '未找到 config.toml', '保存配置时会自动创建。')
  } else if (state.configParseError) {
    push('config-parse', 'error', 'config.toml 解析失败', state.configParseError)
  } else {
    push('config-ok', 'ok', 'config.toml 读取正常', `${state.configFile.size} 字节`)
  }

  if (!state.catalogFile) {
    push('catalog-missing', 'warn', '未找到模型目录文件', state.catalogPath)
  } else if (state.catalogParseError) {
    push('catalog-parse', 'error', 'models.json 解析失败', state.catalogParseError)
  } else {
    push('catalog-ok', 'ok', '模型目录读取正常', `${state.catalog.models.length} 个模型`)
  }

  const provider = providers.find((item) => item.id === currentProvider)
  if (!provider) {
    push('provider-missing', 'error', '当前供应商不存在', `model_provider = ${currentProvider}`)
  } else if (provider.id === 'openai') {
    push('provider-openai', 'ok', '使用内置 OpenAI', '通过 ChatGPT 登录态或 OPENAI_API_KEY 鉴权')
  } else if (provider.authMode === 'token' && !provider.hasToken) {
    push(
      'provider-token',
      'warn',
      '供应商缺少 API Key',
      `${provider.name} 使用 Bearer Token，但配置中没有 experimental_bearer_token。`,
      'providers'
    )
  } else if (
    provider.authMode === 'env' &&
    provider.envKey &&
    !process.env[provider.envKey]
  ) {
    push(
      'provider-env',
      'warn',
      '环境变量尚未设置',
      `${provider.name} 依赖 ${provider.envKey}；Codex 启动时该变量必须可见。`,
      'providers'
    )
  } else {
    push('provider-ok', 'ok', '当前供应商配置正常', provider.name)
  }

  const currentModel = asString(state.config.model)
  if (!currentModel) {
    push('model-empty', 'warn', '尚未选择模型', '请在概览中切换模型。', 'overview')
  } else {
    const model = state.catalog.models.find((item) => item.slug === currentModel)
    if (!model) {
      push(
        'model-missing',
        'warn',
        '当前模型不在模型目录中',
        `${currentModel} 可能使用 Codex 内置定义；如需自定义参数，请添加到模型目录。`,
        'models'
      )
    } else {
      const levels = normalizeLevels(model.supported_reasoning_levels)
      const effort = asString(state.config.model_reasoning_effort)
      if (effort && levels.length > 0 && !levels.some((level) => level.effort === effort)) {
        push(
          'reasoning-unsupported',
          'warn',
          '当前推理等级不受模型支持',
          `${currentModel} 支持：${levels.map((level) => level.effort).join(' / ')}`,
          'overview'
        )
      } else {
        push('model-ok', 'ok', '当前模型配置正常', currentModel)
      }
    }
  }

  if (!asString(state.config.model_catalog_json)) {
    push(
      'catalog-not-configured',
      'warn',
      '未显式设置 model_catalog_json',
      '应用一次模型切换后会自动写入当前模型目录路径。',
      'overview'
    )
  } else if (!state.catalogFile) {
    push('catalog-path-missing', 'warn', '模型目录路径不存在', state.catalogPath)
  }

  if (processInfo.running) {
    push(
      'codex-running',
      'warn',
      'Codex 正在运行',
      `应用配置前建议退出：${processInfo.processes.join(', ')}`
    )
  }

  if (state.configFile?.mixedEol) {
    push('mixed-eol', 'warn', 'config.toml 混用了 CRLF/LF', '写入时会统一为主要换行符。')
  }

  const catalogValidation = validateCatalog(state.catalog)
  catalogValidation.warnings.slice(0, 5).forEach((warning, index) => {
    push(`catalog-warning-${index}`, 'warn', '模型目录提示', warning, 'models')
  })

  return checks
}

function buildExtra(state: LoadedState): ExtraConfig {
  const mcpServers = Object.entries(asRecord(state.config.mcp_servers) ?? {})
    .map(([id, value]) => {
      const raw = asRecord(value)
      if (!raw) return null
      return {
        id,
        enabled: raw.enabled !== false,
        command: asString(raw.command),
        url: asString(raw.url),
        args: toStringArray(raw.args),
        env: toStringMap(raw.env),
        envVars: toEnvVarNames(raw.env_vars),
        httpHeaders: toStringMap(raw.http_headers),
        startupTimeoutSec: asNumber(raw.startup_timeout_sec),
        toolTimeoutSec: asNumber(raw.tool_timeout_sec),
        enabledTools: toStringArray(raw.enabled_tools),
        disabledTools: toStringArray(raw.disabled_tools),
        raw: toPlainJson(raw) as Record<string, unknown>
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => a.id.localeCompare(b.id))

  const plugins = Object.entries(asRecord(state.config.plugins) ?? {})
    .map(([id, value]) => {
      const raw = asRecord(value)
      if (!raw) return null
      return {
        id,
        enabled: raw.enabled !== false,
        raw: toPlainJson(raw) as Record<string, unknown>
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => a.id.localeCompare(b.id))

  const marketplaces = Object.entries(asRecord(state.config.marketplaces) ?? {})
    .map(([id, value]) => {
      const raw = asRecord(value)
      if (!raw) return null
      return {
        id,
        sourceType: asString(raw.source_type),
        source: asString(raw.source),
        ref: asString(raw.ref),
        raw: toPlainJson(raw) as Record<string, unknown>
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => a.id.localeCompare(b.id))

  const projects = Object.entries(asRecord(state.config.projects) ?? {})
    .map(([projectPath, value]) => {
      const raw = asRecord(value)
      if (!raw) return null
      return {
        path: projectPath,
        trustLevel: asString(raw.trust_level) ?? 'untrusted',
        raw: toPlainJson(raw) as Record<string, unknown>
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => a.path.localeCompare(b.path))

  const topLevel: Record<string, unknown> = {}
  for (const key of TOP_LEVEL_VIEW_KEYS) {
    if (state.config[key] !== undefined) {
      topLevel[key] = toPlainJson(state.config[key])
    }
  }

  return {
    mcpServers,
    plugins,
    marketplaces,
    projects,
    desktop: (toPlainJson(asRecord(state.config.desktop) ?? {}) as Record<string, unknown>) ?? {},
    topLevel
  }
}

function combineDiffs(
  diffs: Array<DiffResult | null>,
  fromLabel: string,
  toLabel: string
): DiffResult {
  const parts: string[] = []
  let changed = false
  for (const diff of diffs) {
    if (!diff) continue
    if (diff.diff.trim() !== '') parts.push(diff.diff)
    changed = changed || diff.changed
  }
  return {
    diff: parts.join('\n\n'),
    fromLabel,
    toLabel,
    changed
  }
}

function hasAdvancedProviderAuth(raw: Record<string, unknown>): boolean {
  return Boolean(asRecord(raw.auth) || asRecord(raw.gateway_oauth))
}

function assertProviderId(id: string): void {
  if (!/^[a-z][a-z0-9_-]{0,63}$/.test(id)) {
    throw new AppError(
      'VALIDATION',
      '供应商 ID 只能包含小写字母、数字、下划线和短横线，且必须以字母开头'
    )
  }
}

function assertEntryId(id: string, label: string): void {
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(id)) {
    throw new AppError('VALIDATION', `${label} 只能包含字母、数字、点、下划线和短横线`)
  }
}

function assertHttpUrl(value: string, label: string): void {
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error('protocol')
    }
  } catch {
    throw new AppError('VALIDATION', `${label} 必须是有效的 http/https 地址`)
  }
}

function setOptionalMap(
  target: Record<string, unknown>,
  key: string,
  value: Record<string, string> | undefined
): void {
  if (!value) {
    delete target[key]
    return
  }
  const cleaned: Record<string, string> = {}
  for (const [name, item] of Object.entries(value)) {
    if (name.trim() && typeof item === 'string' && item !== '') {
      cleaned[name.trim()] = item
    }
  }
  if (Object.keys(cleaned).length > 0) target[key] = cleaned
  else delete target[key]
}

function setOptionalNumber(
  target: Record<string, unknown>,
  key: string,
  value: number | undefined
): void {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) target[key] = value
  else delete target[key]
}

function setOptionalBoolean(
  target: Record<string, unknown>,
  key: string,
  value: boolean | undefined
): void {
  if (value === true) target[key] = true
  else delete target[key]
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function toStringMap(value: unknown): Record<string, string> | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const result: Record<string, string> = {}
  for (const [key, item] of Object.entries(record)) {
    if (typeof item === 'string') result[key] = item
  }
  return Object.keys(result).length > 0 ? result : undefined
}

function toStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const result = value.filter((item): item is string => typeof item === 'string')
  return result.length > 0 ? result : undefined
}

function toEnvVarNames(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const result = value
    .map((item) => {
      if (typeof item === 'string') return item
      const record = asRecord(item)
      return record && typeof record.name === 'string' ? record.name : undefined
    })
    .filter((item): item is string => Boolean(item))
  return result.length > 0 ? result : undefined
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
