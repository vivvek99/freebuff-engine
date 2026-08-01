/**
 * Chat Completion Gateway
 * Wraps upstream providers with:
 *   - Quota enforcement (pre-request)
 *   - Provider routing
 *   - Cost fence application
 *   - Trace logging for training-labeled models
 *   - Streaming passthrough
 */

import OpenAI from 'openai'
import type { QuotaState, AccessTier } from '../quota/session-limits'
import { checkQuota, updateStreak, getPacificDate } from '../quota/session-limits'
import { resolveRoute, buildOpenRouterProviderConfig, PROVIDERS } from '../routing/provider-router'
import { resolveModel, isTracedModel, getModel } from '../models/registry'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string | Array<{ type: string; text?: string; image_url?: { url: string } }>
}

export interface CompletionRequest {
  modelId: string
  messages: ChatMessage[]
  stream?: boolean
  maxTokens?: number
  temperature?: number
  userId: string
  accessTier: AccessTier
  qualifiedReferrals?: number
}

export interface CompletionResult {
  content: string
  modelId: string
  provider: string
  inputTokens?: number
  outputTokens?: number
  traced: boolean
}

// ─── Trace store interface ────────────────────────────────────────────────────
// Implement this with your DB layer (Postgres, Mongo, etc.)
export interface TraceStore {
  save(trace: CompletionTrace): Promise<void>
}

export interface CompletionTrace {
  id: string
  userId: string
  modelId: string
  messages: ChatMessage[]
  response: string
  inputTokens?: number
  outputTokens?: number
  timestamp: string
}

// ─── Quota store interface ────────────────────────────────────────────────────
// Implement with Redis or Postgres
export interface QuotaStore {
  get(userId: string): Promise<QuotaState | null>
  set(userId: string, state: QuotaState): Promise<void>
}

// ─── Gateway ─────────────────────────────────────────────────────────────────

export class CompletionGateway {
  constructor(
    private quotaStore: QuotaStore,
    private traceStore?: TraceStore,
  ) {}

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const modelId = resolveModel(req.modelId)
    const today = getPacificDate()

    // 1. Load or init quota state
    let quotaState = await this.quotaStore.get(req.userId) ?? {
      userId: req.userId,
      date: today,
      premiumUsed: 0,
      freeUsed: 0,
      referralBonusGranted: 0,
      streakDays: 0,
      lastActiveDate: null,
    }

    // 2. Quota check — BEFORE hitting the upstream API
    const quota = checkQuota(
      quotaState,
      modelId,
      req.accessTier,
      req.qualifiedReferrals ?? 0,
    )
    if (!quota.allowed) {
      throw new Error(`QUOTA_EXCEEDED: ${quota.reason}`)
    }

    // 3. Resolve provider route
    const route = resolveRoute(modelId)
    const apiKey = process.env[route.provider.apiKeyEnv]
    if (!apiKey) {
      throw new Error(`Missing API key for provider: ${route.provider.name} (env: ${route.provider.apiKeyEnv})`)
    }

    // 4. Build OpenAI-compatible client pointed at provider
    const client = new OpenAI({
      apiKey,
      baseURL: route.provider.baseUrl,
    })

    // 5. Build extra body params (OpenRouter cost fence + provider pinning)
    const providerConfig = buildOpenRouterProviderConfig(route)
    const extraBody: Record<string, unknown> = {}
    if (providerConfig) extraBody.provider = providerConfig
    if (route.reasoningEffort) extraBody.reasoning_effort = route.reasoningEffort

    // 6. Call upstream
    const response = await client.chat.completions.create({
      model: route.upstreamModelId,
      messages: req.messages as OpenAI.ChatCompletionMessageParam[],
      max_tokens: req.maxTokens ?? 4096,
      temperature: req.temperature ?? 0.7,
      stream: false,
      ...extraBody,
    } as OpenAI.ChatCompletionCreateParamsNonStreaming)

    const content = response.choices[0]?.message?.content ?? ''
    const inputTokens = response.usage?.prompt_tokens
    const outputTokens = response.usage?.completion_tokens

    // 7. Deduct quota
    const model = getModel(modelId)
    if (model?.premium) {
      quotaState = { ...quotaState, premiumUsed: quotaState.premiumUsed + 1 }
    } else {
      quotaState = { ...quotaState, freeUsed: quotaState.freeUsed + 1 }
    }

    // 8. Update streak
    quotaState = updateStreak(quotaState)

    // 9. Persist quota state
    await this.quotaStore.set(req.userId, quotaState)

    // 10. Trace if model is training-labeled
    const traced = isTracedModel(modelId)
    if (traced && this.traceStore) {
      await this.traceStore.save({
        id: crypto.randomUUID(),
        userId: req.userId,
        modelId,
        messages: req.messages,
        response: content,
        inputTokens,
        outputTokens,
        timestamp: new Date().toISOString(),
      })
    }

    return {
      content,
      modelId,
      provider: route.provider.name,
      inputTokens,
      outputTokens,
      traced,
    }
  }
}
