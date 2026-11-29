import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  compareUnrelatedSections,
  parseToml,
  stringifyTomlEntry,
  TomlDocument,
  tomlString
} from '../toml-service'

let fixture = ''

beforeAll(async () => {
  fixture = await readFile(join(process.cwd(), 'tests/fixtures/config.toml'), 'utf8')
})

describe('TomlDocument', () => {
  it('updates top-level keys without touching unrelated sections', () => {
    const doc = new TomlDocument(fixture, { eol: '\n', bom: false, finalNewline: true })
    doc.setTopLevelKeys([
      { key: 'model', value: tomlString('test/model') },
      { key: 'model_provider', value: tomlString('openrouter') },
      { key: 'model_reasoning_effort', value: tomlString('high') }
    ])
    const after = doc.toString()
    const parsed = parseToml(after) as any

    expect(parsed.model).toBe('test/model')
    expect(parsed.model_provider).toBe('openrouter')
    expect(parsed.model_reasoning_effort).toBe('high')
    expect(parsed.notify).toEqual(['C:\\fake\\notify.exe', 'turn-ended'])
    expect(parsed.plugins['documents@openai-primary-runtime'].enabled).toBe(true)
    expect(parsed.mcp_servers.node_repl.env.API_KEY).toBe('secret-in-mcp-env')
    expect(parsed.projects['d:\\work2\\order_site'].trust_level).toBe('trusted')

    const guard = compareUnrelatedSections(fixture, after, [
      ['model'],
      ['model_provider'],
      ['model_reasoning_effort']
    ])
    expect(guard.ok).toBe(true)
  })

  it('replaces one provider section and preserves other providers', () => {
    const doc = new TomlDocument(fixture, { eol: '\n', bom: false, finalNewline: true })
    const block = stringifyTomlEntry('model_providers', 'deepseek', {
      name: 'DeepSeek Updated',
      base_url: 'https://example.com/v1',
      wire_api: 'responses',
      experimental_bearer_token: 'new_fake_token'
    })
    doc.replaceSection(['model_providers', 'deepseek'], block)
    const after = doc.toString()
    const parsed = parseToml(after) as any

    expect(parsed.model_providers.deepseek.name).toBe('DeepSeek Updated')
    expect(parsed.model_providers.deepseek.experimental_bearer_token).toBe('new_fake_token')
    expect(parsed.model_providers.openrouter.name).toBe('OpenRouter')
    expect(parsed.plugins['browser@openai-bundled'].enabled).toBe(true)
    expect(after).toContain('[model_providers.openrouter]')

    const guard = compareUnrelatedSections(fixture, after, [
      ['model_providers', 'deepseek']
    ])
    expect(guard.ok).toBe(true)
  })

  it('removes a provider and its sub-sections', () => {
    const doc = new TomlDocument(fixture, { eol: '\n', bom: false, finalNewline: true })
    expect(doc.removeSection(['model_providers', 'deepseek'])).toBe(true)
    const after = doc.toString()
    const parsed = parseToml(after) as any

    expect(parsed.model_providers.deepseek).toBeUndefined()
    expect(parsed.model_providers.openrouter.name).toBe('OpenRouter')
    expect(parsed.mcp_servers.node_repl.command).toBe('C:\\fake\\node_repl.exe')

    const guard = compareUnrelatedSections(fixture, after, [
      ['model_providers', 'deepseek']
    ])
    expect(guard.ok).toBe(true)
  })

  it('appends a new provider block and keeps valid TOML', () => {
    const doc = new TomlDocument(fixture, { eol: '\n', bom: false, finalNewline: true })
    const block = stringifyTomlEntry('model_providers', 'newprov', {
      name: 'New Provider',
      base_url: 'https://example.com/v1',
      wire_api: 'responses',
      env_key: 'NEW_PROVIDER_API_KEY'
    })
    doc.replaceSection(['model_providers', 'newprov'], block)
    const after = doc.toString()
    const parsed = parseToml(after) as any

    expect(parsed.model_providers.newprov.name).toBe('New Provider')
    expect(parsed.model_providers.deepseek.name).toBe('DeepSeek')
    expect(parsed.plugins['documents@openai-primary-runtime'].enabled).toBe(true)

    const guard = compareUnrelatedSections(fixture, after, [
      ['model_providers', 'newprov']
    ])
    expect(guard.ok).toBe(true)
  })

  it('preserves CRLF line endings', () => {
    const crlf = fixture.replace(/\n/g, '\r\n')
    const doc = new TomlDocument(crlf, { eol: '\r\n', bom: false, finalNewline: true })
    doc.setTopLevelKeys([{ key: 'model', value: tomlString('test/crlf') }])
    const after = doc.toString()

    expect(after).toContain('\r\n')
    expect(/(?<!\r)\n/.test(after)).toBe(false)
  })

  it('serializes Windows project path keys and parses them back', () => {
    const path = 'd:\\work2\\xyz'
    const block = stringifyTomlEntry('projects', path, { trust_level: 'trusted' })
    const parsed = parseToml(block) as any
    expect(parsed.projects[path].trust_level).toBe('trusted')
  })

  it('rejects invalid TOML', () => {
    expect(() => parseToml('model = "unterminated')).toThrow()
  })
})
