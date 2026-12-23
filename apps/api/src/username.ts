import { z } from "zod";

/** Nome usado para entrar. Um e-mail também serve, mas não é exigido. */
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Use pelo menos 3 caracteres.")
  .max(60, "Use até 60 caracteres.")
  .regex(/^[a-z0-9._@+-]+$/, "Use só letras sem acento, números, ponto, hífen ou _.");
