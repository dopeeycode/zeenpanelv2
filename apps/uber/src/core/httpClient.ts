import axios, { AxiosInstance } from 'axios';
import { createCookieAgent, HttpCookieAgent, HttpsCookieAgent } from 'http-cookie-agent/http';
import { Cookie, CookieJar } from 'tough-cookie';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { config } from '../config/env';
import { logger } from './logger';

/**
 * Normaliza qualquer formato de proxy para uma URL HTTP válida:
 * 1. "gw.dataimpulse.com:823:user:pass" -> "http://user:pass@gw.dataimpulse.com:823"
 * 2. "user:pass@host:port" -> "http://user:pass@host:port"
 * 3. "http://user:pass@host:port" -> mantido
 */
export function normalizeProxy(raw: string): string {
  if (!raw) return '';
  let trimmed = raw.trim();
  if (!trimmed) return '';

  // Remove aspas simples ou duplas ao redor da string (frequente em envs do Render/Docker)
  trimmed = trimmed.replace(/^["']+|["']+$/g, '').trim();

  if (
    !trimmed ||
    trimmed === 'direct' ||
    trimmed === 'none' ||
    trimmed === 'false' ||
    trimmed === 'null' ||
    trimmed === 'undefined'
  ) {
    return '';
  }

  // Remove protocolo temporariamente se presente para analisar o formato host:port:user:pass
  let protocol = 'http://';
  let withoutProtocol = trimmed;
  if (trimmed.startsWith('https://')) {
    protocol = 'https://';
    withoutProtocol = trimmed.slice(8);
  } else if (trimmed.startsWith('http://')) {
    withoutProtocol = trimmed.slice(7);
  }

  // Formato host:port:user:pass (ex: gw.dataimpulse.com:823:user:pass)
  const parts = withoutProtocol.split(':');
  if (parts.length === 4 && !withoutProtocol.includes('@')) {
    const [host, port, user, pass] = parts;
    return `http://${user}:${pass}@${host}:${port}`;
  }

  // Se já possui protocolo e formato válido com @
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }

  return `http://${trimmed}`;
}

/**
 * Cria uma instância segura de HttpsProxyAgent após validação e normalização da URL.
 * Se a URL for inválida ou não possuir hostname, retorna undefined para evitar
 * fallback do Node para localhost:80 (ECONNREFUSED ::1:80).
 */
export function createHttpsProxyAgent(rawProxy?: string): HttpsProxyAgent<string> | undefined {
  if (!rawProxy) return undefined;
  const norm = normalizeProxy(rawProxy);
  if (!norm) return undefined;

  try {
    const parsed = new URL(norm);
    if (parsed.hostname && parsed.hostname.length > 0) {
      return new HttpsProxyAgent(norm);
    }
  } catch (err: unknown) {
    logger.warn({ err, rawProxy }, '[createHttpsProxyAgent] URL de proxy inválida.');
  }

  return undefined;
}

/**
 * Encapsula uma instância customizada do Axios com suporte a Cookie Jar (cookies persistentes entre domínios)
 * e compatibilidade total com Proxy Residencial (HttpsProxyAgent) ou Conexão Direta nativa.
 */
export class HttpClient {
  public readonly client: AxiosInstance;
  public readonly cookieJar: CookieJar;
  public abortSignal?: AbortSignal;

  constructor(proxyUrl?: string | null, abortSignal?: AbortSignal, existingJar?: CookieJar) {
    this.cookieJar = existingJar || new CookieJar();
    this.abortSignal = abortSignal;

    let effectiveProxy: string | undefined;
    if (proxyUrl === null || proxyUrl === '' || proxyUrl === 'direct' || proxyUrl === 'none') {
      effectiveProxy = undefined;
    } else if (proxyUrl !== undefined) {
      effectiveProxy = proxyUrl.trim();
    } else {
      effectiveProxy = config.proxyUrl?.trim();
    }

    // Normalização automática de formato (suporta host:port:user:pass e http://user:pass@host:port)
    if (effectiveProxy && effectiveProxy.length > 0) {
      effectiveProxy = normalizeProxy(effectiveProxy);
    }

    let httpAgent: any;
    let httpsAgent: any;

    if (effectiveProxy && effectiveProxy.length > 0) {
      try {
        const parsed = new URL(effectiveProxy);
        if (parsed.hostname && parsed.hostname.length > 0) {
          const HttpsCookieProxyAgent = createCookieAgent(HttpsProxyAgent);
          httpsAgent = new HttpsCookieProxyAgent(effectiveProxy, {
            cookies: { jar: this.cookieJar },
          });
          httpAgent = httpsAgent;
          const masked = effectiveProxy.replace(/:[^:@]+@/, ':****@');
          logger.info(`[HttpClient] Proxy residencial configurado: ${masked}`);
        } else {
          logger.warn(`[HttpClient] Hostname do proxy vazio (${effectiveProxy}). Usando conexão direta.`);
        }
      } catch (err) {
        logger.error(`[HttpClient] Falha ao instanciar HttpsCookieProxyAgent para URL: ${effectiveProxy}`);
      }
    }

    if (!httpsAgent) {
      httpAgent = new HttpCookieAgent({ cookies: { jar: this.cookieJar } });
      httpsAgent = new HttpsCookieAgent({ cookies: { jar: this.cookieJar } });
      logger.warn('[HttpClient] AVISO: Conexão direta ativa (SEM PROXY RESIDENCIAL). No Render/Datacenter, a Uber pode bloquear cadastros com SIGNUP_OTP_FRAUD_DENIED.');
    }

    this.client = axios.create({
      timeout: 45000,
      proxy: false, // Desativa proxy nativo do Axios para permitir controle total pelo agente
      httpAgent,
      httpsAgent,
      headers: {
        'user-agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
        'accept': 'application/json, text/plain, */*',
        'accept-language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
        'sec-ch-ua': '"Not-A.Brand";v="99", "Google Chrome";v="157", "Chromium";v="157"',
        'sec-ch-ua-mobile': '?0',
        'sec-ch-ua-platform': '"macOS"',
        'sec-fetch-dest': 'empty',
        'sec-fetch-mode': 'cors',
        'sec-fetch-site': 'same-site',
      },
    });

    // Interceptor de Log para Requisições e Cancelamento Imediato via AbortSignal
    this.client.interceptors.request.use((req) => {
      if (this.abortSignal) {
        req.signal = this.abortSignal;
      }
      logger.debug({ method: req.method?.toUpperCase(), url: req.url }, '[HTTP Request]');
      return req;
    });

    // Interceptor de Log para Respostas
    this.client.interceptors.response.use(
      (res) => {
        logger.debug({ status: res.status, url: res.config.url }, '[HTTP Response]');
        return res;
      },
      (error) => {
        if (error.response) {
          if (error.response.status === 407) {
            logger.error('[HttpClient] Erro HTTP 407 (Proxy Authentication Required): O servidor de Proxy recusou a autenticação.');
          }
          logger.warn(
            { status: error.response.status, url: error.config?.url, data: error.response.data },
            '[HTTP Response Error]'
          );
        } else {
          logger.error({ message: error.message }, '[HTTP Network Error]');
        }
        return Promise.reject(error);
      }
    );
  }

  /**
   * Retorna os cookies armazenados para um determinado domínio.
   */
  public async getCookiesForUrl(url: string): Promise<string> {
    return this.cookieJar.getCookieString(url);
  }

  /**
   * Exporta a serialização JSON completa do CookieJar para preservação exata de domínios e flags.
   */
  public async exportSerializedJar(): Promise<string> {
    try {
      const json = this.cookieJar.toJSON();
      return JSON.stringify(json);
    } catch {
      return '';
    }
  }

  /**
   * Restaura o CookieJar completo a partir de uma serialização JSON de tough-cookie.
   */
  public async importSerializedJar(serialized: string | object): Promise<boolean> {
    try {
      if (!serialized) return false;
      const parsed = typeof serialized === 'string' ? JSON.parse(serialized) : serialized;
      const restored = CookieJar.fromJSON(parsed);
      (this.cookieJar as any).store = (restored as any).store;
      return true;
    } catch (err: unknown) {
      logger.warn({ err }, '[HttpClient] Falha ao desserializar CookieJar.');
      return false;
    }
  }

  /**
   * Injeta uma string bruta de cookies em todos os subdomínios essenciais da Uber no CookieJar.
   * Cria cookies com domain='uber.com' e hostOnly=false (wildcard .uber.com) para garantir
   * visibilidade em payments.uber.com, wallet.uber.com e auth.uber.com.
   */
  public async injectUberCookies(rawCookies: string): Promise<void> {
    if (!rawCookies) return;
    const pairs = rawCookies.split(';').map((s) => s.trim()).filter(Boolean);
    const subdomains = [
      'https://uber.com',
      'https://wallet.uber.com',
      'https://payments.uber.com',
      'https://auth.uber.com',
      'https://m.uber.com',
      'https://account.uber.com',
    ];

    for (const pair of pairs) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = pair.substring(0, eqIdx).trim();
      const value = pair.substring(eqIdx + 1).trim();
      if (!key) continue;

      // 1. Injeta como cookie de domínio wildcard .uber.com (hostOnly: false)
      try {
        const domainCookie = new Cookie({
          key,
          value,
          domain: 'uber.com',
          path: '/',
          hostOnly: false,
          secure: true,
          httpOnly: key === 'sid' || key.includes('jwt') || key.includes('token') || key === 'csid',
        });
        await this.cookieJar.setCookie(domainCookie, 'https://uber.com');
      } catch {}

      // 2. Injeta também para os subdomínios específicos
      for (const target of subdomains) {
        try {
          await this.cookieJar.setCookie(pair, target);
        } catch {}
      }
    }
  }

  /**
   * Helper privado para unificar e extrair cookies únicos para uma lista de URLs.
   */
  private async getCookiesForUrls(urls: string[]): Promise<string> {
    const cookieMap = new Map<string, string>();

    for (const url of urls) {
      try {
        const cookieStr = await this.cookieJar.getCookieString(url);
        if (cookieStr) {
          const pairs = cookieStr.split(';').map((p) => p.trim());
          for (const pair of pairs) {
            const eqIdx = pair.indexOf('=');
            if (eqIdx > 0) {
              const k = pair.substring(0, eqIdx).trim();
              const v = pair.substring(eqIdx + 1).trim();
              if (k && !cookieMap.has(k)) {
                cookieMap.set(k, v);
              }
            }
          }
        }
      } catch {}
    }

    return Array.from(cookieMap.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  /**
   * Retorna os cookies exclusivos de carteira e pagamentos (wallet.uber.com, payments.uber.com, auth.uber.com, uber.com).
   */
  public async getWalletCookies(): Promise<string> {
    return this.getCookiesForUrls([
      'https://wallet.uber.com',
      'https://payments.uber.com',
      'https://auth.uber.com',
      'https://uber.com',
    ]);
  }

  /**
   * Retorna os cookies exclusivos de passageiro/corridas (m.uber.com, auth.uber.com, uber.com).
   */
  public async getRiderCookies(): Promise<string> {
    return this.getCookiesForUrls([
      'https://m.uber.com',
      'https://auth.uber.com',
      'https://uber.com',
    ]);
  }

  /**
   * Retorna a lista de domínios distintos com cookies presentes no CookieJar.
   */
  public async getCookieDomains(): Promise<string[]> {
    const urls = [
      'https://m.uber.com',
      'https://wallet.uber.com',
      'https://payments.uber.com',
      'https://account.uber.com',
      'https://auth.uber.com',
      'https://uber.com',
    ];
    const domains = new Set<string>();
    for (const url of urls) {
      try {
        const cookies = await this.cookieJar.getCookies(url);
        for (const c of cookies) {
          if (c.domain) domains.add(c.domain);
        }
      } catch {}
    }
    return Array.from(domains);
  }

  /**
   * Retorna todos os cookies da Uber acumulados no jar (.uber.com, auth.uber.com, m.uber.com, account.uber.com).
   * Unifica em uma única string pronta para autenticação em requisições de Wallet e GraphQL.
   */
  public async getAllUberCookies(): Promise<string> {
    return this.getCookiesForUrls([
      'https://m.uber.com',
      'https://wallet.uber.com',
      'https://payments.uber.com',
      'https://account.uber.com',
      'https://auth.uber.com',
      'https://uber.com',
    ]);
  }
}
