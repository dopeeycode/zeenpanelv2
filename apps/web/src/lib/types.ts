export type Social = { instagram: string; discord: string; telegram: string };

export type Profile = {
  name: string;
  username: string;
  pronouns: string;
  bio: string;
  phoneCountry: string;
  phoneArea: string;
  phoneNumber: string;
  accent: string;
  social: Social;
  createdAt: string;
  avatarVersion: string | null;
};

export type User = Profile & { role: "admin" | "member"; balance: number };

/** `demo` indica que a API está com dados de exemplo. */
export type SignedUser = User & { demo: boolean };

export type PersonCard = Pick<Profile, "name" | "username" | "avatarVersion">;

export type Relation = {
  self: boolean;
  friendship: "none" | "sent" | "received" | "friends";
  votes: { likes: number; dislikes: number; mine: 1 | 0 | -1 };
  blocked: boolean;
};
export type PersonDetails = {
  profile: Profile;
  online: boolean;
  stats: { referrals: number; level: number; rechargedThisMonth: number; podiums: number };
  relation: Relation;
};

export type ChatMessage = { id: string; text: string; createdAt: string; mine: boolean };
export type InboxPerson = PersonCard & { accent: string; online: boolean };
export type Inbox = {
  conversations: { person: InboxPerson; last: ChatMessage; unread: number }[];
  friends: InboxPerson[];
  requests: InboxPerson[];
};

export type Referrals = {
  invites: { code: string; createdAt: string }[];
  maxOpen: number;
  referred: (PersonCard & { createdAt: string })[];
  /** `missing` é null no último nível. */
  level: { number: number; missing: number | null; progress: number };
  levels: number[];
};

export type RankingCategory = {
  id: "referrals" | "recharged" | "spent" | "recharges" | "biggest" | "days";
  entries: (PersonCard & { accent: string; value: number })[];
  you: { position: number; value: number } | null;
};
export type Ranking = { size: number; categories: RankingCategory[] };

export type Wallet = { balance: number; recharged: number; spent: number; bonus: number };

export type Recharge = { createdAt: string; tokens: number; bonus: number; cents: number; method: "pix" | "crypto" };

export type Pricing = {
  currency: string;
  centsPerToken: number;
  min: number;
  max: number;
  tiers: { from: number; bonus: number }[];
  packages: number[];
};
