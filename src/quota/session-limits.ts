/**
 * Session Quota System
 * Mirrors Codebuff's per-pool daily quota logic:
 *   - Free pool: unlimited sessions (budget by rate, not count)
 *   - Premium pool: N sessions/day, resets midnight Pacific
 *   - Referral pool: +1 session/referral/day (separate from premium)
 */

import { isPremiumModel } from '../models/registry'

// ─── Constants ───────────────────────────────────────────────────────────────

export const PREMIUM_DAILY_LIMIT = 6
export const FREE_DAILY_LIMIT = 20          // soft rate limit, not hard cap
export const REFERRAL_BONUS_PER_REFERRAL = 1 // extra session per qualified referral
export const REFERRAL_BONUS_CAP = 10        // max bonus sessions from referrals
export const SESSION_RESET_TIMEZONE = 'America/Los_Angeles'

/** Streak reward: 7-day streak → +1 session to primary pool, every day at 7+. */
export const STREAK_REWARD_INTERVAL_DAYS = 7
export const STREAK_BONUS_SESSION = 1

// ─── Types ───────────────────────────────────────────────────────────────────

export type AccessTier = 'full' | 'limited'

export interface QuotaState {
  userId: string
  date: string                 // YYYY-MM-DD in Pacific time
  premiumUsed: number
  freeUsed: number
  referralBonusGranted: number // already-awarded referral bonus sessions
  streakDays: number
  lastActiveDate: string | null
}

export interface QuotaCheckResult {
  allowed: boolean
  pool: 'free' | 'premium' | 'referral'
  remaining: number
  reason?: string
}

// ─── Pacific date helper ─────────────────────────────────────────────────────

export function getPacificDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: SESSION_RESET_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

// ─── Streak ──────────────────────────────────────────────────────────────────

export function computeStreakBonus(streakDays: number): number {
  if (streakDays < STREAK_REWARD_INTERVAL_DAYS) return 0
  return STREAK_BONUS_SESSION
}

// ─── Core quota check ────────────────────────────────────────────────────────

export function checkQuota(
  state: QuotaState,
  modelId: string,
  accessTier: AccessTier,
  qualifiedReferrals: number = 0,
): QuotaCheckResult {
  const today = getPacificDate()

  // Reset if it's a new day
  if (state.date !== today) {
    state = { ...state, date: today, premiumUsed: 0, freeUsed: 0 }
  }

  const streakBonus = computeStreakBonus(state.streakDays)
  const referralBonus = Math.min(qualifiedReferrals, REFERRAL_BONUS_CAP)

  if (isPremiumModel(modelId)) {
    const totalPremiumLimit = PREMIUM_DAILY_LIMIT + streakBonus
    const remaining = totalPremiumLimit - state.premiumUsed
    if (remaining <= 0) {
      return {
        allowed: false,
        pool: 'premium',
        remaining: 0,
        reason: `Daily premium limit reached (${totalPremiumLimit}/day). Resets at midnight Pacific.`,
      }
    }
    return { allowed: true, pool: 'premium', remaining }
  }

  // Free pool
  const totalFreeLimit = FREE_DAILY_LIMIT + streakBonus + referralBonus
  const remaining = totalFreeLimit - state.freeUsed
  if (remaining <= 0) {
    return {
      allowed: false,
      pool: 'free',
      remaining: 0,
      reason: `Daily free limit reached (${totalFreeLimit}/day). Resets at midnight Pacific.`,
    }
  }
  return { allowed: true, pool: 'free', remaining }
}

// ─── Streak update ───────────────────────────────────────────────────────────

export function updateStreak(state: QuotaState, now: Date = new Date()): QuotaState {
  const today = getPacificDate(now)
  if (!state.lastActiveDate) {
    return { ...state, streakDays: 1, lastActiveDate: today }
  }
  if (state.lastActiveDate === today) return state // already active today

  const last = new Date(state.lastActiveDate + 'T12:00:00-08:00')
  const todayD = new Date(today + 'T12:00:00-08:00')
  const diffDays = Math.round((todayD.getTime() - last.getTime()) / 86_400_000)

  if (diffDays === 1) {
    return { ...state, streakDays: state.streakDays + 1, lastActiveDate: today }
  }
  // Streak broken
  return { ...state, streakDays: 1, lastActiveDate: today }
}
