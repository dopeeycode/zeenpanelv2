import { z } from "zod";
import { hashPassword, isPasswordHash } from "./password.js";
import type { NewUser } from "./store.js";
import { usernameSchema } from "./username.js";

const list = z
  .string()
  .default("")
  .transform((value) => value.split(",").map((item) => item.trim()).filter(Boolean));

const schema = z.object({
  API_PORT: z.coerce.number().int().positive().default(4000),
  ADMIN_NAME: z.string().trim().min(1).default("Admin"),
  ADMIN_USERNAME: z.literal("").or(usernameSchema).default(""),
  ADMIN_PASSWORD_HASH: z.literal("").or(z.string().refine(isPasswordHash, "Hash inválido.")).default(""),
  DEV_ADMIN_USERNAMES: list.pipe(z.array(usernameSchema)),
  DEV_ADMIN_PASSWORD: z.string().default(""),
  INVITATION_CODES: list,
  DEMO_DATA: z.enum(["true", "false", ""]).default(""),
});

export type Config = {
  port: number;
  admins: NewUser[];
  invitationCodes: string[];
  /** Usuário que recebe os dados de exemplo. null desliga, e em produção é sempre null. */
  demoFor: string | null;
};

export async function loadConfig(env: NodeJS.ProcessEnv, { production }: { production: boolean }): Promise<Config> {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Configuração inválida da API:\n${z.prettifyError(parsed.error)}`);
  }
  const values = parsed.data;
  const name = values.ADMIN_NAME;
  const admins: NewUser[] = [];

  if (values.ADMIN_USERNAME && values.ADMIN_PASSWORD_HASH) {
    admins.push({ name, username: values.ADMIN_USERNAME, passwordHash: values.ADMIN_PASSWORD_HASH });
  }
  // A senha de desenvolvimento é fraca e fica em texto puro, então nunca vale em produção.
  if (!production && values.DEV_ADMIN_PASSWORD) {
    const passwordHash = await hashPassword(values.DEV_ADMIN_PASSWORD);
    for (const username of values.DEV_ADMIN_USERNAMES) {
      if (!admins.some((admin) => admin.username === username)) admins.push({ name, username, passwordHash });
    }
  }
  if (admins.length === 0) throw new Error("Nenhum admin configurado. Rode npm run admin:senha.");

  const demo = !production && values.DEMO_DATA === "true";
  const demoFor = demo ? (values.DEV_ADMIN_USERNAMES[0] ?? admins[0]?.username ?? null) : null;
  return { port: values.API_PORT, admins, invitationCodes: values.INVITATION_CODES, demoFor };
}
