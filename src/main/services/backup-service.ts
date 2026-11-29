import { randomBytes } from 'node:crypto'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { BackupMeta } from '../../shared/types'
import {
  copyFileSafe,
  hashBuffer,
  isErrno,
  pathExists,
  readTextFile,
  safeId
} from './file-utils'

export interface BackupCreateInput {
  codexHome: string
  configPath: string
  catalogPath: string
  reason: string
}

export class BackupService {
  constructor(private readonly options: { dir: string; appVersion: string }) {}

  async create(input: BackupCreateInput): Promise<BackupMeta> {
    const id = createBackupId()
    const dir = join(this.options.dir, id)
    await mkdir(dir, { recursive: true })

    const meta: BackupMeta = {
      id,
      createdAt: new Date().toISOString(),
      reason: input.reason,
      codexHome: input.codexHome,
      appVersion: this.options.appVersion,
      configPath: input.configPath,
      catalogPath: input.catalogPath,
      files: {}
    }

    if (await pathExists(input.configPath)) {
      const configFile = await readTextFile(input.configPath)
      await copyFileSafe(input.configPath, join(dir, 'config.toml'))
      const raw = await readFile(join(dir, 'config.toml'))
      meta.files.config = { size: raw.length, hash: configFile?.hash ?? hashBuffer(raw) }
    }

    if (await pathExists(input.catalogPath)) {
      const catalogFile = await readTextFile(input.catalogPath)
      await copyFileSafe(input.catalogPath, join(dir, 'models.json'))
      const raw = await readFile(join(dir, 'models.json'))
      meta.files.catalog = { size: raw.length, hash: catalogFile?.hash ?? hashBuffer(raw) }
    }

    if (!meta.files.config && !meta.files.catalog) {
      await rm(dir, { recursive: true, force: true })
      throw new Error('当前没有可备份的 Codex 配置文件')
    }

    await writeFile(join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8')
    return meta
  }

  async list(): Promise<BackupMeta[]> {
    let entries: string[]
    try {
      entries = await readdir(this.options.dir)
    } catch (error) {
      if (isErrno(error, 'ENOENT')) return []
      throw error
    }

    const result: BackupMeta[] = []
    for (const entry of entries) {
      try {
        const meta = await this.readMeta(entry)
        result.push(meta)
      } catch {
        // Ignore incomplete backup folders.
      }
    }
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async readMeta(id: string): Promise<BackupMeta> {
    const dir = this.backupDir(id)
    const text = await readFile(join(dir, 'meta.json'), 'utf8')
    const meta = JSON.parse(text) as BackupMeta
    if (!meta || meta.id !== id) throw new Error('备份元数据无效')
    return meta
  }

  async read(id: string): Promise<{
    meta: BackupMeta
    configText?: string
    catalogText?: string
    configHash?: string
    catalogHash?: string
  }> {
    const meta = await this.readMeta(id)
    const dir = this.backupDir(id)
    const result: {
      meta: BackupMeta
      configText?: string
      catalogText?: string
      configHash?: string
      catalogHash?: string
    } = { meta }

    if (await pathExists(join(dir, 'config.toml'))) {
      const file = await readTextFile(join(dir, 'config.toml'))
      if (file) {
        result.configText = file.text
        result.configHash = file.hash
      }
    }
    if (await pathExists(join(dir, 'models.json'))) {
      const file = await readTextFile(join(dir, 'models.json'))
      if (file) {
        result.catalogText = file.text
        result.catalogHash = file.hash
      }
    }
    return result
  }

  async remove(id: string): Promise<void> {
    await rm(this.backupDir(id), { recursive: true, force: true })
  }

  async prune(retention: number): Promise<void> {
    const safeRetention = Math.max(1, Math.min(200, Math.floor(retention)))
    const backups = await this.list()
    for (const backup of backups.slice(safeRetention)) {
      await this.remove(backup.id).catch(() => undefined)
    }
  }

  private backupDir(id: string): string {
    return join(this.options.dir, safeId(id))
  }
}

function createBackupId(): string {
  const now = new Date()
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '-',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0')
  ].join('')
  return `${stamp}-${randomBytes(2).toString('hex')}`
}
