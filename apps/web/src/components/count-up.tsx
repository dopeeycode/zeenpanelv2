"use client";

import { useLayoutEffect, useRef } from "react";
import { formatMoney, formatNumber } from "@/lib/format";

const DURATION_MS = 1100;
const write = (value: number, currency?: string) => (currency ? formatMoney(value, currency) : formatNumber(value));

/** Conta do zero até o valor quando aparece na tela. Com `currency`, o valor é em centavos. Leitores de tela recebem só o valor final. */
export function CountUp({ value, delay = 0, currency }: { value: number; delay?: number; currency?: string }) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches || document.querySelector("[data-light]");
    if (still) return;

    let frame = 0;
    const count = (startedAt: number, now: number) => {
      const progress = Math.min(Math.max((now - startedAt) / DURATION_MS, 0), 1);
      element.textContent = write(Math.round(value * (1 - (1 - progress) ** 3)), currency);
      if (progress < 1) frame = requestAnimationFrame((next) => count(startedAt, next));
    };
    element.textContent = write(0, currency);
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      const startedAt = performance.now() + delay;
      frame = requestAnimationFrame((now) => count(startedAt, now));
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      element.textContent = write(value, currency);
    };
  }, [value, delay, currency]);

  return (
    <>
      <span className="sr-only">{write(value, currency)}</span>
      <span ref={ref} aria-hidden="true" className="tabular-nums">
        {write(value, currency)}
      </span>
    </>
  );
}
