import type { Pricing } from "@/lib/types";

/** Simulação para a tela. O valor cobrado será sempre calculado na API. */
export function quote(tokens: number, { tiers, centsPerToken }: Pricing) {
  const index = tiers.findLastIndex((tier) => tokens >= tier.from);
  const tier = tiers[index];
  const next = tiers[index + 1];
  const percent = tier?.bonus ?? 0;
  const bonus = Math.floor((tokens * percent) / 100);
  const start = tier?.from ?? 0;
  return {
    tierIndex: index,
    percent,
    bonus,
    total: tokens + bonus,
    cents: tokens * centsPerToken,
    next: next
      ? { bonus: next.bonus, missing: next.from - tokens, progress: ((tokens - start) / (next.from - start)) * 100 }
      : null,
  };
}
