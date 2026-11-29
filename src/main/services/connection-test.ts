import type {
  ProviderModelTestRequest,
  ProviderModelTestResult,
  ProviderTestRequest,
  ProviderTestResult,
  RemoteModelInfo
} from '../../shared/types'
import { redactSecretText } from './diff-service'

export interface ResolvedProviderAuth {
  baseUrl?: string
  token?: string
  envKey?: string
  httpHeaders?: Record<string, string>
  queryParams?: Record<string, string>
}

export type ProviderAuthResolver = (
  providerId: string
) => Promise<ResolvedProviderAuth | null>

interface RequestContext {
  baseUrl: string
  token?: string
  headers: Record<string, string>
  queryParams: Record<string, string>
}

export async function testProvider(
  request: ProviderTestRequest,
  resolver?: ProviderAuthResolver
): Promise<ProviderTestResult> {
  const checkedAt = new Date().toISOString()
  const resolved =
    request.providerId && resolver ? await resolver(request.providerId) : null

  const baseUrl = normalizeBaseUrl(request.baseUrl || resolved?.baseUrl || '')
  if (!baseUrl) {
    return {
      modelsOk: false,
      modelIds: [],
      models: [],
      error: '请先填写 Base URL',
      checkedAt
    }
  }

  const token = await resolveToken(request, resolved)
  if (request.authMode === 'token' && !token) {
    return {
      modelsOk: false,
      modelIds: [],
      models: [],
      error: '缺少 API Key：请填写 Token，或先保存供应商后再测试',
      checkedAt
    }
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...(resolved?.httpHeaders ?? {}),
    ...(request.httpHeaders ?? {})
  }
  if (token && !hasHeader(headers, 'authorization')) {
    headers.Authorization = `Bearer ${token}`
  }

  const queryParams = { ...(resolved?.queryParams ?? {}), ...(request.queryParams ?? {}) }
  const ctx: RequestContext = { baseUrl, token, headers, queryParams }

  let modelsOk = false
  let status: number | undefined
  let latencyMs: number | undefined
  let error: string | undefined
  let models: RemoteModelInfo[] = []

  const started = Date.now()
  try {
    const url = buildUrl(ctx, 'models')
    const response = await fetchWithTimeout(url, { method: 'GET', headers }, 15000)
    status = response.status
    latencyMs = Date.now() - started
    const text = await response.text()
    if (!response.ok) {
      error = `GET /models 返回 HTTP ${response.status}：${clip(redactSecretText(text, [token ?? '']))}`
    } else {
      modelsOk = true
      models = extractModels(parseJson(text))
      if (models.length === 0) {
        error = '接口请求成功，但未识别到模型列表；可直接填写模型 ID。'
      }
    }
  } catch (cause) {
    latencyMs = Date.now() - started
    error = `连接失败：${errorMessage(cause)}`
  }

  let responsesOk: boolean | undefined
  let responsesError: string | undefined
  let testedModel: string | undefined
  if (request.testResponses !== false) {
    const model = pickTestModel(request, models)
    testedModel = model
    if (!model) {
      responsesError = '没有可用于 Responses 测试的模型 ID'
    } else {
      try {
        const url = buildUrl(ctx, 'responses')
        const response = await fetchWithTimeout(
          url,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              model,
              input: 'Reply with the single word: OK',
              max_output_tokens: 16,
              stream: false
            })
          },
          20000
        )
        const text = await response.text()
        if (!response.ok) {
          responsesOk = false
          responsesError = `POST /responses（模型 ${model}）返回 HTTP ${response.status}：${clip(redactSecretText(text, [token ?? '']))}`
        } else {
          const parsed = parseJson(text)
          if (parsed && typeof parsed === 'object' && 'error' in parsed && parsed.error) {
            responsesOk = false
            responsesError = clip(
              redactSecretText(JSON.stringify(parsed.error), [token ?? ''])
            )
          } else {
            responsesOk = true
          }
        }
      } catch (cause) {
        responsesOk = false
        responsesError = `Responses 测试失败（模型 ${model}）：${errorMessage(cause)}`
      }
    }
  }

  return {
    modelsOk,
    responsesOk,
    status,
    latencyMs,
    modelIds: models.map((model) => model.id),
    models,
    testedModel,
    error,
    responsesError,
    checkedAt
  }
}

async function resolveToken(
  request: { token?: string; envKey?: string },
  resolved: ResolvedProviderAuth | null
): Promise<string | undefined> {
  if (request.token && request.token.trim() !== '') return request.token.trim()
  if (resolved?.token && resolved.token.trim() !== '') return resolved.token.trim()
  const envKey = request.envKey || resolved?.envKey
  if (envKey && process.env[envKey]) return process.env[envKey]?.trim()
  return undefined
}

