# freebuff-engine

Production-ready free AI model gateway — modeled on Codebuff's Freebuff architecture.

## What This Is

A self-hostable HTTP server that lets you offer **free AI model access** to users by:

1. **Routing to cheap/free providers** (DeepSeek direct, OpenRouter `:free` endpoints)
2. **Enforcing daily session quotas** (premium pool vs free pool, Pacific-time reset)
3. **Trading data for compute** — training-labeled models log traces for fine-tuning
4. **Referral-driven session bonuses** — qualified referrals earn extra sessions
5. **Streak rewards** — daily engagement → +1 session bonus
6. **Cost fences** — `provider.max_price` on OpenRouter prevents silent 10x billing

## Architecture

```
src/
├── models/
│   └── registry.ts          # All model definitions + helpers
├── quota/
│   └── session-limits.ts    # Daily quota logic, streak rewards
├── routing/
│   └── provider-router.ts   # Model → provider mapping + cost fences
├── gateway/
│   └── completion.ts        # Core completion pipeline (quota → route → call → trace)
├── referral/
│   └── referral-system.ts   # GitHub account age gate, attribution, bonus calc
├── api/
│   └── server.ts            # Express HTTP API (OpenAI-compatible)
└── tests/
    ├── quota.test.ts
    ├── routing.test.ts
    └── referral.test.ts
```

## Quick Start

```bash
cp .env.example .env
# Fill in at least OPENROUTER_API_KEY or DEEPSEEK_API_KEY
npm install
npm run dev
```

## API

### List models
```
GET /v1/models
```

### Chat completion (OpenAI-compatible)
```
POST /v1/chat/completions
Headers:
  x-user-id: <userId>
  x-access-tier: full | limited
Body: { model, messages, stream?, max_tokens?, temperature? }
```

Returns `429 QUOTA_EXCEEDED` when daily limit is hit.

### Quota status
```
GET /v1/quota/:userId
```

### Register referral
```
POST /v1/referral
Body: { referrerId, referredUserId, referredGithubCreatedAt (ms) }
```

## Production Swap-Outs

| Component | Current | Production swap |
|---|---|---|
| `QuotaStore` | In-memory Map | Redis with daily TTL |
| `TraceStore` | console.log | Postgres `INSERT INTO chat_completion_traces` |
| `ReferralStore` | In-memory array | Postgres `referral_v2` table |
| Auth | `x-user-id` header | JWT decode middleware |

## Model Economics

| Model | Provider | Cost | Data Use |
|---|---|---|---|
| DeepSeek V3 | DeepSeek direct | ~$0.07/M tokens | Training (traced) |
| DeepSeek R1 | DeepSeek direct | ~$0.55/M tokens | Training (traced) |
| Qwen3 235B | OpenRouter :free | $0 | Training |
| Mistral Small 3.2 | OpenRouter :free | $0 | Service |
| Gemma 3 27B | OpenRouter :free | $0 | Service |

## License

MIT
