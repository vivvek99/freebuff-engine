import { describe, it, expect } from 'vitest'
import {
  isGithubAccountOldEnough,
  isWithinAttributionWindow,
  qualifyReferral,
  computeReferralBonusSessions,
  REFERRAL_BONUS_CAP,
  type ReferralRecord,
} from '../referral/referral-system'

const MS_PER_MONTH = 30 * 24 * 60 * 60 * 1000

function makeRecord(overrides: Partial<ReferralRecord> = {}): ReferralRecord {
  return {
    referrerId: 'referrer-1',
    referredUserId: 'referred-1',
    referredGithubCreatedAt: Date.now() - 5 * MS_PER_MONTH, // 5 months old account
    signupAt: Date.now(),
    qualified: false,
    ...overrides,
  }
}

describe('isGithubAccountOldEnough', () => {
  it('returns true for 5-month-old account with 4-month requirement', () => {
    expect(
      isGithubAccountOldEnough(Date.now() - 5 * MS_PER_MONTH),
    ).toBe(true)
  })

  it('returns false for 2-month-old account', () => {
    expect(
      isGithubAccountOldEnough(Date.now() - 2 * MS_PER_MONTH),
    ).toBe(false)
  })

  it('returns false for null input', () => {
    expect(isGithubAccountOldEnough(null)).toBe(false)
  })
})

describe('isWithinAttributionWindow', () => {
  it('returns true for signup today', () => {
    expect(isWithinAttributionWindow(Date.now())).toBe(true)
  })

  it('returns false for signup 31 days ago', () => {
    const thirtyOneDaysAgo = Date.now() - 31 * 24 * 60 * 60 * 1000
    expect(isWithinAttributionWindow(thirtyOneDaysAgo)).toBe(false)
  })
})

describe('qualifyReferral', () => {
  it('qualifies a valid referral', () => {
    const result = qualifyReferral(makeRecord())
    expect(result.qualified).toBe(true)
  })

  it('rejects new GitHub account', () => {
    const result = qualifyReferral(
      makeRecord({ referredGithubCreatedAt: Date.now() - MS_PER_MONTH }),
    )
    expect(result.qualified).toBe(false)
    expect(result.reason).toMatch(/months old/)
  })
})

describe('computeReferralBonusSessions', () => {
  it('returns qualified count up to cap', () => {
    expect(computeReferralBonusSessions(5)).toBe(5)
    expect(computeReferralBonusSessions(REFERRAL_BONUS_CAP + 50)).toBe(REFERRAL_BONUS_CAP)
  })
})
