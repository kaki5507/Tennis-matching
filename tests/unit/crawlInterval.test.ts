import { describe, it, expect, vi } from "vitest"
vi.mock("@/lib/tournamentData", () => ({ prisma: {} }))
vi.mock("@/lib/push", () => ({ sendPushToUsers: vi.fn() }))
import { shouldRunThisSlot, normalizeInterval } from "@/lib/courtCrawl"

describe("shouldRunThisSlot", () => {
  it("30분 간격이면 매 호출 실행", () => {
    expect(shouldRunThisSlot(30, 0)).toBe(true)
    expect(shouldRunThisSlot(30, 31)).toBe(true)
  })
  it("60분 간격이면 정각 쪽 호출만 (몇 분 늦어도)", () => {
    expect(shouldRunThisSlot(60, 0)).toBe(true)
    expect(shouldRunThisSlot(60, 4)).toBe(true)
    expect(shouldRunThisSlot(60, 30)).toBe(false)
    expect(shouldRunThisSlot(60, 34)).toBe(false)
  })
  it("120분 간격이면 9시부터 2시간마다의 정각만", () => {
    expect(shouldRunThisSlot(120, 0, 9)).toBe(true)
    expect(shouldRunThisSlot(120, 3, 11)).toBe(true)
    expect(shouldRunThisSlot(120, 0, 23)).toBe(true)
    expect(shouldRunThisSlot(120, 0, 10)).toBe(false)
    expect(shouldRunThisSlot(120, 30, 9)).toBe(false)
  })
  it("이상한 값은 60분", () => {
    expect(normalizeInterval(120)).toBe(120)
    expect(normalizeInterval(15)).toBe(60)
    expect(normalizeInterval(undefined)).toBe(60)
    expect(normalizeInterval(30)).toBe(30)
  })
})
