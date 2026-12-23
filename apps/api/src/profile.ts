import { z } from "zod";

const optional = (max: number) => z.string().trim().max(max, `Use até ${max} caracteres.`);
const handle = z
  .string()
  .trim()
  .transform((value) => value.replace(/^@/, ""))
  .pipe(z.string().max(40, "Use até 40 caracteres.").regex(/^[\w.]*$/, "Digite só o nome de usuário, sem link."));

export const profileSchema = z
  .object({
    name: z.string().trim().min(1, "Digite seu nome de exibição.").max(32, "Use até 32 caracteres."),
    pronouns: optional(24),
    bio: optional(300),
    phoneCountry: z.string().regex(/^\d{1,3}$/, "Escolha um país."),
    phoneArea: z.string().trim().regex(/^\d{0,4}$/, "Digite só os números do DDD."),
    phoneNumber: z
      .string()
      .transform((value) => value.replace(/[\s-]/g, ""))
      .pipe(z.string().regex(/^(\d{4,12})?$/, "Digite só os números do telefone.")),
    accent: z
      .string()
      .toLowerCase()
      .regex(/^#[0-9a-f]{6}$/, "Use uma cor como #8b5cf6."),
  })
  .superRefine((value, context) => {
    const issue = (path: string, message: string) => context.addIssue({ code: "custom", path: [path], message });
    if (value.phoneArea && !value.phoneNumber) issue("phoneNumber", "Complete o número ou apague o DDD.");
    if (value.phoneCountry === "55" && value.phoneNumber) {
      if (value.phoneArea.length !== 2) issue("phoneArea", "Digite o DDD com 2 números.");
      if (!/^\d{8,9}$/.test(value.phoneNumber)) issue("phoneNumber", "Digite o número com 8 ou 9 dígitos.");
    }
  });

export const socialSchema = z.object({ instagram: handle, discord: handle, telegram: handle });

export type Profile = z.output<typeof profileSchema>;
export type Social = z.output<typeof socialSchema>;

export const emptyProfile = (): Omit<Profile, "name"> & { social: Social } => ({
  pronouns: "",
  bio: "",
  phoneCountry: "55",
  phoneArea: "",
  phoneNumber: "",
  accent: "#8b5cf6",
  social: { instagram: "", discord: "", telegram: "" },
});

/** Identifica a imagem pelos primeiros bytes; o tipo informado por quem envia não é confiável. */
export function imageType(bytes: Uint8Array): "image/webp" | "image/png" | "image/jpeg" | null {
  const text = (start: number, end: number) => Buffer.from(bytes.subarray(start, end)).toString("latin1");
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
  if (text(0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (text(0, 3) === "\xff\xd8\xff") return "image/jpeg";
  return null;
}
