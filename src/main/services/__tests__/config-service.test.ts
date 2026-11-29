import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppInfo, AppSettings } from '../../../shared/types'
import type { SettingsService } from '../app-settings'
import { BackupService } from '../backup-service'
import { ConfigService } from '../config-service'
import { SnapshotService } from '../snapshot-service'
import { tomlString } from '../toml-service'

let dir = ''
let configPath = ''
let catalogPath = ''
let service: ConfigService
let settings: SettingsService
let backups: BackupService
let snapshots: SnapshotService

const encryption = {
  isAvailable: () => true,
  encrypt: (text: string) => Buffer.from(`enc:${text}`, 'utf8'),
  decrypt: (buffer: Buffer) => buffer.toString('utf8').replace(/^enc:/, '')
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'codex-studio-test-'))
  const fixture = await readFile(join(process.cwd(), 'tests/fixtures/config.toml'), 'utf8')
  const objects = await readFile(
    join(process.cwd(), 'tests/fixtures/models-objects.json'),
    'utf8'
  )
  configPath = join(dir, 'config.toml')
  catalogPath = join(dir, 'models.json')
  const configText = fixture.replace(
    /model_catalog_json = .*/,
    `model_catalog_json = ${tomlString(catalogPath)}`
  )
  await writeFile(configPath, configText, 'utf8')
  await writeFile(catalogPath, objects, 'utf8')

  settings = {
    getCodexHome: () => dir,
    get: (): AppSettings => ({ theme: 'system', backupRetention: 30 }),
    getAppInfo: (): AppInfo => ({
      version: 'test',
      electron: 'test',
      chrome: 'test',
      node: 'test',
      platform: process.platform,
      userDataPath: join(dir, 'userData'),
      defaultCodexHome: dir,
      codexHomeOverride: dir,
      encryptionAvailable: true
    })
  } as unknown as SettingsService

  backups = new BackupService({ dir: join(dir, 'backups'), appVersion: 'test' })
  snapshots = new SnapshotService({ dir: join(dir, 'snapshots'), encryption })
  service = new ConfigService({
    settings,
    backups,
    snapshots,
    checkProcess: async () => ({
      running: false,
      processes: [],
      checkedAt: new Date().toISOString()
    })
  })
})

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
})

