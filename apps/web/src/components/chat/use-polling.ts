"use client";

import { useEffect, useEffectEvent } from "react";

/** Repete a consulta enquanto a aba está visível, e na hora em que ela volta a ficar. */
export function usePolling(run: () => Promise<void>, everyMs: number, enabled = true) {
  const tick = useEffectEvent(() => {
    if (!document.hidden) void run();
  });
  useEffect(() => {
    if (!enabled) return;
    tick();
    const timer = setInterval(() => tick(), everyMs);
    const onVisible = () => tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [everyMs, enabled]);
}
