import type { CodexRunningInfo } from '@shared/types'

export const api = window.codexApi

export type ApiErrorLike = Error & {
  code?: string
  details?: unknown
}

export function isCodexRunningError(
  error: unknown
): error is ApiErrorLike & { code: 'CODEX_RUNNING'; details?: CodexRunningInfo } {
  return (
    error instanceof Error &&
    (error as ApiErrorLike).code === 'CODEX_RUNNING'
  )
}

export function isConflictError(error: unknown): boolean {
  return error instanceof Error && (error as ApiErrorLike).code === 'CONFLICT'
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return String(error)
}

export function errorCode(error: unknown): string | undefined {
  return error instanceof Error ? (error as ApiErrorLike).code : undefined
}
