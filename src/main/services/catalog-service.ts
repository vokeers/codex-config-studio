import type {
  ModelCatalog,
  ModelDraft,
  ModelImportItem,
  ModelImportPayload,
  ModelRecord,
  ReasoningLevel
} from '../../shared/types'
import {
  DEFAULT_CONTEXT_WINDOW,
  DEFAULT_MAX_OUTPUT_TOKENS,
  DEFAULT_MODEL_TEMPLATE,
  DEFAULT_REASONING_LEVELS,
  REASONING_LEVELS
} from '../../shared/constants'

export interface CatalogShape {
  reasoningFormat: 'objects' | 'strings' | 'mixed' | 'none'
  indent: number
}

export interface CatalogParseResult {
  catalog: ModelCatalog
  shape: CatalogShape
  finalNewline: boolean
}

export interface CatalogValidation {
  errors: string[]
  warnings: string[]
}

export class CatalogParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CatalogParseError'
  }
}

export function parseCatalog(text: string): CatalogParseResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new CatalogParseError(
      error instanceof Error ? `models.json 解析失败：${error.message}` : 'models.json 解析失败'
    )
  }

  if (!isRecord(parsed)) {
    throw new CatalogParseError('models.json 顶层必须是对象')
  }
  if (!Array.isArray(parsed.models)) {
    throw new CatalogParseError('models.json 缺少 models 数组')
  }

  const catalog = parsed as ModelCatalog
  const validation = validateCatalog(catalog)
  if (validation.errors.length > 0) {
    throw new CatalogParseError(validation.errors[0])
  }

  return {
    catalog,
    shape: detectShape(catalog, text),
    finalNewline: text.endsWith('\n')
  }
}

