import axios, { AxiosInstance, AxiosError } from 'axios';
import { ISmsProvider, SmsActivateNumber } from '../../core/types';
import { logger } from '../../core/logger';
import { config } from '../../config/env';

/**
 * Constantes estritas de configuração do MeuSMS para o fluxo Uber:
 * - server = 1 (Servidor 1 é o padrão com catálogo/estoque próprio; server=2 NÃO deve ser utilizado neste fluxo)
 * - country = 'brazil' (Fluxo Uber Brasil)
 * - product = 'uber'
 */
export const MEUSMS_UBER_CONFIG = {
  SERVER: 1 as const,
  COUNTRY: 'brazil' as const,
  PRODUCT: 'uber' as const,
  BASE_URL: 'https://meusms.com/api/v1',
};

/**
 * Shortcodes numéricos das operadoras brasileiras (Large Account SMS).
 * 29007 é o shortcode oficial da Uber no Brasil. Jamais deve ser interpretado como código OTP.
 */
export const KNOWN_SMS_SHORTCODES = new Set([
  '29007', // Uber Brasil Oficial
  '28592', // Uber Brasil Secundário
  '29000', // Uber Brasil / Agregador
  '28000', // Telecom Broker
  '28595', // Google / WhatsApp Broker
  '29015', // WhatsApp Broker
  '27185', // Telecom Broker
  '40040', // Telecom Broker
]);

export interface MeuSmsBalanceResponse {
  balance: string;
  frozen: string;
  currency: string;
}

export interface MeuSmsOrderResponse {
  id: number | string;
  phone: string;
  status: string;
  price?: string;
  server?: number;
  country?: string;
  product?: string;
}

export interface MeuSmsMessageItem {
  code?: string;
  text?: string;
  created_at?: string;
}

export interface MeuSmsOrderStatusResponse {
  id: number | string;
  phone?: string;
  status: 'PENDING' | 'RECEIVED' | 'CANCELLED' | 'EXPIRED' | string;
  messages?: MeuSmsMessageItem[];
  price?: string;
  server?: number;
}

/**
 * MeuSmsService — Provedor de SMS via REST API da plataforma MeuSMS (https://meusms.com/api/v1).
 * Implementa a interface unificada ISmsProvider para interoperabilidade total
 * com o SignupOrchestrator e o BrowserLoginService (AdsPower).
 *
 * ⚠️ REGRAS ESPECÍFICAS DO FLUXO UBER:
 * - server = 1 (fixo)
 * - country = 'brazil' (fixo)
 * - NÃO é fallback: ativado exclusivamente por escolha manual do usuário.
 */
export class MeuSmsService implements ISmsProvider {
  private api: AxiosInstance;
  private apiKey?: string;
  private abortSignal?: AbortSignal;

  constructor(apiKey?: string, abortSignal?: AbortSignal) {
    this.apiKey = (apiKey && apiKey.trim().length > 0) ? apiKey.trim() : (config.meuSmsApiKey || undefined);
    this.abortSignal = abortSignal;

    this.api = axios.create({
      baseURL: MEUSMS_UBER_CONFIG.BASE_URL,
      timeout: 25000,
      headers: {
        'Content-Type': 'application/json',
      },
    });
  }

  /**
   * Valida a presença da API Key do MeuSMS antes de disparar chamadas.
   */
  private ensureApiKey(): string {
    const key = this.apiKey || config.meuSmsApiKey;
    if (!key || key.trim().length === 0) {
      throw new Error(
        '[MeuSmsService] Chave de API do MeuSMS ausente. Configure sua API Key no painel de configurações para utilizar este provedor.'
      );
    }
    return key.trim();
  }

  /**
   * Helper para mascarar chave em mensagens e logs
   */
  private maskKey(key?: string): string {
    if (!key || key.length < 8) return '****';
    return `${key.slice(0, 4)}...${key.slice(-4)}`;
  }

