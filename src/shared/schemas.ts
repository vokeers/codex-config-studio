import { z } from 'zod'

export const mutationOptionsSchema = z
  .object({
    expectedConfigHash: z.string().optional(),
    expectedCatalogHash: z.string().optional(),
    force: z.boolean().optional()
  })
  .optional()

const stringMapSchema = z.record(z.string(), z.string())

export const providerDraftSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(120),
  baseUrl: z.string().max(2000),
  wireApi: z.literal('responses'),
  authMode: z.enum(['token', 'env', 'none']),
  token: z.string().max(10000).optional(),
  clearToken: z.boolean().optional(),
  envKey: z.string().max(200).optional(),
  requiresOpenaiAuth: z.boolean().optional(),
  httpHeaders: stringMapSchema.optional(),
  queryParams: stringMapSchema.optional(),
  requestMaxRetries: z.number().int().min(0).max(100).optional(),
  streamMaxRetries: z.number().int().min(0).max(100).optional(),
  streamIdleTimeoutMs: z.number().int().min(0).max(3600000).optional(),
  supportsWebsockets: z.boolean().optional(),
  supportsStandaloneWebSearch: z.boolean().optional(),
  setActive: z.boolean().optional()
})

export const modelDraftSchema = z
  .object({
    slug: z.string().min(1).max(128),
    display_name: z.string().min(1).max(200),
    originalSlug: z.string().max(128).optional(),
    description: z.string().max(2000).optional(),
    context_window: z.number().int().positive().max(100000000).optional(),
    max_output_tokens: z.number().int().positive().max(100000000).optional(),
    default_reasoning_level: z.string().max(50).optional(),
    supported_reasoning_levels: z
      .array(
        z.union([
          z.string().max(50),
          z
            .object({
              effort: z.string().min(1).max(50),
              description: z.string().max(200).default('')
            })
            .catchall(z.unknown())
        ])
      )
      .optional(),
    shell_type: z.string().max(100).optional(),
    visibility: z.string().max(100).optional(),
    supported_in_api: z.boolean().optional(),
    priority: z.number().min(0).max(100000).optional(),
    base_instructions: z.string().max(100000).optional(),
    supports_reasoning_summaries: z.boolean().optional(),
    default_reasoning_summary: z.string().max(100).optional(),
    support_verbosity: z.boolean().optional(),
    truncation_policy: z
      .object({
        mode: z.string().max(50).optional(),
        limit: z.number().int().positive().optional()
      })
      .catchall(z.unknown())
      .optional(),
    supports_parallel_tool_calls: z.boolean().optional(),
    experimental_supported_tools: z.array(z.string()).optional(),
    input_modalities: z.array(z.string().max(50)).optional()
  })
  .catchall(z.unknown())

export const providerTestRequestSchema = z.object({
  providerId: z.string().max(64).optional(),
  baseUrl: z.string().max(2000),
  authMode: z.enum(['token', 'env', 'none']),
  token: z.string().max(10000).optional(),
  envKey: z.string().max(200).optional(),
  httpHeaders: stringMapSchema.optional(),
  queryParams: stringMapSchema.optional(),
  model: z.string().max(200).optional(),
  testResponses: z.boolean().optional()
})

export const providerModelTestRequestSchema = z.object({
  providerId: z.string().max(64).optional(),
  baseUrl: z.string().max(2000),
  authMode: z.enum(['token', 'env', 'none']),
  token: z.string().max(10000).optional(),
  envKey: z.string().max(200).optional(),
  httpHeaders: stringMapSchema.optional(),
  queryParams: stringMapSchema.optional(),
  model: z.string().min(1).max(200)
})

export const applySelectionSchema = z.object({
  providerId: z.string().min(1).max(64),
  modelSlug: z.string().min(1).max(128),
  reasoningEffort: z.string().max(50).optional(),
  verbosity: z.string().max(50).optional(),
  options: mutationOptionsSchema
})

export const modelImportPayloadSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        displayName: z.string().max(200).optional(),
        description: z.string().max(2000).optional(),
        contextWindow: z.number().int().positive().optional(),
        maxOutputTokens: z.number().int().positive().optional(),
        modalities: z.array(z.string().max(50)).optional(),
        reasoningEfforts: z.array(z.string().max(50)).optional()
      })
    )
    .max(1000),
  providerName: z.string().max(200).optional(),
  options: mutationOptionsSchema
})

export const snapshotCreateSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(500).optional()
})

export const snapshotRenameSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(80),
  description: z.string().max(500).optional()
})

export const mcpServerDraftSchema = z.object({
  id: z.string().min(1).max(64),
  originalId: z.string().max(64).optional(),
  value: z.record(z.string(), z.unknown()),
  options: mutationOptionsSchema
})

export const pluginDraftSchema = z.object({
  id: z.string().min(1).max(200),
  enabled: z.boolean(),
  options: mutationOptionsSchema
})

export const projectDraftSchema = z.object({
  path: z.string().min(1).max(2000),
  trustLevel: z.enum(['trusted', 'untrusted']),
  originalPath: z.string().max(2000).optional(),
  options: mutationOptionsSchema
})

export const desktopDraftSchema = z.object({
  values: z.record(z.string(), z.unknown()),
  options: mutationOptionsSchema
})

export const rawSaveSchema = z.object({
  kind: z.enum(['config', 'catalog']),
  text: z.string().max(10_000_000),
  expectedHash: z.string().optional(),
  options: mutationOptionsSchema
})

export const settingsPatchSchema = z.object({
  codexHomeOverride: z.string().max(1000).nullable().optional(),
  theme: z.enum(['system', 'light', 'dark']).optional(),
  backupRetention: z.number().int().min(1).max(200).optional()
})
