"use client";

import { createStored } from "@/lib/stored";

export type ToolUsage = Record<string, { count: number; last: number }>;

/** Quantas vezes cada ferramenta foi aberta neste navegador. */
const usage = createStored<ToolUsage>("zeenpanel:ferramentas:v1", {});
export const useToolUsage = usage.use;

export function recordToolUse(slug: string) {
  usage.write({ [slug]: { count: (usage.read()[slug]?.count ?? 0) + 1, last: Date.now() } });
}