  /**
   * Helper centralizado para tratamento de erros HTTP da API MeuSMS
   */
  private handleApiError(err: unknown, action: string): never {
    if (axios.isAxiosError(err)) {
      const axiosErr = err as AxiosError<any>;
      const status = axiosErr.response?.status;
      const responseData = axiosErr.response?.data;
      const errorDetail = responseData?.message || responseData?.error || axiosErr.message;

      logger.error(
        { action, status, errorDetail },
        `[MeuSmsService] Falha na API do MeuSMS ao ${action}`
      );

      if (status === 401) {
        throw new Error(
          '[MeuSmsService] API Key do MeuSMS inválida ou não autorizada (HTTP 401). Verifique a chave informada.'
        );
      }
      if (status === 402) {
        throw new Error(
          '[MeuSmsService] Saldo insuficiente na sua conta do MeuSMS para alocar o número (HTTP 402). Recarregue seus créditos.'
        );
      }
      if (status === 409) {
        throw new Error(
          '[MeuSmsService] Sem estoque de números disponíveis no Servidor 1 do MeuSMS para a Uber (HTTP 409). Tente novamente em instantes.'
        );
      }
      if (status === 400) {
        throw new Error(
          `[MeuSmsService] Parâmetros inválidos na requisição (HTTP 400): ${errorDetail}`
        );
      }

      throw new Error(`[MeuSmsService] Erro ao ${action}: ${errorDetail}`);
    }

    const msg = err instanceof Error ? err.message : String(err);
    logger.error({ action, error: msg }, `[MeuSmsService] Exceção inesperada ao ${action}`);
    throw new Error(`[MeuSmsService] Falha operacional ao ${action}: ${msg}`);
  }

  /**
   * 1. Consulta o saldo da conta no MeuSMS (GET /balance).
   */
  public async getBalance(): Promise<MeuSmsBalanceResponse> {
    const key = this.ensureApiKey();
    logger.info({ keyMasked: this.maskKey(key) }, '[MeuSmsService] Consultando saldo no MeuSMS...');

    try {
      const res = await this.api.get<MeuSmsBalanceResponse>('/balance', {
        headers: { 'X-Api-Key': key },
        signal: this.abortSignal,
      });

      logger.info({ balance: res.data.balance, currency: res.data.currency }, '[MeuSmsService] Saldo obtido com sucesso.');
      return res.data;
    } catch (err) {
      this.handleApiError(err, 'consultar saldo');
    }
  }

  /**
   * 2. Consulta catálogo e disponibilidade do serviço no MeuSMS (GET /services).
   * Fixo no Servidor 1 para o fluxo Uber.
   */
  public async getServices(search = MEUSMS_UBER_CONFIG.PRODUCT): Promise<any[]> {
    const key = this.ensureApiKey();
    logger.info({ search, server: MEUSMS_UBER_CONFIG.SERVER }, '[MeuSmsService] Consultando catálogo de serviços...');

    try {
      const res = await this.api.get<any[]>('/services', {
        params: {
          server: MEUSMS_UBER_CONFIG.SERVER,
          search,
        },
        headers: { 'X-Api-Key': key },
        signal: this.abortSignal,
      });

      return res.data;
    } catch (err) {
      this.handleApiError(err, 'consultar catálogo de serviços');
    }
  }

  /**
   * 3. Compra / aloca um novo número de telefone descartável (POST /orders).
   * REGRA OBRIGATÓRIA DO FLUXO UBER:
   * - server = 1 (Servidor padrão fixo)
   * - country = 'brazil' (Fixo)
   * - product = 'uber'
   */
  public async getNumber(
    _service = MEUSMS_UBER_CONFIG.PRODUCT,
    _country = MEUSMS_UBER_CONFIG.COUNTRY
  ): Promise<SmsActivateNumber> {
    const key = this.ensureApiKey();
    logger.info(
      {
        product: MEUSMS_UBER_CONFIG.PRODUCT,
        server: MEUSMS_UBER_CONFIG.SERVER,
        country: MEUSMS_UBER_CONFIG.COUNTRY,
      },
      '[MeuSmsService] Solicitando compra de número descartável para Uber (Servidor 1 / Brasil)...'
    );

    try {
      const res = await this.api.post<MeuSmsOrderResponse>(
        '/orders',
        {
          product: MEUSMS_UBER_CONFIG.PRODUCT,
          server: MEUSMS_UBER_CONFIG.SERVER,
          country: MEUSMS_UBER_CONFIG.COUNTRY,
        },
        {
          headers: { 'X-Api-Key': key },
          signal: this.abortSignal,
        }
      );

      const order = res.data;
      if (!order || !order.id || !order.phone) {
        throw new Error('[MeuSmsService] Resposta da API não retornou identificador ou número de telefone válido.');
      }

      // Normaliza para formato internacional brasileiro sem espaços e caracteres especiais
      const rawDigits = String(order.phone).replace(/\D/g, '');
      const phoneWithDDI = rawDigits.startsWith('55') ? rawDigits : `55${rawDigits}`;
      const cleanPhone = phoneWithDDI.startsWith('55') ? phoneWithDDI.slice(2) : phoneWithDDI;

      logger.info(
        {
          orderId: order.id,
          phone: `+${phoneWithDDI}`,
          price: order.price,
          server: order.server || MEUSMS_UBER_CONFIG.SERVER,
        },
        '[MeuSmsService] Número descartável alocado com sucesso no MeuSMS!'
      );

      return {
        id: String(order.id),
        phone: phoneWithDDI,
        cleanPhone,
      };
    } catch (err) {
      this.handleApiError(err, 'comprar número');
    }
  }

