import type { CodexApi } from '@shared/api'

declare global {
  interface Window {
    codexApi: CodexApi
  }
}

export {}