export async function testResponseModel(
  request: ProviderModelTestRequest,
  resolver?: ProviderAuthResolver
): Promise<ProviderModelTestResult> {
  const checkedAt = new Date().toISOString()
  const started = Date.now()
  let token: string | undefined

  try {
    const resolved =
      request.providerId && resolver ? await resolver(request.providerId) : null
    const baseUrl = normalizeBaseUrl(request.baseUrl || resolved?.baseUrl || '')
    if (!baseUrl) {
      return {
        ok: false,
        model: request.model,
        error: '请先填写 Base URL',
        checkedAt
      }
    }

    token = await resolveToken(request, resolved)
    if (request.authMode === 'token' && !token) {
      return {
        ok: false,
        model: request.model,
        error: '缺少 API Key：请填写 Token，或先保存供应商后再测试',
        checkedAt
      }
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(resolved?.httpHeaders ?? {}),
      ...(request.httpHeaders ?? {})
    }
    if (token && !hasHeader(headers, 'authorization')) {
      headers.Authorization = `Bearer ${token}`
    }
    const queryParams = {
      ...(resolved?.queryParams ?? {}),
      ...(request.queryParams ?? {})
    }

    const url = buildUrl({ baseUrl, token, headers, queryParams }, 'responses')
    const response = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: request.model,
          input: 'Reply with the single word: OK',
          max_output_tokens: 16,
          stream: false
        })
      },
      20000
    )
    const latencyMs = Date.now() - started
    const text = await response.text()

    if (!response.ok) {
      return {
        ok: false,
        model: request.model,
        status: response.status,
        latencyMs,
        error: `HTTP ${response.status}：${clip(
          redactSecretText(text, [token ?? ''])
        )}`,
        checkedAt
      }
    }

    const parsed = parseJson(text)
    if (parsed && typeof parsed === 'object' && 'error' in parsed && parsed.error) {
      return {
        ok: false,
        model: request.model,
        status: response.status,
        latencyMs,
        error: clip(redactSecretText(JSON.stringify(parsed.error), [token ?? ''])),
        checkedAt
      }
    }

    return {
      ok: true,
      model: request.model,
      status: response.status,
      latencyMs,
      checkedAt
    }
  } catch (error) {
    return {
      ok: false,
      model: request.model,
      latencyMs: Date.now() - started,
      error: errorMessage(error),
      checkedAt
    }
  }
}

function pickTestModel(
  request: ProviderTestRequest,
  models: RemoteModelInfo[]
): string | undefined {
  if (request.model && request.model.trim() !== '') return request.model.trim()

  const providerHint = request.providerId?.toLowerCase()
  if (providerHint) {
    const matched = models.find((model) =>
      model.id.toLowerCase().includes(providerHint)
    )
    if (matched) return matched.id

    const aliases: Record<string, string[]> = {
      openrouter: ['openai/', 'anthropic/', 'google/'],
      azure: ['gpt-', 'o1', 'o3', 'o4'],
      openai: ['gpt-', 'o1', 'o3', 'o4'],
      commandcode: ['deepseek', 'claude', 'gpt-'],
      deepseek: ['deepseek'],
      moonshot: ['kimi', 'moonshot'],
      zhipu: ['glm'],
      qwen: ['qwen'],
      siliconflow: ['qwen', 'deepseek', 'glm'],
      xai: ['grok'],
      groq: ['llama', 'mixtral'],
      mistral: ['mistral', 'codestral'],
      together: ['llama', 'qwen', 'deepseek']
    }
    for (const alias of aliases[providerHint] ?? []) {
      const matchedAlias = models.find((model) =>
        model.id.toLowerCase().includes(alias)
      )
      if (matchedAlias) return matchedAlias.id
    }
  }

  return models[0]?.id
}

function normalizeBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw new Error('Base URL 格式无效，需要包含 http:// 或 https://')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Base URL 只支持 http/https')
  }
  return trimmed.replace(/\/(responses|chat\/completions|models)$/i, '')
}

function buildUrl(ctx: RequestContext, suffix: string): string {
  const url = new URL(`${ctx.baseUrl.replace(/\/+$/, '')}/${suffix}`)
  for (const [key, value] of Object.entries(ctx.queryParams)) {
    if (key && value !== undefined && value !== null) {
      url.searchParams.set(key, String(value))
    }
  }
  return url.toString()
}

function extractModels(payload: unknown): RemoteModelInfo[] {
  const result: RemoteModelInfo[] = []
  const seen = new Set<string>()

  const push = (item: unknown): void => {
    if (typeof item === 'string') {
      if (item && !seen.has(item)) {
        seen.add(item)
        result.push({ id: item })
      }
      return
    }
    if (!item || typeof item !== 'object') return
    const record = item as Record<string, unknown>
    const id = firstString(record.id, record.name, record.model)
    if (!id || seen.has(id)) return
    seen.add(id)
    result.push({
      id,
      contextLength: firstNumber(
        record.context_length,
        record.context_window,
        record.max_context_length,
        asRecord(record.top_provider)?.context_length
      ),
      maxOutputTokens: firstNumber(
        record.max_output_tokens,
        record.max_completion_tokens,
        asRecord(record.top_provider)?.max_completion_tokens
      ),
      modalities: extractModalities(record),
      metadata: record
    })
  }

  if (Array.isArray(payload)) {
    payload.forEach(push)
  } else if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>
    if (Array.isArray(record.data)) record.data.forEach(push)
    else if (Array.isArray(record.models)) record.models.forEach(push)
    else if (Array.isArray(record.model_ids)) record.model_ids.forEach(push)
  }

  return result.sort((a, b) => a.id.localeCompare(b.id)).slice(0, 1000)
}

function extractModalities(record: Record<string, unknown>): string[] | undefined {
  const architecture = asRecord(record.architecture)
  const raw = architecture?.input_modalities ?? record.input_modalities ?? record.modalities
  if (!Array.isArray(raw)) return undefined
  const result = raw
    .filter((item): item is string => typeof item === 'string')
    .map((item) => (item === 'image_url' ? 'image' : item === 'input_text' ? 'text' : item))
    .filter((item) => item === 'text' || item === 'image' || item === 'audio' || item === 'video')
  return result.length > 0 ? Array.from(new Set(result)) : undefined
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
  }
  return undefined
}

function firstNumber(...values: unknown[]): number | undefined {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
      return Number(value)
    }
  }
  return undefined
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  return Object.keys(headers).some((key) => key.toLowerCase() === name.toLowerCase())
}

function clip(value: string, max = 1200): string {
  return value.length > max ? `${value.slice(0, max)}…` : value
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'AbortError') return '请求超时'
    return error.message
  }
  return String(error)
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}
