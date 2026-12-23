"use client";

// components/CourtCrawlAdmin.tsx
// 관리자에게만 보이는 빈 코트 수집 제어 패널: 정기 크롤링 ON/OFF 스위치 + "지금 갱신" 버튼.

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { getCrawlAdmin, runCrawlNow, setCrawlEnabled, setCrawlInterval, type CrawlAdminView } from "@/app/actions/adminCourtCrawl";
import { getAccessToken } from "@/lib/authToken";
import { useAuthUser } from "@/lib/useAuthUser";
import { CRAWL_INTERVALS, intervalLabel } from "@/lib/crawlInterval";

export default function CourtCrawlAdmin({ onRefreshed }: { onRefreshed: () => void }) {
  const { userId } = useAuthUser();
  const [view, setView] = useState<CrawlAdminView | null>(null);
  const [busy, setBusy] = useState<"toggle" | "run" | "interval" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await getCrawlAdmin(await getAccessToken());
    if (r.success) setView(r.data);
  }, []);

  useEffect(() => {
    if (!userId) return;
    // 관리자/코트 담당자가 아니면 서버가 거절 → 패널이 안 보임
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [userId, load]);

  if (!userId || !view) return null;

  const toggle = async () => {
    setBusy("toggle");
    setMsg(null);
    const next = !view.enabled;
    const r = await setCrawlEnabled(await getAccessToken(), next);
    if (r.success) setView({ ...view, enabled: next });
    else setMsg(r.error);
    setBusy(null);
  };

  const changeInterval = async (minutes: number) => {
    if (minutes === view.intervalMinutes) return;
    setBusy("interval");
    setMsg(null);
    const r = await setCrawlInterval(await getAccessToken(), minutes);
    if (r.success) setView({ ...view, intervalMinutes: r.intervalMinutes });
    else setMsg(r.error);
    setBusy(null);
  };

  const runNow = async () => {
    setBusy("run");
    setMsg(null);
    const r = await runCrawlNow(await getAccessToken());
    if (r.success) {
      setMsg(`갱신 완료 · 성공 ${r.ok}곳 / 실패 ${r.failed}곳 / 새로 생긴 슬롯 ${r.newSlots}개`);
      await load();
      onRefreshed();
    } else setMsg(r.error);
    setBusy(null);
  };

  return (
    <section className="admin-panel rounded-2xl p-4 mb-4" aria-label="빈 코트 수집 제어">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-extrabold">🛠 빈 코트 수집</p>
          <p className="text-xs text-ink-muted mt-0.5">
            정기 수집({intervalLabel(view.intervalMinutes)}, 오전 9시~밤 11시) {view.enabled ? "켜짐" : "꺼짐"}
          </p>
        </div>
        {/* 좌우로 밀어서 켜고 끄는 스위치 (관리자만) */}
        {view.canToggle && <button
          type="button"
          role="switch"
          aria-checked={view.enabled}
          aria-label="정기 크롤링 켜기/끄기"
          onClick={toggle}
          disabled={busy !== null}
          className={`relative w-14 h-8 rounded-full shrink-0 transition-colors disabled:opacity-60 ${view.enabled ? "bg-ok" : "bg-line"}`}
        >
          <span className={`absolute top-1 left-1 w-6 h-6 rounded-full bg-chalk shadow transition-transform ${view.enabled ? "translate-x-6" : ""}`} />
        </button>}
      </div>

      {view.canToggle && (
        <div className="mt-3">
          <p className="text-xs font-bold mb-1.5">수집 간격</p>
          <div className="flex gap-2" role="radiogroup" aria-label="정기 수집 간격">
            {CRAWL_INTERVALS.map((m) => {
              const on = view.intervalMinutes === m;
              return (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => changeInterval(m)}
                  disabled={busy !== null}
                  className={`flex-1 h-9 rounded-xl text-sm font-bold border disabled:opacity-60 ${on ? "chip-on border-transparent" : "bg-white border-line text-ink"}`}
                >
                  {intervalLabel(m)}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-ink-muted mt-1.5">
            {view.intervalMinutes === 30
              ? "하루 약 30번 수집해요. 부천 사이트에 보내는 요청이 많아져요."
              : view.intervalMinutes === 120
                ? "9·11·13·15·17·19·21·23시 정각, 하루 8번 수집해요."
                : "9시부터 23시까지 매시 정각, 하루 15번 수집해요."}
          </p>
        </div>
      )}

      <button
        type="button"
        onClick={runNow}
        disabled={busy !== null}
        className="btn-outline-court border-2 mt-3 w-full h-10 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
      >
        <RefreshCw className={`w-4 h-4 ${busy === "run" ? "animate-spin" : ""}`} />
        {busy === "run" ? "지금 갱신하는 중... (최대 1분)" : "지금 갱신 (1번 강제 수집)"}
      </button>

      {msg && <p className="text-xs mt-2 font-bold text-court">{msg}</p>}
      {view.lastRunAt && (
        <p className="text-xs text-ink-muted mt-2">
          마지막 실행: {new Date(view.lastRunAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}
          {view.lastRunSummary ? ` · ${view.lastRunSummary}` : ""}
        </p>
      )}
      <p className="text-xs text-ink-muted mt-1">
        마지막 크론 호출:{" "}
        {view.lastCronAt
          ? `${new Date(view.lastCronAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}${view.lastCronNote ? ` · ${view.lastCronNote}` : ""}`
          : "기록 없음"}
      </p>
    </section>
  );
}
