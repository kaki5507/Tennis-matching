// lib/courtCrawl.ts
// 부천 테니스장 예약 현황 수집(크롤링). 조회만 하며 예약은 절대 대신 하지 않습니다.
// 정기 실행은 크론 라우트가, 수동 실행은 관리자 "지금 갱신" 버튼이 이 함수를 부릅니다.
// 수집 결과는 DB(court_availability_snapshots)에 저장되고, 사용자의 "빈 코트 찾기"는 그 저장본만 읽습니다.
// 키 형식: "YYYY-MM-DD_09:00~11:00"

import { prisma } from "@/lib/tournamentData"
import { fetchAvailableSlots, type YearMonth } from "@/lib/bucheonScraper"
import { BUCHEON_COURTS } from "@/lib/bucheonCourts"
import { sendPushToUsers } from "@/lib/push"
import { NEXT_MONTH_FROM_DAY } from "@/lib/courtToday"
import { slotMatches, summarizeSlots } from "@/lib/courtAlert"

export const CRAWL_OPEN_HOUR = 9 // 한국 시간 이 시각부터
export const CRAWL_CLOSE_HOUR = 23 // 23시 정각 실행까지 포함
export const CRAWL_INTERVALS = [30, 60] as const // 관리자가 고를 수 있는 정기 수집 간격(분)
export type CrawlInterval = (typeof CRAWL_INTERVALS)[number]
const CONCURRENCY = 4 // 부천 사이트에 한꺼번에 보내는 요청 수 (예의상 소수로)

export async function getCrawlSetting() {
  const row = await prisma.courtCrawlSetting.findUnique({ where: { id: 1 } })
  return {
    enabled: row?.enabled ?? true,
    intervalMinutes: normalizeInterval(row?.intervalMinutes),
    lastRunAt: row?.lastRunAt ?? null,
    lastRunSummary: row?.lastRunSummary ?? null,
    lastCronAt: row?.lastCronAt ?? null,
    lastCronNote: row?.lastCronNote ?? null,
    updatedAt: row?.updatedAt ?? null,
  }
}

export function normalizeInterval(v: unknown): CrawlInterval {
  return v === 30 ? 30 : 60
}

/**
 * 외부 크론은 30분마다(:00, :30) 호출합니다. 간격이 60분이면 정각 쪽 호출(분 < 30)만 실제로 수집합니다.
 * 크론 호출이 몇 분 늦게 와도 같은 쪽으로 판단되도록 30분 단위 구간으로 나눕니다.
 */
export function shouldRunThisSlot(intervalMinutes: number, kstMinute: number): boolean {
  if (intervalMinutes === 30) return true
  return kstMinute < 30
}

export interface CrawlOutcome {
  skipped?: string
  ok: number
  failed: number
  newSlots: number
  results: Record<string, number>
}

