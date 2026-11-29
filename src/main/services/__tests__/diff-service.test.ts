import { describe, expect, it } from 'vitest'
import { redactTomlSecrets, unifiedDiff } from '../diff-service'

describe('diff-service', () => {
  it('masks bearer tokens in raw TOML', () => {
    const text = '[model_providers.example]\nexperimental_bearer_token = "sk-secret-value"\n'
    const masked = redactTomlSecrets(text)
    expect(masked).not.toContain('sk-secret-value')
    expect(masked).toContain('"••••••"')
  })

  it('masks environment secrets in unified diffs', () => {
    const before = '[mcp_servers.example.env]\nDATABASE_TOKEN = "old-secret-value"\n'
    const after = '[mcp_servers.example.env]\nDATABASE_TOKEN = "new-secret-value"\n'
    const diff = unifiedDiff(before, after, 'before', 'after').diff
    expect(diff).not.toContain('old-secret-value')
    expect(diff).not.toContain('new-secret-value')
  })
})
