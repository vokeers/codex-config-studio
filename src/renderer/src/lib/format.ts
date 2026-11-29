import type { ModelRecord, ProviderRecord, ReasoningLevel } from '@shared/types'
import { REASONING_LEVELS } from '@shared/constants'

export function formatDate(iso?: string): string {
  if (!iso) return '-'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '-'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

export function shortPath(path?: string, head = 14, tail = 26): string {
  if (!path) return '-'
  if (path.length <= head + tail + 3) return path
  return `${path.slice(0, head)}…${path.slice(-tail)}`
}

export function modelTitle(model: Pick<ModelRecord, 'display_name' | 'slug'>): string {
  return model.display_name || model.slug
}

export function providerTitle(provider: Pick<ProviderRecord, 'name' | 'id'>): string {
  return provider.name || provider.id
}

export function normalizeReasoningLevels(
  levels: Array<ReasoningLevel | string> | undefined
): ReasoningLevel[] {
  if (!Array.isArray(levels)) return []
  const seen = new Set<string>()
  const result: ReasoningLevel[] = []
  for (const level of levels) {
    const effort = typeof level === 'string' ? level : level?.effort
    if (!effort || seen.has(effort)) continue
    seen.add(effort)
    const description =
      typeof level === 'string'
        ? REASONING_LEVELS.find((item) => item.effort === level)?.description ?? level
        : level.description || effort
    result.push({ effort, description })
  }
  return result
}

export function reasoningOptions(
  levels: Array<ReasoningLevel | string> | undefined
): Array<{ label: string; value: string }> {
  const normalized = normalizeReasoningLevels(levels)
  const source = normalized.length > 0 ? normalized : REASONING_LEVELS
  return source.map((level) => ({
    value: level.effort,
    label: `${level.effort} · ${level.description}`
  }))
}

export function reasoningLabel(effort?: string): string {
  if (!effort) return '未设置'
  return REASONING_LEVELS.find((level) => level.effort === effort)?.description ?? effort
}

export function platformLabel(): string {
  return 'Windows'
}
