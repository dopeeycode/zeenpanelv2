export type Failure = { ok: false; message?: string; fields: Record<string, string> };
export type SendResult<T> = { ok: true; data: T } | Failure;

const OFFLINE = "Não foi possível falar com o servidor. Confira sua conexão e tente de novo.";

/** Chama a API pelo navegador. Um Blob vai como arquivo; o resto vai como JSON. */
export async function send<T = unknown>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, data: object = {}): Promise<SendResult<T>> {
  const file = data instanceof Blob;
  try {
    const response = await fetch(`/api${path}`, {
      method,
      headers: { "content-type": file ? data.type : "application/json" },
      body: method === "GET" ? undefined : file ? data : JSON.stringify(data),
    });
    const body = await response.json();
    if (response.ok) return { ok: true, data: body };
    if (response.status === 401 && body.error.code === "unauthenticated") {
      return { ok: false, message: "Sua sessão terminou. Atualize a página e entre de novo.", fields: {} };
    }
    return { ok: false, message: body.error.fields ? undefined : body.error.message, fields: body.error.fields ?? {} };
  } catch {
    return { ok: false, message: OFFLINE, fields: {} };
  }
}
