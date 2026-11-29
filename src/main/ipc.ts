import { dialog, ipcMain, shell } from 'electron'
import { z } from 'zod'
import type { IpcResult } from '../shared/types'
import { IPC } from '../shared/ipc'
import {
  applySelectionSchema,
  desktopDraftSchema,
  mcpServerDraftSchema,
  modelDraftSchema,
  modelImportPayloadSchema,
  mutationOptionsSchema,
  pluginDraftSchema,
  projectDraftSchema,
  providerDraftSchema,
  providerModelTestRequestSchema,
  providerTestRequestSchema,
  rawSaveSchema,
  settingsPatchSchema,
  snapshotCreateSchema,
  snapshotRenameSchema
} from '../shared/schemas'
import type { ConfigService } from './services/config-service'
import type { SettingsService } from './services/app-settings'
import { AppError } from './services/errors'
import { pathExists } from './services/file-utils'

export interface IpcDependencies {
  config: ConfigService
  settings: SettingsService
}

const providerSaveSchema = z.object({
  draft: providerDraftSchema,
  options: mutationOptionsSchema
})
const modelSaveSchema = z.object({
  draft: modelDraftSchema,
  options: mutationOptionsSchema
})
const modelsImportSchema = z.object({
  payload: modelImportPayloadSchema,
  options: mutationOptionsSchema
})
const idAndOptionsSchema = z.object({
  id: z.string().min(1).max(200),
  options: mutationOptionsSchema
})
const pathAndOptionsSchema = z.object({
  path: z.string().min(1).max(2000),
  options: mutationOptionsSchema
})
const rawReadSchema = z.object({
  kind: z.enum(['config', 'catalog']),
  revealSecrets: z.boolean()
})
const rawPreviewSchema = z.object({
  kind: z.enum(['config', 'catalog']),
  text: z.string().max(10_000_000)
})

