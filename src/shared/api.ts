import type {
  AppInfo,
  AppSettings,
  ApplySelectionPayload,
  BackupMeta,
  CodexRunningInfo,
  CodexSnapshot,
  DesktopDraft,
  DiffResult,
  McpServerDraft,
  ModelDraft,
  ModelImportPayload,
  MutationOptions,
  MutationResult,
  PluginDraft,
  ProjectDraft,
  ProviderDraft,
  ProviderModelTestRequest,
  ProviderModelTestResult,
  ProviderTestRequest,
  ProviderTestResult,
  RawFileKind,
  RawFileResult,
  RawPreviewResult,
  SettingsPatch,
  SnapshotCreatePayload,
  SnapshotMeta,
  SnapshotRenamePayload
} from './types'

export interface CodexApi {
  getSnapshot(): Promise<CodexSnapshot>
  reload(): Promise<CodexSnapshot>

  saveProvider(draft: ProviderDraft, options?: MutationOptions): Promise<MutationResult>
  deleteProvider(id: string, options?: MutationOptions): Promise<MutationResult>
  testProvider(request: ProviderTestRequest): Promise<ProviderTestResult>
  testModel(request: ProviderModelTestRequest): Promise<ProviderModelTestResult>
  fetchModels(request: ProviderTestRequest): Promise<ProviderTestResult>

  saveModel(draft: ModelDraft, options?: MutationOptions): Promise<MutationResult>
  deleteModel(slug: string, options?: MutationOptions): Promise<MutationResult>
  importModels(payload: ModelImportPayload, options?: MutationOptions): Promise<MutationResult>
  applySelection(payload: ApplySelectionPayload): Promise<MutationResult>

  createBackup(reason: string): Promise<BackupMeta>
  backupDiff(id: string): Promise<DiffResult>
  restoreBackup(id: string, options?: MutationOptions): Promise<MutationResult>
  deleteBackup(id: string): Promise<void>

  createSnapshot(payload: SnapshotCreatePayload): Promise<SnapshotMeta>
  snapshotDiff(id: string): Promise<DiffResult>
  applySnapshot(id: string, options?: MutationOptions): Promise<MutationResult>
  deleteSnapshot(id: string): Promise<void>
  renameSnapshot(payload: SnapshotRenamePayload): Promise<SnapshotMeta>

  saveMcpServer(draft: McpServerDraft, options?: MutationOptions): Promise<MutationResult>
  deleteMcpServer(id: string, options?: MutationOptions): Promise<MutationResult>
  savePlugin(draft: PluginDraft, options?: MutationOptions): Promise<MutationResult>
  saveProject(draft: ProjectDraft, options?: MutationOptions): Promise<MutationResult>
  deleteProject(path: string, options?: MutationOptions): Promise<MutationResult>
  saveDesktop(draft: DesktopDraft, options?: MutationOptions): Promise<MutationResult>

  rawRead(kind: RawFileKind, revealSecrets: boolean): Promise<RawFileResult>
  rawPreview(kind: RawFileKind, text: string): Promise<RawPreviewResult>
  rawSave(
    kind: RawFileKind,
    text: string,
    expectedHash?: string,
    options?: MutationOptions
  ): Promise<MutationResult>

  getSettings(): Promise<AppSettings>
  updateSettings(patch: SettingsPatch): Promise<AppSettings>
  pickCodexHome(): Promise<string | null>
  openPath(path: string): Promise<void>
  checkCodexProcess(): Promise<CodexRunningInfo>
  getAppInfo(): Promise<AppInfo>
  openExternal(url: string): Promise<void>
}