describe('ConfigService', () => {
  it('loads the existing config and catalog', async () => {
    const snapshot = await service.getSnapshot()
    expect(snapshot.codexHome).toBe(dir)
    expect(snapshot.current.model).toBe('test/flash')
    expect(snapshot.current.provider).toBe('deepseek')
    expect(snapshot.providers.find((item) => item.id === 'deepseek')?.hasToken).toBe(true)
    expect(snapshot.providers.find((item) => item.id === 'openai')?.isBuiltin).toBe(true)
    expect(snapshot.models).toHaveLength(2)
    expect(snapshot.extra.mcpServers[0].id).toBe('node_repl')
    expect(snapshot.extra.plugins).toHaveLength(2)
    expect(snapshot.extra.projects).toHaveLength(2)
    expect(snapshot.health.some((item) => item.id === 'config-ok')).toBe(true)
  })

  it('applies a model/provider switch without changing unrelated config', async () => {
    const before = await service.getSnapshot()
    const result = await service.applySelection({
      providerId: 'openrouter',
      modelSlug: 'test/pro',
      reasoningEffort: 'high',
      options: {
        expectedConfigHash: before.configHash,
        expectedCatalogHash: before.catalogHash
      }
    })

    expect(result.snapshot.current.provider).toBe('openrouter')
    expect(result.snapshot.current.model).toBe('test/pro')
    const text = await readFile(configPath, 'utf8')
    expect(text).toContain('model = "test/pro"')
    expect(text).toContain('model_provider = "openrouter"')
    expect(text).toContain('[plugins."documents@openai-primary-runtime"]')
    expect(text).toContain('experimental_bearer_token = "user_fake_token_for_tests_1234567890"')
    expect(result.backup?.reason).toContain('切换模型')
  })

  it('saves a provider token while preserving other providers', async () => {
    const before = await service.getSnapshot()
    const result = await service.saveProvider(
      {
        id: 'openrouter',
        name: 'OpenRouter New',
        baseUrl: 'https://openrouter.ai/api/v1',
        wireApi: 'responses',
        authMode: 'token',
        token: 'sk-new-fake-token',
        httpHeaders: { 'X-Test': '1' }
      },
      { expectedConfigHash: before.configHash }
    )

    expect(result.snapshot.providers.find((item) => item.id === 'openrouter')?.hasToken).toBe(
      true
    )
    const text = await readFile(configPath, 'utf8')
    expect(text).toContain('sk-new-fake-token')
    expect(text).toContain('user_fake_token_for_tests_1234567890')
    expect(text).toContain('X-Test')
  })

  it('adds a model and keeps existing models', async () => {
    const before = await service.getSnapshot()
    const result = await service.saveModel(
      {
        slug: 'test/new',
        display_name: 'Test New',
        context_window: 128000,
        max_output_tokens: 8192,
        default_reasoning_level: 'medium',
        supported_reasoning_levels: [{ effort: 'medium', description: 'Medium' }],
        priority: 9
      },
      { expectedCatalogHash: before.catalogHash }
    )

    expect(result.snapshot.models.some((item) => item.slug === 'test/new')).toBe(true)
    expect(result.snapshot.models.some((item) => item.slug === 'test/flash')).toBe(true)
    const parsed = JSON.parse(await readFile(catalogPath, 'utf8')) as {
      models: Array<{ slug: string }>
    }
    expect(parsed.models).toHaveLength(3)
  })

  it('masks secrets in raw reads unless explicitly revealed', async () => {
    const redacted = await service.rawRead('config', false)
    expect(redacted.redacted).toBe(true)
    expect(redacted.text).not.toContain('user_fake_token_for_tests_1234567890')
    expect(redacted.text).toContain('••••••')

    const full = await service.rawRead('config', true)
    expect(full.text).toContain('user_fake_token_for_tests_1234567890')
  })

  it('saves, applies, and restores a full config snapshot', async () => {
    const before = await service.getSnapshot()
    const meta = await service.createSnapshot({ name: '测试方案 A' })

    await service.applySelection({
      providerId: 'openrouter',
      modelSlug: 'test/pro',
      reasoningEffort: 'high',
      options: {
        expectedConfigHash: before.configHash,
        expectedCatalogHash: before.catalogHash
      }
    })

    const applied = await service.applySnapshot(meta.id, { force: true })
    expect(applied.snapshot.current.model).toBe('test/flash')
    expect(applied.snapshot.current.provider).toBe('deepseek')
    expect(applied.warnings).toEqual([])
  })

  it('creates and restores a backup', async () => {
    const backup = await service.createBackup('测试备份')
    const before = await service.getSnapshot()
    await service.applySelection({
      providerId: 'openrouter',
      modelSlug: 'test/pro',
      reasoningEffort: 'high',
      options: { expectedConfigHash: before.configHash }
    })

    const restored = await service.restoreBackup(backup.id, { force: true })
    expect(restored.snapshot.current.model).toBe('test/flash')
    expect(restored.snapshot.current.provider).toBe('deepseek')
  })

  it('edits MCP, plugins, projects, and desktop settings', async () => {
    const before = await service.getSnapshot()
    await service.saveMcpServer(
      {
        id: 'node_repl',
        originalId: 'node_repl',
        value: {
          command: 'C:\\fake\\node_repl.exe',
          args: [],
          env: { API_KEY: 'new-mcp-secret' },
          enabled: true
        }
      },
      { force: true, expectedConfigHash: before.configHash }
    )

    await service.savePlugin(
      { id: 'documents@openai-primary-runtime', enabled: false },
      { force: true }
    )
    await service.saveProject(
      { path: 'd:\\work2\\new-project', trustLevel: 'trusted' },
      { force: true }
    )
    await service.saveDesktop({ values: { sansFontSize: 16 } }, { force: true })

    const text = await readFile(configPath, 'utf8')
    expect(text).toContain('new-mcp-secret')
    expect(text).toContain('[projects."d:\\\\work2\\\\new-project"]')
    const parsed = JSON.parse(
      JSON.stringify((await service.getSnapshot()).extra)
    ) as any
    expect(parsed.mcpServers.find((item: any) => item.id === 'node_repl').env.API_KEY).toBe(
      'new-mcp-secret'
    )
    expect(
      parsed.plugins.find((item: any) => item.id === 'documents@openai-primary-runtime').enabled
    ).toBe(false)
    expect(parsed.projects.some((item: any) => item.path === 'd:\\work2\\new-project')).toBe(
      true
    )
    expect(parsed.desktop.sansFontSize).toBe(16)
  })

  it('detects external config changes', async () => {
    const before = await service.getSnapshot()
    await writeFile(configPath, `${await readFile(configPath, 'utf8')}\n# external change\n`, 'utf8')
    await expect(
      service.saveProvider(
        {
          id: 'openrouter',
          name: 'OpenRouter',
          baseUrl: 'https://openrouter.ai/api/v1',
          wireApi: 'responses',
          authMode: 'token',
          token: 'sk-new-fake-token'
        },
        { expectedConfigHash: before.configHash }
      )
    ).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  it('blocks config writes while Codex is running unless forced', async () => {
    const before = await service.getSnapshot()
    const running = new ConfigService({
      settings,
      backups,
      snapshots,
      checkProcess: async () => ({
        running: true,
        processes: ['codex (C:\\fake\\codex.exe)'],
        checkedAt: new Date().toISOString()
      })
    })

    await expect(
      running.applySelection({
        providerId: 'openrouter',
        modelSlug: 'test/pro',
        reasoningEffort: 'high',
        options: { expectedConfigHash: before.configHash }
      })
    ).rejects.toMatchObject({ code: 'CODEX_RUNNING' })

    const forced = await running.applySelection({
      providerId: 'openrouter',
      modelSlug: 'test/pro',
      reasoningEffort: 'high',
      options: { expectedConfigHash: before.configHash, force: true }
    })
    expect(forced.snapshot.current.provider).toBe('openrouter')
  })
})