  /**
   * 4. Consulta o status de um pedido específico (GET /orders/:id).
   */
  public async getOrderStatus(activationId: string): Promise<MeuSmsOrderStatusResponse> {
    const key = this.ensureApiKey();

    try {
      const res = await this.api.get<MeuSmsOrderStatusResponse>(`/orders/${encodeURIComponent(activationId)}`, {
        headers: { 'X-Api-Key': key },
        signal: this.abortSignal,
      });

      return res.data;
    } catch (err) {
      this.handleApiError(err, `consultar status do pedido ${activationId}`);
    }
  }

  /**
   * 5. Realiza polling para aguardar a chegada do SMS OTP (GET /orders/:id).
   * Consulta a cada 3 a 4 segundos conforme recomendação oficial da documentação.
   * Suporta:
   * - expectedOtpIndex = 1 (1º OTP do cadastro inicial)
   * - expectedOtpIndex = 2 (2º OTP para o AdsPower no modo CRIAR_E_VINCULAR)
   */
  public async pollForSms(
    activationId: string,
    timeoutMs = 120000,
    expectedOtpIndex = 1,
    abortSignal?: AbortSignal
  ): Promise<string> {
    const key = this.ensureApiKey();
    const signal = abortSignal || this.abortSignal;

    logger.info(
      { activationId, timeoutMs, expectedOtpIndex },
      '[MeuSmsService] Iniciando polling para recebimento de SMS OTP no MeuSMS...'
    );

    const startTime = Date.now();
    const pollIntervalMs = 3500; // 3.5 segundos entre tentativas

    while (Date.now() - startTime < timeoutMs) {
      if (signal?.aborted) {
        logger.warn({ activationId }, '[MeuSmsService] Polling cancelado pelo AbortSignal.');
        throw new Error('PROCESSO_INTERROMPIDO_PELO_USUARIO');
      }

      try {
        const order = await this.getOrderStatus(activationId);
        const status = order.status?.toUpperCase();

        logger.debug(
          { activationId, status, messagesCount: order.messages?.length || 0 },
          '[MeuSmsService] Status da ordem consultado'
        );

        if (status === 'CANCELLED' || status === 'EXPIRED') {
          throw new Error(
            `[MeuSmsService] O pedido ${activationId} foi cancelado ou expirou no provedor (status: ${status}).`
          );
        }

        const messages = order.messages || [];
        if (status === 'RECEIVED' || messages.length > 0) {
          // Caso 1: Aguardando o 1º OTP
          if (expectedOtpIndex <= 1 && messages.length >= 1) {
            const firstMsg = messages[0];
            const otpCode = this.extractOtpCode(firstMsg);
            logger.info(
              {
                activationId,
                rawText: firstMsg.text,
                rawCode: firstMsg.code,
                extractedOtp: otpCode || 'aguardando código válido...',
              },
              '[MeuSmsService] Mensagem SMS recebida da operadora (1º SMS)'
            );
            if (otpCode) {
              logger.info({ activationId, otpCode }, '[MeuSmsService] ✅ 1º OTP capturado com sucesso!');
              return otpCode;
            }
          }

          // Caso 2: Aguardando o 2º OTP (ex: confirmação no AdsPower)
          if (expectedOtpIndex === 2 && messages.length >= 2) {
            const secondMsg = messages[1];
            const otpCode = this.extractOtpCode(secondMsg);
            logger.info(
              {
                activationId,
                rawText: secondMsg.text,
                rawCode: secondMsg.code,
                extractedOtp: otpCode || 'aguardando código válido...',
              },
              '[MeuSmsService] Mensagem SMS recebida da operadora (2º SMS)'
            );
            if (otpCode) {
              logger.info({ activationId, otpCode }, '[MeuSmsService] ✅ 2º OTP capturado com sucesso!');
              return otpCode;
            }
          }
        }
      } catch (pollErr) {
        const msg = pollErr instanceof Error ? pollErr.message : String(pollErr);
        if (msg.includes('PROCESSO_INTERROMPIDO') || msg.includes('cancelado ou expirou')) {
          throw pollErr;
        }
        logger.warn({ activationId, error: msg }, '[MeuSmsService] Oscilação momentânea durante polling do SMS.');
      }

      // Aguarda intervalo antes da próxima consulta
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }

    throw new Error(
      `[MeuSmsService] Timeout de ${Math.round(timeoutMs / 1000)}s atingido sem recebimento do SMS OTP (ativação ${activationId}).`
    );
  }