export function detectShape(catalog: ModelCatalog, text = ''): CatalogShape {
  let stringCount = 0
  let objectCount = 0
  let levelCount = 0

  for (const model of catalog.models) {
    if (!Array.isArray(model.supported_reasoning_levels)) continue
    levelCount += 1
    for (const level of model.supported_reasoning_levels) {
      if (typeof level === 'string') stringCount += 1
      else if (isRecord(level) && typeof level.effort === 'string') objectCount += 1
    }
  }

  const reasoningFormat: CatalogShape['reasoningFormat'] =
    stringCount === 0 && objectCount === 0
      ? 'none'
      : stringCount > 0 && objectCount > 0
        ? 'mixed'
        : stringCount > 0
          ? 'strings'
          : 'objects'

  const indentMatch = text.match(/\n( +)"/)
  const indent = indentMatch ? Math.min(8, Math.max(1, indentMatch[1].length)) : 2

  return { reasoningFormat, indent }
}

export function normalizeLevels(
  levels: Array<ReasoningLevel | string> | undefined
): ReasoningLevel[] {
  if (!Array.isArray(levels)) return []
  const result: ReasoningLevel[] = []
  const seen = new Set<string>()
  for (const level of levels) {
    const effort = typeof level === 'string' ? level : level?.effort
    if (typeof effort !== 'string' || effort.trim() === '') continue
    if (seen.has(effort)) continue
    seen.add(effort)
    const description =
      typeof level === 'string'
        ? labelForEffort(level)
        : typeof level.description === 'string' && level.description.trim() !== ''
          ? level.description
          : labelForEffort(effort)
    result.push({ effort, description })
  }
  return result
}

export function formatLevelsForSave(
  levels: Array<ReasoningLevel | string> | undefined,
  format: CatalogShape['reasoningFormat']
): Array<ReasoningLevel | string> {
  const normalized = normalizeLevels(levels)
  if (format === 'strings') {
    return normalized.map((level) => level.effort)
  }
  return normalized
}

export function validateCatalog(catalog: ModelCatalog): CatalogValidation {
  const errors: string[] = []
  const warnings: string[] = []
  if (!isRecord(catalog)) {
    return { errors: ['models.json 顶层必须是对象'], warnings }
  }
  if (!Array.isArray(catalog.models)) {
    return { errors: ['models.json 缺少 models 数组'], warnings }
  }

  const slugs = new Set<string>()
  const priorities = new Map<number, string>()

  catalog.models.forEach((model, index) => {
    const prefix = `第 ${index + 1} 个模型`
    if (!isRecord(model)) {
      errors.push(`${prefix}必须是对象`)
      return
    }
    if (typeof model.slug !== 'string' || model.slug.trim() === '') {
      errors.push(`${prefix}缺少 slug`)
    } else if (slugs.has(model.slug)) {
      errors.push(`模型 slug 重复：${model.slug}`)
    } else {
      slugs.add(model.slug)
    }

    if (typeof model.display_name !== 'string' || model.display_name.trim() === '') {
      errors.push(`${prefix}缺少 display_name`)
    }
    if (model.context_window !== undefined) {
      if (!isPositiveInt(model.context_window)) {
        errors.push(`${prefix}的 context_window 必须是正整数`)
      }
    }
    if (model.max_output_tokens !== undefined) {
      if (!isPositiveInt(model.max_output_tokens)) {
        errors.push(`${prefix}的 max_output_tokens 必须是正整数`)
      } else if (
        isPositiveInt(model.context_window) &&
        model.max_output_tokens > model.context_window
      ) {
        warnings.push(`${prefix}的 max_output_tokens 大于 context_window`)
      }
    }

    const levels = normalizeLevels(model.supported_reasoning_levels)
    if (levels.length === 0) {
      warnings.push(`${prefix}没有配置 supported_reasoning_levels`)
    }
    if (model.default_reasoning_level !== undefined) {
      if (typeof model.default_reasoning_level !== 'string') {
        errors.push(`${prefix}的 default_reasoning_level 必须是字符串`)
      } else if (
        levels.length > 0 &&
        !levels.some((level) => level.effort === model.default_reasoning_level)
      ) {
        errors.push(
          `${prefix}的 default_reasoning_level（${model.default_reasoning_level}）不在 supported_reasoning_levels 中`
        )
      }
    }

    if (model.priority !== undefined) {
      if (typeof model.priority !== 'number' || !Number.isFinite(model.priority)) {
        errors.push(`${prefix}的 priority 必须是数字`)
      } else if (priorities.has(model.priority)) {
        warnings.push(
          `${prefix}与 ${priorities.get(model.priority)} 的 priority 重复（${model.priority}）`
        )
      } else {
        priorities.set(model.priority, model.slug ?? prefix)
      }
    }

    if (model.truncation_policy !== undefined) {
      if (!isRecord(model.truncation_policy)) {
        errors.push(`${prefix}的 truncation_policy 必须是对象`)
      } else {
        if (
          model.truncation_policy.mode !== undefined &&
          typeof model.truncation_policy.mode !== 'string'
        ) {
          errors.push(`${prefix}的 truncation_policy.mode 必须是字符串`)
        }
        if (
          model.truncation_policy.limit !== undefined &&
          !isPositiveInt(model.truncation_policy.limit)
        ) {
          errors.push(`${prefix}的 truncation_policy.limit 必须是正整数`)
        }
      }
    }

    if (model.input_modalities !== undefined && !Array.isArray(model.input_modalities)) {
      errors.push(`${prefix}的 input_modalities 必须是数组`)
    }
    if (
      model.experimental_supported_tools !== undefined &&
      !Array.isArray(model.experimental_supported_tools)
    ) {
      errors.push(`${prefix}的 experimental_supported_tools 必须是数组`)
    }
  })

  return { errors, warnings }
}

export function validateModelDraft(draft: ModelDraft): string[] {
  const errors: string[] = []
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/.test(draft.slug ?? '')) {
    errors.push('slug 只能包含字母、数字、点、下划线、短横线和斜杠，且不能以符号开头')
  }
  if (!draft.display_name || draft.display_name.trim() === '') {
    errors.push('显示名称不能为空')
  }
  if (!isPositiveInt(draft.context_window)) {
    errors.push('上下文窗口必须是正整数')
  }
  if (!isPositiveInt(draft.max_output_tokens)) {
    errors.push('最大输出 token 必须是正整数')
  }
  if (
    isPositiveInt(draft.context_window) &&
    isPositiveInt(draft.max_output_tokens) &&
    draft.max_output_tokens > draft.context_window
  ) {
    errors.push('最大输出 token 不能大于上下文窗口')
  }

  const levels = normalizeLevels(draft.supported_reasoning_levels)
  if (levels.length === 0) {
    errors.push('至少需要一个推理等级')
  }
  const defaultLevel = draft.default_reasoning_level
  if (!defaultLevel || !levels.some((level) => level.effort === defaultLevel)) {
    errors.push('默认推理等级必须包含在支持的推理等级中')
  }
  if (draft.input_modalities !== undefined && !Array.isArray(draft.input_modalities)) {
    errors.push('输入模态必须是数组')
  }
  if (draft.priority !== undefined && (!Number.isFinite(draft.priority) || draft.priority < 0)) {
    errors.push('优先级必须是非负数字')
  }
  return errors
}

