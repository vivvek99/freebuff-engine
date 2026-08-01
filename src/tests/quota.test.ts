import { describe, it, expect } from 'vitest'
import {
  checkQuota,
  updateStreak,
  getPacificDate,
  type QuotaState,
} from '../quota/session-limits'
import { DEEPSEEK_V3_MODEL, DEEPSEEK_R1_MODEL } from '../models/registry'

function baseState(overrides: Partial<QuotaState> = {}): QuotaState {
  return {
    userId: 'test-user',
    date: getPacificDate(),
    premiumUsed: 0,
    freeUsed: 0,
    referralBonusGranted: 0,
    streakDays: 0,
    lastActiveDate: null,
    ...overrides,
  }
}

describe('checkQuota', () => {
  it('allows free model with no usage', () => {
    const result = checkQuota(baseState(), DEEPSEEK_V3_MODEL.id, 'full')
    expect(result.allowed).toBe(true)
    expect(result.pool).toBe('free')
  })

  it('blocks free model when daily limit exhausted', () => {
    const result = checkQuota(
      baseState({ freeUsed: 20 }),
      DEEPSEEK_V3_MODEL.id,
      'full',
    )
    expect(result.allowed).toBe(false)
    expect(result.remaining).toBe(0)
  })

  it('allows premium model within limit', () => {
    const result = checkQuota(baseState(), DEEPSEEK_R1_MODEL.id, 'full')
    expect(result.allowed).toBe(true)
    expect(result.pool).toBe('premium')
  })

  it('blocks premium model when daily limit exhausted', () => {
    const result = checkQuota(
      baseState({ premiumUsed: 6 }),
      DEEPSEEK_R1_MODEL.id,
      'full',
    )
    expect(result.allowed).toBe(false)
  })

  it('referral bonus extends free limit', () => {
    const result = checkQuota(
      baseState({ freeUsed: 20 }),
      DEEPSEEK_V3_MODEL.id,
      'full',
      5, // 5 qualified referrals = +5 bonus sessions
    )
    expect(result.allowed).toBe(true)
    expect(result.remaining).toBe(5)
  })

  it('streak bonus extends premium limit', () => {
    const result = checkQuota(
      baseState({ premiumUsed: 6, streakDays: 7 }),
      DEEPSEEK_R1_MODEL.id,
      'full',
    )
    expect(result.allowed).toBe(true)
    expect(result.remaining).toBe(1)
  })
})

describe('updateStreak', () => {
  it('starts streak at 1 for new user', () => {
    const updated = updateStreak(baseState())
    expect(updated.streakDays).toBe(1)
  })

  it('increments streak on consecutive day', () => {
    const yesterday = new Date(Date.now() - 86_400_000)
    const lastDate = getPacificDate(yesterday)
    const updated = updateStreak(baseState({ streakDays: 3, lastActiveDate: lastDate }))
    expect(updated.streakDays).toBe(4)
  })

  it('resets streak on gap', () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000)
    const lastDate = getPacificDate(twoDaysAgo)
    const updated = updateStreak(baseState({ streakDays: 5, lastActiveDate: lastDate }))
    expect(updated.streakDays).toBe(1)
  })
})
