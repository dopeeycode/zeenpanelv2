import crypto from 'crypto';
import { logger } from '../../../core/logger';

export interface OAuthStateContext {
  userId: string;
  accountId: string;
}

export interface IOAuthStateStore {
  createState(userId: string, accountId: string): Promise<string>;
  consumeState(state: string): Promise<OAuthStateContext | null>;
  destroy?(): void;
}

interface StateEntry extends OAuthStateContext {
  expiresAt: number;
}

/**
 * ⚠️ ADAPTADOR TEMPORÁRIO PARA AMBIENTE DE DESENVOLVIMENTO (IN-MEMORY).
 *
 * NOTA ARQUITETURAL PARA PRODUÇÃO:
 * Este adaptador armazena o state em memória de processo único.
 * Para ambientes de produção com múltiplos nós/workers ou clusters distribuídos,
 * a interface IOAuthStateStore deve ser implementada com Redis (ex: RedisOAuthStateStore)
 * ou armazenamento server-side em banco de dados.
 *
 * GARANTIAS DE SEGURANÇA:
 * - 32 bytes de entropia criptográfica (64 caracteres hexadecimais).
 * - TTL estrito de 10 minutos (600.000 ms).
 * - Consumo estritamente atômico (leitura e deleção simultâneas) garantindo uso único.
 * - Rejeição imediata de states inexistentes, expirados ou reutilizados.
 */
export class InMemoryOAuthStateStore implements IOAuthStateStore {
  private readonly ttlMs = 10 * 60 * 1000; // 10 minutos
  private readonly store = new Map<string, StateEntry>();
  private sweepInterval: NodeJS.Timeout | null = null;

  constructor() {
    // Limpeza periódica de states expirados para evitar acúmulo de memória
    this.sweepInterval = setInterval(() => this.cleanupExpired(), 5 * 60 * 1000);
    if (this.sweepInterval.unref) {
      this.sweepInterval.unref();
    }
  }

  /**
   * Gera um state criptográfico imprevisível de 32 bytes e armazena o contexto do operador e conta.
   */
  async createState(userId: string, accountId: string): Promise<string> {
    if (!userId || !accountId) {
      throw new Error('[OAuthStateStore] userId e accountId são obrigatórios para gerar state.');
    }

    // 32 bytes de entropia criptográfica segura
    const state = crypto.randomBytes(32).toString('hex');
    const expiresAt = Date.now() + this.ttlMs;

    this.store.set(state, {
      userId,
      accountId,
      expiresAt,
    });

    return state;
  }

  /**
   * Consome o state atômica e exclusivamente uma única vez.
   * Se o state não existir, estiver expirado ou já tiver sido consumido, retorna null.
   */
  async consumeState(state: string): Promise<OAuthStateContext | null> {
    if (!state || typeof state !== 'string') {
      return null;
    }

    // Leitura e remoção atômica imediata (garante uso único)
    const entry = this.store.get(state);
    this.store.delete(state);

    if (!entry) {
      logger.warn({ state: state.slice(0, 8) + '...' }, '[OAuthStateStore] State não encontrado ou já consumido.');
      return null;
    }

    if (Date.now() > entry.expiresAt) {
      logger.warn({ state: state.slice(0, 8) + '...' }, '[OAuthStateStore] State expirado.');
      return null;
    }

    return {
      userId: entry.userId,
      accountId: entry.accountId,
    };
  }

  /**
   * Limpeza de rotina de registros expirados.
   */
  private cleanupExpired(): void {
    const now = Date.now();
    for (const [state, entry] of this.store.entries()) {
      if (now > entry.expiresAt) {
        this.store.delete(state);
      }
    }
  }

  /**
   * Encerra o timer de limpeza (útil em testes automatizados).
   */
  destroy(): void {
    if (this.sweepInterval) {
      clearInterval(this.sweepInterval);
      this.sweepInterval = null;
    }
    this.store.clear();
  }
}

export const oauthStateStore: IOAuthStateStore = new InMemoryOAuthStateStore();
