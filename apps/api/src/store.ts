import { createHash, randomBytes, randomUUID } from "node:crypto";
import { emptyProfile, type Profile, type Social } from "./profile.js";
import { createMemorySocialStore, type SocialStore } from "./social-store.js";

export type Avatar = { bytes: Uint8Array<ArrayBuffer>; type: string; version: string };
export type Wallet = { balance: number; recharged: number; spent: number; bonus: number };
/** Do mais novo ao mais antigo. `tokens` não inclui o bônus. */
export type Recharge = { createdAt: string; tokens: number; bonus: number; cents: number; method: "pix" | "crypto" };
export type User = Profile & {
  id: string;
  username: string;
  role: "admin" | "member";
  passwordHash: string;
  createdAt: string;
  social: Social;
  avatar: Avatar | null;
  wallet: Wallet;
  recharges: Recharge[];
  /** Quem criou o convite usado no cadastro. null para admins e convites do .env. */
  invitedBy: string | null;
};
export type Invite = { code: string; createdAt: string };
export type NewUser = Pick<User, "name" | "username" | "passwordHash">;
export type UserChanges = Partial<Omit<User, "id" | "username" | "role" | "createdAt" | "wallet" | "recharges" | "invitedBy">>;
/** Preenche a memória ao iniciar, antes de qualquer pedido. */
export type Seed = (tools: {
  users: () => User[];
  add: (user: NewUser, role: User["role"], invitedBy: string | null) => User;
  invite: (ownerId: string) => Invite;
  social: SocialStore;
}) => void;
export const rankingCategories = ["referrals", "recharged", "spent", "recharges", "biggest", "days"] as const;
export type RankingCategory = (typeof rankingCategories)[number];
export type Ranked = { user: User; value: number };
export type RegisterResult = { ok: true; user: User } | { ok: false; reason: "invite" | "username" };

