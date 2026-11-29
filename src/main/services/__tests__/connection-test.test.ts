import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { testProvider, testResponseModel } from '../connection-test'

let server: ReturnType<typeof createServer>
let baseUrl = ''

beforeAll(async () => {
  server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }
    const body = Buffer.concat(chunks).toString('utf8')
    if (request.url?.endsWith('/models')) {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(
        JSON.stringify({
          data: [
            { id: 'deepseek/deepseek-v4.1-flash', context_length: 1000000 },
            { id: 'deepseek/deepseek-v4-pro', context_length: 500000 },
            { id: 'claude-fable-5', context_length: 1000000 }
          ]
        })
      )
      return
    }
    if (request.url?.endsWith('/responses')) {
      const parsed = JSON.parse(body || '{}') as { model?: string }
      if (String(parsed.model).includes('deepseek')) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(
          JSON.stringify({
            id: 'resp_mock',
            status: 'completed',
            output: [{ type: 'message', content: [{ type: 'output_text', text: 'OK' }] }]
          })
        )
        return
      }
      response.writeHead(400, { 'content-type': 'application/json' })
      response.end(
        JSON.stringify({
          error: {
            message: 'Model must be called via /messages (Anthropic Messages shape)',
            type: 'invalid_request_error'
          }
        })
      )
      return
    }
    response.writeHead(404)
    response.end('not found')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address() as AddressInfo
  baseUrl = `http://127.0.0.1:${address.port}/v1`
})

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

describe('testProvider', () => {
  it('picks a provider-matching model and marks Responses success', async () => {
    const result = await testProvider({
      baseUrl,
      authMode: 'none',
      providerId: 'deepseek',
      testResponses: true
    })
    expect(result.modelsOk).toBe(true)
    expect(result.models).toHaveLength(3)
    expect(result.responsesOk).toBe(true)
    expect(result.testedModel).toContain('deepseek')
    expect(result.responsesError).toBeUndefined()
  })

  it('marks Responses failure when an explicitly selected model fails', async () => {
    const result = await testProvider({
      baseUrl,
      authMode: 'none',
      providerId: 'deepseek',
      model: 'claude-fable-5',
      testResponses: true
    })
    expect(result.modelsOk).toBe(true)
    expect(result.responsesOk).toBe(false)
    expect(result.testedModel).toBe('claude-fable-5')
    expect(result.responsesError).toContain('400')
    expect(result.responsesError).toContain('claude-fable-5')
  })

  it('does not claim Responses status when the test is skipped', async () => {
    const result = await testProvider({
      baseUrl,
      authMode: 'none',
      providerId: 'deepseek',
      testResponses: false
    })
    expect(result.modelsOk).toBe(true)
    expect(result.responsesOk).toBeUndefined()
    expect(result.testedModel).toBeUndefined()
  })

  it('tests a single model without refetching the model list', async () => {
    const success = await testResponseModel({
      baseUrl,
      authMode: 'none',
      providerId: 'deepseek',
      model: 'deepseek/deepseek-v4.1-flash'
    })
    expect(success.ok).toBe(true)
    expect(success.model).toBe('deepseek/deepseek-v4.1-flash')

    const failure = await testResponseModel({
      baseUrl,
      authMode: 'none',
      providerId: 'deepseek',
      model: 'claude-fable-5'
    })
    expect(failure.ok).toBe(false)
    expect(failure.error).toContain('400')
    expect(failure.model).toBe('claude-fable-5')
  })
})
