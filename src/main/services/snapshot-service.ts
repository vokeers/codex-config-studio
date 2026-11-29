import { randomBytes } from 'node:crypto'
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { SnapshotMeta } from '../../shared/types'
import {
  isErrno,
  pathExists,
  safeId,
  writeFileAtomicDirect
} from './file-utils'

export interface EncryptionAdapter {
  isAvailable(): boolean
  encrypt(text: string): Buffer
  decrypt(buffer: Buffer): string
}

export interface SnapshotCreateInput {
  name: string
  description?: string
  codexHome: string
  provider?: string
  model?: string
  configText: string
  catalogText: string
  configHash: string
  catalogHash: string
}

export interface SnapshotPayload {
  version: 1
  codexHome: string
  configText: string
  catalogText: string
}

export class SnapshotService {
  constructor(
    private readonly options: {
      dir: string
      encryption: EncryptionAdapter
    }
  ) {}

  async create(input: SnapshotCreateInput): Promise<SnapshotMeta> {
    const name = input.name.trim()
    if (!name) throw new Error('方案名称不能为空')
    if (name.length > 80) throw new Error('方案名称不能超过 80 个字符')

    const id = createSnapshotId()
    const dir = join(this.options.dir, id)
    await mkdir(dir, { recursive: true })

    const payload: SnapshotPayload = {
      version: 1,
      codexHome: input.codexHome,
      configText: input.configText,
      catalogText: input.catalogText
    }
    const json = JSON.stringify(payload)
    const encrypted = this.options.encryption.isAvailable()
    let size = 0

    if (encrypted) {
      const data = this.options.encryption.encrypt(json)
      size = data.length
      await writeFileAtomicDirect(join(dir, 'payload.bin'), data)
    } else {
      const data = Buffer.from(json, 'utf8')
      size = data.length
      await writeFileAtomicDirect(join(dir, 'payload.json'), data)
    }

    const now = new Date().toISOString()
    const meta: SnapshotMeta = {
      id,
      name,
      description: input.description?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
      codexHome: input.codexHome,
      encrypted,
      provider: input.provider,
      model: input.model,
      configHash: input.configHash,
      catalogHash: input.catalogHash,
      size
    }
    await this.writeMeta(meta)
    return meta
  }

  async list(): Promise<SnapshotMeta[]> {
    let entries: string[]
    try {
      entries = await readdir(this.options.dir)
    } catch (error) {
      if (isErrno(error, 'ENOENT')) return []
      throw error
    }

    const result: SnapshotMeta[] = []
    for (const entry of entries) {
      try {
        result.push(await this.readMeta(entry))
      } catch {
        // Ignore incomplete snapshot folders.
      }
    }
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async read(id: string): Promise<{
    meta: SnapshotMeta
    configText: string
    catalogText: string
  }> {
    const meta = await this.readMeta(id)
    const dir = this.snapshotDir(id)
    let json: string
    if (meta.encrypted) {
      const data = await readFile(join(dir, 'payload.bin'))
      json = this.options.encryption.decrypt(data)
    } else {
      json = await readFile(join(dir, 'payload.json'), 'utf8')
    }

    const payload = JSON.parse(json) as SnapshotPayload
    if (
      !payload ||
      payload.version !== 1 ||
      typeof payload.configText !== 'string' ||
      typeof payload.catalogText !== 'string'
    ) {
      throw new Error('方案数据无效或已损坏')
    }
    return { meta, configText: payload.configText, catalogText: payload.catalogText }
  }

  async rename(id: string, name: string, description?: string): Promise<SnapshotMeta> {
    const meta = await this.readMeta(id)
    const trimmed = name.trim()
    if (!trimmed) throw new Error('方案名称不能为空')
    if (trimmed.length > 80) throw new Error('方案名称不能超过 80 个字符')
    meta.name = trimmed
    meta.description = description?.trim() || undefined
    meta.updatedAt = new Date().toISOString()
    await this.writeMeta(meta)
    return meta
  }

  async remove(id: string): Promise<void> {
    await rm(this.snapshotDir(id), { recursive: true, force: true })
  }

  async exists(id: string): Promise<boolean> {
    return pathExists(join(this.snapshotDir(id), 'meta.json'))
  }

  private async readMeta(id: string): Promise<SnapshotMeta> {
    const dir = this.snapshotDir(id)
    const text = await readFile(join(dir, 'meta.json'), 'utf8')
    const meta = JSON.parse(text) as SnapshotMeta
    if (!meta || meta.id !== id || typeof meta.name !== 'string') {
      throw new Error('方案元数据无效')
    }
    return meta
  }

  private async writeMeta(meta: SnapshotMeta): Promise<void> {
    const dir = this.snapshotDir(meta.id)
    await mkdir(dir, { recursive: true })
    await writeFileAtomicDirect(join(dir, 'meta.json'), JSON.stringify(meta, null, 2))
  }

  private snapshotDir(id: string): string {
    return join(this.options.dir, safeId(id))
  }
}

function createSnapshotId(): string {
  const now = new Date()
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0')
  ].join('')
  return `${stamp}-${randomBytes(3).toString('hex')}`
}
