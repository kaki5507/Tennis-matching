"use client";

// components/NavProgress.tsx
// 화면을 옮길 때 맨 위에 얇은 진행 막대를 보여줍니다.
// 누르자마자 반응이 보여서 "눌렸나?" 하고 다시 누르는 일이 줄고, 전체 로딩 화면보다 덜 끊겨 보입니다.

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

export default function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [width, setWidth] = useState(0); // 0 = 숨김
  const [fading, setFading] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  // 내부 링크를 누르면 시작
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const href = a.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      if (timer.current) clearInterval(timer.current);
      setFading(false);
      setWidth(12);
      // 끝을 모르니 점점 느려지며 90%까지만 차오름
      timer.current = setInterval(() => setWidth((w) => (w < 90 ? w + (90 - w) * 0.12 : w)), 200);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // 주소가 바뀌면(이동 완료) 끝까지 채우고 사라짐
  useEffect(() => {
    if (timer.current) {
      clearInterval(timer.current);
      timer.current = null;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWidth((w) => (w > 0 ? 100 : 0));
    const t1 = setTimeout(() => setFading(true), 200);
    const t2 = setTimeout(() => { setWidth(0); setFading(false); }, 500);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [pathname, search]);

  if (width === 0) return null;
  return (
    <div aria-hidden className="fixed top-0 left-0 right-0 z-[100] h-[3px] pointer-events-none">
      <div
        className="h-full bg-[var(--clay)] shadow-[0_0_8px_var(--clay)]"
        style={{ width: `${width}%`, opacity: fading ? 0 : 1, transition: "width 200ms ease-out, opacity 300ms ease" }}
      />
    </div>
  );
}
