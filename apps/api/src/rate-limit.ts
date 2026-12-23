/** Limita tentativas por chave dentro de uma janela fixa. Em memória, para uma única instância da API. */
export function createRateLimiter(max: number, windowMs: number) {
  const attempts = new Map<string, { count: number; resetAt: number }>();
  return {
    /** Conta a tentativa antes de conferir a senha, para que pedidos simultâneos não furem o limite. */
    take(key: string): boolean {
      const now = Date.now();
      for (const [item, entry] of attempts) if (entry.resetAt <= now) attempts.delete(item);
      const entry = attempts.get(key) ?? { count: 0, resetAt: now + windowMs };
      attempts.set(key, entry);
      entry.count += 1;
      return entry.count <= max;
    },
    reset: (key: string) => void attempts.delete(key),
  };
}
