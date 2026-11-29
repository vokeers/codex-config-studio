export interface ProviderPreset {
  id: string
  label: string
  vendor: string
  baseUrl: string
  protocol: 'responses' | 'chat' | 'oss'
  authMode: 'token' | 'env' | 'openai' | 'none'
  envKey?: string
  note?: string
  docsUrl?: string
  recommended?: boolean
  builtin?: boolean
  queryParams?: Record<string, string>
}

export type { ReasoningLevel } from './types'
