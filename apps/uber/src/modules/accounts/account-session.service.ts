import { Cookie, CookieJar } from 'tough-cookie';
import { logger } from '../../core/logger';

/**
 * Estrutura de persistência permanente da sessão dual da conta Uber.
 * - walletCookies: Contexto exclusivo para carteira, cartões e pagamentos (wallet.uber.com / payments.uber.com).
 * - riderCookies: Contexto exclusivo para passageiro, cotações e corridas (m.uber.com).
 */
export interface AccountSessionPayload {
  walletCookies: string;
  riderCookies: string;
  paymentsCookies: string;
  serializedJar?: string;
}

/**
 * Escopos de host reconstruídos a partir do serializedJar (escopo real de domínio).
 * Cada escopo devolve EXATAMENTE os cookies que o navegador oficial enviaria
 * para aquele host (hostOnly do host + cookies de domínio .uber.com).
 */
export type AccountCookieScope = 'rider' | 'wallet' | 'payments';

const SCOPE_HOST_URL: Record<AccountCookieScope, string> = {
  rider: 'https://m.uber.com',
  wallet: 'https://wallet.uber.com',
  payments: 'https://payments.uber.com',
};

/**
 * Host de autenticação. No app web oficial o navegador grava `jwt-session`
 * próprio em cada host; contas criadas pelo fluxo HTTP puro só o possuem em
 * auth.uber.com. Serve como complemento (nunca como substituto) do host alvo.
 */
const SCOPE_AUTH_URL = 'https://auth.uber.com';

/**
 * Cookies que o app oficial envia no host alvo mas que o fluxo HTTP puro só
 * registra em auth.uber.com. Só estes são complementados (evita injetar cookies
 * de fluxo OAuth, como `state*`, em requisições de m/wallet/payments).
 */
const AUTH_COMPLEMENT_COOKIES = ['jwt-session', 'csid', '_csid'];

const SID_COOKIE_PATTERN = /(?:^|;\s*)sid=/;

/**
 * Hosts cujo cookie hostOnly pertence a cada contexto.
 * Usado para impedir que cookies renovados de um escopo sobrescrevam
 * cookies hostOnly de outro host (ex.: jwt-session de payments.uber.com).
 */
const CONTEXT_HOSTS: Record<'wallet' | 'rider', string[]> = {
  rider: ['m.uber.com', 'auth.uber.com'],
  wallet: ['wallet.uber.com', 'payments.uber.com', 'auth.uber.com'],
};

/**
 * AccountSessionService — Gerenciador de Sessão Dual Persistente e Isolada.
 * Garante que operações de carteira nunca toquem nos cookies de corridas,
 * e que operações de corridas nunca toquem nos cookies de pagamentos.
 */