export async function runCourtCrawl(opts: { trigger: "cron" | "admin"; respectSwitch: boolean; respectHours: boolean }): Promise<CrawlOutcome> {
  const empty = (skipped: string): CrawlOutcome => ({ skipped, ok: 0, failed: 0, newSlots: 0, results: {} })

  const kst = new Date(Date.now() + 9 * 3600_000)
  const hour = kst.getUTCHours()
  if (opts.respectHours && (hour < CRAWL_OPEN_HOUR || hour > CRAWL_CLOSE_HOUR)) return empty("수집 시간대(09~23시) 밖")
  if (opts.respectSwitch) {
    const setting = await getCrawlSetting()
    if (!setting.enabled) return empty("관리자가 크롤링을 꺼 둔 상태")
    if (!shouldRunThisSlot(setting.intervalMinutes, kst.getUTCMinutes())) return empty("수집 간격 60분: 이번 호출은 건너뜀")
  }

  const pad2 = (n: number) => String(n).padStart(2, "0")
  const monthPrefix = `${kst.getUTCFullYear()}-${pad2(kst.getUTCMonth() + 1)}`
  // 25일부터는 다음 달도 수집 (12월이면 다음 해 1월)
  const withNext = kst.getUTCDate() >= NEXT_MONTH_FROM_DAY
  const next: YearMonth = kst.getUTCMonth() === 11 ? { year: kst.getUTCFullYear() + 1, month: 1 } : { year: kst.getUTCFullYear(), month: kst.getUTCMonth() + 2 }
  const nextPrefix = `${next.year}-${pad2(next.month)}`
  const results: Record<string, number> = {}
  let ok = 0
  let failed = 0
  let newSlots = 0

  const one = async (court: (typeof BUCHEON_COURTS)[number]) => {
    try {
      const slots = await fetchAvailableSlots(court.facilityId)
      const keys = [...new Set(slots.map((s) => `${monthPrefix}-${s.date}_${s.time}`))]

      const snapshot = await prisma.courtAvailabilitySnapshot.findUnique({ where: { facilityId: court.facilityId } })

      // 다음 달 (25일 이후). 이번 달 수집은 이미 성공했으므로, 다음 달이 실패해도 전체를 실패로 보지 않고
      // 직전에 저장해 둔 다음 달 정보를 그대로 유지합니다 (그래야 "새로 생긴 자리" 알림이 잘못 나가지 않아요).
      if (withNext) {
        try {
          const nextSlots = await fetchAvailableSlots(court.facilityId, next)
          for (const k of new Set(nextSlots.map((s) => `${nextPrefix}-${s.date}_${s.time}`))) keys.push(k)
        } catch (e) {
          console.error(`[${court.name}] 다음 달 확인 실패 (직전 저장본 유지):`, e)
          for (const k of snapshot?.availableKeys ?? []) if (k.startsWith(`${nextPrefix}-`)) keys.push(k)
        }
      }
      // 예전 형식("DD_시간")으로 저장된 키도 같은 슬롯으로 취급 (가짜 알림 방지)
      const previousKeys = new Set((snapshot?.availableKeys ?? []).map((k) => (/^\d{2}_/.test(k) ? `${monthPrefix}-${k}` : k)))
      const newlyAvailable = keys.filter((k) => !previousKeys.has(k))

      // 성공했을 때만 저장 (실패하면 직전 저장본을 그대로 둠)
      await prisma.courtAvailabilitySnapshot.upsert({
        where: { facilityId: court.facilityId },
        update: { availableKeys: keys, checkedAt: new Date() },
        create: { facilityId: court.facilityId, availableKeys: keys },
      })
      ok++
      results[court.facilityId] = newlyAvailable.length
      newSlots += newlyAvailable.length
      if (newlyAvailable.length === 0) return

      const watchers = await prisma.courtWatch.findMany({ where: { facilityId: court.facilityId }, select: { userId: true } })
      if (watchers.length === 0) return
      // 사람마다 고른 시간대(퇴근 후/저녁/쉬는 날)에 맞는 자리만 알림. 아무것도 안 골랐으면 전부.
      const prefs = await prisma.user.findMany({
        where: { id: { in: watchers.map((w) => w.userId) } },
        select: { id: true, courtAlertTimes: true },
      })
      const url = "https://reserv.bucheon.go.kr/site/main/lending/lendingDetail?lending_info_seq=" + court.facilityId
      // 같은 설정을 가진 사람끼리 묶어서 한 번에 발송
      const groups = new Map<string, { times: string[]; userIds: string[] }>()
      for (const u of prefs) {
        const times = [...u.courtAlertTimes].sort()
        const g: { times: string[]; userIds: string[] } = groups.get(times.join(",")) ?? { times, userIds: [] }
        g.userIds.push(u.id)
        groups.set(times.join(","), g)
      }
      for (const g of groups.values()) {
        const matched = newlyAvailable.filter((k) => slotMatches(k, g.times))
        if (matched.length === 0) continue
        await sendPushToUsers(g.userIds, {
          title: `🎾 ${court.name} 예약 가능!`,
          body: `${summarizeSlots(matched)} 자리가 새로 났어요. 서둘러 확인해보세요.`,
          url,
        })
      }
    } catch (error) {
      console.error(`[${court.name}] 확인 실패:`, error)
      failed++
      results[court.facilityId] = -1
    }
  }

  for (let i = 0; i < BUCHEON_COURTS.length; i += CONCURRENCY) {
    await Promise.all(BUCHEON_COURTS.slice(i, i + CONCURRENCY).map(one))
  }

  const summary = `성공 ${ok} / 실패 ${failed} · 새 슬롯 ${newSlots} (${opts.trigger === "cron" ? "정기" : "수동"})`
  await prisma.courtCrawlSetting.upsert({
    where: { id: 1 },
    create: { id: 1, lastRunAt: new Date(), lastRunSummary: summary },
    update: { lastRunAt: new Date(), lastRunSummary: summary },
  })
  return { ok, failed, newSlots, results }
}

/** 외부 크론 호출 기록. 건너뛴 호출도 남겨서 "크론이 아예 안 왔는지 / 와서 건너뛰었는지"를 관리자가 구분할 수 있게 합니다. */
export async function recordCronCall(note: string) {
  const now = new Date()
  await prisma.courtCrawlSetting.upsert({
    where: { id: 1 },
    create: { id: 1, lastCronAt: now, lastCronNote: note },
    update: { lastCronAt: now, lastCronNote: note },
  })
}
