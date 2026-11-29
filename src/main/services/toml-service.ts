import { parse, stringify } from 'smol-toml'
import type { TextFile } from './file-utils'

export interface TomlSection {
  path: string[]
  pathKey: string
  headerLine: number
  endLine: number
  array: boolean
  header: string
}

export interface TomlDocumentMeta {
  eol: '\n' | '\r\n'
  bom: boolean
  finalNewline: boolean
}

export class TomlParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TomlParseError'
  }
}

export class TomlStructureError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TomlStructureError'
  }
}

export class TomlDocument {
  private lines: string[]
  private meta: TomlDocumentMeta

  constructor(raw: string, meta?: Partial<TomlDocumentMeta>) {
    const normalized = raw.replace(/\r\n/g, '\n')
    this.lines = normalized.split('\n')
    if (this.lines.length > 0 && this.lines[this.lines.length - 1] === '') {
      this.lines.pop()
    }
    this.meta = {
      eol: meta?.eol ?? (raw.includes('\r\n') ? '\r\n' : '\n'),
      bom: meta?.bom ?? false,
      finalNewline: meta?.finalNewline ?? raw.endsWith('\n')
    }
  }

  static fromFile(file: TextFile): TomlDocument {
    return new TomlDocument(file.text, {
      eol: file.eol,
      bom: file.bom,
      finalNewline: file.finalNewline
    })
  }

  get metaInfo(): TomlDocumentMeta {
    return { ...this.meta }
  }

  get lineCount(): number {
    return this.lines.length
  }

  get internalText(): string {
    return this.lines.join('\n')
  }

  get sections(): TomlSection[] {
    const headers = this.lines
      .map((line, index) => ({ line, index, header: parseTableHeader(line) }))
      .filter((item) => item.header !== null) as Array<{
      line: string
      index: number
      header: NonNullable<ReturnType<typeof parseTableHeader>>
    }>

    return headers.map((item, index) => {
      const next = headers[index + 1]
      return {
        path: item.header.path,
        pathKey: JSON.stringify(item.header.path),
        headerLine: item.index,
        endLine: next ? next.index : this.lines.length,
        array: item.header.array,
        header: item.line
      }
    })
  }

  get firstHeaderLine(): number {
    const sections = this.sections
    return sections.length > 0 ? sections[0].headerLine : this.lines.length
  }

  findSection(path: string[]): TomlSection | undefined {
    return this.sections.find((section) => !section.array && samePath(section.path, path))
  }

  findSections(prefix: string[]): TomlSection[] {
    return this.sections.filter((section) => hasPathPrefix(section.path, prefix))
  }

  getSectionText(path: string[]): string | null {
    const section = this.findSection(path)
    if (!section) return null
    return this.lines.slice(section.headerLine, section.endLine).join('\n')
  }

  setTopLevelKeys(entries: Array<{ key: string; value: string }>): void {
    const firstHeader = this.firstHeaderLine
    const topLines = this.lines.slice(0, firstHeader)
    const rest = this.lines.slice(firstHeader)
    const missing: Array<{ key: string; value: string }> = []

    for (const entry of entries) {
      const matcher = new RegExp(`^(\\s*)${escapeRegExp(entry.key)}\\s*=`, 'u')
      let found = false
      for (let i = 0; i < topLines.length; i += 1) {
        const match = topLines[i].match(matcher)
        if (match) {
          topLines[i] = `${match[1]}${entry.key} = ${entry.value}`
          found = true
          break
        }
      }
      if (!found) missing.push(entry)
    }

    if (missing.length > 0) {
      while (topLines.length > 0 && topLines[topLines.length - 1].trim() === '') {
        topLines.pop()
      }
      if (topLines.length > 0 && rest.length > 0) topLines.push('')
      for (const entry of missing) {
        topLines.push(`${entry.key} = ${entry.value}`)
      }
      if (rest.length > 0) topLines.push('')
    }

    this.lines = [...topLines, ...rest]
  }

  removeTopLevelKey(key: string): void {
    const firstHeader = this.firstHeaderLine
    const matcher = new RegExp(`^\\s*${escapeRegExp(key)}\\s*=`, 'u')
    this.lines = [
      ...this.lines.slice(0, firstHeader).filter((line) => !matcher.test(line)),
      ...this.lines.slice(firstHeader)
    ]
  }

