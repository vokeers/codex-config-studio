import { createTwoFilesPatch } from 'diff'
import type { DiffResult } from '../../shared/types'
import { SENSITIVE_KEY_PATTERN } from '../../shared/constants'

export function unifiedDiff(
  before: string,
  after: string,
  fromLabel: string,
  toLabel: string
): DiffResult {
  const normalizedBefore = before.replace(/\r\n/g, '\n')
  const normalizedAfter = after.replace(/\r\n/g, '\n')
  const diff = createTwoFilesPatch(fromLabel, toLabel, normalizedBefore, normalizedAfter, '', '', {
    context: 4
  })
  return {
    diff: redactTomlSecrets(diff, true),
    fromLabel,
    toLabel,
    changed: normalizedBefore !== normalizedAfter
  }
}

export function redactTomlSecrets(text: string, diffMode = false): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  let currentTable = ''

  return lines
    .map((line) => {
      const marker =
        diffMode && (line.startsWith('+') || line.startsWith('-')) ? line[0] : ''
      const content = marker ? line.slice(1) : line

      const header = content.match(/^\s*\[\[?([^\]]+)\]\]?\s*$/)
      if (header) {
        currentTable = header[1]
        return line
      }

      const kv = content.match(/^(\s*)([A-Za-z0-9_.-]+)(\s*=\s*)(.*)$/)
      if (!kv) {
        if (SENSITIVE_KEY_PATTERN.test(content)) {
          return `${marker}${content.replace(/=.*/, '= "••••••"')}`
        }
        return line
      }

      const [, indent, key, equals, value] = kv
      const inEnvTable = /\.env$/.test(currentTable)
      const envSecret = inEnvTable && /(KEY|TOKEN|SECRET|PASSWORD|AUTH)/i.test(key)
      if (SENSITIVE_KEY_PATTERN.test(key) || envSecret) {
        return `${marker}${indent}${key}${equals}"••••••"`
      }
      return `${marker}${indent}${key}${equals}${value}`
    })
    .join('\n')
}

export function redactSecretText(text: string, secrets: string[]): string {
  let result = text
  for (const secret of secrets) {
    if (secret && secret.length >= 4) {
      result = result.split(secret).join('••••••')
    }
  }
  return result
}

export function maskTokenPreview(token: string | undefined): string | undefined {
  if (!token) return undefined
  if (token.length <= 8) return '••••••'
  return `${token.slice(0, 6)}…${token.slice(-4)}`
}
