import * as crypto from 'crypto';
import axios, { AxiosInstance } from 'axios';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { config } from '../../../config/env';
import { logger } from '../../../core/logger';
import { HttpClient, normalizeProxy, createHttpsProxyAgent } from '../../../core/httpClient';
import {
  PRODUCTS_QUERY,
  TRIP_REQUEST_MUTATION,
  GET_STATUS_QUERY,
  TRIP_CANCEL_MUTATION,
  GET_PRE_PLUS_ONES_DATA_QUERY,
  CANCELLATION_INFORMATION_QUERY,
  GET_THREAD_BY_TRACKING_INFO_QUERY,
  GET_THREAD_QUERY,
  SHARE_TRIP_QUERY,
  SEND_TEXT_MESSAGE_MUTATION,
  UPDATE_MESSAGE_STATUS_MUTATION,
  CREATE_CONTACT_MUTATION,
  GET_CONTACTS_QUERY,
} from './graphql.queries';
import {
  ProductsVariables,
  ProductsResponseData,
  WebProductTier,
  TripRequestVariables,
  TripRequestResponseData,
  WebTripPayload,
  GetStatusVariables,
  GetStatusResponseData,
  TripCancelVariables,
  TripCancelResponseData,
  PudoLocationSearchInput,
  PudoLocationItem,
  PudoLocationSearchResponse,
  InputCoordinate,
  PreCheckoutActionsRequest,
  PreCheckoutActionsResponse,
  PostPaymentSelectorChangeRequest,
  PostPaymentSelectorChangeResponse,
  GetPrePlusOnesVariables,
  GetPrePlusOnesResponseData,
  CancellationInformationVariables,
  CancellationInformationResponseData,
  GetThreadByTrackingInfoVariables,
  GetThreadByTrackingInfoResponseData,
  GetThreadVariables,
  GetThreadResponseData,
  ShareTripVariables,
  ShareTripResponseData,
  SendTextMessageVariables,
  SendTextMessageResponseData,
  UpdateMessageStatusVariables,
  UpdateMessageStatusResponseData,
  NormalizedChatMessage,
  CreateContactVariables,
  CreateContactResponseData,
  GetContactsVariables,
  GetContactsResponseData,
  UberBounceGuestItem,
} from './graphql.types';

/**
 * Natureza da recusa devolvida pela Uber.
 * - risk:          recusa do motor antifraude (rtapi) — actionCode `risk_action_*` e/ou triggeredRuleIds
 * - payment_action: ação de checkout/pagamento (verify/authorize/select_payment, checkout_actions_required)
 * - technical:     erro técnico de payload/GraphQL (BAD_USER_INPUT, validação de variável, HTTP, etc.)
 */
export type UberRefusalKind = 'risk' | 'payment_action' | 'technical';

/**
 * Discriminadores estruturados extraídos da resposta GraphQL da Uber.
 * Antes estes dados (principalmente `triggeredRuleIds`) eram descartados e só sobreviviam
 * no log bruto, o que impossibilitava distinguir recusa por risco de erro técnico de payload.
 */
export interface UberRefusalDetails {
  kind: UberRefusalKind;
  actionCode?: string;
  errorKey?: string;
  errorCode?: string;
  triggeredRuleIds?: string[];
  localizedTitle?: string;
  localizedMessage?: string;
}

const RISK_ACTION_PREFIX = 'risk_action_';

/**
 * Coleta `triggeredRuleIds` (ids de regra antifraude) de todas as posições possíveis
 * em que a Uber os expõe dentro de `actionParams.actions[]`.
 */
function collectTriggeredRuleIds(action: any): string[] {
  const candidates: any[] = [
    action?.metadata?.triggeredRuleIds,
    action?.metadata?.triggered_rule_ids,
    action?.metadata?.ruleIds,
    action?.data?.riskAction?.triggeredRuleIds,
    action?.data?.riskAction?.triggered_rule_ids,
    action?.data?.riskAction?.ruleIds,
    action?.data?.passthroughRiskRejection?.triggeredRuleIds,
  ];

  const out: string[] = [];
  const push = (value: any) => {
    if (value === null || value === undefined) return;
    if (Array.isArray(value)) {
      value.forEach(push);
      return;
    }
    const asString = String(value).trim();
    if (asString && !out.includes(asString)) out.push(asString);
  };

  candidates.forEach(push);
  return out;
}

/**
 * Extrai os discriminadores estruturados da resposta de erros GraphQL da Uber.
 * Nunca lança: devolve `undefined` apenas se não houver nada reconhecível.
 */
export function extractRefusalDetails(errors: any[]): UberRefusalDetails | undefined {
  if (!Array.isArray(errors) || errors.length === 0) return undefined;

  let technicalErrorCode: string | undefined;
  let technicalErrorKey: string | undefined;

  for (const e of errors) {
    const ext = (e?.extensions || {}) as Record<string, any>;

    if (ext?.errorCode && !technicalErrorCode) technicalErrorCode = String(ext.errorCode);
    if (ext?.errorKey && !technicalErrorKey) technicalErrorKey = String(ext.errorKey);

    let actionParams: any = ext?.result?.actionParams;
    if (typeof actionParams === 'string') {
      try {
        actionParams = JSON.parse(actionParams);
      } catch {
        actionParams = undefined;
      }
    }

    const actions = Array.isArray(actionParams?.actions) ? actionParams.actions : [];
    for (const act of actions) {
      const actionCode: string | undefined = act?.metadata?.actionCode;
      const riskErr = act?.data?.riskAction;
      const triggeredRuleIds = collectTriggeredRuleIds(act);

      const isRiskAction =
        (typeof actionCode === 'string' && actionCode.startsWith(RISK_ACTION_PREFIX)) ||
        Boolean(riskErr) ||
        triggeredRuleIds.length > 0;

      if (isRiskAction) {
        return {
          kind: 'risk',
          actionCode,
          errorKey: riskErr?.errorKey ? String(riskErr.errorKey) : undefined,
          errorCode: ext?.errorCode ? String(ext.errorCode) : undefined,
          triggeredRuleIds: triggeredRuleIds.length > 0 ? triggeredRuleIds : undefined,
          localizedTitle: riskErr?.localizedTitle ? String(riskErr.localizedTitle) : undefined,
          localizedMessage: riskErr?.localizedErrorMessage
            ? String(riskErr.localizedErrorMessage)
            : undefined,
        };
      }

      if (
        actionCode === 'verify_payment_profile' ||
        actionCode === 'authorize_payment' ||
        actionCode === 'select_payment' ||
        ext?.errorCode === 'rtapi.riders.pickup.checkout_actions_required'
      ) {
        return {
          kind: 'payment_action',
          actionCode,
          errorKey: technicalErrorKey,
          errorCode: ext?.errorCode ? String(ext.errorCode) : undefined,
        };
      }
    }
  }

  // Sem ação estruturada: erro técnico (payload/GraphQL/HTTP).
  return {
    kind: 'technical',
    errorKey: technicalErrorKey,
    errorCode: technicalErrorCode,
  };
}

