// lib/crawlInterval.ts
// 빈 코트 정기 수집 간격 규칙. 순수 함수라 서버(크론)와 관리자 화면이 같이 씁니다. (DB 접근 없음)

export const CRAWL_OPEN_HOUR = 9 // 한국 시간 이 시각부터 수집 (lib/courtCrawl 과 같은 값)

export const CRAWL_INTERVALS = [30, 60, 120] as const // 관리자가 고를 수 있는 정기 수집 간격(분)
export type CrawlInterval = (typeof CRAWL_INTERVALS)[number]
export function normalizeInterval(v: unknown): CrawlInterval {
  return v === 30 ? 30 : v === 120 ? 120 : 60
}

/** 화면 표시용 이름 */
export function intervalLabel(m: number): string {
  return m === 30 ? "30분마다" : m === 120 ? "2시간마다" : "1시간마다"
}

/**
 * 외부 크론은 30분마다(:00, :30) 호출합니다.
 * - 30분: 매 호출 수집
 * - 60분: 정각 쪽 호출(분 < 30)만 수집
 * - 120분: 수집 시작 시각(9시)부터 2시간마다의 정각만 수집 (9, 11, 13 … 23시)
 * 크론 호출이 몇 분 늦게 와도 같은 쪽으로 판단되도록 30분 단위 구간으로 나눕니다.
 */
export function shouldRunThisSlot(intervalMinutes: number, kstMinute: number, kstHour: number = CRAWL_OPEN_HOUR): boolean {
  if (intervalMinutes === 30) return true
  if (kstMinute >= 30) return false
  if (intervalMinutes === 120) return (((kstHour - CRAWL_OPEN_HOUR) % 2) + 2) % 2 === 0
  return true
}

