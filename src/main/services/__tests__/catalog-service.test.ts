import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  importModels,
  normalizeLevels,
  parseCatalog,
  removeModel,
  serializeCatalog,
  upsertModel,
  validateCatalog
} from '../catalog-service'

let objectsFixture = ''
let stringsFixture = ''

beforeAll(async () => {
  objectsFixture = await readFile(
    join(process.cwd(), 'tests/fixtures/models-objects.json'),
    'utf8'
  )
  stringsFixture = await readFile(
    join(process.cwd(), 'tests/fixtures/models-strings.json'),
    'utf8'
  )
})

describe('catalog-service', () => {
  it('detects object reasoning format and normalizes levels', () => {
    const parsed = parseCatalog(objectsFixture)
    expect(parsed.shape.reasoningFormat).toBe('objects')
    const levels = normalizeLevels(parsed.catalog.models[0].supported_reasoning_levels)
    expect(levels[0]).toEqual({ effort: 'none', description: 'Off' })
    expect(levels[4].effort).toBe('xhigh')
  })

  it('detects legacy string reasoning format', () => {
    const parsed = parseCatalog(stringsFixture)
    expect(parsed.shape.reasoningFormat).toBe('strings')
    const levels = normalizeLevels(parsed.catalog.models[0].supported_reasoning_levels)
    expect(levels).toEqual([{ effort: 'high', description: 'High' }])
  })

  it('adds a model and keeps the file valid', () => {
    const parsed = parseCatalog(objectsFixture)
    const next = JSON.parse(JSON.stringify(parsed.catalog))
    const result = upsertModel(
      next,
      {
        slug: 'test/new',
        display_name: 'Test New',
        context_window: 128000,
        max_output_tokens: 8192,
        default_reasoning_level: 'medium',
        supported_reasoning_levels: [{ effort: 'medium', description: 'Medium' }],
        priority: 9
      },
      parsed.shape
    )
    expect(result.created).toBe(true)
    expect(next.models.some((model: { slug: string }) => model.slug === 'test/new')).toBe(true)

    const text = serializeCatalog(next, { indent: 2, finalNewline: true })
    const reparsed = parseCatalog(text)
    expect(reparsed.catalog.models).toHaveLength(3)
    expect(reparsed.catalog.models[2].slug).toBe('test/new')
  })

  it('keeps legacy string format when saving', () => {
    const parsed = parseCatalog(stringsFixture)
    const next = JSON.parse(JSON.stringify(parsed.catalog))
    upsertModel(
      next,
      {
        slug: 'legacy/new',
        display_name: 'Legacy New',
        context_window: 128000,
        max_output_tokens: 8192,
        default_reasoning_level: 'high',
        supported_reasoning_levels: [{ effort: 'high', description: 'High' }],
        priority: 2
      },
      parsed.shape
    )
    const model = next.models.find((item: { slug: string }) => item.slug === 'legacy/new')
    expect(model.supported_reasoning_levels).toEqual(['high'])
  })

  it('rejects duplicate slugs and invalid defaults', () => {
    const parsed = parseCatalog(objectsFixture)
    const duplicate = JSON.parse(JSON.stringify(parsed.catalog))
    duplicate.models.push({ ...duplicate.models[0] })
    expect(validateCatalog(duplicate).errors.some((item) => item.includes('重复'))).toBe(true)

    expect(() =>
      parseCatalog(
        JSON.stringify({
          models: [
            {
              slug: 'x',
              display_name: 'X',
              context_window: 1000,
              max_output_tokens: 100,
              default_reasoning_level: 'high',
              supported_reasoning_levels: ['low']
            }
          ]
        })
      )
    ).toThrow()
  })

  it('imports models with metadata and skips duplicates', () => {
    const parsed = parseCatalog(objectsFixture)
    const next = JSON.parse(JSON.stringify(parsed.catalog))
    const result = importModels(
      next,
      {
        items: [
          {
            id: 'openai/gpt-test',
            contextWindow: 400000,
            maxOutputTokens: 32768,
            modalities: ['text', 'image'],
            reasoningEfforts: ['low', 'medium', 'high']
          },
          { id: 'test/flash' }
        ],
        providerName: 'OpenRouter'
      },
      parsed.shape
    )
    expect(result.added).toHaveLength(1)
    expect(result.added[0].context_window).toBe(400000)
    expect(result.added[0].input_modalities).toEqual(['text', 'image'])
    expect(result.skipped).toContain('test/flash')
  })

  it('removes a model', () => {
    const parsed = parseCatalog(objectsFixture)
    const next = JSON.parse(JSON.stringify(parsed.catalog))
    removeModel(next, 'test/pro')
    expect(next.models).toHaveLength(1)
    expect(next.models[0].slug).toBe('test/flash')
  })
})