export function registerIpcHandlers(deps: IpcDependencies): void {
  const { config, settings } = deps

  ipcMain.handle(IPC.snapshot, () => safe(() => config.getSnapshot()))
  ipcMain.handle(IPC.reload, () => safe(() => config.getSnapshot()))

  ipcMain.handle(IPC.providerSave, (_event, payload: unknown) =>
    safe(async () => {
      const parsed = parse(providerSaveSchema, payload)
      return config.saveProvider(parsed.draft, parsed.options)
    })
  )

  ipcMain.handle(IPC.providerDelete, (_event, payload: unknown) =>
    safe(async () => {
      const parsed = parse(idAndOptionsSchema, payload)
      return config.deleteProvider(parsed.id, parsed.options)
    })
  )

  ipcMain.handle(IPC.providerTest, (_event, payload: unknown) =>
    safe(async () => config.testProvider(parse(providerTestRequestSchema, payload)))
  )

  ipcMain.handle(IPC.providerTestModel, (_event, payload: unknown) =>
    safe(async () =>
      config.testProviderModel(parse(providerModelTestRequestSchema, payload))
    )
  )

  ipcMain.handle(IPC.providerFetchModels, (_event, payload: unknown) =>
    safe(async () => {
      const request = parse(providerTestRequestSchema, payload)
      return config.testProvider({ ...request, testResponses: false })
    })
  )

  ipcMain.handle(IPC.modelSave, (_event, payload: unknown) =>
    safe(async () => {
      const parsed = parse(modelSaveSchema, payload)
      return config.saveModel(parsed.draft, parsed.options)
    })
  )

  ipcMain.handle(IPC.modelDelete, (_event, payload: unknown) =>
    safe(async () => {
      const parsed = parse(idAndOptionsSchema, payload)
      return config.deleteModel(parsed.id, parsed.options)
    })
  )

  ipcMain.handle(IPC.modelsImport, (_event, payload: unknown) =>
    safe(async () => {
      const parsed = parse(modelsImportSchema, payload)
      return config.importModels(parsed.payload, parsed.options)
    })
  )

  ipcMain.handle(IPC.applySelection, (_event, payload: unknown) =>
    safe(async () => config.applySelection(parse(applySelectionSchema, payload)))
  )

  ipcMain.handle(IPC.backupCreate, (_event, reason: unknown) =>
    safe(async () => config.createBackup(typeof reason === 'string' ? reason : '手动备份'))
  )
  ipcMain.handle(IPC.backupDiff, (_event, id: unknown) =>
    safe(async () => config.backupDiff(requireId(id)))
  )
  ipcMain.handle(IPC.backupRestore, (_event, payload: unknown) =>
    safe(async () => {
      const parsed = parse(idAndOptionsSchema, payload)
      return config.restoreBackup(parsed.id, parsed.options)
    })
  )
  ipcMain.handle(IPC.backupDelete, (_event, id: unknown) =>
    safe(async () => config.deleteBackup(requireId(id)))
  )

  ipcMain.handle(IPC.snapshotCreate, (_event, payload: unknown) =>
    safe(async () => config.createSnapshot(parse(snapshotCreateSchema, payload)))
  )
  ipcMain.handle(IPC.snapshotDiff, (_event, id: unknown) =>
    safe(async () => config.snapshotDiff(requireId(id)))
  )
  ipcMain.handle(IPC.snapshotApply, (_event, payload: unknown) =>
    safe(async () => {
      const parsed = parse(idAndOptionsSchema, payload)
      return config.applySnapshot(parsed.id, parsed.options)
    })
  )
  ipcMain.handle(IPC.snapshotDelete, (_event, id: unknown) =>
    safe(async () => config.deleteSnapshot(requireId(id)))
  )
  ipcMain.handle(IPC.snapshotRename, (_event, payload: unknown) =>
    safe(async () => config.renameSnapshot(parse(snapshotRenameSchema, payload)))
  )

  ipcMain.handle(IPC.mcpSave, (_event, payload: unknown) =>
    safe(async () => {
      const parsed = parse(mcpServerDraftSchema, payload)
      return config.saveMcpServer(parsed, parsed.options)
    })
  )
  ipcMain.handle(IPC.mcpDelete, (_event, payload: unknown) =>
    safe(async () => {
      const parsed = parse(idAndOptionsSchema, payload)
      return config.deleteMcpServer(parsed.id, parsed.options)
    })
  )
  ipcMain.handle(IPC.pluginSave, (_event, payload: unknown) =>
    safe(async () => {
      const parsed = parse(pluginDraftSchema, payload)
      return config.savePlugin(parsed, parsed.options)
    })
  )
  ipcMain.handle(IPC.projectSave, (_event, payload: unknown) =>
    safe(async () => {
      const parsed = parse(projectDraftSchema, payload)
      return config.saveProject(parsed, parsed.options)
    })
  )
  ipcMain.handle(IPC.projectDelete, (_event, payload: unknown) =>
    safe(async () => {
      const parsed = parse(pathAndOptionsSchema, payload)
      return config.deleteProject(parsed.path, parsed.options)
    })
  )
  ipcMain.handle(IPC.desktopSave, (_event, payload: unknown) =>
    safe(async () => {
      const parsed = parse(desktopDraftSchema, payload)
      return config.saveDesktop(parsed, parsed.options)
    })
  )

  ipcMain.handle(IPC.rawRead, (_event, payload: unknown) =>
    safe(async () => {
      const parsed = parse(rawReadSchema, payload)
      return config.rawRead(parsed.kind, parsed.revealSecrets)
    })
  )
  ipcMain.handle(IPC.rawPreview, (_event, payload: unknown) =>
    safe(async () => {
      const parsed = parse(rawPreviewSchema, payload)
      return config.rawPreview(parsed.kind, parsed.text)
    })
  )
  ipcMain.handle(IPC.rawSave, (_event, payload: unknown) =>
    safe(async () => {
      const parsed = parse(rawSaveSchema, payload)
      return config.rawSave(parsed.kind, parsed.text, parsed.expectedHash, parsed.options)
    })
  )

  ipcMain.handle(IPC.settingsGet, () => safe(async () => settings.get()))
  ipcMain.handle(IPC.settingsUpdate, (_event, payload: unknown) =>
    safe(async () => settings.update(parse(settingsPatchSchema, payload)))
  )
  ipcMain.handle(IPC.pickCodexHome, () =>
    safe(async () => {
      const result = await dialog.showOpenDialog({
        title: '选择 CODEX_HOME 目录',
        properties: ['openDirectory', 'createDirectory']
      })
      return result.canceled ? null : (result.filePaths[0] ?? null)
    })
  )

  ipcMain.handle(IPC.openPath, (_event, target: unknown) =>
    safe(async () => {
      const path = requireString(target, '路径')
      if (!(await pathExists(path))) throw new AppError('NOT_FOUND', `路径不存在：${path}`)
      const error = await shell.openPath(path)
      if (error) throw new AppError('INTERNAL', error)
    })
  )

  ipcMain.handle(IPC.checkProcess, () => safe(async () => config.checkCodexRunning(true)))
  ipcMain.handle(IPC.appInfo, () => safe(async () => settings.getAppInfo()))
  ipcMain.handle(IPC.openExternal, (_event, target: unknown) =>
    safe(async () => {
      const url = requireString(target, 'URL')
      let parsedUrl: URL
      try {
        parsedUrl = new URL(url)
      } catch {
        throw new AppError('VALIDATION', 'URL 格式无效')
      }
      if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
        throw new AppError('VALIDATION', '只允许打开 http/https 链接')
      }
      await shell.openExternal(parsedUrl.toString())
    })
  )
}

function parse<T>(schema: z.ZodType<T>, payload: unknown): T {
  const result = schema.safeParse(payload)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new AppError('VALIDATION', issue?.message ?? '参数校验失败', result.error.issues)
  }
  return result.data
}

function requireId(value: unknown): string {
  return requireString(value, 'ID')
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new AppError('VALIDATION', `${label} 不能为空`)
  }
  return value
}

async function safe<T>(fn: () => Promise<T>): Promise<IpcResult<T>> {
  try {
    return { ok: true, value: await fn() }
  } catch (error) {
    if (error instanceof AppError) {
      return {
        ok: false,
        error: { code: error.code, message: error.message, details: error.details }
      }
    }
    console.error('[ipc]', error)
    return {
      ok: false,
      error: {
        code: 'INTERNAL',
        message: error instanceof Error ? error.message : String(error)
      }
    }
  }
}