export function upsertModel(
  catalog: ModelCatalog,
  draft: ModelDraft,
  shape: CatalogShape
): { catalog: ModelCatalog; created: boolean; model: ModelRecord } {
  const errors = validateModelDraft(draft)
  if (errors.length > 0) {
    throw new Error(errors[0])
  }

  const originalSlug = draft.originalSlug ?? draft.slug
  if (originalSlug !== draft.slug) {
    throw new Error('已有模型的 slug 不支持直接修改，请复制后删除旧模型')
  }

  const format = shape.reasoningFormat === 'strings' ? 'strings' : 'objects'
  const existingIndex = catalog.models.findIndex((model) => model.slug === originalSlug)
  const existing = existingIndex >= 0 ? catalog.models[existingIndex] : undefined

  if (!existing && catalog.models.some((model) => model.slug === draft.slug)) {
    throw new Error(`模型 slug 已存在：${draft.slug}`)
  }

  const clean = cleanModel(draft, format, catalog)
  let model: ModelRecord
  if (existing) {
    model = Object.assign(existing, clean.model)
    catalog.models[existingIndex] = model
  } else {
    model = clean.model
    catalog.models.push(model)
  }

  const validation = validateCatalog(catalog)
  if (validation.errors.length > 0) {
    throw new Error(validation.errors[0])
  }
  return { catalog, created: !existing, model }
}

export function removeModel(catalog: ModelCatalog, slug: string): ModelCatalog {
  if (!catalog.models.some((model) => model.slug === slug)) {
    throw new Error(`模型不存在：${slug}`)
  }
  catalog.models = catalog.models.filter((model) => model.slug !== slug)
  return catalog
}

export function importModels(
  catalog: ModelCatalog,
  payload: ModelImportPayload,
  shape: CatalogShape
): { catalog: ModelCatalog; added: ModelRecord[]; skipped: string[] } {
  const added: ModelRecord[] = []
  const skipped: string[] = []
  const format = shape.reasoningFormat === 'strings' ? 'strings' : 'objects'
  let priority = nextPriority(catalog)

  for (const item of payload.items) {
    if (!item.id || catalog.models.some((model) => model.slug === item.id)) {
      skipped.push(item.id)
      continue
    }
    const draft: ModelDraft = {
      slug: item.id,
      display_name: item.displayName || humanizeSlug(item.id),
      description: item.description || `Imported from ${payload.providerName ?? 'provider'}`,
      context_window: item.contextWindow ?? DEFAULT_CONTEXT_WINDOW,
      max_output_tokens: item.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
      default_reasoning_level: 'medium',
      supported_reasoning_levels: (item.reasoningEfforts?.length
        ? item.reasoningEfforts
        : DEFAULT_REASONING_LEVELS
      ).map((effort) => ({ effort, description: labelForEffort(effort) })),
      input_modalities: item.modalities?.length ? item.modalities : ['text'],
      priority
    }
    const result = upsertModel(catalog, draft, { ...shape, reasoningFormat: format })
    added.push(result.model)
    priority += 1
  }

  return { catalog, added, skipped }
}