export class AccountSessionService {
  /**
   * Converte a string descriptografada do banco em AccountSessionPayload estruturado.
   * Suporta retrocompatibilidade 100% transparente com contas legadas que possuem apenas uma string de cookies.
   */
  public static parse(decrypted: string): AccountSessionPayload {
    if (!decrypted || typeof decrypted !== 'string') {
      return { walletCookies: '', riderCookies: '', paymentsCookies: '' };
    }

    const trimmed = decrypted.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (typeof parsed === 'object' && parsed !== null) {
          const wallet = typeof parsed.walletCookies === 'string' ? parsed.walletCookies : '';
          const rider = typeof parsed.riderCookies === 'string' ? parsed.riderCookies : '';
          const payments = typeof parsed.paymentsCookies === 'string' ? parsed.paymentsCookies : '';
          const serializedJar = typeof parsed.serializedJar === 'string' ? parsed.serializedJar : undefined;
          return {
            walletCookies: wallet || payments || rider,
            riderCookies: rider || wallet,
            paymentsCookies: payments || wallet,
            serializedJar,
          };
        }
      } catch (e) {
        logger.warn('[AccountSessionService] Falha no parse JSON de sessão dual. Usando string bruta.');
      }
    }

    // Formato legado: string única de cookies serve a ambos os contextos
    return {
      walletCookies: trimmed,
      riderCookies: trimmed,
      paymentsCookies: trimmed,
    };
  }

  /**
   * Serializa o payload estruturado para persistência criptografada no banco.
   */
  public static serialize(payload: Partial<AccountSessionPayload>): string {
    const safePayload: AccountSessionPayload = {
      walletCookies: (payload.walletCookies || '').trim(),
      riderCookies: (payload.riderCookies || '').trim(),
      paymentsCookies: (payload.paymentsCookies || '').trim(),
      serializedJar: payload.serializedJar,
    };
    return JSON.stringify(safePayload);
  }

  /**
   * Obtém explicitamente os cookies do contexto solicitado ('wallet' ou 'rider').
   */
  public static getCookies(decrypted: string, context: 'wallet' | 'rider' | 'payments'): string {
    const parsed = this.parse(decrypted);
    if (context === 'wallet') {
      return parsed.walletCookies || parsed.paymentsCookies || parsed.riderCookies;
    }
    if (context === 'payments') {
      return parsed.paymentsCookies || parsed.walletCookies || parsed.riderCookies;
    }
    return parsed.riderCookies || parsed.walletCookies || parsed.paymentsCookies;
  }

  /**
   * Reconstrói os cookies com escopo real de domínio a partir do serializedJar.
   * Regra: nunca inventar cookies — se o jar não puder ser reconstruído ou não
   * possuir sessão válida (sid=), devolve string vazia para o chamador decidir
   * o fallback (strings planas legadas).
   *
   * Escopo = cookies do host alvo (m.uber.com / wallet.uber.com / payments.uber.com)
   * + cookies de auth.uber.com que NÃO existam no host alvo.
   * O app web oficial sempre entrega o host alvo com seu próprio `jwt-session`
   * (gravado pelo navegador). Contas criadas pelo fluxo HTTP puro só possuem o
   * `jwt-session` de auth.uber.com — sem esse complemento a requisição sairia
   * sem autenticação (302 para auth.uber.com).
   */
  private static buildScopedCookies(
    serializedJar: string | undefined,
    scope: AccountCookieScope
  ): string {
    if (!serializedJar) return '';

    try {
      const parsedJar = JSON.parse(serializedJar);
      const jar = CookieJar.fromJSON(parsedJar);

      const seen = new Set<string>();
      const pairs: string[] = [];

      for (const url of [SCOPE_HOST_URL[scope], SCOPE_AUTH_URL]) {
        const isAuthFallback = url === SCOPE_AUTH_URL;
        for (const cookie of jar.getCookiesSync(url)) {
          if (seen.has(cookie.key)) continue;
          if (isAuthFallback && !AUTH_COMPLEMENT_COOKIES.includes(cookie.key)) continue;
          seen.add(cookie.key);
          pairs.push(`${cookie.key}=${cookie.value}`);
        }
      }

      const cookieString = pairs.join('; ');
      if (!cookieString) return '';
      // Guarda de sessão: sem `sid=` o escopo não representa sessão autenticada.
      if (!SID_COOKIE_PATTERN.test(cookieString)) return '';
      return cookieString;
    } catch (err: unknown) {
      logger.warn({ err, scope }, '[AccountSessionService] Falha ao reconstruir cookies por escopo.');
      return '';
    }
  }

  /**
   * Obtém os cookies do escopo de host solicitado, respeitando o escopo real de domínio.
   *
   * Prioridade:
   * 1. serializedJar (escopo fiel de domínio/hostOnly) — quando disponível e com sessão válida;
   * 2. fallback: string plana legada do contexto equivalente.
   */
  public static getScopedCookies(decrypted: string, scope: AccountCookieScope): string {
    const parsed = this.parse(decrypted);
    const scoped = this.buildScopedCookies(parsed.serializedJar, scope);
    if (scoped) return scoped;

    if (scope === 'rider') {
      return parsed.riderCookies || parsed.walletCookies;
    }
    return parsed.walletCookies || parsed.riderCookies;
  }

  /**
   * Atualiza cirurgicamente apenas UM contexto, garantindo que o outro permaneça 100% intacto.
   * Ex: vincular um novo cartão atualiza walletCookies e preserva riderCookies.
   * Ex: auto-cura SSO de corridas atualiza riderCookies e preserva walletCookies.
   */
  public static updateContext(
    existingDecrypted: string,
    context: 'wallet' | 'rider',
    newCookies: string,
    serializedJar?: string
  ): string {
    const current = this.parse(existingDecrypted);
    if (context === 'wallet') {
      current.walletCookies = newCookies.trim();
    } else {
      current.riderCookies = newCookies.trim();
    }
    if (serializedJar) {
      current.serializedJar = serializedJar;
    }
    return this.serialize(current);
  }

  /**
   * Atualiza os cookies de um contexto preservando o escopo real de domínio do CookieJar.
   *
   * Usado na auto-cura SSO: os cookies renovados chegam como string plana, mas o
   * `serializedJar` (fonte da verdade do escopo) precisa acompanhar a renovação,
   * caso contrário a fase C continuaria enviando cookies expirados.
   * Cookies já existentes no jar mantêm domain/path/hostOnly originais; apenas o valor muda.
   */
  public static mergeRefreshedCookies(
    existingDecrypted: string,
    context: 'wallet' | 'rider',
    refreshedCookies: string
  ): string {
    const current = this.parse(existingDecrypted);
    const trimmed = (refreshedCookies || '').trim();

    if (current.serializedJar && trimmed) {
      try {
        const jar = CookieJar.fromJSON(JSON.parse(current.serializedJar));
        // Serializa o jar para obter a lista completa de cookies (com domain/hostOnly).
        const serializedSnapshot = jar.serializeSync() as unknown;
        const jarSnapshot = (
          typeof serializedSnapshot === 'string'
            ? JSON.parse(serializedSnapshot)
            : serializedSnapshot
        ) as {
          cookies?: Array<{
            key?: string;
            domain?: string;
            path?: string;
            hostOnly?: boolean;
            secure?: boolean;
            httpOnly?: boolean;
            expires?: string;
          }>;
        };
        const existingCookies = jarSnapshot.cookies || [];

        // Cookies renovados (string plana) indexados por nome.
        const renewed = new Map<string, string>();
        for (const pair of trimmed.split(';')) {
          const eqIdx = pair.indexOf('=');
          if (eqIdx <= 0) continue;
          const key = pair.substring(0, eqIdx).trim();
          const value = pair.substring(eqIdx + 1).trim();
          if (key) renewed.set(key, value);
        }

        // 1) Atualiza os cookies já existentes, preservando domain/path/hostOnly.
        //    Cookies hostOnly de OUTRO host não podem ser sobrescritos por cookies
        //    renovados de outro escopo (ex.: jwt-session de payments.uber.com).
        const applied = new Set<string>();
        for (const previous of existingCookies) {
          const key = previous.key;
          if (!key || !renewed.has(key)) continue;
          const domain = previous.domain || 'uber.com';
          const path = previous.path || '/';
          if (previous.hostOnly && !CONTEXT_HOSTS[context].includes(domain)) {
            continue;
          }
          try {
            jar.setCookieSync(
              new Cookie({
                key,
                value: renewed.get(key) as string,
                domain,
                path,
                hostOnly: previous.hostOnly === true,
                secure: previous.secure === true,
                httpOnly: previous.httpOnly === true,
                ...(previous.expires ? { expires: new Date(previous.expires) } : {}),
              }),
              `https://${domain}${path}`
            );
            applied.add(key);
          } catch {}
        }

        // 2) Cookies novos (ainda inexistentes no escopo) entram como domínio .uber.com.
        for (const [key, value] of renewed.entries()) {
          if (applied.has(key)) continue;
          const alreadyScoped = existingCookies.some(
            (c) =>
              c.key === key &&
              (!c.hostOnly || CONTEXT_HOSTS[context].includes(c.domain || 'uber.com'))
          );
          if (alreadyScoped) continue;
          try {
            jar.setCookieSync(
              new Cookie({
                key,
                value,
                domain: 'uber.com',
                path: '/',
                hostOnly: false,
                secure: true,
              }),
              'https://uber.com'
            );
          } catch {}
        }

        const finalSnapshot = jar.serializeSync() as unknown;
        current.serializedJar =
          typeof finalSnapshot === 'string' ? finalSnapshot : JSON.stringify(finalSnapshot);
      } catch (err: unknown) {
        logger.warn({ err }, '[AccountSessionService] Falha ao mesclar cookies renovados no CookieJar.');
      }
    }

    if (context === 'wallet') {
      current.walletCookies = trimmed;
    } else {
      current.riderCookies = trimmed;
    }

    return this.serialize(current);
  }

  /**
   * Verifica se a conta possui uma sessão autenticada válida (presença de sid=).
   */
  public static hasActiveSession(decrypted: string): boolean {
    if (!decrypted) return false;
    const parsed = this.parse(decrypted);
    return parsed.walletCookies.includes('sid=') || parsed.riderCookies.includes('sid=');
  }
}
