import { describe, it, expect } from 'vitest'
import { resolveRoute, buildOpenRouterProviderConfig } from '../routing/provider-router'

describe('resolveRoute', () => {
  it('routes deepseek-chat to DeepSeek direct', () => {
    const route = resolveRoute('deepseek/deepseek-chat')
    expect(route.provider.name).toBe('deepseek')
    expect(route.upstreamModelId).toBe('deepseek-chat')
    expect(route.isFreeEndpoint).toBe(false)
  })

  it('routes deepseek-r1 with reasoning effort', () => {
    const route = resolveRoute('deepseek/deepseek-r1')
    expect(route.reasoningEffort).toBe('high')
  })

  it('routes qwen free model with cost fence', () => {
    const route = resolveRoute('qwen/qwen3-235b-a22b:free')
    expect(route.provider.name).toBe('openrouter')
    expect(route.isFreeEndpoint).toBe(true)
    expect(route.costFence).toBeDefined()
    expect(route.costFence!.prompt).toBe(0.01)
  })

  it('falls back to openrouter passthrough for unknown models', () => {
    const route = resolveRoute('unknown/mystery-model')
    expect(route.provider.name).toBe('openrouter')
    expect(route.isFreeEndpoint).toBe(false)
  })

  it('builds cost fence in openrouter provider config', () => {
    const route = resolveRoute('qwen/qwen3-235b-a22b:free')
    const config = buildOpenRouterProviderConfig(route)
    expect(config).toBeDefined()
    expect(config!.max_price).toBeDefined()
    expect(config!.data_collection).toBe('deny')
  })
})
