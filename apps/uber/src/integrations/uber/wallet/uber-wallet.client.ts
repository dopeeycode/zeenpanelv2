import axios, { AxiosInstance, AxiosError } from 'axios';
import * as crypto from 'crypto';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { config } from '../../../config/env';
import { logger } from '../../../core/logger';
import { HttpClient, normalizeProxy, createHttpsProxyAgent } from '../../../core/httpClient';
import { PaymentCardInput } from '../../../core/types';
import { buildPaymentProfilePayload, encryptBraintreeField } from '../../../modules/uber/paymentCrypto';
import {
  UberPaymentProfileItem,
  UberPaymentProfilesResponse,
  UberCashBalanceResponse,
  UberPaymentPreferencesResponse,
  PaymentProfileCreatePayload,
  PaymentProfileCreateApiResponse,
} from './uber-wallet.types';

export class UberWalletError extends Error {
  public statusCode: number;
  public details?: unknown;

  constructor(message: string, statusCode = 400, details?: unknown) {
    super(message);
    this.name = 'UberWalletError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

export class UberWalletClient {
  private walletBaseUrl = 'https://wallet.uber.com';
  private paymentsBaseUrl = 'https://payments.uber.com';
  private braintreeKey = 'production_unwbby69bu4pr20b';
  private http: AxiosInstance;

  constructor(http?: AxiosInstance, proxyUrl?: string) {
    let effectiveProxy = (proxyUrl !== undefined ? proxyUrl : config.proxyUrl)?.trim();
    if (config.walletUseDirect || effectiveProxy === 'direct' || effectiveProxy === 'none' || effectiveProxy === '') {
      effectiveProxy = undefined;
    }
    const httpsAgent = createHttpsProxyAgent(effectiveProxy);

    this.http =
      http ||
      axios.create({
        timeout: 25000,
        validateStatus: () => true,
        proxy: false,
        httpsAgent,
        httpAgent: httpsAgent,
      });
  }

  /**
   * Headers padrão para requisições em wallet.uber.com.
   */
  private getWalletHeaders(cookieString: string): Record<string, string> {
    return {
      'accept': '*/*',
      'accept-language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
      'content-type': 'application/json',
      'origin': this.walletBaseUrl,
      'referer': `${this.walletBaseUrl}/?cmlntqp=optimized-nav-control`,
      'sec-ch-ua': '"Chromium";v="154", "Not(A:Brand";v="99", "Google Chrome";v="154"',
      'sec-ch-ua-mobile': '?1',
      'sec-ch-ua-platform': '"iOS"',
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-origin',
      'user-agent':
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/154.0.8037.55 Mobile/15E148 Safari/604.1',
      'x-csrf-token': 'x',
      'cookie': cookieString,
    };
  }

  private getPaymentsHeaders(cookieString: string): Record<string, string> {
    const referer = `${this.paymentsBaseUrl}/add/bank-card?key=${this.braintreeKey}&onboardingFlowDisplayable=%7B%22iconURL%22%3A%22https%3A%2F%2Ftb-static.uber.com%2Fprod%2Fwallet%2Ficons_v2%2Fbank_card_3x.png%22%2C%22title%22%3A%22Cart%C3%A3o%20de%20cr%C3%A9dito%20ou%20de%20d%C3%A9bito%22%7D&onboardingFlowId=BANK_CARD&paymentMethodId=BANK_CARD_UNKNOWN&paymentMethodType=BANK_CARD&postOrigin=https%3A%2F%2Fwallet.uber.com&role=spender&theme=light`;
    return {
      'accept': '*/*',
      'accept-language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
      'content-type': 'application/json',
      'origin': this.paymentsBaseUrl,
      'priority': 'u=1, i',
      'referer': referer,
      'sec-ch-ua': '"Chromium";v="154", "Not(A:Brand";v="99", "Google Chrome";v="154"',
      'sec-ch-ua-mobile': '?1',
      'sec-ch-ua-platform': '"iOS"',
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-origin',
      'user-agent':
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/154.0.8037.55 Mobile/15E148 Safari/604.1',
      'x-csrf-token': 'x',
      'cookie': cookieString,
    };
  }

  /**
   * Enriquece a string de cookies da sessão com baseline de telemetria do navegador para evitar bloqueio WAF 404.
   * Preserva estritamente todos os cookies legítimos da conta (sid, csid, jwt-session, etc.)
   * e adiciona apenas as assinaturas de dispositivo/telemetria ausentes.
   */
  public enrichCookiesWithTelemetry(baseCookies: string): string {
    const existingMap = new Map<string, string>();
    const pairs = (baseCookies || '').split(';').map((s) => s.trim()).filter(Boolean);

    for (const p of pairs) {
      const idx = p.indexOf('=');
      if (idx !== -1) {
        const key = p.slice(0, idx).trim();
        const val = p.slice(idx + 1).trim();
        // Evita que chaves vazias entrem
        if (key) existingMap.set(key, val);
      }
    }

    // Valida que o sid da Uber existe (deve começar com QA.CAES ou conter sid real)
    const sidEntry = Array.from(existingMap.entries()).find(([k]) => k === 'sid');
    if (!sidEntry || !sidEntry[1]) {
      throw new UberWalletError(
        'Sessão Web não autenticada: o cookie de autenticação principal da Uber (sid) está ausente nesta conta.',
        401
      );
    }

    // Extrai o UUID da conta do próprio SID, se disponível
    let accountUuid: string | undefined;
    try {
      const sidVal = sidEntry[1];
      const parts = sidVal.split('.');
      for (const pt of parts) {
        const decoded = Buffer.from(pt, 'base64url').toString('utf8');
        const uuidMatch = decoded.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
        if (uuidMatch) {
          accountUuid = uuidMatch[0];
          break;
        }
      }
    } catch {}

    // Valores padrão neutros de telemetria WAF (injetados APENAS se ausentes na conta)
    const defaults: Record<string, string> = {
      '_udeviceid': '5338d208-ce85-445b-a25c-ecce61aaa38c',
      '_cc': 'AYYXE2khhr9Mj0a5CqNz0TXX',
      'marketing_vistor_id': '9c253fd6-267e-4266-afd7-2448b11bb93f',
      '_ga': 'GA1.1.1866819273.1785079942',
      'udi-id':
        'R27jOsG7GAKfvcILe3agoiuk92FZ11xJfae6/Xu029THMU7dgTxDn/Hc03OnBxkfh/kizf3a5rHqIMJWgVaxkET2zEpDxlad7SVYaFo3G6HMWCTz+y9z9+A6OeQpOTm/HlUFRYNnV5laD389P7NBhgfRXAQVa67OLYEU6OU56leU118tbJi2PToSSM4IVHjsok8h2hnDyEi4u6XjoushuA==VcS7LPNVdvekzvz2mTlK1A==z72j/9HZm+1N27cLJg1rb2yMvxip6wHFJzf6kzznJyw=',
      'u-cookie-prefs':
        'eyJ2ZXJzaW9uIjoxMDAsImRhdGUiOjE3ODkzNzY0NjI1NTIsImNvb2tpZUNhdGVnb3JpZXMiOlsiYWxsIl0sImltcGxpY2l0IjpmYWxzZX0%3D',
      'UBER_CONSENTMGR': '1789376462552|consent:true',
      '_clck': 'k5wj2u%5E2%5Eg9h%5E0%5E2448',
      '_fbp': 'fb.1.1789376466884.146911425141306233.Bg',
      '__obref': '31de5d4c-b932-4a9b-9db2-5784d63676e5',
      'user_city_ids': '787',
      'city_id_cookie_key': '787',
      '_yjsu_yjad': '1789376470.c877f8b9-fdc6-4aa1-bf4a-693e8ffd78ab',
      'rateLimiterCookieSession': '{"rateLimitingID":"84af13d2-eb91-4361-bbc9-0b68ac560aeb"}',
      '_gcl_au': '1.1.1673096646.1789376463.-.-.1789376491.802024392.1789376492.1789438038',
      'udi-dd-aia':
        'SKopQNvkBc223/pwisU9mh89IygMpYuiqdKvEi33ruYADJzz9n82gtLPWdYlN9XypYKshvCPWZx53OQCk9c3u2TiWhakE9Wb6M6g4OnG7OeegvFSlcLqwX9hcB8wUs6ma72q1hzGrOJai5/ukvsJowHsxRazCPsJfhDvW5iCrN6f6rTDu/ke7kkr/7kCdAOffEONFVN85NnICE5q95VHWsOYAlrQDV2aPsLJW62EuBiLuEmyAyW+ynzO5XzatbvMd3lhOo/EH/e3HKUs/NKejpEProBGDW4PEsWCiu5iq7Q7b8vds9JWTA3Xo3JNCJ4Tl872qSfz9MWSnc4HDaaq6/hAVOe0PQIw955cM8E5YUjuGzIxM+TGb88NO3MUK/U/QFXy65rKot0hln4sPCzxaSm6gHN7Dvffop065CD4rxYZkapOw8X+R++pZUWCGW9fM6nUsWpmgTpkUKWAX+vgSw==Q4h5vvGhs/SaVtjIJCkT4DmEMT2ZzSmQ0dX++Vnms2M=',
      '_iidt':
        'yb7x7zrK/QATenpeuce/F1NX9KV04TtHAoIUb3AJRxK2e/a5YwJ7kn/fWWE9+HwvsvQUkBcWlCWIT0kz8TflaIjqCkMjTwZjoHimAk4=',
      '_vid_t':
        '4DXqI1mrCNKWen/R88cEXcZYiTMYfdvwziNc0fpQkhtH8rMNHSdSBl2p2b5/KwvrkHA/arR0QwQqHXbQztnA5UODJwrv86bJu4PB7i8=',
      'udi-dd-fjs':
        'n5yngf6HWcL6vp6w4sXLBH1w380xPP4KthP7xKhTIRmQ259qTWq7qlT7uwt01AwxzqKYxf7In1Rs2KhodaurAXPE3aHo6lym1Zpb+EzaqAOgcwvENTprB547jkmiehssQDG3TW/h30k3iQHH/tBdyp3MZqN+vL2rqzWz1/TbUkYGKnmil+JdzV+LcGihUt5KnoFs+eQF/D3tFogbpndDm8O0X8EMh2zUV+XR1ot4zFj+XegWAf+1K70FKk2lFTyolwKJBShzn4EHPTrSNJIM5U/uGYXMDATtQsuA8FcPJue5kRwnztiW8Y4dZprIF33Npq5NFhPuqjRFtFw+fyTE7TTkt4VIoYfbzaA1GHkRgxEv6KCudWnMFpARXKYKDesDEVoVxvbarNFyrNttiHp9ig==cu2wqgP05ZDUUaTL+B/LtQ==RMDZadqBjqv13CKge2oU9oSRMX8AFtA5dsgp/N4FiQc=',
      'udi-fingerprint':
        '9r+J06cI5R+NlM2yS7vDda834oS8IW3hhSoT8C0kUvjGiWtUR+QPsm1ETHLvzBJjSjXjf1JpiVNmuzUGB7jb7A==j784xzPTHZfS+JV1ZMjzlMGeXRmA70oAJoVH/Xf7ro0=',
      '__cf_bm':
        'ymzrWBhTZXPsszJbugy6FlbhxalvSTrHrLkmn_28eiY-1789445146-1.0.1.1-xz9SmHHRY_YSzwVypcZgWCvTDsM.XqfZI.hPNBvWd3bWrFNrYX1s.8HbGwlw066gefFYgW1hzWsyrjmAKI5MkBusvVZMYH_uWLUGNDlKZ2A',
    };

    // Aplica os defaults apenas se a chave não existir na conta
    for (const [k, v] of Object.entries(defaults)) {
      if (!existingMap.has(k)) {
        existingMap.set(k, v);
      }
    }

    // Se temos o accountUuid da conta, injeta o mixpanel personalizado da conta
    if (accountUuid && !existingMap.has('mp_adec770be288b16d9008c964acfba5c2_mixpanel')) {
      const mpVal = encodeURIComponent(
        JSON.stringify({
          distinct_id: accountUuid,
          $user_id: accountUuid,
        })
      );
      existingMap.set('mp_adec770be288b16d9008c964acfba5c2_mixpanel', mpVal);
    }

    // Monta a string final concatenada
    return Array.from(existingMap.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  /**
   * Mescla cabeçalhos Set-Cookie recebidos nas requisições prévias com a string de cookies da sessão,
   * garantindo proteção absoluta para que cookies críticos (sid, csid, udi-id, _cc) nunca sejam sobrescritos por 'deleted'.
   */
  private mergeCookies(baseCookies: string, setCookies?: string | string[]): string {
    if (!setCookies) return baseCookies;
    const cookieMap = new Map<string, string>();
    if (baseCookies) {
      baseCookies.split(';').forEach((p) => {
        const idx = p.indexOf('=');
        if (idx > 0) {
          cookieMap.set(p.substring(0, idx).trim(), p.substring(idx + 1).trim());
        }
      });
    }
    const arr = Array.isArray(setCookies) ? setCookies : [setCookies];
    for (const sc of arr) {
      const firstPart = sc.split(';')[0];
      const idx = firstPart.indexOf('=');
      if (idx > 0) {
        const k = firstPart.substring(0, idx).trim();
        const v = firstPart.substring(idx + 1).trim();
        // Não permite que respostas transitórias apaguem cookies de sessão essenciais
        if (v === 'deleted' && (k === 'sid' || k === 'csid' || k === '_csid' || k === 'udi-id' || k === '_cc')) {
          continue;
        }
        cookieMap.set(k, v);
      }
    }
    return Array.from(cookieMap.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  /**
   * Constrói o payload estruturado para a API paymentProfileCreate em payments.uber.com.
   * Utiliza o serviço de criptografia oficial (Braintree CSE + Uber Tokenizer v1.1.0).
   */
  public buildCardCreationPayload(card: PaymentCardInput, countryIso2 = 'BR'): PaymentProfileCreatePayload {
    return buildPaymentProfilePayload(card, countryIso2);
  }

  /**
   * Criptografa um campo isolado com o padrão Braintree Client-Side Encryption ($bt4|javascript_1_3_9).
   */
  public encryptBraintreeField(plaintext: string): string {
    return encryptBraintreeField(plaintext);
  }


  /**
   * Consulta os perfis de pagamento da carteira na Uber (POST wallet.uber.com/api/getPaymentProfiles).
   */
  async getPaymentProfiles(cookieString: string, localeCode = 'pt-PT'): Promise<UberPaymentProfileItem[]> {
    const url = `${this.walletBaseUrl}/api/getPaymentProfiles?localeCode=${localeCode}`;
    const headers = this.getWalletHeaders(cookieString);

    const res = await this.http.post<UberPaymentProfilesResponse>(
      url,
      {
        options: {
          shouldReturnDelegatedProfiles: true,
          shouldReturnDelegatedPersonalProfiles: true,
          shouldExcludeHealth: true,
        },
      },
      { headers }
    );

    if (res.status >= 400) {
      logger.error({ status: res.status, data: res.data }, '[UberWalletClient] Falha ao consultar perfis de pagamento.');
      throw new UberWalletError(`Falha HTTP ${res.status} ao consultar perfis da carteira.`, res.status);
    }

    const profiles = res.data?.data?.paymentProfiles || [];
    return profiles;
  }

  /**
   * Consulta os perfis de usuário/spender na Uber (POST wallet.uber.com/api/getProfiles).
   * Retorna os perfis cadastrados, incluindo o perfil pessoal com seu profileUUID autêntico.
   */
  async getProfiles(cookieString: string, localeCode = 'pt-BR'): Promise<any[]> {
    const url = `${this.walletBaseUrl}/api/getProfiles?localeCode=${localeCode}`;
    const headers = this.getWalletHeaders(cookieString);

    try {
      const res = await this.http.post<any>(
        url,
        {
          options: {
            shouldReturnDelegatedProfiles: true,
            shouldReturnDelegatedPersonalProfiles: true,
            shouldExcludeHealth: true,
          },
        },
        { headers }
      );

      logger.info(
        { status: res.status, hasData: !!res.data?.data, raw: JSON.stringify(res.data).slice(0, 300) },
        '[UberWalletClient] getProfiles resposta bruta.'
      );

      if (res.status >= 300) {
        logger.warn(
          { status: res.status, location: res.headers?.location },
          '[UberWalletClient] getProfiles retornou redirect ou erro HTTP.'
        );
      }

      // A API devolve `data` como ARRAY (ex.: {"status":"success","data":[]});
      // em outras versões `data` vem como objeto com `profiles`.
      const payload = res.data?.data;
      const rawProfiles: any[] = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.profiles)
          ? payload.profiles
          : [];

      return rawProfiles.map((profile) => ({
        ...profile,
        uuid: profile?.uuid ?? profile?.profileUUID ?? profile?.id,
        type: profile?.type ?? profile?.profileType,
      }));
    } catch (err: any) {
      logger.warn(
        {
          err: err?.message,
          status: err?.response?.status,
          location: err?.response?.headers?.location,
          data: JSON.stringify(err?.response?.data || {}).slice(0, 200),
        },
        '[UberWalletClient] Falha ao consultar getProfiles.'
      );
      return [];
    }
  }

  /**
   * Consulta o saldo de créditos e Uber Cash (POST wallet.uber.com/api/getUberCashBalance).
   */
  async getUberCashBalance(
    cookieString: string,
    localeCode = 'pt-PT'
  ): Promise<{ balance: number; currencyCode: string; displayBalance: string }> {
    const url = `${this.walletBaseUrl}/api/getUberCashBalance?localeCode=${localeCode}`;
    const headers = this.getWalletHeaders(cookieString);

    const res = await this.http.post<UberCashBalanceResponse>(url, {}, { headers });

    if (res.status >= 400) {
      logger.error({ status: res.status, data: res.data }, '[UberWalletClient] Falha ao consultar saldo Uber Cash.');
      throw new UberWalletError(`Falha HTTP ${res.status} ao consultar saldo Uber Cash.`, res.status);
    }

    const balance = res.data?.data?.balance ?? 0;
    const currencyCode = res.data?.data?.currencyCode || 'BRL';
    const displayBalance = res.data?.data?.displayBalance || res.data?.data?.formattedBalance || `R$ ${balance.toFixed(2)}`;

    return { balance, currencyCode, displayBalance };
  }

  /**
   * Consulta as preferências de pagamento padrão (POST wallet.uber.com/api/getPaymentPreferences).
   */
  async getPaymentPreferences(cookieString: string, localeCode = 'pt-PT'): Promise<UberPaymentPreferencesResponse['data']> {
    const url = `${this.walletBaseUrl}/api/getPaymentPreferences?localeCode=${localeCode}`;
    const headers = this.getWalletHeaders(cookieString);

    const res = await this.http.post<UberPaymentPreferencesResponse>(url, {}, { headers });

    if (res.status >= 400) {
      return {};
    }

    return res.data?.data || {};
  }

  /**
   * Garante a inicialização da sessão de carteira na Uber (SSO Handshake + Provisionamento do Spender).
   * Na arquitetura da Uber, contas sem prévio acesso à wallet.uber.com não possuem a entidade Spender
   * provisionada, fazendo com que a API payments.uber.com/api/paymentProfileCreate retorne HTTP 404 Not Found.
   * Este método executa o fluxo completo com CookieJar e devolve o cliente pronto para chamadas autenticadas.
   */
  public async ensureWalletSession(
    cookieString: string,
    existingClient?: HttpClient
  ): Promise<{ client: HttpClient; updatedCookies: string }> {
    const rawCookies = cookieString || '';
    if (!rawCookies.includes('sid=')) {
      throw new UberWalletError(
        'Sessão Web não autenticada: o cookie de autenticação principal da Uber (sid) está ausente nesta conta. O cadastro da conta precisa ser concluído até a etapa de WEB_SESSION_VERIFICATION.',
        401
      );
    }

    const defaultProxy = config.walletUseDirect ? 'direct' : config.proxyUrl;
    const client = existingClient || new HttpClient(defaultProxy);
    const enriched = this.enrichCookiesWithTelemetry(rawCookies);

    // 1. Injeta os cookies da conta nos subdomínios da Uber no CookieJar
    const pairs = enriched.split(';').map((s) => s.trim()).filter(Boolean);
    for (const pair of pairs) {
      try {
        await client.cookieJar.setCookie(`${pair}; Domain=.uber.com; Path=/`, 'https://uber.com');
        await client.cookieJar.setCookie(`${pair}; Domain=auth.uber.com; Path=/`, 'https://auth.uber.com');
        await client.cookieJar.setCookie(`${pair}; Domain=wallet.uber.com; Path=/`, 'https://wallet.uber.com');
        await client.cookieJar.setCookie(`${pair}; Domain=payments.uber.com; Path=/`, 'https://payments.uber.com');
      } catch {}
    }

    const docHeaders: Record<string, string> = {
      'accept':
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
      'accept-language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
      'priority': 'u=0, i',
      'referer': 'https://wallet.uber.com/',
      'sec-ch-ua': '"Chromium";v="154", "Not(A:Brand";v="99", "Google Chrome";v="154"',
      'sec-ch-ua-mobile': '?1',
      'sec-ch-ua-platform': '"iOS"',
      'sec-fetch-dest': 'document',
      'sec-fetch-mode': 'navigate',
      'sec-fetch-site': 'same-site',
      'sec-fetch-user': '?1',
      'upgrade-insecure-requests': '1',
      'user-agent':
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/154.0.8037.55 Mobile/15E148 Safari/604.1',
    };

    // 2. Consulta leve de perfis para confirmação de sessão de Spender (sem loops de redirect que apagam csid)
    try {
      await client.client.post(
        'https://wallet.uber.com/api/getProfiles?localeCode=pt-BR',
        {
          options: {
            shouldReturnDelegatedProfiles: true,
            shouldReturnDelegatedPersonalProfiles: true,
            shouldExcludeHealth: true,
          },
        },
        {
          headers: {
            'accept': '*/*',
            'content-type': 'application/json',
            'origin': 'https://wallet.uber.com',
            'referer': 'https://wallet.uber.com/?cmlntqp=optimized-nav-control',
            'x-csrf-token': 'x',
            'user-agent': docHeaders['user-agent'],
            'sec-ch-ua': docHeaders['sec-ch-ua'],
          },
          validateStatus: () => true,
        }
      );
    } catch {}

    const updatedCookies = await client.getAllUberCookies();
    return { client, updatedCookies: updatedCookies || enriched };
  }

  /**
   * Cria e vincula um novo cartão na Uber através da API de payments (POST payments.uber.com/api/paymentProfileCreate).
   */
  async createPaymentProfile(
    cookieString: string,
    card: PaymentCardInput,
    localeCode = 'pt-BR',
    overrideHttpClient?: HttpClient,
    cardFunction: 'DEBIT' | 'CREDIT' = 'DEBIT'
  ): Promise<{
    paymentProfileUuid: string;
    cardBrand?: string;
    cardLastFour?: string;
    displayName?: string;
    updatedCookies?: string;
    cardFunction: 'DEBIT' | 'CREDIT';
    effectiveFunction: 'DEBIT' | 'CREDIT';
    wasOverridden: boolean;
  }> {
    const cardMasked = `${card.number.substring(0, 6)}******${card.number.slice(-4)}`;
    logger.info({ cardMasked, cardFunction }, '[UberWalletClient] Vinculando cartão em payments.uber.com...');

    // Assegura provisionamento Spender e CookieJar ativo
    const { client, updatedCookies } = await this.ensureWalletSession(cookieString, overrideHttpClient);

    const userAgent =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/154.0.8037.55 Mobile/15E148 Safari/604.1';
    const referer = `${this.paymentsBaseUrl}/add/bank-card?key=${this.braintreeKey}&onboardingFlowDisplayable=%7B%22iconURL%22%3A%22https%3A%2F%2Ftb-static.uber.com%2Fprod%2Fwallet%2Ficons_v2%2Fbank_card_3x.png%22%2C%22title%22%3A%22Cart%C3%A3o%20de%20cr%C3%A9dito%20ou%20de%20d%C3%A9bito%22%7D&onboardingFlowId=BANK_CARD&paymentMethodId=BANK_CARD_UNKNOWN&paymentMethodType=BANK_CARD&postOrigin=https%3A%2F%2Fwallet.uber.com&role=spender&theme=light`;

    // Dispara evento de telemetria Hosted Fields (tokenization.succeeded) idêntico ao navegador oficial
    try {
      await client.client.post(
        `${this.paymentsBaseUrl}/hosted-fields/events`,
        {
          event: {
            kind: 'tokenization.succeeded',
            isAsync: false,
            timestamp: Date.now(),
            sessionTime: 12500,
          },
          meta: {
            appId: 'payments.uber.com',
            sdkVersion: '0.0.13',
            sessionId: crypto.randomUUID(),
            startTime: Date.now() - 12500,
          },
        },
        {
          headers: {
            'accept': '*/*',
            'content-type': 'application/json',
            'origin': this.paymentsBaseUrl,
            'referer': referer,
            'x-csrf-token': 'x',
            'user-agent': userAgent,
          },
          validateStatus: () => true,
        }
      );
    } catch {}

    const payload = this.buildCardCreationPayload(card, card.billingCountryIso2 || 'BR');
    const url = `${this.paymentsBaseUrl}/api/paymentProfileCreate?key=${this.braintreeKey}&localeCode=${localeCode}`;

    const headers = {
      'accept': '*/*',
      'accept-language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
      'content-type': 'application/json',
      'origin': this.paymentsBaseUrl,
      'priority': 'u=1, i',
      'referer': referer,
      'sec-ch-ua': '"Not-A.Brand";v="99", "Google Chrome";v="157", "Chromium";v="157"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"macOS"',
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-origin',
      'user-agent': userAgent,
      'x-csrf-token': 'x',
    };

    const res = await client.client.post<PaymentProfileCreateApiResponse>(url, payload, {
      headers,
      validateStatus: () => true,
    });

    const data = res.data;
    const errObj = data?.error || (data?.data as any)?.error;
    const respMeta = errObj?.meta?.response || data?.data?.meta?.response;

    // 1. Trata recusa bancária oficial da Uber (status failure ou objeto error estruturado com 409/CARD_SHOULD_BE_RETURNED)
    if (data?.status === 'failure' || errObj) {
      const title = respMeta?.title || 'Cartão recusado';
      const message =
        respMeta?.message ||
        errObj?.message ||
        data?.data?.message ||
        'Não foi possível adicionar o cartão. Verifique com o seu banco ou tente outro cartão.';
      const errorKey = respMeta?.errorKey || errObj?.code || 'CARD_DECLINED';
      const fullError = `${title}: ${message} [${errorKey}]`;
      logger.warn({ fullError, cardMasked, title, message, errorKey }, '[UberWalletClient] Cartão recusado pela adquirente da Uber.');
      throw new UberWalletError(fullError, 422, {
        title,
        message,
        errorKey,
        code: errObj?.code || res.status,
        raw: data,
      });
    }

    // 2. Erros de validação em array
    if (data?.errors && data.errors.length > 0) {
      const errorMsg = data.errors.map((e) => e.message || e.code || 'Erro desconhecido').join('; ');
      logger.warn({ errorMsg, cardMasked }, '[UberWalletClient] Cartão rejeitado pela Uber.');
      throw new UberWalletError(`Cartão rejeitado pela Uber: ${errorMsg}`, 422, data.errors);
    }

    // 3. Resposta 404 (Sessão de pagamentos não sincronizada)
    if (res.status === 404) {
      const bodySnippet = typeof data === 'string' ? (data as string).slice(0, 150) : JSON.stringify(data);
      logger.warn({ status: res.status, bodySnippet }, '[UberWalletClient] Rota de pagamentos retornou 404.');
      throw new UberWalletError(
        'Sessão de pagamentos da Uber não autorizada (HTTP 404). A conta precisa de cookies válidos e atualizados para autorizar o módulo de pagamentos.',
        404,
        data
      );
    }

    // 4. Outros erros HTTP
    if (res.status >= 400) {
      logger.error({ status: res.status, data }, '[UberWalletClient] Erro HTTP na API paymentProfileCreate.');
      throw new UberWalletError(`Erro HTTP ${res.status} ao vincular cartão na Uber.`, res.status, data);
    }

    const profileUuid =
      data?.data?.uuid ||
      data?.data?.paymentProfileUuid ||
      (data as any)?.uuid ||
      (data as any)?.paymentProfileUuid;

    if (!profileUuid) {
      throw new UberWalletError('Cartão processado pela Uber, mas nenhum UUID de perfil foi retornado.', 500, data);
    }

    const cardBrand = data?.data?.cardType || (data?.data?.displayable?.displayName?.split(' ')?.[0]) || 'CARD';
    const cardLastFour = data?.data?.cardNumber || card.number.slice(-4);
    let displayName = data?.data?.displayable?.displayName || `${cardBrand} ••••${cardLastFour}`;

    // Finalização do perfil via paymentProfileUpdate (combo card / seleção de função de débito) conforme trace oficial do navegador
    try {
      const updateUrl = `${this.paymentsBaseUrl}/api/paymentProfileUpdate?key=${this.braintreeKey}&localeCode=${localeCode}`;
      const updateRes = await client.client.post(
        updateUrl,
        {
          body: {
            paymentProfileUUID: profileUuid,
            tokenType: 'bank_card',
            tokenData: {
              comboCard: {
                function: cardFunction,
              },
            },
          },
          headers: {},
          params: {},
        },
        {
          headers,
          validateStatus: () => true,
        }
      );
      const updateDisplayName = (updateRes.data as any)?.data?.displayable?.displayName;
      if (updateDisplayName) {
        displayName = updateDisplayName;
      }
      logger.info({ profileUuid, cardFunction }, '[UberWalletClient] paymentProfileUpdate finalizado com sucesso.');
    } catch {}

    // Detecção da função real configurada pela Uber (Débito vs Crédito)
    const lowerDisplayName = displayName.toLowerCase();
    let effectiveFunction: 'DEBIT' | 'CREDIT' = cardFunction;
    let wasOverridden = false;

    if (lowerDisplayName.includes('débito') || lowerDisplayName.includes('debito') || lowerDisplayName.includes('debit')) {
      effectiveFunction = 'DEBIT';
      if (cardFunction === 'CREDIT') {
        wasOverridden = true;
      }
    } else if (lowerDisplayName.includes('crédito') || lowerDisplayName.includes('credito') || lowerDisplayName.includes('credit')) {
      effectiveFunction = 'CREDIT';
      if (cardFunction === 'DEBIT') {
        wasOverridden = true;
      }
    }

    logger.info(
      { profileUuid, cardMasked, cardBrand, displayName, cardFunction, effectiveFunction, wasOverridden },
      '[UberWalletClient] Cartão vinculado com sucesso na Uber (LIVE)!'
    );
    return {
      paymentProfileUuid: profileUuid,
      cardBrand,
      cardLastFour,
      displayName,
      updatedCookies,
      cardFunction: effectiveFunction,
      effectiveFunction,
      wasOverridden,
    };
  }
}

export const uberWalletClient = new UberWalletClient();
