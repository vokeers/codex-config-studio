import { createHash } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import {
  access,
  copyFile,
  mkdir,
  open,
  readFile,
  rename,
  rm,
  stat,
  writeFile
} from 'node:fs/promises'
import { dirname, basename, join } from 'node:path'
import type { Eol } from '../../shared/types'

export interface TextFile {
  path: string
  text: string
  hash: string
  eol: '\n' | '\r\n'
  eolLabel: Eol
  bom: boolean
  finalNewline: boolean
  mixedEol: boolean
  size: number
}

export class FileEncodingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FileEncodingError'
  }
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path, fsConstants.F_OK)
    return true
  } catch {
    return false
  }
}

export async function readTextFile(path: string): Promise<TextFile | null> {
  let buffer: Buffer
  try {
    buffer = await readFile(path)
  } catch (error) {
    if (isErrno(error, 'ENOENT')) return null
    throw error
  }

  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    throw new FileEncodingError('文件是 UTF-16 LE 编码，请先转换为 UTF-8')
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    throw new FileEncodingError('文件是 UTF-16 BE 编码，请先转换为 UTF-8')
  }

  let bom = false
  let offset = 0
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    bom = true
    offset = 3
  }

  const text = buffer.subarray(offset).toString('utf8')
  if (text.includes('\uFFFD')) {
    throw new FileEncodingError('文件不是有效的 UTF-8 编码，请先转换为 UTF-8')
  }

  const crlfCount = (text.match(/\r\n/g) ?? []).length
  const lfOnlyCount = (text.match(/(?<!\r)\n/g) ?? []).length
  const eol: '\n' | '\r\n' = crlfCount > lfOnlyCount ? '\r\n' : '\n'
  const mixedEol = crlfCount > 0 && lfOnlyCount > 0

  return {
    path,
    text,
    hash: hashBuffer(buffer),
    eol,
    eolLabel: eol === '\r\n' ? 'crlf' : 'lf',
    bom,
    finalNewline: text.endsWith('\n'),
    mixedEol,
    size: buffer.length
  }
}

export async function writeTextFileAtomic(
  path: string,
  text: string,
  options: { eol?: '\n' | '\r\n'; bom?: boolean } = {}
): Promise<void> {
  const dir = dirname(path)
  await mkdir(dir, { recursive: true })

  const eol = options.eol ?? '\n'
  const normalized = text.replace(/\r\n/g, '\n')
  const output = eol === '\r\n' ? normalized.replace(/\n/g, '\r\n') : normalized
  const body = options.bom ? `\uFEFF${output}` : output
  const tempPath = join(dir, `.${basename(path)}.${process.pid}.${Date.now()}.tmp`)

  const handle = await open(tempPath, 'w')
  try {
    await handle.writeFile(body, 'utf8')
    await handle.sync()
  } finally {
    await handle.close()
  }

  try {
    await rename(tempPath, path)
  } catch (error) {
    if (isErrno(error, 'EPERM') || isErrno(error, 'EEXIST') || isErrno(error, 'EACCES')) {
      await rm(path, { force: true })
      await rename(tempPath, path)
      return
    }
    await rm(tempPath, { force: true }).catch(() => undefined)
    throw error
  }
}

export async function writeFileAtomicDirect(path: string, data: Buffer | string): Promise<void> {
  const dir = dirname(path)
  await mkdir(dir, { recursive: true })
  const tempPath = join(dir, `.${basename(path)}.${process.pid}.${Date.now()}.tmp`)
  await writeFile(tempPath, data)
  try {
    await rename(tempPath, path)
  } catch (error) {
    if (isErrno(error, 'EPERM') || isErrno(error, 'EEXIST') || isErrno(error, 'EACCES')) {
      await rm(path, { force: true })
      await rename(tempPath, path)
      return
    }
    await rm(tempPath, { force: true }).catch(() => undefined)
    throw error
  }
}

export async function copyFileSafe(source: string, target: string): Promise<void> {
  await mkdir(dirname(target), { recursive: true })
  await copyFile(source, target)
}

export async function getFileSize(path: string): Promise<number> {
  try {
    const info = await stat(path)
    return info.size
  } catch {
    return 0
  }
}

export function hashBuffer(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}

export function hashString(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

export function emptyHash(): string {
  return hashString('')
}

export function isErrno(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  )
}

export function safeId(id: string): string {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
    throw new Error('无效的 ID')
  }
  return id
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}
