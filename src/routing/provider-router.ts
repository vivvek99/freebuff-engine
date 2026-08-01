/**
 * Provider Router
 * Maps model IDs to the correct upstream provider + applies cost fences.
 * Mirrors Codebuff's applyOpenRouterProviderRouting + applyOpenRouterReasoningDefaults.
 */

import type { ModelOption } from '../models/registry'

// ─── Provider configs ────────────────────────────────────────────────────────

export type ProviderName =
  | 'openrouter'
  | 'deepseek'
  | 'together'
  | 'fireworks'
  | 'groq'

export interface ProviderConfig {
  name: ProviderName
  baseUrl: string
  apiKeyEnv: string
}

export const PROVIDERS: Record<ProviderName, ProviderConfig> = {
  openrouter: {
    name: 'openrouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKeyEnv: 'OPENROUTER_API_KEY',
  },
  deepseek: {
    name: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKeyEnv: 'DEEPSEEK_API_KEY',
  },
  together: {
    name: 'together',
    baseUrl: 'https://api.together.xyz/v1',
    apiKeyEnv: 'TOGETHER_API_KEY',
  },
  fireworks: {
    name: 'fireworks',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    apiKeyEnv: 'FIREWORKS_API_KEY',
  },
  groq: {
    name: 'groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    apiKeyEnv: 'GROQ_API_KEY',
  },
}

// ─── Routing table ───────────────────────────────────────────────────────────

/**
 * Cost fences (USD per million tokens) sent as OpenRouter's provider.max_price.
 * Fails HARD (4xx) rather than silently routing to a 10x more expensive endpoint.
 */
interface CostFence {
  prompt: number
  completion: number
}

interface RouteConfig {
  provider: ProviderName
  /** Model ID as the upstream provider expects it (may differ from our internal ID). */
  upstreamModelId: string
  /** Pin routing to a specific provider when using OpenRouter. */
  pinnedProvider?: string
  costFence?: CostFence
  reasoningEffort?: 'low' | 'medium' | 'high'
  /** True if this is an OpenRouter :free endpoint. */
  isFreeEndpoint?: boolean
}

const ROUTING_TABLE: Record<string, RouteConfig> = {
  'deepseek/deepseek-chat': {
    provider: 'deepseek',
    upstreamModelId: 'deepseek-chat',
  },
  'deepseek/deepseek-r1': {
    provider: 'deepseek',
    upstreamModelId: 'deepseek-reasoner',
    // R1 is cheap enough that high reasoning effort is worth it
    reasoningEffort: 'high',
  },
  'qwen/qwen3-235b-a22b:free': {
    provider: 'openrouter',
    upstreamModelId: 'qwen/qwen3-235b-a22b:free',
    isFreeEndpoint: true,
    // OpenRouter free endpoints may use providers that train on data
    costFence: { prompt: 0.01, completion: 0.01 }, // refuse if somehow charged
  },
  'mistralai/mistral-small-3.2-24b-instruct:free': {
    provider: 'openrouter',
    upstreamModelId: 'mistralai/mistral-small-3.2-24b-instruct:free',
    isFreeEndpoint: true,
    costFence: { prompt: 0.01, completion: 0.01 },
  },
  'google/gemma-3-27b-it:free': {
    provider: 'openrouter',
    upstreamModelId: 'google/gemma-3-27b-it:free',
    isFreeEndpoint: true,
    costFence: { prompt: 0.01, completion: 0.01 },
  },
}

// ─── Resolution ──────────────────────────────────────────────────────────────

export interface ResolvedRoute {
  provider: ProviderConfig
  upstreamModelId: string
  pinnedProvider?: string
  costFence?: CostFence
  reasoningEffort?: string
  isFreeEndpoint: boolean
}

export function resolveRoute(modelId: string): ResolvedRoute {
  const route = ROUTING_TABLE[modelId]
  if (!route) {
    // Unknown model: default to OpenRouter passthrough
    return {
      provider: PROVIDERS.openrouter,
      upstreamModelId: modelId,
      isFreeEndpoint: false,
    }
  }
  return {
    provider: PROVIDERS[route.provider],
    upstreamModelId: route.upstreamModelId,
    pinnedProvider: route.pinnedProvider,
    costFence: route.costFence,
    reasoningEffort: route.reasoningEffort,
    isFreeEndpoint: route.isFreeEndpoint ?? false,
  }
}

/**
 * Build the OpenRouter-compatible request body additions for provider routing.
 * This is what enforces cost fences and provider pinning at request time.
 */
export function buildOpenRouterProviderConfig(
  route: ResolvedRoute,
): Record<string, unknown> | undefined {
  if (route.provider.name !== 'openrouter') return undefined

  const config: Record<string, unknown> = {}

  if (route.pinnedProvider) {
    config.order = [route.pinnedProvider]
    config.allow_fallbacks = false
  }

  if (route.costFence) {
    config.max_price = {
      prompt: String(route.costFence.prompt),
      completion: String(route.costFence.completion),
    }
  }

  // Deny data collection on non-training models
  config.data_collection = 'deny'

  return Object.keys(config).length > 0 ? config : undefined
}
