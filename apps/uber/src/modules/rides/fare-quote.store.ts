import { logger } from '../../core/logger';

/**
 * ⚠️ AVISO ARQUITETURAL:
 * TEMPORÁRIO: FareQuoteStore em memória será substituído por persistência/Redis em etapa posterior.
 * Não tratar memória como solução definitiva de produção.
 */
export interface StoredFareQuote {
  fareId: string;
  accountId: string;
  userId: string;
  productId: string;
  expiresAt: number; // Unix timestamp em segundos
  fareEstimate?: number;
  currency?: string;
  startLatitude: number;
  startLongitude: number;
  endLatitude: number;
  endLongitude: number;
  createdAt: number; // Date.now()
  webMeta?: {
    meta?: string;
    vehicleViewId?: number;
    vehicleViewIdSource?: string;
    vehicleDescription?: string;
    productClassificationTypeName?: string;
    /** Lugares do veículo (fares[].capacity da query Products). */
    vehicleCapacity?: number;
    fareSessionUUID?: string;
    packageVariantUUID?: string;
    fareFlowUUID?: string;
    signature?: string;
  };
}

export interface FareQuoteValidationResult {
  valid: boolean;
  code?: 'NOT_FOUND' | 'EXPIRED' | 'ACCOUNT_MISMATCH' | 'USER_MISMATCH';
  message?: string;
  quote?: StoredFareQuote;
}

export class FareQuoteStore {
  private quotes: Map<string, StoredFareQuote> = new Map();

  /**
   * Salva a cotação vinculante gerada pela Uber Riders API.
   * Associa estritamente fareId com accountId, userId e expiresAt.
   */
  saveQuote(quote: StoredFareQuote): void {
    this.quotes.set(quote.fareId, quote);
    logger.info(
      {
        fareId: quote.fareId,
        accountId: quote.accountId,
        userId: quote.userId,
        expiresAt: quote.expiresAt,
      },
      '[FareQuoteStore] Cotação vinculante registrada no store em memória temporário.'
    );
  }

  /**
   * Busca a cotação por fareId direto ou fareSessionUUID.
   */
  getQuote(fareId: string, productId?: string): StoredFareQuote | undefined {
    const direct = this.quotes.get(fareId);
    if (direct) return direct;

    // Busca secundária por fareSessionUUID ou prefixo
    for (const quote of this.quotes.values()) {
      if (quote.fareId === fareId) return quote;
      if (quote.webMeta?.fareSessionUUID === fareId) {
        if (!productId || quote.productId === productId) {
          return quote;
        }
      }
    }
    return undefined;
  }

  /**
   * Valida a integridade, expiração e propriedade da cotação.
   * ⚠️ REGRA CRÍTICA:
   * Nunca aceitar um fare_id simplesmente porque o cliente enviou no body.
   * A cotação deve existir no store, pertencer à mesma conta/usuário e não estar expirada.
   */
  validateQuote(fareId: string, accountId: string, userId: string, productId?: string): FareQuoteValidationResult {
    const quote = this.getQuote(fareId, productId);

    if (!quote) {
      return {
        valid: false,
        code: 'NOT_FOUND',
        message: `Cotação fare_id (${fareId}) não encontrada ou não foi gerada por este sistema.`,
      };
    }

    if (quote.userId !== userId) {
      return {
        valid: false,
        code: 'USER_MISMATCH',
        message: 'Esta cotação pertence a outro operador.',
      };
    }

    if (quote.accountId !== accountId) {
      return {
        valid: false,
        code: 'ACCOUNT_MISMATCH',
        message: 'Esta cotação pertence a outra conta Uber.',
      };
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (quote.expiresAt <= nowSeconds) {
      return {
        valid: false,
        code: 'EXPIRED',
        message: `A cotação fare_id (${fareId}) expirou. Solicite uma nova cotação antes de pedir a corrida.`,
        quote,
      };
    }

    return {
      valid: true,
      quote,
    };
  }

  /**
   * Remove cotação consumida ou expirada.
   */
  deleteQuote(fareId: string): void {
    this.quotes.delete(fareId);
  }

  /**
   * Limpa todas as cotações (útil para suítes de testes).
   */
  clear(): void {
    this.quotes.clear();
  }
}

export const fareQuoteStore = new FareQuoteStore();
