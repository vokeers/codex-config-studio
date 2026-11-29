import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc'
import type { CodexApi } from '../shared/api'
import type { IpcResult } from '../shared/types'

async function invoke<T>(channel: string, payload?: unknown): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, payload)) as IpcResult<T>
  if (!result || typeof result !== 'object' || !('ok' in result)) {
    throw new Error('IPC 返回格式异常')
  }
  if (!result.ok) {
    const error = new Error(result.error.message) as Error & {
      code?: string
      details?: unknown
    }
    error.code = result.error.code
    error.details = result.error.details
    throw error
  }
  return result.value
}

const api: CodexApi = {
  getSnapshot: () => invoke(IPC.snapshot),
  reload: () => invoke(IPC.reload),

  saveProvider: (draft, options) => invoke(IPC.providerSave, { draft, options }),
  deleteProvider: (id, options) => invoke(IPC.providerDelete, { id, options }),
  testProvider: (request) => invoke(IPC.providerTest, request),
  testModel: (request) => invoke(IPC.providerTestModel, request),
  fetchModels: (request) => invoke(IPC.providerFetchModels, request),

  saveModel: (draft, options) => invoke(IPC.modelSave, { draft, options }),
  deleteModel: (slug, options) => invoke(IPC.modelDelete, { id: slug, options }),
  importModels: (payload, options) => invoke(IPC.modelsImport, { payload, options }),
  applySelection: (payload) => invoke(IPC.applySelection, payload),

  createBackup: (reason) => invoke(IPC.backupCreate, reason),
  backupDiff: (id) => invoke(IPC.backupDiff, id),
  restoreBackup: (id, options) => invoke(IPC.backupRestore, { id, options }),
  deleteBackup: (id) => invoke(IPC.backupDelete, id),

  createSnapshot: (payload) => invoke(IPC.snapshotCreate, payload),
  snapshotDiff: (id) => invoke(IPC.snapshotDiff, id),
  applySnapshot: (id, options) => invoke(IPC.snapshotApply, { id, options }),
  deleteSnapshot: (id) => invoke(IPC.snapshotDelete, id),
  renameSnapshot: (payload) => invoke(IPC.snapshotRename, payload),

  saveMcpServer: (draft, options) => invoke(IPC.mcpSave, { ...draft, options }),
  deleteMcpServer: (id, options) => invoke(IPC.mcpDelete, { id, options }),
  savePlugin: (draft, options) => invoke(IPC.pluginSave, { ...draft, options }),
  saveProject: (draft, options) => invoke(IPC.projectSave, { ...draft, options }),
  deleteProject: (path, options) => invoke(IPC.projectDelete, { path, options }),
  saveDesktop: (draft, options) => invoke(IPC.desktopSave, { ...draft, options }),

  rawRead: (kind, revealSecrets) => invoke(IPC.rawRead, { kind, revealSecrets }),
  rawPreview: (kind, text) => invoke(IPC.rawPreview, { kind, text }),
  rawSave: (kind, text, expectedHash, options) =>
    invoke(IPC.rawSave, { kind, text, expectedHash, options }),

  getSettings: () => invoke(IPC.settingsGet),
  updateSettings: (patch) => invoke(IPC.settingsUpdate, patch),
  pickCodexHome: () => invoke(IPC.pickCodexHome),
  openPath: (path) => invoke(IPC.openPath, path),
  checkCodexProcess: () => invoke(IPC.checkProcess),
  getAppInfo: () => invoke(IPC.appInfo),
  openExternal: (url) => invoke(IPC.openExternal, url)
}

contextBridge.exposeInMainWorld('codexApi', api)
