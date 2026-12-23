import { pricing } from "./pricing.js";
import type { Recharge, Seed, User } from "./store.js";

/** Tokens de cada recarga e tokens usados, na mesma ordem de `leaders`. */
const activity: { recharges: number[]; spent: number }[] = [
  { recharges: [5_000, 3_000, 2_000], spent: 8_420 },
  { recharges: [10_000], spent: 3_975 },
  { recharges: [2_000, 1_000, 1_000, 500], spent: 4_310 },
  { recharges: [3_000, 2_000], spent: 5_160 },
  { recharges: [1_000, 500], spent: 1_240 },
  { recharges: [2_000], spent: 890 },
  { recharges: [500], spent: 320 },
  { recharges: [], spent: 0 },
];
/** Pessoas inventadas: usuário, nome, contas indicadas, cor e se vieram pelo convite do admin. */
const leaders = [
  ["marina.duarte", "Marina Duarte", 14, "#f472b6", false],
  ["rafael.nunes", "Rafael Nunes", 9, "#22d3ee", false],
  ["livia.prado", "Lívia Prado", 5, "#facc15", true],
  ["teo.martins", "Téo Martins", 4, "#16a34a", true],
  ["bruna.telles", "Bruna Telles", 3, "#ef4444", true],
  ["caio.reis", "Caio Reis", 2, "#3b82f6", true],
  ["nina.lopes", "Nina Lopes", 1, "#bf6332", true],
  ["joao.sales", "João Sales", 1, "#94a3b8", true],
] as const;
const firstNames = ["Ana", "Beto", "Clara", "Davi", "Elisa", "Fabio", "Gabi", "Hugo", "Iris", "Jonas", "Karen", "Lucas", "Mila"];
const lastNames = ["Rocha", "Farias", "Campos"];
const recharges = [
  { daysAgo: 52, tokens: 1_000, method: "pix" },
  { daysAgo: 24, tokens: 2_000, method: "crypto" },
  { daysAgo: 6, tokens: 3_000, method: "pix" },
] as const;

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

function recharge(user: User, days: number, tokens: number, method: Recharge["method"]) {
  const percent = pricing.tiers.findLast((tier) => tokens >= tier.from)?.bonus ?? 0;
  const bonus = Math.floor((tokens * percent) / 100);
  user.recharges.unshift({ createdAt: daysAgo(days), tokens, bonus, cents: tokens * pricing.centsPerToken, method });
  user.wallet.recharged += tokens;
  user.wallet.bonus += bonus;
}
function spend(user: User, tokens: number) {
  user.wallet.spent = tokens;
  user.wallet.balance = user.wallet.recharged + user.wallet.bonus - tokens;
}

/**
 * Dados de exemplo para ver as telas cheias. Só com DEMO_DATA=true e fora de produção.
 * Ninguém entra nas contas inventadas: o valor no lugar da senha não corresponde a nenhuma senha.
 */
export const demoSeed =
  (ownerUsername: string): Seed =>
  ({ users, add, invite, social }) => {
    const owner = users().find((user) => user.username === ownerUsername);
    if (!owner) return;
    const person = (name: string, username: string, invitedBy: string | null, days: number) => {
      const user = add({ name, username, passwordHash: `scrypt:${"00".repeat(16)}:${"00".repeat(64)}` }, "member", invitedBy);
      user.createdAt = daysAgo(days);
      return user;
    };

    owner.createdAt = daysAgo(110);
    // Primeiro quem indica, depois os indicados: a ordem de criação define a ordem das listas.
    const hosts = leaders.map(([username, name, count, accent, fromOwner], index) => {
      const user = person(name, username, fromOwner ? owner.id : null, 95 - index * 5);
      user.accent = accent;
      user.bio = "Perfil de exemplo.";
      const { recharges: amounts, spent } = activity[index] ?? { recharges: [], spent: 0 };
      amounts.forEach((tokens, turn) => recharge(user, (amounts.length - 1 - turn) * 18 + index * 2 + 1, tokens, turn % 2 ? "crypto" : "pix"));
      spend(user, spent);
      return { id: user.id, username, count };
    });
    const names = lastNames.flatMap((last) => firstNames.map((first) => [first, last] as const));
    const invitedBy = hosts.flatMap(({ id, count }) => Array.from({ length: count }, () => id));
    invitedBy.forEach((id, index) => {
      const [first, last] = names[index] ?? ["Pessoa", String(index)];
      person(`${first} ${last}`, `${first}.${last}`.toLowerCase(), id, 50 - index);
    });

    for (const { daysAgo: days, tokens, method } of recharges) recharge(owner, days, tokens, method);
    spend(owner, 2_350);

    invite(owner.id);
    invite(owner.id);

    // Em memória, estas operações terminam na hora; a API só responde depois.
    const idOf = (username: (typeof leaders)[number][0]) => hosts.find((host) => host.username === username)?.id ?? "";
    for (const friend of [idOf("livia.prado"), idOf("teo.martins")]) {
      void social.befriend(friend, owner.id);
      void social.befriend(owner.id, friend);
    }
    void social.befriend(idOf("rafael.nunes"), owner.id);
    hosts.forEach(({ id }, index) => {
      hosts.forEach((voter, turn) => {
        if (voter.id !== id && (index + turn) % 3 !== 0) void social.vote(voter.id, id, (index * turn) % 7 === 6 ? -1 : 1);
      });
      if (index < 5) void social.vote(id, owner.id, 1);
    });
    const talk = (from: string, to: string, text: string, days: number) => void social.sendMessage(from, to, text, daysAgo(days));
    talk(idOf("livia.prado"), owner.id, "Oi! Entrei pelo seu convite, obrigada.", 1.2);
    talk(owner.id, idOf("livia.prado"), "Que bom! Qualquer dúvida, me chama.", 1.1);
    void social.markRead(owner.id, idOf("livia.prado"));
    talk(idOf("marina.duarte"), owner.id, "Vi você no top 3 do ranking.", 0.03);
    talk(idOf("marina.duarte"), owner.id, "Parabéns! 👏", 0.02);
  };