  replaceSection(path: string[], block: string): boolean {
    const exact = this.findSection(path)
    const insertAt = exact?.headerLine ?? this.lines.length
    const matched = this.findSections(path)
    if (matched.length === 0) {
      this.appendBlock(block)
      return false
    }

    for (const section of [...matched].sort((a, b) => b.headerLine - a.headerLine)) {
      this.lines.splice(section.headerLine, section.endLine - section.headerLine)
    }

    const blockLines = normalizeBlockLines(block)
    const target = Math.max(0, Math.min(insertAt, this.lines.length))
    if (target > 0 && this.lines[target - 1].trim() !== '') {
      blockLines.unshift('')
    }
    if (target < this.lines.length && this.lines[target].trim() !== '') {
      blockLines.push('')
    }
    this.lines.splice(target, 0, ...blockLines)
    return true
  }

  removeSection(path: string[]): boolean {
    const matched = this.findSections(path)
    if (matched.length === 0) return false
    for (const section of [...matched].sort((a, b) => b.headerLine - a.headerLine)) {
      this.lines.splice(section.headerLine, section.endLine - section.headerLine)
    }
    return true
  }

  appendBlock(block: string): void {
    const blockLines = normalizeBlockLines(block)
    if (blockLines.length === 0) return
    while (this.lines.length > 0 && this.lines[this.lines.length - 1].trim() === '') {
      this.lines.pop()
    }
    if (this.lines.length > 0) this.lines.push('')
    this.lines.push(...blockLines)
  }

  toString(): string {
    let text = this.lines.join('\n')
    if (this.meta.finalNewline) {
      text = text.endsWith('\n') ? text : `${text}\n`
    } else {
      text = text.replace(/\n+$/g, '')
    }
    if (this.meta.eol === '\r\n') {
      text = text.replace(/\n/g, '\r\n')
    }
    return text
  }
}

export function parseToml(text: string): Record<string, unknown> {
  try {
    return parse(text) as Record<string, unknown>
  } catch (error) {
    throw new TomlParseError(error instanceof Error ? error.message : String(error))
  }
}

export function parseTableHeader(
  line: string
): { path: string[]; array: boolean } | null {
  const trimmed = line.trim()
  if (trimmed.startsWith('#')) return null

  if (trimmed.startsWith('[[')) {
    const close = findClosingIndex(trimmed, 2, ']]')
    if (close < 0) return null
    const remainder = trimmed.slice(close + 2).trim()
    if (remainder !== '' && !remainder.startsWith('#')) return null
    const inner = trimmed.slice(2, close)
    const path = splitKeyPath(inner)
    return path ? { path, array: true } : null
  }

  if (trimmed.startsWith('[')) {
    const close = findClosingIndex(trimmed, 1, ']')
    if (close < 0) return null
    const remainder = trimmed.slice(close + 1).trim()
    if (remainder !== '' && !remainder.startsWith('#')) return null
    const inner = trimmed.slice(1, close)
    const path = splitKeyPath(inner)
    return path ? { path, array: false } : null
  }

  return null
}

function findClosingIndex(line: string, start: number, marker: string): number {
  let quote: '"' | "'" | null = null
  let escaped = false
  for (let i = start; i < line.length; i += 1) {
    const char = line[i]
    if (quote === '"') {
      if (escaped) {
        escaped = false
      } else if (char === '\\') {
        escaped = true
      } else if (char === '"') {
        quote = null
      }
      continue
    }
    if (quote === "'") {
      if (char === "'") quote = null
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      continue
    }
    if (line.startsWith(marker, i)) return i
  }
  return -1
}

export function splitKeyPath(inner: string): string[] | null {
  const parts: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  let escaped = false

  for (const char of inner) {
    if (quote === '"') {
      current += char
      if (escaped) {
        escaped = false
      } else if (char === '\\') {
        escaped = true
      } else if (char === '"') {
        quote = null
      }
      continue
    }
    if (quote === "'") {
      current += char
      if (char === "'") quote = null
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      current += char
      continue
    }
    if (char === '.') {
      parts.push(current)
      current = ''
      continue
    }
    current += char
  }
  parts.push(current)

  const parsed: string[] = []
  for (const part of parts) {
    const value = parseKeyPart(part.trim())
    if (value === null) return null
    parsed.push(value)
  }
  return parsed.length > 0 ? parsed : null
}