export class UberWebGraphQLError extends Error {
  readonly statusCode: number;
  readonly errors?: any[];
  readonly data?: any;
  readonly details?: UberRefusalDetails;

  constructor(
    message: string,
    statusCode = 500,
    errors?: any[],
    data?: any,
    details?: UberRefusalDetails
  ) {
    super(message);
    this.name = 'UberWebGraphQLError';
    this.statusCode = statusCode;
    this.errors = errors;
    this.data = data;
    this.details = details;
  }
}

/**
 * Cliente HTTP para execução do motor GraphQL e APIs Web da Uber (m.uber.com).
 * Utiliza a sessão web autenticada (cookies sid, csid) originada do cadastro ou login.
 */
export class UberWebGraphQLClient {
  private readonly graphqlUrl = 'https://m.uber.com/go/graphql';
  private readonly searchUrl = 'https://www.uber.com/api/pudoLocationSearch';
  private readonly http: AxiosInstance;
  private readonly proxyUrl?: string;

  constructor(proxyUrl?: string) {
    let effectiveProxy = (proxyUrl !== undefined ? proxyUrl : config.proxyUrl)?.trim();
    if (effectiveProxy === 'direct' || effectiveProxy === 'none' || effectiveProxy === '') {
      effectiveProxy = undefined;
    }
    if (effectiveProxy && effectiveProxy.length > 0) {
      effectiveProxy = normalizeProxy(effectiveProxy);
    }
    this.proxyUrl = effectiveProxy || undefined;
    const httpsAgent = createHttpsProxyAgent(this.proxyUrl);

    if (httpsAgent && this.proxyUrl) {
      const masked = this.proxyUrl.replace(/:[^:@]+@/, ':****@');
      logger.info(`[UberWebGraphQLClient] Proxy configurado: ${masked}`);
    } else {
      logger.info(`[UberWebGraphQLClient] Conexão direta (sem proxy) ativa.`);
    }

    this.http = axios.create({
      timeout: 30000,
      validateStatus: () => true, // Tratamento explícito de status
      proxy: false,
      httpsAgent,
      httpAgent: httpsAgent,
    });
  }

