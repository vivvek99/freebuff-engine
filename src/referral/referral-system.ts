/**
 * Referral System
 * Mirrors Codebuff's referral qualification logic:
 *   - GitHub account age gate (4 months minimum)
 *   - Attribution window (30 days from signup)
 *   - Per-referrer cap (100 attributed signups)
 *   - Bonus: +1 free session per qualified referral per day (capped at 10)
 */

export const MIN_GITHUB_ACCOUNT_AGE_MONTHS = 4
export const REFERRAL_ATTRIBUTION_WINDOW_DAYS = 30
export const REFERRAL_SIGNUP_LIMIT = 100

export interface ReferralRecord {
  referrerId: string
  referredUserId: string
  referredGithubCreatedAt: number // ms since epoch
  signupAt: number                // ms since epoch
  qualified: boolean
  qualifiedAt?: number
}

// ─── Qualification ───────────────────────────────────────────────────────────

export function isGithubAccountOldEnough(
  githubCreatedAtMs: number | null | undefined,
  nowMs: number = Date.now(),
  minMonths: number = MIN_GITHUB_ACCOUNT_AGE_MONTHS,
): boolean {
  if (githubCreatedAtMs == null || !Number.isFinite(githubCreatedAtMs)) {
    return false
  }
  const threshold = new Date(githubCreatedAtMs)
  threshold.setUTCMonth(threshold.getUTCMonth() + minMonths)
  return nowMs >= threshold.getTime()
}

export function isWithinAttributionWindow(
  signupAtMs: number,
  referralClaimedAtMs: number = Date.now(),
): boolean {
  const diffDays =
    (referralClaimedAtMs - signupAtMs) / (1000 * 60 * 60 * 24)
  return diffDays <= REFERRAL_ATTRIBUTION_WINDOW_DAYS
}

export function qualifyReferral(
  record: ReferralRecord,
  nowMs: number = Date.now(),
): { qualified: boolean; reason?: string } {
  if (!isGithubAccountOldEnough(record.referredGithubCreatedAt, nowMs)) {
    return {
      qualified: false,
      reason: `Referred user's GitHub account must be at least ${MIN_GITHUB_ACCOUNT_AGE_MONTHS} months old`,
    }
  }

  if (!isWithinAttributionWindow(record.signupAt, nowMs)) {
    return {
      qualified: false,
      reason: `Referral must be claimed within ${REFERRAL_ATTRIBUTION_WINDOW_DAYS} days of signup`,
    }
  }

  return { qualified: true }
}

// ─── Referral store interface ─────────────────────────────────────────────────
export interface ReferralStore {
  getQualifiedCount(referrerId: string): Promise<number>
  getTotalAttributed(referrerId: string): Promise<number>
  save(record: ReferralRecord): Promise<void>
}

// ─── Entitlement calculation ─────────────────────────────────────────────────

export const REFERRAL_BONUS_CAP = 10

/**
 * Compute the extra daily free sessions a user earns from referrals.
 * Capped at REFERRAL_BONUS_CAP to prevent farming.
 */
export function computeReferralBonusSessions(qualifiedReferrals: number): number {
  return Math.min(qualifiedReferrals, REFERRAL_BONUS_CAP)
}

/**
 * Attempt to register a new referral. Returns qualification result.
 * Enforces REFERRAL_SIGNUP_LIMIT anti-farming ceiling.
 */
export async function registerReferral(
  record: ReferralRecord,
  store: ReferralStore,
): Promise<{ success: boolean; reason?: string }> {
  const total = await store.getTotalAttributed(record.referrerId)
  if (total >= REFERRAL_SIGNUP_LIMIT) {
    return {
      success: false,
      reason: `Referrer has reached the maximum of ${REFERRAL_SIGNUP_LIMIT} attributed signups`,
    }
  }

  const qualification = qualifyReferral(record)
  const finalRecord: ReferralRecord = {
    ...record,
    qualified: qualification.qualified,
    qualifiedAt: qualification.qualified ? Date.now() : undefined,
  }

  await store.save(finalRecord)
  return {
    success: true,
    reason: qualification.qualified ? undefined : qualification.reason,
  }
}
