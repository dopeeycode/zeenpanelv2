import { HttpClient } from '../../core/httpClient';
import { SignupSession } from '../../core/sessionState';
import { PaymentCardInput, PaymentProfileCreateResponse } from '../../core/types';
import { logger } from '../../core/logger';
import { AxiosError } from 'axios';
import * as crypto from 'crypto';
import { buildPaymentProfilePayload } from './paymentCrypto';
import { PaymentProfileCreatePayload } from '../../integrations/uber/wallet/uber-wallet.types';
import { uberWalletClient } from '../../integrations/uber/wallet/uber-wallet.client';

export type PaymentDebugLogCallback = (type: 'info' | 'request' | 'response' | 'error', text: string) => void;

/**
 * Serviço para vinculação e gerenciamento de cartões de pagamento em payments.uber.com.
 */
export class UberPaymentService {
  private httpClient: HttpClient;
  private baseUrl = 'https://payments.uber.com';
  private braintreeKey = 'production_unwbby69bu4pr20b';
  private onDebugLog?: PaymentDebugLogCallback;

  constructor(httpClient: HttpClient, onDebugLog?: PaymentDebugLogCallback) {
    this.httpClient = httpClient;
    this.onDebugLog = onDebugLog;
  }

  private emitLog(type: 'info' | 'request' | 'response' | 'error', text: string) {
    if (this.onDebugLog) {
      this.onDebugLog(type, text);
    }
  }

  /**
   * Converte e valida uma string de cartão no formato pipe-separated (ex: "4066559997676737|05|2028|000").
   */
  public static parseCard(cardInput: string | PaymentCardInput): PaymentCardInput {
    if (typeof cardInput === 'object' && cardInput !== null) {
      return cardInput;
    }

    const clean = String(cardInput || '').trim();
    const parts = clean.split(/[|;,\s/]+/).filter(Boolean);

    if (parts.length < 4) {
      throw new Error(
        `Formato de cartão inválido: "${cardInput}". Utilize o formato: numero|mes|ano|cvv (ex: 4066559997676737|05|2028|000)`
      );
    }

    const number = parts[0].replace(/\D/g, '');
    let expMonth = parts[1].replace(/\D/g, '');
    let expYear = parts[2].replace(/\D/g, '');
    const cvv = parts[3].replace(/\D/g, '');

    if (expMonth.length === 1) {
      expMonth = '0' + expMonth;
    }

    if (expYear.length === 2) {
      expYear = '20' + expYear;
    }

    if (number.length < 13 || number.length > 19) {
      throw new Error(`Número de cartão inválido: deve ter entre 13 e 19 dígitos (recebido: ${number.length})`);
    }

    const monthNum = parseInt(expMonth, 10);
    if (isNaN(monthNum) || monthNum < 1 || monthNum > 12) {
      throw new Error(`Mês de validade inválido: ${expMonth} (deve ser entre 01 e 12)`);
    }

    if (cvv.length < 3 || cvv.length > 4) {
      throw new Error(`CVV inválido: deve ter 3 ou 4 dígitos (recebido: ${cvv.length})`);
    }

    return {
      number,
      expMonth,
      expYear,
      cvv,
      billingCountryIso2: 'BR',
    };
  }

  /**
   * Headers padrão para requisições na payments.uber.com.
   */
  private getHeaders(): Record<string, string> {
    const refererUrl = `https://payments.uber.com/add/bank-card?key=${this.braintreeKey}&onboardingFlowDisplayable=%7B%22iconURL%22%3A%22https%3A%2F%2Ftb-static.uber.com%2Fprod%2Fwallet%2Ficons_v2%2Fbank_card_3x.png%22%2C%22title%22%3A%22Cart%C3%A3o%20de%20cr%C3%A9dito%20ou%20de%20d%C3%A9bito%22%7D&onboardingFlowId=BANK_CARD&paymentMethodId=BANK_CARD_UNKNOWN&paymentMethodType=BANK_CARD&postOrigin=https%3A%2F%2Fwallet.uber.com&role=spender&theme=light`;
    return {
      'accept': '*/*',
      'accept-language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
      'content-type': 'application/json',
      'origin': 'https://payments.uber.com',
      'priority': 'u=1, i',
      'referer': refererUrl,
      'sec-ch-ua': '"Not-A.Brand";v="99", "Google Chrome";v="157", "Chromium";v="157"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"macOS"',
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-origin',
      'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
      'x-csrf-token': 'x',
    };
  }

