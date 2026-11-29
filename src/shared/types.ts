export type Eol = 'lf' | 'crlf'
export type ThemeMode = 'system' | 'light' | 'dark'
export type AuthMode = 'token' | 'env' | 'none' | 'openai' | 'command'

export interface ReasoningLevel {
  effort: string
  description: string
}

export interface ModelRecord {
  slug: string
  display_name: string
  description?: string
  context_window?: number
  max_output_tokens?: number
  default_reasoning_level?: string
  supported_reasoning_levels?: Array<ReasoningLevel | string>
  shell_type?: string
  visibility?: string
  supported_in_api?: boolean
  priority?: number
  base_instructions?: string
  supports_reasoning_summaries?: boolean
  default_reasoning_summary?: string
  support_verbosity?: boolean
  truncation_policy?: { mode?: string; limit?: number }
  supports_parallel_tool_calls?: boolean
  experimental_supported_tools?: string[]
  input_modalities?: string[]
  [key: string]: unknown
}

export interface ModelCatalog {
  models: ModelRecord[]
  [key: string]: unknown
}

export interface ProviderRecord {
  id: string
  name: string
  baseUrl?: string
  wireApi?: string
  authMode: AuthMode
  envKey?: string
  tokenPreview?: string
  hasToken: boolean
  hasAuthCommand: boolean
  hasAdvancedAuth: boolean
  requiresOpenaiAuth?: boolean
  httpHeaders?: Record<string, string>
  queryParams?: Record<string, string>
  requestMaxRetries?: number
  streamMaxRetries?: number
  streamIdleTimeoutMs?: number
  supportsWebsockets?: boolean
  supportsStandaloneWebSearch?: boolean
  extraKeys: string[]
  isBuiltin: boolean
  isCurrent: boolean
}

export interface HealthCheck {
  id: string
  level: 'ok' | 'warn' | 'error'
  title: string
  detail?: string
  action?: string
}

export interface CodexRunningInfo {
  running: boolean
  processes: string[]
  checkedAt: string
}

export interface BackupFileInfo {
  size: number
  hash: string
}

export interface BackupMeta {
  id: string
  createdAt: string
  reason: string
  codexHome: string
  appVersion: string
  configPath?: string
  catalogPath?: string
  files: {
    config?: BackupFileInfo
    catalog?: BackupFileInfo
  }
}

export interface SnapshotMeta {
  id: string
  name: string
  description?: string
  createdAt: string
  updatedAt: string
  codexHome: string
  encrypted: boolean
  provider?: string
  model?: string
  configHash: string
  catalogHash: string
  size: number
}

export interface McpServerRecord {
  id: string
  enabled: boolean
  command?: string
  url?: string
  args?: string[]
  env?: Record<string, string>
  envVars?: string[]
  httpHeaders?: Record<string, string>
  startupTimeoutSec?: number
  toolTimeoutSec?: number
  enabledTools?: string[]
  disabledTools?: string[]
  raw: Record<string, unknown>
}

export interface PluginRecord {
  id: string
  enabled: boolean
  raw: Record<string, unknown>
}

export interface MarketplaceRecord {
  id: string
  sourceType?: string
  source?: string
  ref?: string
  raw: Record<string, unknown>
}

export interface ProjectRecord {
  path: string
  trustLevel: string
  raw: Record<string, unknown>
}

export interface ExtraConfig {
  mcpServers: McpServerRecord[]
  plugins: PluginRecord[]
  marketplaces: MarketplaceRecord[]
  projects: ProjectRecord[]
  desktop: Record<string, unknown>
  topLevel: Record<string, unknown>
}

export interface AppInfo {
  version: string
  electron: string
  chrome: string
  node: string
  platform: string
  userDataPath: string
  defaultCodexHome: string
  codexHomeOverride?: string
  encryptionAvailable: boolean
}

export interface AppSettings {
  codexHomeOverride?: string
  theme: ThemeMode
  backupRetention: number
}

