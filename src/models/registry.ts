/**
 * Model Registry — single source of truth for all free-tier model definitions.
 * Mirrors Codebuff's FreebuffModelOption interface + SUPPORTED_FREEBUFF_MODELS.
 */

export type DataUsePolicy = 'service' | 'training'
export type Availability = 'always' | 'deployment_hours'

export interface ModelOption {
  id: string
  displayName: string
  tagline: string
  availability: Availability
  dataUse: DataUsePolicy
  premium: boolean
  multimodal: boolean
  warning?: string
  experimental?: boolean
  isNew?: boolean
  supersededBy?: {
    modelId: string
    notice: string
    actionLabel: string
  }
}

export const AI_TRAINING_NOTICE = 'May use data for AI training'

// ─── Model Definitions ───────────────────────────────────────────────────────

export const DEEPSEEK_V3_MODEL: ModelOption = {
  id: 'deepseek/deepseek-chat',
  displayName: 'DeepSeek V3',
  tagline: 'Smartest & Fastest (Free)',
  availability: 'always',
  warning: AI_TRAINING_NOTICE,
  dataUse: 'training',
  premium: false,
  multimodal: false,
  isNew: false,
}

export const DEEPSEEK_R1_MODEL: ModelOption = {
  id: 'deepseek/deepseek-r1',
  displayName: 'DeepSeek R1',
  tagline: 'Deep reasoning',
  availability: 'always',
  warning: AI_TRAINING_NOTICE,
  dataUse: 'training',
  premium: true,
  multimodal: false,
}

export const QWEN3_235B_MODEL: ModelOption = {
  id: 'qwen/qwen3-235b-a22b:free',
  displayName: 'Qwen3 235B',
  tagline: 'Massive MoE, Free via OpenRouter',
  availability: 'always',
  warning: AI_TRAINING_NOTICE,
  dataUse: 'training',
  premium: false,
  multimodal: false,
  experimental: true,
}

export const MISTRAL_SMALL_MODEL: ModelOption = {
  id: 'mistralai/mistral-small-3.2-24b-instruct:free',
  displayName: 'Mistral Small 3.2',
  tagline: 'Lightweight & Fast (Free)',
  availability: 'always',
  dataUse: 'service',
  premium: false,
  multimodal: true,
  experimental: false,
}

export const GEMMA3_27B_MODEL: ModelOption = {
  id: 'google/gemma-3-27b-it:free',
  displayName: 'Gemma 3 27B',
  tagline: 'Google open model (Free)',
  availability: 'always',
  dataUse: 'service',
  premium: false,
  multimodal: true,
}

// ─── Collections ─────────────────────────────────────────────────────────────

/** All models the engine knows about. Kept vs SUPPORTED list for session admission. */
export const ALL_MODELS: readonly ModelOption[] = [
  DEEPSEEK_V3_MODEL,
  DEEPSEEK_R1_MODEL,
  QWEN3_235B_MODEL,
  MISTRAL_SMALL_MODEL,
  GEMMA3_27B_MODEL,
]

/** UI-visible picker models (non-experimental by default). */
export const PICKER_MODELS: readonly ModelOption[] = ALL_MODELS.filter(
  (m) => !m.experimental,
)

export const PREMIUM_MODEL_IDS: readonly string[] = ALL_MODELS.filter(
  (m) => m.premium,
).map((m) => m.id)

export const FREE_MODEL_IDS: readonly string[] = ALL_MODELS.filter(
  (m) => !m.premium,
).map((m) => m.id)

export const TRACED_MODEL_IDS: readonly string[] = ALL_MODELS.filter(
  (m) => m.dataUse === 'training',
).map((m) => m.id)

export const MULTIMODAL_MODEL_IDS: readonly string[] = ALL_MODELS.filter(
  (m) => m.multimodal,
).map((m) => m.id)

/** Default & fallback model (cheapest, always-available free model). */
export const DEFAULT_MODEL_ID = DEEPSEEK_V3_MODEL.id
export const FALLBACK_MODEL_ID = DEEPSEEK_V3_MODEL.id

// ─── Helpers ─────────────────────────────────────────────────────────────────

export function getModel(id: string): ModelOption | undefined {
  return ALL_MODELS.find((m) => m.id === id)
}

export function isValidModelId(id: string | null | undefined): boolean {
  if (!id) return false
  return ALL_MODELS.some((m) => m.id === id)
}

export function isPremiumModel(id: string | null | undefined): boolean {
  if (!id) return false
  return PREMIUM_MODEL_IDS.includes(id)
}

export function isTracedModel(id: string | null | undefined): boolean {
  if (!id) return false
  return TRACED_MODEL_IDS.includes(id)
}

export function isMultimodalModel(id: string | null | undefined): boolean {
  if (!id) return false
  return MULTIMODAL_MODEL_IDS.includes(id)
}

export function resolveModel(id: string | null | undefined): string {
  return isValidModelId(id) ? (id as string) : FALLBACK_MODEL_ID
}
