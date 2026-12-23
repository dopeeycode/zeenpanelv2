import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { PersonDetails, Pricing, Ranking, Recharge, Referrals, SignedUser, User, Wallet } from "@/lib/types";

const API_URL = process.env.API_URL ?? "http://localhost:4000";
const SESSION_COOKIE = "zeen_session";

/** Consulta a API em nome de quem está na página. null quando a resposta é um dos `empty`. */
async function get<T>(path: string, empty: number[]): Promise<T | null> {
  const session = (await cookies()).get(SESSION_COOKIE);
  const response = await fetch(`${API_URL}${path}`, {
    headers: session ? { cookie: `${SESSION_COOKIE}=${session.value}` } : {},
    signal: AbortSignal.timeout(5000),
  });
  if (empty.includes(response.status)) return null;
  if (!response.ok) throw new Error(`A API respondeu ${response.status} em ${path}`);
  return response.json();
}

/** null quando não há sessão. Lança erro quando a API não responde, para não confundir queda com logout. */
export const getUser = cache(async (): Promise<SignedUser | null> => {
  if (!(await cookies()).has(SESSION_COOKIE)) return null;
  const result = await get<{ user: User; demo: boolean }>("/auth/me", [401]);
  return result ? { ...result.user, demo: result.demo } : null;
});

/** Para páginas do painel: sem sessão, volta à entrada. Com a API fora do ar devolve null, e o layout avisa. */
export async function requireUser(): Promise<User | null> {
  const user = await getUser().catch(() => undefined);
  if (user === null) redirect("/");
  return user ?? null;
}

export const getWallet = cache(async () => get<{ wallet: Wallet; recharges: Recharge[]; pricing: Pricing }>("/wallet", [401]).catch(() => null));

export const getReferrals = async () => get<Referrals>("/referrals", [401]).catch(() => null);
export const getRanking = async () => get<Ranking>("/ranking", [401]).catch(() => null);

export async function getPerson(username: string): Promise<PersonDetails | null> {
  return get<PersonDetails>(`/profiles/${encodeURIComponent(username)}`, [401, 404]);
}

export async function checkInvitation(code: string): Promise<"valid" | "invalid" | "unavailable"> {
  try {
    const result = await get<{ valid: boolean }>(`/invitations/${encodeURIComponent(code)}`, []);
    return result?.valid ? "valid" : "invalid";
  } catch {
    return "unavailable";
  }
}