/** Tudo que a API guarda passa por aqui. Quando houver banco, só esta interface muda de implementação. */
export interface Store {
  /** Amizades, avaliações, bloqueios e mensagens. */
  social: SocialStore;
  findUserById(id: string): Promise<User | undefined>;
  findUserByUsername(username: string): Promise<User | undefined>;
  updateUser(id: string, changes: UserChanges): Promise<User>;
  isInviteOpen(code: string): Promise<boolean>;
  /** Convites de uma pessoa que ainda não foram usados, do mais novo ao mais antigo. */
  listOpenInvites(ownerId: string): Promise<Invite[]>;
  /** null quando a pessoa já tem `maxOpen` convites sem uso. */
  createInvite(ownerId: string, maxOpen: number): Promise<Invite | null>;
  cancelInvite(ownerId: string, code: string): Promise<boolean>;
  /** Contas criadas com convites da pessoa, da mais nova à mais antiga. */
  listReferred(ownerId: string): Promise<User[]>;
  /** Quem tem algum valor na categoria, do maior ao menor. Em indicações, o empate vai para quem chegou antes ao número. */
  rank(category: RankingCategory): Promise<Ranked[]>;
  /** Cria a conta e gasta o convite numa operação só. */
  register(code: string, user: NewUser): Promise<RegisterResult>;
  createSession(userId: string, ttlMs: number): Promise<string>;
  findUserBySession(token: string): Promise<User | undefined>;
  deleteSession(token: string): Promise<void>;
  /** Encerra as sessões da pessoa, menos a informada. Devolve quantas foram encerradas. */
  deleteOtherSessions(userId: string, keepToken: string): Promise<number>;
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

const DAY_MS = 24 * 60 * 60 * 1000;
const metrics: Record<Exclude<RankingCategory, "referrals">, (user: User) => number> = {
  recharged: (user) => user.wallet.recharged,
  spent: (user) => user.wallet.spent,
  recharges: (user) => user.recharges.length,
  biggest: (user) => user.recharges.reduce((most, { tokens }) => Math.max(most, tokens), 0),
  days: (user) => Math.floor((Date.now() - Date.parse(user.createdAt)) / DAY_MS),
};
const byValue = (list: Ranked[]) => list.filter(({ value }) => value > 0).sort((a, b) => b.value - a.value);

/** Provisório: contas, perfis, convites usados e sessões se perdem quando a API reinicia. */
export function createMemoryStore(admins: NewUser[], invitationCodes: string[], seed?: Seed): Store {
  const users = new Map<string, User>();
  const startedAt = new Date().toISOString();
  const openInvites = new Map<string, Invite & { ownerId: string | null }>(
    invitationCodes.map((code) => [code, { code, createdAt: startedAt, ownerId: null }]),
  );
  const sessions = new Map<string, { userId: string; expiresAt: number }>();

  const findByUsername = (username: string) => [...users.values()].find((user) => user.username === username);
  const add = (user: NewUser, role: User["role"], invitedBy: string | null) => {
    const created: User = {
      ...emptyProfile(),
      ...user,
      role,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      avatar: null,
      wallet: { balance: 0, recharged: 0, spent: 0, bonus: 0 },
      recharges: [],
      invitedBy,
    };
    users.set(created.id, created);
    return created;
  };
  for (const admin of admins) add(admin, "admin", null);
  const ownInvites = (ownerId: string) => [...openInvites.values()].filter((invite) => invite.ownerId === ownerId);

  const addInvite = (ownerId: string) => {
    const invite = { code: randomBytes(12).toString("base64url"), createdAt: new Date().toISOString() };
    openInvites.set(invite.code, { ...invite, ownerId });
    return invite;
  };
  const social = createMemorySocialStore();
  seed?.({ users: () => [...users.values()], add, invite: addInvite, social });

  return {
    social,
    findUserById: async (id) => users.get(id),
    findUserByUsername: async (username) => findByUsername(username),
    async updateUser(id, changes) {
      const user = users.get(id);
      if (!user) throw new Error("Usuário não encontrado");
      const updated = { ...user, ...changes };
      users.set(id, updated);
      return updated;
    },
    isInviteOpen: async (code) => openInvites.has(code),
    listOpenInvites: async (ownerId) =>
      ownInvites(ownerId)
        .map(({ code, createdAt }) => ({ code, createdAt }))
        .reverse(),
    async createInvite(ownerId, maxOpen) {
      return ownInvites(ownerId).length >= maxOpen ? null : addInvite(ownerId);
    },
    cancelInvite: async (ownerId, code) => openInvites.get(code)?.ownerId === ownerId && openInvites.delete(code),
    listReferred: async (ownerId) => [...users.values()].filter((user) => user.invitedBy === ownerId).reverse(),
    async rank(category) {
      const all = [...users.values()];
      if (category !== "referrals") {
        const metric = metrics[category];
        return byValue(all.map((user) => ({ user, value: metric(user) })));
      }
      // As contas estão na ordem de criação, então `last` guarda quando cada pessoa chegou ao número atual.
      const totals = new Map<string, { value: number; last: number }>();
      all.forEach(({ invitedBy }, index) => {
        if (invitedBy) totals.set(invitedBy, { value: (totals.get(invitedBy)?.value ?? 0) + 1, last: index });
      });
      const referrers = [...totals].sort(([, a], [, b]) => a.last - b.last);
      return byValue(
        referrers.flatMap(([id, { value }]) => {
          const user = users.get(id);
          return user ? [{ user, value }] : [];
        }),
      );
    },
    async register(code, user) {
      const invite = openInvites.get(code);
      if (!invite) return { ok: false, reason: "invite" };
      if (findByUsername(user.username)) return { ok: false, reason: "username" };
      openInvites.delete(code);
      return { ok: true, user: add(user, "member", invite.ownerId) };
    },
    async createSession(userId, ttlMs) {
      const now = Date.now();
      for (const [key, session] of sessions) if (session.expiresAt <= now) sessions.delete(key);
      const token = randomBytes(32).toString("base64url");
      sessions.set(hashToken(token), { userId, expiresAt: now + ttlMs });
      return token;
    },
    async findUserBySession(token) {
      const session = sessions.get(hashToken(token));
      return session && session.expiresAt > Date.now() ? users.get(session.userId) : undefined;
    },
    async deleteSession(token) {
      sessions.delete(hashToken(token));
    },
    async deleteOtherSessions(userId, keepToken) {
      const keep = hashToken(keepToken);
      let count = 0;
      for (const [key, session] of sessions) {
        if (session.userId === userId && key !== keep) {
          sessions.delete(key);
          count += 1;
        }
      }
      return count;
    },
  };
}