  /**
   * Constrói o payload estruturado para a API paymentProfileCreate.
   */
  public buildPayload(card: PaymentCardInput, countryIso2 = 'BR'): PaymentProfileCreatePayload {
    return buildPaymentProfilePayload(card, countryIso2);
  }


  /**
   * Cria e vincula um cartão de pagamento na conta Uber autenticada.
   * @param session Sessão autenticada do usuário
   * @param cardInput Objeto ou string formatada do cartão (numero|mes|ano|cvv)
   * @param overrideHttpClient Cliente HTTP autenticado com os cookies da sessão
   */
  public async createPaymentProfile(
    session: SignupSession,
    cardInput: string | PaymentCardInput,
    overrideHttpClient?: HttpClient,
    cardFunction: 'DEBIT' | 'CREDIT' = 'DEBIT'
  ): Promise<PaymentProfileCreateResponse> {
    const client = overrideHttpClient || this.httpClient;
    const card = UberPaymentService.parseCard(cardInput);
    const cardMasked = `${card.number.substring(0, 6)}******${card.number.slice(-4)}`;

    this.emitLog('info', `[UberPayment] Inicializando contexto de pagamentos para ${cardMasked}...`);
    logger.info({ cardMasked, expMonth: card.expMonth, expYear: card.expYear }, '[UberPayment] Vinculando cartão na conta Uber...');

    // 1. Coleta consolidada de cookies exclusivos de Wallet/Pagamentos da sessão (AdsPower)
    const rawCookies = session.data.walletCookies || session.data.sessionCookies || (await client.getAllUberCookies()) || '';
    if (!rawCookies) {
      throw new Error('Sessão sem cookies de Wallet/Pagamentos disponíveis.');
    }

    try {
      this.emitLog('request', `[UberPayment] Vinculando cartão via UberWalletClient (Braintree + Uber CSE)...`);
      const result = await uberWalletClient.createPaymentProfile(
        rawCookies,
        card,
        'pt-BR',
        client,
        cardFunction
      );

    const profileUuid = result.paymentProfileUuid;
    session.setPaymentProfileUuid(profileUuid);
    if (result.updatedCookies) {
      session.setWalletCookies(result.updatedCookies);
    }

    const cardDisplayName = result.displayName || `Cartão final ${result.cardLastFour || card.number.slice(-4)}`;
    this.emitLog(
      'info',
      `[UberPayment Sucesso] Cartão ${cardMasked} (${cardDisplayName}) VINCULADO COM SUCESSO! Profile UUID: ${profileUuid}`
    );
    logger.info({ profileUuid, cardDisplayName, effectiveFunction: result.effectiveFunction }, '[UberPayment] Cartão vinculado com sucesso na conta!');

    return {
      status: 'success',
      data: {
        paymentProfileUuid: profileUuid,
        tokenType: 'bank_card',
        cardNumber: result.cardLastFour || card.number.slice(-4),
        cardType: result.cardBrand || 'CARD',
        displayable: {
          displayName: cardDisplayName,
        },
      },
    };
    } catch (err: unknown) {
      if (err instanceof AxiosError && err.response) {
        const status = err.response.status;
        const dataStr = JSON.stringify(err.response.data, null, 2);
        this.emitLog('error', `[UberPayment HTTP ${status}] Falha ao vincular cartão:\n${dataStr}`);
        logger.error({ status, data: err.response.data }, '[UberPayment] Erro na API payments.uber.com');
        throw new Error(`Falha ao vincular cartão na Uber (HTTP ${status}): ${dataStr}`);
      }

      const msg = err instanceof Error ? err.message : String(err);
      this.emitLog('error', `[UberPayment Erro] ${msg}`);
      logger.error({ error: msg }, '[UberPayment] Exceção na vinculação do cartão');
      throw err;
    }
  }
}
