/**
 * HTTP API Server
 * Express-based gateway exposing:
 *   POST /v1/chat/completions   — OpenAI-compatible endpoint
 *   GET  /v1/models             — list available models
 *   GET  /v1/quota/:userId      — quota status
 *   POST /v1/referral           — register referral
 */

import express, { type Request, type Response, type NextFunction } from 'express'
import { CompletionGateway } from '../gateway/completion'
import { PICKER_MODELS, ALL_MODELS } from '../models/registry'
import type { AccessTier } from '../quota/session-limits'
import type { QuotaStore, TraceStore } from '../gateway/completion'
import type { ReferralStore } from '../referral/referral-system'
import { registerReferral, computeReferralBonusSessions } from '../referral/referral-system'

// ─── In-memory stores (replace with Redis/Postgres for production) ────────────

export class InMemoryQuotaStore implements QuotaStore {
  private store = new Map<string, import('../quota/session-limits').QuotaState>()

  async get(userId: string) {
    return this.store.get(userId) ?? null
  }

  async set(userId: string, state: import('../quota/session-limits').QuotaState) {
    this.store.set(userId, state)
  }
}

export class InMemoryTraceStore implements TraceStore {
  traces: import('../gateway/completion').CompletionTrace[] = []

  async save(trace: import('../gateway/completion').CompletionTrace) {
    this.traces.push(trace)
    // In production: INSERT INTO chat_completion_traces ...
    console.log(`[TRACE] model=${trace.modelId} user=${trace.userId} tokens=${trace.outputTokens}`)
  }
}

export class InMemoryReferralStore implements ReferralStore {
  private records: import('../referral/referral-system').ReferralRecord[] = []

  async getQualifiedCount(referrerId: string): Promise<number> {
    return this.records.filter((r) => r.referrerId === referrerId && r.qualified).length
  }

  async getTotalAttributed(referrerId: string): Promise<number> {
    return this.records.filter((r) => r.referrerId === referrerId).length
  }

  async save(record: import('../referral/referral-system').ReferralRecord) {
    this.records.push(record)
  }
}

// ─── Server factory ───────────────────────────────────────────────────────────

export function createServer() {
  const app = express()
  app.use(express.json({ limit: '4mb' }))

  const quotaStore = new InMemoryQuotaStore()
  const traceStore = new InMemoryTraceStore()
  const referralStore = new InMemoryReferralStore()
  const gateway = new CompletionGateway(quotaStore, traceStore)

  // ── Auth middleware (replace with real JWT/session validation) ───────────────
  function extractUserId(req: Request): string {
    // Header: x-user-id (replace with JWT decode in production)
    return (req.headers['x-user-id'] as string) ?? 'anonymous'
  }

  function extractAccessTier(req: Request): AccessTier {
    return (req.headers['x-access-tier'] as AccessTier) ?? 'limited'
  }

  // ── GET /v1/models ───────────────────────────────────────────────────────────
  app.get('/v1/models', (_req: Request, res: Response) => {
    res.json({
      object: 'list',
      data: PICKER_MODELS.map((m) => ({
        id: m.id,
        object: 'model',
        display_name: m.displayName,
        tagline: m.tagline,
        premium: m.premium,
        multimodal: m.multimodal,
        availability: m.availability,
        warning: m.warning,
      })),
    })
  })

  // ── POST /v1/chat/completions ─────────────────────────────────────────────────
  app.post('/v1/chat/completions', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = extractUserId(req)
      const accessTier = extractAccessTier(req)
      const { model, messages, stream, max_tokens, temperature } = req.body

      if (!messages || !Array.isArray(messages)) {
        res.status(400).json({ error: 'messages array required' })
        return
      }

      const qualifiedReferrals = await referralStore.getQualifiedCount(userId)

      const result = await gateway.complete({
        modelId: model,
        messages,
        stream: stream ?? false,
        maxTokens: max_tokens,
        temperature,
        userId,
        accessTier,
        qualifiedReferrals,
      })

      // Return OpenAI-compatible response shape
      res.json({
        id: `chatcmpl-${crypto.randomUUID()}`,
        object: 'chat.completion',
        model: result.modelId,
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: result.content },
            finish_reason: 'stop',
          },
        ],
        usage: {
          prompt_tokens: result.inputTokens ?? 0,
          completion_tokens: result.outputTokens ?? 0,
          total_tokens: (result.inputTokens ?? 0) + (result.outputTokens ?? 0),
        },
        _meta: {
          provider: result.provider,
          traced: result.traced,
        },
      })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      if (msg.startsWith('QUOTA_EXCEEDED')) {
        res.status(429).json({ error: { type: 'quota_exceeded', message: msg } })
        return
      }
      next(err)
    }
  })

  // ── GET /v1/quota/:userId ─────────────────────────────────────────────────────
  app.get('/v1/quota/:userId', async (req: Request, res: Response) => {
    const state = await quotaStore.get(req.params.userId)
    const qualifiedReferrals = await referralStore.getQualifiedCount(req.params.userId)
    const bonusSessions = computeReferralBonusSessions(qualifiedReferrals)
    res.json({
      userId: req.params.userId,
      quota: state ?? 'no sessions yet',
      referralBonus: bonusSessions,
      qualifiedReferrals,
    })
  })

  // ── POST /v1/referral ──────────────────────────────────────────────────────────
  app.post('/v1/referral', async (req: Request, res: Response) => {
    const { referrerId, referredUserId, referredGithubCreatedAt } = req.body
    if (!referrerId || !referredUserId || !referredGithubCreatedAt) {
      res.status(400).json({ error: 'referrerId, referredUserId, referredGithubCreatedAt required' })
      return
    }
    const result = await registerReferral(
      {
        referrerId,
        referredUserId,
        referredGithubCreatedAt,
        signupAt: Date.now(),
        qualified: false,
      },
      referralStore,
    )
    res.json(result)
  })

  // ── Error handler ──────────────────────────────────────────────────────────────
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[ERROR]', err)
    res.status(500).json({ error: { type: 'internal_error', message: err.message } })
  })

  return app
}