export function nextPriority(catalog: ModelCatalog): number {
  const max = catalog.models.reduce((current, model) => {
    const priority = typeof model.priority === 'number' ? model.priority : 0
    return Math.max(current, priority)
  }, 0)
  return max + 1
}

export function serializeCatalog(
  catalog: ModelCatalog,
  options: { indent: number; finalNewline: boolean }
): string {
  const indent = Math.min(8, Math.max(1, options.indent || 2))
  let text = JSON.stringify(catalog, null, indent)
  if (options.finalNewline) text += '\n'
  return text
}

export function ensureCatalogObject(): ModelCatalog {
  return { models: [] }
}

export function cleanModel(
  draft: ModelDraft,
  format: 'objects' | 'strings',
  catalog: ModelCatalog
): { model: ModelRecord } {
  const levels = normalizeLevels(draft.supported_reasoning_levels)
  const defaultLevel =
    draft.default_reasoning_level && levels.some((level) => level.effort === draft.default_reasoning_level)
      ? draft.default_reasoning_level
      : (levels[0]?.effort ?? 'medium')

  const base = {
    slug: draft.slug.trim(),
    display_name: draft.display_name.trim(),
    description: draft.description?.trim() || `Custom model ${draft.slug}`,
    context_window: draft.context_window ?? DEFAULT_CONTEXT_WINDOW,
    max_output_tokens: draft.max_output_tokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
    default_reasoning_level: defaultLevel,
    supported_reasoning_levels: formatLevelsForSave(levels, format),
    shell_type: draft.shell_type ?? DEFAULT_MODEL_TEMPLATE.shell_type,
    visibility: draft.visibility ?? DEFAULT_MODEL_TEMPLATE.visibility,
    supported_in_api: draft.supported_in_api ?? DEFAULT_MODEL_TEMPLATE.supported_in_api,
    priority:
      typeof draft.priority === 'number' && draft.priority >= 0
        ? draft.priority
        : nextPriority(catalog),
    base_instructions: draft.base_instructions ?? DEFAULT_MODEL_TEMPLATE.base_instructions,
    supports_reasoning_summaries:
      draft.supports_reasoning_summaries ?? DEFAULT_MODEL_TEMPLATE.supports_reasoning_summaries,
    default_reasoning_summary:
      draft.default_reasoning_summary ?? DEFAULT_MODEL_TEMPLATE.default_reasoning_summary,
    support_verbosity: draft.support_verbosity ?? DEFAULT_MODEL_TEMPLATE.support_verbosity,
    truncation_policy: {
      ...DEFAULT_MODEL_TEMPLATE.truncation_policy,
      ...(isRecord(draft.truncation_policy) ? draft.truncation_policy : {})
    },
    supports_parallel_tool_calls:
      draft.supports_parallel_tool_calls ?? DEFAULT_MODEL_TEMPLATE.supports_parallel_tool_calls,
    experimental_supported_tools:
      draft.experimental_supported_tools ?? DEFAULT_MODEL_TEMPLATE.experimental_supported_tools,
    input_modalities: draft.input_modalities?.length ? draft.input_modalities : ['text']
  }

  const known = new Set(Object.keys(base))
  const unknown: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(draft)) {
    if (!known.has(key) && key !== 'originalSlug') unknown[key] = value
  }

  return { model: { ...base, ...unknown } }
}

export function labelForEffort(effort: string): string {
  return REASONING_LEVELS.find((level) => level.effort === effort)?.description ?? effort
}

export function humanizeSlug(slug: string): string {
  const tail = slug.includes('/') ? slug.slice(slug.lastIndexOf('/') + 1) : slug
  return tail
    .replace(/[-_]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}