  /**
   * Enriquece cookies da Uber com telemetria autêntica de dispositivo e sessão WAF
   * (udi-fingerprint, udi-dd-aia, udi-dd-fjs, _iidt, _vid_t, _udeviceid, etc.)
   * Essencial para prevenir rejeição com 'rtapi.riders.pickup.checkout_actions_required' no TripRequest.
   */
  private deriveUuid(seed: string, salt: string): string {
    const hash = crypto.createHash('sha256').update(`${seed}:${salt}`).digest('hex');
    return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-${['8', '9', 'a', 'b'][parseInt(hash[16], 16) % 4]}${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  }

  public enrichCookiesWithTelemetry(baseCookies: string): string {
    const existingMap = new Map<string, string>();
    const pairs = (baseCookies || '').split(';').map((s) => s.trim()).filter(Boolean);

    for (const p of pairs) {
      const idx = p.indexOf('=');
      if (idx !== -1) {
        const key = p.slice(0, idx).trim();
        const val = p.slice(idx + 1).trim();
        if (key) existingMap.set(key, val);
      }
    }

    // Derive a per-account seed from the sid cookie for deterministic unique fingerprints
    let accountSeed = 'default';
    const sidVal = existingMap.get('sid');
    if (sidVal) {
      const hash = crypto.createHash('sha256').update(sidVal).digest('hex');
      accountSeed = hash.slice(0, 16);
    }

    const deviceId = this.deriveUuid(accountSeed, 'udeviceid');
    const marketingId = this.deriveUuid(accountSeed, 'marketing');
    const rateLimitId = this.deriveUuid(accountSeed, 'ratelimit');
    const obrefId = this.deriveUuid(accountSeed, 'obref');

    const seedNum = parseInt(accountSeed.slice(0, 8), 16);
    const gaClient = `${(seedNum % 9000000000) + 1000000000}`;
    const gaTs = `${1785000000 + (seedNum % 10000000)}`;
    const fbTs = `${1789370000000 + (seedNum % 100000000)}`;
    const fbRand = `${(seedNum % 900000000000000) + 100000000000000}`;

    const defaults: Record<string, string> = {
      '_udeviceid': deviceId,
      '_cc': 'AYYXE2khhr9Mj0a5CqNz0TXX',
      'marketing_vistor_id': marketingId,
      '_ga': `GA1.1.${gaClient}.${gaTs}`,
      'udi-id':
        'R27jOsG7GAKfvcILe3agoiuk92FZ11xJfae6/Xu029THMU7dgTxDn/Hc03OnBxkfh/kizf3a5rHqIMJWgVaxkET2zEpDxlad7SVYaFo3G6HMWCTz+y9z9+A6OeQpOTm/HlUFRYNnV5laD389P7NBhgfRXAQVa67OLYEU6OU56leU118tbJi2PToSSM4IVHjsok8h2hnDyEi4u6XjoushuA==VcS7LPNVdvekzvz2mTlK1A==z72j/9HZm+1N27cLJg1rb2yMvxip6wHFJzf6kzznJyw=',
      'u-cookie-prefs':
        'eyJ2ZXJzaW9uIjoxMDAsImRhdGUiOjE3ODkzNzY0NjI1NTIsImNvb2tpZUNhdGVnb3JpZXMiOlsiYWxsIl0sImltcGxpY2l0IjpmYWxzZX0%3D',
      'UBER_CONSENTMGR': `${fbTs}|consent:true`,
      '_clck': 'k5wj2u%5E2%5Eg9h%5E0%5E2448',
      '_fbp': `fb.1.${fbTs}.${fbRand}.Bg`,
      '__obref': obrefId,
      'user_city_ids': '787',
      'city_id_cookie_key': '787',
      '_yjsu_yjad': `${gaTs}.${this.deriveUuid(accountSeed, 'yjad')}`,
      'rateLimiterCookieSession': `{"rateLimitingID":"${rateLimitId}"}`,
      '_gcl_au': `1.1.${seedNum % 9999999999}.${gaTs}.-.-.${gaTs}.${(seedNum % 999999999) + 100000000}.${gaTs}.${parseInt(gaTs) + 60000}`,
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
      'isWebLogin': 'true',
    };

    for (const [key, defaultVal] of Object.entries(defaults)) {
      if (!existingMap.has(key) || !existingMap.get(key)) {
        existingMap.set(key, defaultVal);
      }
    }

    if (!existingMap.has('city_id_cookie_key')) {
      existingMap.set('city_id_cookie_key', '787');
    }
    if (!existingMap.has('user_city_ids') || existingMap.get('user_city_ids') === '[]') {
      existingMap.set('user_city_ids', '787');
    }

    return Array.from(existingMap.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  /**
   * Constrói headers web oficiais da Uber com sanitização e injeção de cookies de sessão.
   */
  private getHeaders(cookieString?: string, referer = 'https://m.uber.com/'): Record<string, string> {
    const isWww = referer.includes('www.uber.com');
    const clientSessionUuid = crypto.randomUUID();

    let deviceId: string;
    if (cookieString) {
      const match = cookieString.match(/_udeviceid=([^;]+)/);
      if (match && match[1]) {
        deviceId = match[1].trim();
      } else {
        const sidMatch = cookieString.match(/sid=([^;]+)/);
        deviceId = sidMatch ? this.deriveUuid(crypto.createHash('sha256').update(sidMatch[1]).digest('hex').slice(0, 16), 'udeviceid') : crypto.randomUUID();
      }
    } else {
      deviceId = crypto.randomUUID();
    }

    const headers: Record<string, string> = {
      'accept': '*/*',
      'accept-language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
      'content-type': 'application/json',
      'origin': isWww ? 'https://www.uber.com' : 'https://m.uber.com',
      'priority': 'u=1, i',
      'referer': referer,
      'user-agent':
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/154.0.8037.55 Mobile/15E148 Safari/604.1',
      'sec-ch-ua': '"Chromium";v="154", "Not(A:Brand";v="99", "Google Chrome";v="154"',
      'sec-ch-ua-mobile': '?1',
      'sec-ch-ua-platform': '"iOS"',
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-origin',
      'x-csrf-token': 'x',
      'x-uber-client-name': 'web-plan',
      'x-uber-rv-session-type': 'mobile_session',
      'x-uber-device': 'web',
      'x-uber-device-language': 'pt-BR',
      'x-fusion-locale-code': 'pt-BR',
      'x-uber-client-session': clientSessionUuid,
      'x-uber-device-id': deviceId,
      'x-uber-rv-initial-load-city-id': '787',
    };

    if (cookieString && cookieString.trim().length > 0) {
      let sanitized = cookieString.trim();
      if (sanitized.includes('user_city_ids=[]')) {
        sanitized = sanitized.replace(/user_city_ids=\[\]/g, 'user_city_ids=787');
      }
      if (!sanitized.includes('city_id_cookie_key')) {
        sanitized = `${sanitized}; city_id_cookie_key=787`;
      }
      headers['cookie'] = sanitized;
    }

    return headers;
  }

  /**
   * Executa o handshake SSO hop-by-hop entre auth.uber.com e m.uber.com/go/home.
   * Utiliza a sessão nativa (sid) para sincronizar e emitir novos tokens csid e jwt-session de passageiro.
   */
  public async refreshRiderSession(cookieString: string): Promise<string> {
    logger.info('[UberWebGraphQLClient] Executando handshake SSO de auto-cura em m.uber.com/go/home...');
    const http = new HttpClient(this.proxyUrl);
    const pairs = cookieString.split(';').map((p) => p.trim());
    for (const pair of pairs) {
      if (!pair) continue;
      try {
        await http.cookieJar.setCookie(`${pair}; Domain=.uber.com; Path=/`, 'https://uber.com');
        await http.cookieJar.setCookie(`${pair}; Domain=auth.uber.com; Path=/`, 'https://auth.uber.com');
        await http.cookieJar.setCookie(`${pair}; Domain=m.uber.com; Path=/`, 'https://m.uber.com');
      } catch {}
    }

    let currentUrl: string | undefined = 'https://m.uber.com/go/home';
    let hops = 0;
    while (currentUrl && hops < 8) {
      hops++;
      const res: any = await http.client.get(currentUrl, {
        headers: {
          'user-agent':
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/154.0.8037.55 Mobile/15E148 Safari/604.1',
          'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'referer': 'https://m.uber.com/',
        },
        maxRedirects: 0,
        validateStatus: () => true,
      });

      if (res.status >= 300 && res.status < 400 && res.headers?.location) {
        let loc = String(res.headers.location);
        if (loc.startsWith('/')) {
          loc = `${new URL(currentUrl).origin}${loc}`;
        }
        currentUrl = loc;
      } else {
        break;
      }
    }

    return http.getAllUberCookies();
  }

  /**
   * Executa uma operação GraphQL genérica contra https://m.uber.com/go/graphql.
   * Suporta auto-recuperação resiliente (SSO) caso a Uber retorne 302 para auth.uber.com.
   */
  private async executeGraphQL<TData, TVars>(
    cookieString: string,
    operationName: string,
    query: string,
    variables: TVars,
    onSessionRefreshed?: (refreshedCookies: string) => Promise<void>,
    referer = 'https://m.uber.com/go/home'
  ): Promise<TData> {
    logger.debug({ operationName }, '[UberWebGraphQLClient] Disparando query GraphQL...');

    const headers = this.getHeaders(cookieString, referer);

    let response = await this.http.post<{
      data?: TData;
      errors?: Array<{ message: string; extensions?: Record<string, unknown> }>;
    }>(
      this.graphqlUrl,
      {
        operationName,
        variables,
        query,
      },
      { headers, maxRedirects: 0 }
    );

    // Auto-recuperação transparente caso receba 301/302 (redirecionamento de reautenticação)
    if (response.status === 302 || response.status === 301) {
      logger.warn(
        { status: response.status, location: response.headers?.location, operationName },
        '[UberWebGraphQLClient] 302 detectado. Iniciando auto-cura via SSO em m.uber.com/go/home...'
      );

      try {
        const refreshedCookies = await this.refreshRiderSession(cookieString);
        if (refreshedCookies && (refreshedCookies.includes('csid=') || refreshedCookies.includes('sid='))) {
          const retryHeaders = this.getHeaders(refreshedCookies, referer);
          response = await this.http.post<{
            data?: TData;
            errors?: Array<{ message: string; extensions?: Record<string, unknown> }>;
          }>(
            this.graphqlUrl,
            {
              operationName,
              variables,
              query,
            },
            { headers: retryHeaders, maxRedirects: 0 }
          );

          if (response.status === 200) {
            logger.info({ operationName }, '[UberWebGraphQLClient] Auto-cura SSO completada com sucesso! Resposta 200 OK.');
            if (onSessionRefreshed) {
              await onSessionRefreshed(refreshedCookies).catch(() => {});
            }
          }
        }
      } catch (refreshErr) {
        logger.warn(
          { error: refreshErr instanceof Error ? refreshErr.message : String(refreshErr) },
          '[UberWebGraphQLClient] Falha ao tentar auto-cura SSO.'
        );
      }
    }

    if (response.status === 302 || response.status === 301) {
      const loc = response.headers.location || '';
      logger.error(
        { status: response.status, location: loc, operationName },
        '[UberWebGraphQLClient] Sessão Uber desautenticada (redirecionado para auth.uber.com).'
      );
      throw new UberWebGraphQLError(
        'Sessão da Uber expirada ou desautenticada. Necessário reautenticar a conta.',
        401
      );
    }

    if (response.status >= 400) {
      logger.error(
        { status: response.status, operationName, data: response.data },
        '[UberWebGraphQLClient] Falha HTTP na chamada GraphQL da Uber.'
      );
      throw new UberWebGraphQLError(
        `Erro HTTP ${response.status} na operação GraphQL ${operationName}.`,
        response.status
      );
    }

    if (response.data?.errors && response.data.errors.length > 0) {
      const errorMsg = response.data.errors
        .map((e) => {
          const ext = e.extensions as Record<string, any> | undefined;
          if (ext?.result?.actionParams) {
            try {
              const ap =
                typeof ext.result.actionParams === 'string'
                  ? JSON.parse(ext.result.actionParams)
                  : ext.result.actionParams;

              // 1. Extração profunda de passthroughRiskRejection (Penny Drop / Verificação de Cartão)
              const actions = Array.isArray(ap?.actions) ? ap.actions : [];
              for (const act of actions) {
                const riskRejection = act?.data?.passthroughRiskRejection;
                if (riskRejection?.serializedRiskDisplayPayload) {
                  try {
                    const rawPayload = riskRejection.serializedRiskDisplayPayload;
                    const parsedPayload = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload;
                    const body = parsedPayload?.dialog?.body;
                    if (body && typeof body === 'string') {
                      const cleanBody = body
                        .replace(/\\u003c/g, '<')
                        .replace(/\\u003e/g, '>')
                        .replace(/<[^>]*>/g, '')
                        .trim();

                      // Se contiver a mensagem de verificação com o cartão específico
                      const cardMatch = cleanBody.match(/verify your (.*?)\./i);
                      if (cardMatch && cardMatch[1]) {
                        const cardName = cardMatch[1].trim();
                        return `Para concluir seu pedido, precisamos verificar seu/sua ${cardName}. Isso leva apenas 2 minutos em média. Enviaremos 2 retenções de autorização para as quais você precisará inserir os valores exatos.`;
                      }

                      if (cleanBody.includes('To complete your order, we need to verify your')) {
                        return cleanBody
                          .replace(/To complete your order, we need to verify your/gi, 'Para concluir seu pedido, precisamos verificar seu')
                          .replace(/This takes only 2 minutes on average/gi, 'Isso leva apenas 2 minutos em média')
                          .replace(/We will send 2 authorization holds of which you?r? need to enter the exact amounts\.?/gi, 'Enviaremos 2 retenções de autorização para as quais você precisará inserir os valores exatos.');
                      }

                      return cleanBody;
                    }
                  } catch {}
                }

                // 2. Erros de pagamento padrão
                const payErr = act?.data?.paymentError?.displayPayload;
                if (payErr?.localizedErrorMessage) {
                  return payErr.localizedTitle
                    ? `${payErr.localizedTitle} - ${payErr.localizedErrorMessage}`
                    : payErr.localizedErrorMessage;
                }

                // 3. Ações de risco gerais (motor antifraude da Uber / rtapi)
                const riskErr = act?.data?.riskAction;
                const actionCode = act?.metadata?.actionCode;
                const triggeredRuleIds = collectTriggeredRuleIds(act);

                if (
                  riskErr?.errorKey === 'payment_profile_blacklisted_vehicle_view' ||
                  actionCode === 'risk_action_payment_profile_blacklisted_vehicle_view'
                ) {
                  return 'Forma de pagamento não permitida para esta categoria de veículo: A Uber restringe o uso deste cartão de débito para corridas de Moto em contas novas. Selecione a categoria UberX (carro) ou utilize um cartão na função Crédito.';
                }

                // Recusa do motor de risco — distinta de erro técnico de payload.
                // O texto original da Uber é preservado integralmente (não altera a semântica
                // do fluxo existente); os ids de regra-antifraude seguem em `details`.
                const isRiskAction =
                  (typeof actionCode === 'string' && actionCode.startsWith(RISK_ACTION_PREFIX)) ||
                  Boolean(riskErr) ||
                  triggeredRuleIds.length > 0;

                if (isRiskAction) {
                  const localized = riskErr?.localizedErrorMessage
                    ? riskErr.localizedTitle
                      ? `${riskErr.localizedTitle} - ${riskErr.localizedErrorMessage}`
                      : riskErr.localizedErrorMessage
                    : undefined;
                  return localized
                    ? `Recusa do motor de risco da Uber: ${localized}. Não é um erro técnico de payload: a Uber classificou a operação como arriscada.`
                    : `Recusa do motor de risco da Uber: ${actionCode || 'risk_action'}. Não é um erro técnico de payload: a Uber classificou a operação como arriscada.`;
                }

                if (riskErr?.localizedErrorMessage) {
                  return riskErr.localizedTitle
                    ? `${riskErr.localizedTitle} - ${riskErr.localizedErrorMessage}`
                    : riskErr.localizedErrorMessage;
                }

                // 4. Verificação de Perfil de Pagamento / Pré-autorização (Braintree, 3D Secure, OTP bancário)
                const tokenType = act?.metadata?.paymentMethodTokenType;
                const verifyProfile = act?.data?.verifyPaymentProfile;

                if (actionCode === 'verify_payment_profile' || verifyProfile !== undefined) {
                  const innerMsg =
                    verifyProfile?.displayPayload?.localizedErrorMessage ||
                    verifyProfile?.message ||
                    verifyProfile?.dialog?.body;
                  if (innerMsg && typeof innerMsg === 'string') {
                    return `A Uber solicitou verificação no cartão: ${innerMsg}`;
                  }

                  const gateway = tokenType ? ` (${tokenType.toUpperCase()})` : '';
                  return `Pré-autorização obrigatória no método de pagamento${gateway}: A Uber solicitou validação de segurança no cartão de crédito antes de liberar a corrida (ex: 3D Secure / confirmação no app do banco ou micro-autorização de teste). Não é bloqueio de conta. Confirme a liberação no banco emissor ou selecione outro cartão.`;
                }

                if (actionCode === 'authorize_payment') {
                  return 'Pré-autorização necessária: A operadora do seu cartão precisa autorizar previamente o valor da corrida antes de confirmar o chamado.';
                }

                if (actionCode === 'select_payment') {
                  return 'Forma de pagamento não aceita para esta rota: A Uber solicitou a seleção ou cadastro de um método de pagamento diferente.';
                }

                if (actionCode) {
                  return `Ação de pagamento requerida pela Uber (${actionCode}): Conclua a validação do método de pagamento para prosseguir.`;
                }
              }
            } catch {}
          }
          if (ext?.result?.subtitle) {
            return ext.result.title
              ? `${ext.result.title}: ${ext.result.subtitle}`
              : ext.result.subtitle;
          }
          if (ext?.errorKey) {
            return ext.errorKey;
          }
          if (ext?.errorCode === 'rtapi.riders.pickup.checkout_actions_required' || (e.message === 'not found' && ext?.errorCode === 'rtapi.riders.pickup.checkout_actions_required')) {
            return 'A Uber solicitou pré-autorização/verificação bancária de segurança no método de pagamento antes de autorizar a corrida (Checkout Action). Verifique o aplicativo do banco ou utilize outro cartão.';
          }
          return e.message;
        })
        .join('; ');

      const refusalDetails = extractRefusalDetails(response.data.errors);

      logger.warn(
        {
          operationName,
          errors: response.data.errors,
          parsedMessage: errorMsg,
          refusalKind: refusalDetails?.kind,
          actionCode: refusalDetails?.actionCode,
          errorKey: refusalDetails?.errorKey,
          errorCode: refusalDetails?.errorCode,
          triggeredRuleIds: refusalDetails?.triggeredRuleIds,
        },
        '[UberWebGraphQLClient] Resposta GraphQL retornou erros.'
      );
      throw new UberWebGraphQLError(
        `Erro GraphQL [${operationName}]: ${errorMsg}`,
        400,
        response.data.errors,
        undefined,
        refusalDetails
      );
    }

    if (!response.data?.data) {
      throw new UberWebGraphQLError(
        `Resposta GraphQL [${operationName}] vazia (sem campo data).`,
        response.status
      );
    }

    return response.data.data;
  }

  /**
   * Busca e autocompleta locais e endereços na Uber Places API.
   * Suporta fallback resiliente para conexão direta caso o proxy oscile ou falhe.
   */
  async searchLocations(cookieString: string, input: PudoLocationSearchInput): Promise<PudoLocationItem[]> {
    logger.info({ query: input.query }, '[UberWebGraphQLClient] Buscando endereços na Uber Places API...');

    // A busca de locais no www.uber.com/api/pudoLocationSearch utiliza referer específico da página de ride
    const headers = this.getHeaders(undefined, 'https://www.uber.com/br/pt-br/rider-home/');
    const payload = {
      latitude: input.latitude,
      longitude: input.longitude,
      query: input.query,
      type: input.type || 'PICKUP',
    };

    let response: any;
    try {
      response = await this.http.post<PudoLocationSearchResponse>(
        this.searchUrl,
        payload,
        { headers }
      );
    } catch (err: unknown) {
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        '[UberWebGraphQLClient] Falha via cliente HTTP padrão. Tentando fallback direto...'
      );
      try {
        response = await axios.post<PudoLocationSearchResponse>(
          this.searchUrl,
          payload,
          { headers, timeout: 10000, validateStatus: () => true }
        );
      } catch (directErr: unknown) {
        logger.error(
          { directErr: directErr instanceof Error ? directErr.message : String(directErr) },
          '[UberWebGraphQLClient] Falha também no fallback direto de busca de endereços.'
        );
        return [];
      }
    }

    if (!response || response.status !== 200) {
      // Se a resposta via proxy retornou status != 200, tenta uma vez direto
      try {
        const directRes = await axios.post<PudoLocationSearchResponse>(
          this.searchUrl,
          payload,
          { headers, timeout: 10000, validateStatus: () => true }
        );
        if (directRes.status === 200) {
          response = directRes;
        } else {
          logger.warn({ status: response?.status, directStatus: directRes.status }, '[UberWebGraphQLClient] Erro ao buscar endereços.');
          return [];
        }
      } catch {
        logger.warn({ status: response?.status }, '[UberWebGraphQLClient] Erro ao buscar endereços.');
        return [];
      }
    }

    const rawData = response.data?.data;
    if (Array.isArray(rawData)) {
      return rawData;
    }
    if (rawData && typeof rawData === 'object' && 'locations' in rawData && Array.isArray((rawData as any).locations)) {
      return (rawData as any).locations;
    }

    return [];
  }

  /**
   * Obtém detalhes precisos de coordenadas e endereço via loadTSPlaceDetails.
   * Suporta fallback direto caso o proxy oscile.
   */
  async getPlaceDetails(placeId: string, provider = 'uber_places', type = 'pickup') {
    logger.info({ placeId, provider }, '[UberWebGraphQLClient] Obtendo detalhes de coordenadas do local...');

    const headers = this.getHeaders(undefined, 'https://www.uber.com/br/pt-br/rider-home/');
    const payload = {
      id: placeId,
      locale: 'pt-BR',
      provider,
      type,
    };
    const placeUrl = 'https://www.uber.com/api/loadTSPlaceDetails';

    let response: any;
    try {
      response = await this.http.post<any>(placeUrl, payload, { headers });
    } catch (err: unknown) {
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        '[UberWebGraphQLClient] Falha ao carregar detalhes via proxy. Tentando fallback direto...'
      );
      try {
        response = await axios.post<any>(placeUrl, payload, { headers, timeout: 10000, validateStatus: () => true });
      } catch {
        return null;
      }
    }

    if (response?.status === 200 && response.data?.status === 'success') {
      return response.data.data;
    }

    // Tentar fallback direto se status != 200
    try {
      const directRes = await axios.post<any>(placeUrl, payload, { headers, timeout: 10000, validateStatus: () => true });
      if (directRes.status === 200 && directRes.data?.status === 'success') {
        return directRes.data.data;
      }
    } catch {}

    return null;
  }

  /**
   * Obtém os produtos disponíveis (Moto, UberX, Comfort) e Upfront Fares (Cotações).
   */
  async getProducts(
    cookieString: string,
    variables: ProductsVariables,
    onSessionRefreshed?: (refreshedCookies: string) => Promise<void>
  ): Promise<{ tiers: WebProductTier[]; defaultVVID?: number }> {
    const cleanPickup: InputCoordinate = {
      latitude: Number(variables.pickup.latitude),
      longitude: Number(variables.pickup.longitude),
    };
    const cleanDestinations: InputCoordinate[] = (variables.destinations || []).map((d) => ({
      latitude: Number(d.latitude),
      longitude: Number(d.longitude),
    }));

    const cleanVariables: ProductsVariables = {
      ...variables,
      pickup: cleanPickup,
      destinations: cleanDestinations,
    };

    logger.info(
      { pickup: cleanVariables.pickup, destinations: cleanVariables.destinations },
      '[UberWebGraphQLClient] Consultando produtos e cotação (query Products)...'
    );

    const data = await this.executeGraphQL<ProductsResponseData, ProductsVariables>(
      cookieString,
      'Products',
      PRODUCTS_QUERY,
      cleanVariables,
      onSessionRefreshed
    );

    return {
      tiers: data.products?.tiers || [],
      defaultVVID:
        typeof data.products?.defaultVVID === 'number' ? data.products.defaultVVID : undefined,
    };
  }

  /**
   * Dispara a solicitação e despacho de corrida na Uber (mutation TripRequest).
   */
  async requestTrip(
    cookieString: string,
    variables: TripRequestVariables,
    onSessionRefreshed?: (refreshedCookies: string) => Promise<void>,
    referer?: string
  ): Promise<WebTripPayload> {
    if (variables.origin?.location?.coordinate) {
      variables.origin.location.coordinate = {
        latitude: Number(variables.origin.location.coordinate.latitude),
        longitude: Number(variables.origin.location.coordinate.longitude),
      };
    }
    if (variables.origin?.rendezvous?.coordinate) {
      variables.origin.rendezvous.coordinate = {
        latitude: Number(variables.origin.rendezvous.coordinate.latitude),
        longitude: Number(variables.origin.rendezvous.coordinate.longitude),
      };
    }
    if (variables.destinations && Array.isArray(variables.destinations)) {
      variables.destinations.forEach((dest) => {
        if (dest.coordinate) {
          dest.coordinate = {
            latitude: Number(dest.coordinate.latitude),
            longitude: Number(dest.coordinate.longitude),
          };
        }
      });
    }

    logger.info(
      { vehicleViewId: variables.vehicleView.id, paymentProfileUUID: variables.payment.paymentProfileUUID },
      '[UberWebGraphQLClient] Despachando corrida na Uber (mutation TripRequest)...'
    );

    const data = await this.executeGraphQL<TripRequestResponseData, TripRequestVariables>(
      cookieString,
      'TripRequest',
      TRIP_REQUEST_MUTATION,
      variables,
      onSessionRefreshed,
      referer
    );

    const tripReq = data.tripRequest;
    if (tripReq?.errorCode || tripReq?.errorKey) {
      throw new UberWebGraphQLError(
        `Uber recusou a solicitação de corrida: [${tripReq.errorCode || tripReq.errorKey}].`,
        400,
        undefined,
        tripReq
      );
    }

    if (!tripReq || !tripReq.uuid) {
      throw new UberWebGraphQLError('TripRequest executado mas nenhum UUID de viagem foi retornado pela Uber.');
    }

    logger.info({ tripUuid: tripReq.uuid }, '[UberWebGraphQLClient] Corrida despachada com sucesso! Consultando telemetria inicial...');

    // Imediatamente após TripRequest, busca a telemetria do status da corrida
    let initialTrip: WebTripPayload | null = null;
    try {
      initialTrip = await this.getStatus(
        cookieString,
        {
          latitude: variables.origin.location.coordinate.latitude,
          longitude: variables.origin.location.coordinate.longitude,
        },
        onSessionRefreshed
      );
    } catch (err: unknown) {
      logger.warn({ err }, '[UberWebGraphQLClient] GetStatus inicial pós-despacho pendente de polling.');
    }

    if (initialTrip) {
      initialTrip.uuid = tripReq.uuid;
      return initialTrip;
    }

    return {
      uuid: tripReq.uuid,
      status: 'processing',
      clientStatus: 'Looking',
      vehicleViewId: variables.vehicleView.id,
    };
  }

  /**
   * Monitora o status e rastreamento em tempo real de uma viagem ativa (query GetStatus).
   */
  async getStatus(
    cookieString: string,
    variables: GetStatusVariables,
    onSessionRefreshed?: (refreshedCookies: string) => Promise<void>
  ): Promise<WebTripPayload | null> {
    logger.debug(variables, '[UberWebGraphQLClient] Consultando status de viagem (query GetStatus)...');

    const data = await this.executeGraphQL<GetStatusResponseData, GetStatusVariables>(
      cookieString,
      'GetStatus',
      GET_STATUS_QUERY,
      variables,
      onSessionRefreshed
    );

    const trip = data.status?.trip || (data.status?.trips && data.status.trips.length > 0 ? data.status.trips[0] : null);
    return trip || null;
  }

  /**
   * Cancela uma viagem ativa na Uber (mutation TripCancel).
   */
  async cancelTrip(
    cookieString: string,
    variables: TripCancelVariables,
    onSessionRefreshed?: (refreshedCookies: string) => Promise<void>
  ): Promise<boolean> {
    logger.info({ uuid: variables.uuid }, '[UberWebGraphQLClient] Cancelando viagem na Uber (mutation TripCancel)...');

    const data = await this.executeGraphQL<TripCancelResponseData, TripCancelVariables>(
      cookieString,
      'TripCancel',
      TRIP_CANCEL_MUTATION,
      variables,
      onSessionRefreshed
    );

    const success = data.tripCancel ?? true;
    logger.info({ uuid: variables.uuid, success }, '[UberWebGraphQLClient] Viagem cancelada.');
    return success;
  }

  /**
   * Executa a inicialização de pré-checkout em payments.uber.com (getPreCheckoutActions).
   * Essencial para registrar a intenção de checkout com o perfil de pagamento e evitar rejeições no TripRequest.
   * Extraído de passo-passo-chamando-corrida.txt.
   */
  async getPreCheckoutActions(
    cookieString: string,
    request: PreCheckoutActionsRequest,
    locationCoords: InputCoordinate
  ): Promise<PreCheckoutActionsResponse> {
    const checkoutUrl = 'https://payments.uber.com/api/getPreCheckoutActions?key=production_w0u8jzht15p89t0n&localeCode=pt-BR';
    const locationParam = encodeURIComponent(
      JSON.stringify({ latitude: locationCoords.latitude, longitude: locationCoords.longitude })
    );
    const referer = `https://payments.uber.com/modular-checkout?checkoutSessionUUID=${request.checkoutSessionUUID}&isPost=true&key=production_w0u8jzht15p89t0n&location=${locationParam}&postOrigin=https%3A%2F%2Fm.uber.com&useCaseKey=${request.useCaseKey}`;

    const headers: Record<string, string> = {
      'accept': '*/*',
      'accept-language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
      'content-type': 'application/json',
      'origin': 'https://payments.uber.com',
      'priority': 'u=1, i',
      'referer': referer,
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36',
      'sec-ch-ua': '"Not=A?Brand";v="99", "Google Chrome";v="151", "Chromium";v="151"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Windows"',
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-origin',
      'x-csrf-token': 'x',
    };

    if (cookieString && cookieString.trim().length > 0) {
      headers['cookie'] = cookieString.trim();
    }

    logger.info(
      { checkoutSessionUUID: request.checkoutSessionUUID, amountE5: request.estimatedPaymentPlan.defaultPaymentProfile.currencyAmount.amountE5 },
      '[UberWebGraphQLClient] Handshake de checkout em payments.uber.com (getPreCheckoutActions)...'
    );

    const response = await this.http.post<PreCheckoutActionsResponse>(
      checkoutUrl,
      request,
      { headers, maxRedirects: 0 }
    );

    if (response.status !== 200) {
      const location = response.headers?.location;
      logger.warn(
        { status: response.status, data: response.data, location },
        '[UberWebGraphQLClient] Falha ao registrar pré-checkout em payments.uber.com.'
      );
      throw new UberWebGraphQLError(
        `Falha no pre-checkout da Uber Payments (HTTP ${response.status}).`,
        response.status,
        undefined,
        { body: response.data, location }
      );
    }

    // Observabilidade: distingue "pré-checkout OK sem ação" de "pré-checkout OK exigindo ações".
    const body = (response.data || {}) as PreCheckoutActionsResponse;
    const actions = Array.isArray(body.actions) ? body.actions : [];
    const actionTypes = actions
      .map((action: any) => action?.type || action?.kind || action?.name || 'desconhecido')
      .slice(0, 20);

    logger.info(
      {
        checkoutSessionUUID: request.checkoutSessionUUID,
        status: response.status,
        checkoutStatus: body.status,
        actionsCount: actions.length,
        actionTypes,
      },
      '[UberWebGraphQLClient] Handshake de pré-checkout concluído com sucesso.'
    );

    return body;
  }

  /**
   * Altera ou confirma a seleção de perfil de pagamento ativo em payments.uber.com.
   */
  async postPaymentSelectorChange(
    cookieString: string,
    request: PostPaymentSelectorChangeRequest,
    locationCoords: InputCoordinate
  ): Promise<PostPaymentSelectorChangeResponse> {
    const url = 'https://payments.uber.com/api/postPaymentSelectorChange';
    const locationParam = encodeURIComponent(
      JSON.stringify({ latitude: locationCoords.latitude, longitude: locationCoords.longitude })
    );
    const referer = `https://payments.uber.com/payment-switcher?ctx=${locationParam}&isPost=true&key=production_w0u8jzht15p89t0n&layout=stretch&postOrigin=https%3A%2F%2Fm.uber.com&theme=light&useCaseKey=${request.useCaseKey}`;

    const headers: Record<string, string> = {
      'accept': '*/*',
      'content-type': 'application/json',
      'origin': 'https://payments.uber.com',
      'referer': referer,
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36',
      'sec-ch-ua': '"Google Chrome";v="153", "Not_A Brand";v="8", "Chromium";v="153"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Windows"',
      'x-csrf-token': 'x',
    };

    if (cookieString && cookieString.trim().length > 0) {
      headers['cookie'] = cookieString.trim();
    }

    logger.info(
      { selectedPaymentProfileUUID: request.selectedPaymentProfileUUID },
      '[UberWebGraphQLClient] Confirmando seleção de pagamento em payments.uber.com...'
    );

    const response = await this.http.post<PostPaymentSelectorChangeResponse>(
      url,
      request,
      { headers, maxRedirects: 0 }
    );

    if (response.status !== 200) {
      logger.warn(
        { status: response.status, data: response.data, location: response.headers?.location },
        '[UberWebGraphQLClient] Falha ao confirmar seleção de pagamento em payments.uber.com.'
      );
      throw new UberWebGraphQLError(
        `Falha no seletor de pagamento da Uber Payments (HTTP ${response.status}).`,
        response.status
      );
    }

    return response.data || {};
  }

  /**
   * Consulta venues e dados pré-viagem (GetPrePlusOnesData).
   */
  async getPrePlusOnesData(
    cookieString: string,
    variables: GetPrePlusOnesVariables,
    onSessionRefreshed?: (refreshedCookies: string) => Promise<void>
  ): Promise<GetPrePlusOnesResponseData> {
    logger.debug({ vvid: variables.vvid }, '[UberWebGraphQLClient] Consultando GetPrePlusOnesData...');

    const data = await this.executeGraphQL<GetPrePlusOnesResponseData, GetPrePlusOnesVariables>(
      cookieString,
      'GetPrePlusOnesData',
      GET_PRE_PLUS_ONES_DATA_QUERY,
      variables,
      onSessionRefreshed
    );

    return data;
  }

  /**
   * Consulta taxas e informações antes de efetuar o cancelamento (CancellationInformation).
   */
  async getCancellationInfo(
    cookieString: string,
    variables: CancellationInformationVariables,
    onSessionRefreshed?: (refreshedCookies: string) => Promise<void>
  ): Promise<CancellationInformationResponseData> {
    logger.info({ tripUUID: variables.tripUUID }, '[UberWebGraphQLClient] Consultando taxas de cancelamento (CancellationInformation)...');

    const data = await this.executeGraphQL<CancellationInformationResponseData, CancellationInformationVariables>(
      cookieString,
      'CancellationInformation',
      CANCELLATION_INFORMATION_QUERY,
      variables,
      onSessionRefreshed
    );

    return data;
  }

  /**
   * Obtém o threadUUID do chat com o motorista ativo (getThreadByTrackingInfo).
   */
  async getThreadByTrackingInfo(
    cookieString: string,
    variables: GetThreadByTrackingInfoVariables,
    onSessionRefreshed?: (refreshedCookies: string) => Promise<void>
  ): Promise<string | null> {
    logger.debug(variables, '[UberWebGraphQLClient] Buscando thread do chat da corrida...');

    const data = await this.executeGraphQL<GetThreadByTrackingInfoResponseData, GetThreadByTrackingInfoVariables>(
      cookieString,
      'getThreadByTrackingInfo',
      GET_THREAD_BY_TRACKING_INFO_QUERY,
      variables,
      onSessionRefreshed
    );

    return data.getThreadByTrackingInfo?.threadUUID || null;
  }

  /**
   * Gera a URL pública oficial assinada de compartilhamento da viagem (query ShareTrip).
   * Capturado do fluxo oficial da Uber Web ao clicar em "Compartilhar".
   */
  async shareTrip(
    cookieString: string,
    variables: ShareTripVariables,
    onSessionRefreshed?: (refreshedCookies: string) => Promise<void>
  ): Promise<string | null> {
    logger.info({ tripUUID: variables.tripUUID }, '[UberWebGraphQLClient] Solicitando URL oficial de compartilhamento (ShareTrip)...');

    const data = await this.executeGraphQL<ShareTripResponseData, ShareTripVariables>(
      cookieString,
      'ShareTrip',
      SHARE_TRIP_QUERY,
      {
        tripUUID: variables.tripUUID,
        type: variables.type || 'RIDER_SHARE',
        senderUUID: variables.senderUUID || '',
      },
      onSessionRefreshed
    );

    const shareUrl = data.shareTrip?.shareURL || null;
    if (shareUrl) {
      logger.info({ tripUUID: variables.tripUUID, shareUrl }, '[UberWebGraphQLClient] ShareTrip retornou URL pública oficial com sucesso.');
    }
    return shareUrl;
  }

  /**
   * Decodifica texto que venha potencialmente codificado em Base64 pela API da Uber.
   */
  public decodeMessageText(rawText?: string): string {
    if (!rawText) return '';
    const trimmed = rawText.trim();
    if (!trimmed.includes(' ') && /^[A-Za-z0-9+/]+={0,2}$/.test(trimmed) && trimmed.length >= 4) {
      try {
        const decoded = Buffer.from(trimmed, 'base64').toString('utf-8');
        // Se a decodificação produzir texto legível (alfanumérico/pontuação/espaços)
        if (/^[\x20-\x7E\s\u00A0-\u00FF\u0100-\u017F\u0180-\u024F\u1E00-\u1EFF]+$/u.test(decoded)) {
          return decoded;
        }
      } catch {
        // Retorna o texto original
      }
    }
    return trimmed;
  }

  /**
   * Consulta mensagens trocadas com o motorista (getThread).
   */
  async getThread(
    cookieString: string,
    variables: GetThreadVariables,
    onSessionRefreshed?: (refreshedCookies: string) => Promise<void>
  ): Promise<GetThreadResponseData> {
    logger.debug({ threadUUID: variables.request.threadUUID }, '[UberWebGraphQLClient] Lendo mensagens do chat...');

    const data = await this.executeGraphQL<GetThreadResponseData, GetThreadVariables>(
      cookieString,
      'getThread',
      GET_THREAD_QUERY,
      variables,
      onSessionRefreshed
    );

    return data;
  }

  /**
   * Envia mensagem de texto em tempo real para o motorista parceiro (mutation sendTextMessage).
   * O texto da mensagem é codificado em Base64 UTF-8 conforme captura oficial de produção.
   */
  async sendTextMessage(
    cookieString: string,
    threadUUID: string,
    clientUUID: string,
    text: string,
    onSessionRefreshed?: (refreshedCookies: string) => Promise<void>
  ): Promise<boolean> {
    const base64Text = Buffer.from(text.trim(), 'utf-8').toString('base64');
    logger.info({ threadUUID, clientUUID, textPreview: text.substring(0, 30) }, '[UberWebGraphQLClient] Enviando mensagem de texto para o motorista...');

    const variables: SendTextMessageVariables = {
      request: {
        threadUUID,
        throwOnFailure: false,
        message: {
          content: {
            contentType: 'TEXT',
            contentData: {
              text: base64Text,
            },
          },
          sender: {
            participantId: {
              participantMappedId: clientUUID,
              participantServiceType: 'UBER_RIDER_APP',
            },
          },
        },
      },
    };

    const data = await this.executeGraphQL<SendTextMessageResponseData, SendTextMessageVariables>(
      cookieString,
      'sendTextMessage',
      SEND_TEXT_MESSAGE_MUTATION,
      variables,
      onSessionRefreshed
    );

    return !!data.sendTextMessage;
  }

  /**
   * Atualiza status de mensagem para DELIVERED ou READ (mutation updateMessageStatus).
   */
  async updateMessageStatus(
    cookieString: string,
    messageUUID: string,
    threadUUID: string,
    clientUUID: string,
    messageStatus: 'DELIVERED' | 'READ' = 'READ',
    onSessionRefreshed?: (refreshedCookies: string) => Promise<void>
  ): Promise<void> {
    try {
      const variables: UpdateMessageStatusVariables = {
        request: {
          messageUUID,
          messageStatus,
          threadUUID,
          participantId: {
            participantMappedId: clientUUID,
            participantServiceType: 'UBER_RIDER_APP',
          },
        },
      };

      await this.executeGraphQL<UpdateMessageStatusResponseData, UpdateMessageStatusVariables>(
        cookieString,
        'updateMessageStatus',
        UPDATE_MESSAGE_STATUS_MUTATION,
        variables,
        onSessionRefreshed
      );
    } catch (err: unknown) {
      logger.debug(
        { messageUUID, error: err instanceof Error ? err.message : String(err) },
        '[UberWebGraphQLClient] Falha não-bloqueante em updateMessageStatus.'
      );
    }
  }

  /**
   * Cria um contato de passageiro (Bounce Guest) diretamente na Uber.
   * Utiliza a mutação oficial CreateContact capturada na sessão de produção.
   */
  async createContact(
    cookieString: string,
    variables: CreateContactVariables,
    onSessionRefreshed?: (newCookies: string) => Promise<void>
  ): Promise<UberBounceGuestItem> {
    const data = await this.executeGraphQL<CreateContactResponseData, CreateContactVariables>(
      cookieString,
      'CreateContact',
      CREATE_CONTACT_MUTATION,
      variables,
      onSessionRefreshed
    );

    if (!data?.createContact) {
      throw new UberWebGraphQLError(
        'Falha ao criar contato na Uber: resposta vazia da API',
        500
      );
    }

    return data.createContact;
  }

  /**
   * Consulta os contatos de passageiro (Bounce Guest) salvos na conta Uber.
   */
  async getContacts(
    cookieString: string,
    cityId: number = 787,
    onSessionRefreshed?: (newCookies: string) => Promise<void>
  ): Promise<UberBounceGuestItem[]> {
    const data = await this.executeGraphQL<GetContactsResponseData, GetContactsVariables>(
      cookieString,
      'GetContacts',
      GET_CONTACTS_QUERY,
      { cityId },
      onSessionRefreshed
    );

    return data?.contacts || [];
  }
}

export const uberWebGraphQLClient = new UberWebGraphQLClient(config.riderUseDirect ? 'direct' : undefined);