export interface CodexSnapshot {
  codexHome: string
  configPath: string
  catalogPath: string
  catalogExists: boolean
  configExists: boolean
  configHash: string
  catalogHash: string
  configEol: Eol
  catalogEol: Eol
  current: {
    model: string
    provider: string
    reasoningEffort?: string
    verbosity?: string
    catalogPath?: string
  }
  providers: ProviderRecord[]
  models: ModelRecord[]
  catalogShape: {
    reasoningFormat: 'objects' | 'strings' | 'mixed' | 'none'
    indent: number
  }
  extra: ExtraConfig
  health: HealthCheck[]
  codexRunning: CodexRunningInfo
  backups: BackupMeta[]
  snapshots: SnapshotMeta[]
  app: AppInfo
  loadedAt: string
}

export interface ProviderDraft {
  id: string
  name: string
  baseUrl: string
  wireApi: 'responses'
  authMode: 'token' | 'env' | 'none'
  token?: string
  clearToken?: boolean
  envKey?: string
  requiresOpenaiAuth?: boolean
  httpHeaders?: Record<string, string>
  queryParams?: Record<string, string>
  requestMaxRetries?: number
  streamMaxRetries?: number
  streamIdleTimeoutMs?: number
  supportsWebsockets?: boolean
  supportsStandaloneWebSearch?: boolean
  setActive?: boolean
}

export interface ModelDraft extends ModelRecord {
  originalSlug?: string
}

export interface MutationOptions {
  expectedConfigHash?: string
  expectedCatalogHash?: string
  force?: boolean
}

export interface ApplySelectionPayload {
  providerId: string
  modelSlug: string
  reasoningEffort?: string
  verbosity?: string
  options?: MutationOptions
}

export interface MutationResult {
  snapshot: CodexSnapshot
  backup?: BackupMeta
  warnings: string[]
}

export interface ProviderTestRequest {
  providerId?: string
  baseUrl: string
  authMode: 'token' | 'env' | 'none'
  token?: string
  envKey?: string
  httpHeaders?: Record<string, string>
  queryParams?: Record<string, string>
  model?: string
  testResponses?: boolean
}

export interface RemoteModelInfo {
  id: string
  contextLength?: number
  maxOutputTokens?: number
  modalities?: string[]
  metadata?: Record<string, unknown>
}

export interface ProviderTestResult {
  modelsOk: boolean
  responsesOk?: boolean
  status?: number
  latencyMs?: number
  modelIds: string[]
  models: RemoteModelInfo[]
  testedModel?: string
  error?: string
  responsesError?: string
  checkedAt: string
}

export interface ProviderModelTestRequest {
  providerId?: string
  baseUrl: string
  authMode: 'token' | 'env' | 'none'
  token?: string
  envKey?: string
  httpHeaders?: Record<string, string>
  queryParams?: Record<string, string>
  model: string
}

export interface ProviderModelTestResult {
  ok: boolean
  model: string
  status?: number
  latencyMs?: number
  error?: string
  checkedAt: string
}

export interface ModelImportItem {
  id: string
  displayName?: string
  description?: string
  contextWindow?: number
  maxOutputTokens?: number
  modalities?: string[]
  reasoningEfforts?: string[]
}

export interface ModelImportPayload {
  items: ModelImportItem[]
  providerName?: string
  options?: MutationOptions
}

export type RawFileKind = 'config' | 'catalog'

export interface RawFileResult {
  kind: RawFileKind
  text: string
  hash: string
  redacted: boolean
  secretsFound: boolean
}

export interface RawPreviewResult {
  valid: boolean
  errors: string[]
  warnings: string[]
  diff: string
  changed: boolean
}

export interface DiffResult {
  diff: string
  fromLabel: string
  toLabel: string
  changed: boolean
}

export interface SnapshotCreatePayload {
  name: string
  description?: string
}

export interface SnapshotRenamePayload {
  id: string
  name: string
  description?: string
}

export interface McpServerDraft {
  id: string
  originalId?: string
  value: Record<string, unknown>
  options?: MutationOptions
}

export interface PluginDraft {
  id: string
  enabled: boolean
  options?: MutationOptions
}

export interface ProjectDraft {
  path: string
  trustLevel: 'trusted' | 'untrusted'
  originalPath?: string
  options?: MutationOptions
}

export interface DesktopDraft {
  values: Record<string, unknown>
  options?: MutationOptions
}

export interface SettingsPatch {
  codexHomeOverride?: string | null
  theme?: ThemeMode
  backupRetention?: number
}

export interface IpcErrorPayload {
  code: string
  message: string
  details?: unknown
}

export type IpcResult<T> = { ok: true; value: T } | { ok: false; error: IpcErrorPayload }