  /**
   * Helper para extrair o código numérico OTP da mensagem do MeuSMS.
   * Evita estritamente shortcodes de operadoras brasileiras (como 29007, que é o remetente oficial da Uber).
   */
  public extractOtpCode(msg: MeuSmsMessageItem): string | null {
    const text = (msg.text || '').trim();
    const code = (msg.code || '').trim();

    // 1. Prioridade Absoluta: Extração contextual através do texto da mensagem
    if (text) {
      // 1.1 "código [de segurança] [Uber] é/: 1234"
      const m1 = text.match(/(?:código|codigo|code)[^:\d\n]{0,35}(?:é|e|is|:)\s*:?\s*(\d{4,6})/i);
      if (m1 && !KNOWN_SMS_SHORTCODES.has(m1[1])) {
        return m1[1];
      }

      // 1.2 "use [o código] 1234"
      const m2 = text.match(/(?:use|utilize)\s+(?:o\s+)?(?:código\s+|codigo\s+)?(\d{4,6})/i);
      if (m2 && !KNOWN_SMS_SHORTCODES.has(m2[1])) {
        return m2[1];
      }

      // 1.3 "1234 é o seu código [da Uber]"
      const m3 = text.match(/(\d{4,6})\s+(?:é|e|is)\s+(?:o\s+)?(?:seu\s+)?(?:código|codigo|code)/i);
      if (m3 && !KNOWN_SMS_SHORTCODES.has(m3[1])) {
        return m3[1];
      }

      // 1.4 "Uber: 1234" ou "Uber code: 1234"
      const m4 = text.match(/(?:uber)[^\d\n]{0,20}(\d{4,6})/i);
      if (m4 && !KNOWN_SMS_SHORTCODES.has(m4[1])) {
        return m4[1];
      }

      // 1.5 Varredura genérica de números, expurgando shortcodes e priorizando 4 dígitos (padrão oficial Uber)
      const allMatches = Array.from(text.matchAll(/\b(\d{4,6})\b/g))
        .map((m) => m[1])
        .filter((c) => !KNOWN_SMS_SHORTCODES.has(c));

      if (allMatches.length > 0) {
        const fourDigits = allMatches.find((c) => c.length === 4);
        return fourDigits || allMatches[0];
      }
    }

    // 2. Se o texto não continha padrão ou código, recorre ao code retornado pelo provedor,
    // desde que NÃO seja um shortcode de telecom conhecido
    if (code && code.length >= 4 && !KNOWN_SMS_SHORTCODES.has(code)) {
      return code;
    }

    return null;
  }

  /**
   * 6. Atualização de status da ativação no MeuSMS:
   * - Status 6: Concluir ativação (POST /orders/:id/finish)
   * - Status 8: Cancelar e estornar saldo (POST /orders/:id/cancel)
   */
  public async setStatus(activationId: string, status: 6 | 8): Promise<void> {
    const key = this.ensureApiKey();

    if (status === 6) {
      logger.info({ activationId }, '[MeuSmsService] Concluindo ativação (POST /finish)...');
      try {
        await this.api.post(
          `/orders/${encodeURIComponent(activationId)}/finish`,
          {},
          {
            headers: { 'X-Api-Key': key },
            signal: this.abortSignal,
          }
        );
        logger.info({ activationId }, '[MeuSmsService] Ativação concluída com sucesso no MeuSMS.');
      } catch (err) {
        // Falha não impeditiva no finish
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn({ activationId, error: msg }, '[MeuSmsService] Aviso ao finalizar pedido.');
      }
      return;
    }

    if (status === 8) {
      logger.info({ activationId }, '[MeuSmsService] Solicitando cancelamento e estorno (POST /cancel)...');
      try {
        await this.api.post(
          `/orders/${encodeURIComponent(activationId)}/cancel`,
          {},
          {
            headers: { 'X-Api-Key': key },
            signal: this.abortSignal,
          }
        );
        logger.info({ activationId }, '[MeuSmsService] Pedido cancelado e estornado com sucesso no MeuSMS.');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn({ activationId, error: msg }, '[MeuSmsService] Aviso ao cancelar pedido no MeuSMS.');
      }
    }
  }
}
