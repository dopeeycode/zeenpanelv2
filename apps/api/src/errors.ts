import type { Context } from "hono";
import type { z } from "zod";

type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 410 | 413 | 415 | 429;

type AnyContext = Context<any>;

export const fail = (c: AnyContext, status: ErrorStatus, code: string, message: string, fields?: Record<string, string>) =>
  c.json({ error: { code, message, ...(fields ? { fields } : {}) } }, status);

export function invalid(c: AnyContext, error: z.ZodError) {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) fields[String(issue.path[0])] ??= issue.message;
  return fail(c, 400, "invalid_fields", "Confira os campos destacados.", fields);
}