function parseKeyPart(part: string): string | null {
  if (part === '') return null
  if (part.startsWith('"')) {
    if (!part.endsWith('"') || part.length < 2) return null
    try {
      return JSON.parse(part) as string
    } catch {
      return null
    }
  }
  if (part.startsWith("'")) {
    if (!part.endsWith("'") || part.length < 2) return null
    return part.slice(1, -1)
  }
  if (!/^[A-Za-z0-9_-]+$/.test(part)) return null
  return part
}

export function stringifyTomlTable(root: string, value: unknown): string {
  const clean = stripUndefined(value)
  const rootPath = root.split('.')
  const wrapper = rootPath.reduceRight<Record<string, unknown>>(
    (inner, key) => ({ [key]: inner }),
    clean as Record<string, unknown>
  )
  const text = stringify(wrapper)
  return text.endsWith('\n') ? text : `${text}\n`
}

export function stringifyTomlEntry(root: string, id: string, value: unknown): string {
  return stringifyTomlTable(root, { [id]: value })
}

export function tomlString(value: string): string {
  return JSON.stringify(value)
}

export function tomlScalar(value: string | number | boolean): string {
  if (typeof value === 'string') return tomlString(value)
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('TOML 数值必须有限')
    return String(value)
  }
  return value ? 'true' : 'false'
}

export function compareUnrelatedSections(
  beforeText: string,
  afterText: string,
  managedPaths: string[][]
): { ok: boolean; message?: string } {
  let before: Record<string, unknown>
  let after: Record<string, unknown>
  try {
    before = parseToml(beforeText)
    after = parseToml(afterText)
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }

  const beforeCopy = toPlainJson(before) as Record<string, unknown>
  const afterCopy = toPlainJson(after) as Record<string, unknown>
  for (const path of managedPaths) {
    deletePath(beforeCopy, path)
    deletePath(afterCopy, path)
  }

  const left = stableStringify(pruneEmptyObjects(beforeCopy))
  const right = stableStringify(pruneEmptyObjects(afterCopy))
  if (left !== right) {
    return {
      ok: false,
      message: '检测到受管段落以外的配置发生变化，已拒绝写入。请使用原始编辑器确认。'
    }
  }
  return { ok: true }
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const object = value as Record<string, unknown>
  const keys = Object.keys(object).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(object[key])}`).join(',')}}`
}

export function deletePath(root: Record<string, unknown>, path: string[]): void {
  if (path.length === 0) return
  let cursor: Record<string, unknown> | undefined = root
  for (let i = 0; i < path.length - 1; i += 1) {
    const next = cursor?.[path[i]]
    if (!next || typeof next !== 'object' || Array.isArray(next)) return
    cursor = next as Record<string, unknown>
  }
  if (cursor) delete cursor[path[path.length - 1]]
}

export function toPlainJson(value: unknown): unknown {
  if (value === null) return null
  if (value instanceof Date) return value.toISOString()
  if (typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(toPlainJson)
  const object = value as Record<string, unknown>
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(object)) {
    result[key] = toPlainJson(item)
  }
  return result
}

function stripUndefined(value: unknown): unknown {
  if (value === undefined) return undefined
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    return value.map(stripUndefined).filter((item) => item !== undefined)
  }
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (item !== undefined) result[key] = stripUndefined(item)
  }
  return result
}

function normalizeBlockLines(block: string): string[] {
  const normalized = block.replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '')
  return normalized === '' ? [] : normalized.split('\n')
}

function pruneEmptyObjects(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const next = pruneEmptyObjects(item)
    if (next && typeof next === 'object' && !Array.isArray(next) && Object.keys(next).length === 0) {
      continue
    }
    result[key] = next
  }
  return result
}

function samePath(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((part, index) => part === right[index])
}

function hasPathPrefix(path: string[], prefix: string[]): boolean {
  if (path.length < prefix.length) return false
  return prefix.every((part, index) => path[index] === part)
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
