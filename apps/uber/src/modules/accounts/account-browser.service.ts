import path from 'path';
import fs from 'fs';
import { BrowserContext, Page } from 'playwright';
import { logger } from '../../core/logger';
import { config } from '../../config/env';
import { accountsService } from './accounts.service';
import { stealthBrowserService } from '../../integrations/uber/browser/stealth-browser.service';

interface ActiveBrowserSession {
  context: BrowserContext;
  page: Page;
  openedAt: Date;
  syncInterval?: NodeJS.Timeout;
  lastSyncedRider?: string;
  lastSyncedWallet?: string;
  stealthProfileId?: string;
}

export class AccountBrowserService {
  private activeSessions = new Map<string, ActiveBrowserSession>();

  /**
   * Converte a string de cookies ou JSON da extensão em objetos compatíveis com context.addCookies() do Playwright.
   */
  private parseCookiesForPlaywright(cookieInput: string): Array<{
    name: string;
    value: string;
    domain: string;
    path: string;
    secure: boolean;
    httpOnly: boolean;
    sameSite: 'Lax' | 'None' | 'Strict';
    expires?: number;
  }> {
    const trimmed = cookieInput.trim();
    const cookies: Array<{
      name: string;
      value: string;
      domain: string;
      path: string;
      secure: boolean;
      httpOnly: boolean;
      sameSite: 'Lax' | 'None' | 'Strict';
      expires?: number;
    }> = [];

    // 1. Caso seja formato JSON exportado de extensões (EditThisCookie, Cookie-Editor, etc.)
    if (trimmed.startsWith('[')) {
      try {
        const jsonList = JSON.parse(trimmed);
        if (Array.isArray(jsonList)) {
          for (const item of jsonList) {
            if (!item.name || item.value === undefined) continue;

            let sameSite: 'Lax' | 'None' | 'Strict' = 'Lax';
            if (item.sameSite === 'no_restriction' || item.sameSite === 'None' || item.sameSite === 'none') {
              sameSite = 'None';
            } else if (item.sameSite === 'strict' || item.sameSite === 'Strict') {
              sameSite = 'Strict';
            }

            const domain = String(item.domain || '.uber.com');
            const expires = item.expirationDate ? Math.floor(Number(item.expirationDate)) : undefined;

            cookies.push({
              name: item.name,
              value: String(item.value),
              domain: domain.startsWith('.') ? domain : `.${domain}`,
              path: item.path || '/',
              secure: item.secure !== false,
              httpOnly: !!item.httpOnly,
              sameSite,
              expires,
            });
          }
          return cookies;
        }
      } catch (jsonErr) {
        logger.warn('[AccountBrowserService] Entrada iniciada com "[" mas falhou no JSON.parse, tentando como string de cookies.');
      }
    }

    // 2. Caso seja formato de string delimitada por ponto e vírgula
    const httpOnlyCookies = new Set([
      'sid',
      'csid',
      'jwt-session',
      'udi-dd-fjs',
      'udi-dd-aia',
      'udi-id',
      '_iidt',
      '__cf_bm',
      'user_city_ids',
      'x-uber-analytics-session-id',
    ]);

    const rawPairs = trimmed.split(';').map((p) => p.trim());
    const seenKeys = new Set<string>();

    for (const pair of rawPairs) {
      if (!pair) continue;
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) continue;

      const name = pair.substring(0, eqIdx).trim();
      const value = pair.substring(eqIdx + 1).trim();

      if (!name || seenKeys.has(name)) continue;
      seenKeys.add(name);

      const isHttpOnly = httpOnlyCookies.has(name);
      const isNoneSameSite = name === '__cf_bm' || name === '_iidt';

      // Injeção global para .uber.com
      cookies.push({
        name,
        value,
        domain: '.uber.com',
        path: '/',
        secure: true,
        httpOnly: isHttpOnly,
        sameSite: isNoneSameSite ? 'None' : 'Lax',
      });

      // Sincronização explícita para subdomínios que exigem isolamento ou SSO estrito
      if (name === 'csid' || name === 'jwt-session' || name === 'user_city_ids' || name === 'sid') {
        for (const sub of ['.www.uber.com', 'm.uber.com', 'wallet.uber.com', 'auth.uber.com', 'payments.uber.com']) {
          cookies.push({
            name,
            value,
            domain: sub,
            path: '/',
            secure: true,
            httpOnly: isHttpOnly,
            sameSite: isNoneSameSite ? 'None' : 'Lax',
          });
        }
      }
    }

    // Garante que o indicador de login web esteja presente
    if (!seenKeys.has('isWebLogin')) {
      cookies.push({
        name: 'isWebLogin',
        value: 'true',
        domain: '.uber.com',
        path: '/',
        secure: true,
        httpOnly: false,
        sameSite: 'Lax',
      });
    }

    return cookies;
  }

  /**
   * Extrai e formata cookies do contexto Playwright para formato de string 'k1=v1; k2=v2'.
   */
  public async extractUberCookieString(context: BrowserContext): Promise<{
    allUberCookies: Array<{ name: string; value: string; domain: string }>;
    cookieString: string;
    hasAuthTokens: boolean;
    hasRiderTokens: boolean;
  }> {
    try {
      const allCookies = await context.cookies();
      const uberCookies = allCookies.filter((c) => c.domain.includes('uber.com'));
      const cookieString = uberCookies.map((c) => `${c.name}=${c.value}`).join('; ');

      const hasAuthTokens = uberCookies.some((c) =>
        c.name === 'jwt-session' || c.name === 'csid' || c.name === 'sid'
      );

      const hasRiderTokens = uberCookies.some((c) =>
        (c.name === 'jwt-session' || c.name === 'csid') && (c.domain.includes('m.uber.com') || c.domain.includes('.uber.com'))
      );

      return {
        allUberCookies: uberCookies,
        cookieString,
        hasAuthTokens,
        hasRiderTokens,
      };
    } catch {
      return {
        allUberCookies: [],
        cookieString: '',
        hasAuthTokens: false,
        hasRiderTokens: false,
      };
    }
  }

  /**
   * Sincroniza cirurgicamente os cookies do navegador para o PostgreSQL.
   * Se o navegador está em m.uber.com ou contém tokens de rider, atualiza riderCookies.
   * Se está em pagamentos/wallet, atualiza walletCookies.
   * NUNCA sobrescreve os contextos entre si.
   */
  public async extractAndSyncCookies(
    accountId: string,
    context: BrowserContext,
    currentUrl?: string
  ): Promise<{ syncedRider: boolean; syncedWallet: boolean; riderCount: number; walletCount: number }> {
    const session = this.activeSessions.get(accountId);
    const { allUberCookies, cookieString, hasAuthTokens, hasRiderTokens } = await this.extractUberCookieString(context);

    if (!hasAuthTokens || !cookieString) {
      return { syncedRider: false, syncedWallet: false, riderCount: 0, walletCount: 0 };
    }

    const urlLower = (currentUrl || '').toLowerCase();
    const isWalletPage = urlLower.includes('wallet.uber.com') || urlLower.includes('payments.uber.com');
    const isRiderPage = urlLower.includes('m.uber.com') || urlLower.includes('rider') || urlLower.includes('uber.com');

    let syncedRider = false;
    let syncedWallet = false;

    // 1. Sincronização de Wallet (exclusiva para pagamentos/carteira)
    if (isWalletPage) {
      if (!session || session.lastSyncedWallet !== cookieString) {
        try {
          await accountsService.updateAccountSessionCookies(accountId, 'wallet', cookieString);
          if (session) session.lastSyncedWallet = cookieString;
          syncedWallet = true;
          logger.info(
            { accountId, totalCookies: allUberCookies.length, url: currentUrl },
            '[AccountBrowserService] 💳 Cookies de Wallet sincronizados e persistidos no PostgreSQL com sucesso!'
          );
        } catch (walletErr: unknown) {
          logger.warn(
            { accountId, error: walletErr instanceof Error ? walletErr.message : String(walletErr) },
            '[AccountBrowserService] Erro ao persistir cookies de wallet.'
          );
        }
      }
    }

    // 2. Sincronização de Rider (passageiro/corridas)
    // Executa apenas quando não estiver em página de carteira/pagamentos
    if (!isWalletPage && (isRiderPage || hasRiderTokens || hasAuthTokens)) {
      if (!session || session.lastSyncedRider !== cookieString) {
        try {
          await accountsService.updateAccountSessionCookies(accountId, 'rider', cookieString);
          if (session) session.lastSyncedRider = cookieString;
          syncedRider = true;
          logger.info(
            { accountId, totalCookies: allUberCookies.length, url: currentUrl },
            '[AccountBrowserService] 🚗 Cookies de Rider capturados e persistidos no PostgreSQL com sucesso!'
          );
        } catch (riderErr: unknown) {
          logger.warn(
            { accountId, error: riderErr instanceof Error ? riderErr.message : String(riderErr) },
            '[AccountBrowserService] Erro ao persistir cookies de rider.'
          );
        }
      }
    }

    return {
      syncedRider,
      syncedWallet,
      riderCount: syncedRider ? allUberCookies.length : 0,
      walletCount: syncedWallet ? allUberCookies.length : 0,
    };
  }

  /**
   * Força sincronização imediata dos cookies a partir da sessão ativa no navegador.
   */
  public async syncAccountCookies(accountId: string): Promise<{
    success: boolean;
    message: string;
    syncedRider?: boolean;
    syncedWallet?: boolean;
    riderCount?: number;
    walletCount?: number;
  }> {
    const session = this.activeSessions.get(accountId);
    if (!session) {
      return {
        success: false,
        message: 'Nenhum navegador aberto para esta conta no momento.',
      };
    }

    try {
      const page = session.page;
      const currentUrl = page && !page.isClosed() ? page.url() : undefined;
      const result = await this.extractAndSyncCookies(accountId, session.context, currentUrl);

      return {
        success: true,
        message: `Sincronização concluída. Rider: ${result.syncedRider ? 'Atualizado' : 'Inalterado'}, Wallet: ${result.syncedWallet ? 'Atualizado' : 'Inalterado'}.`,
        ...result,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        message: `Falha ao sincronizar cookies do navegador: ${msg}`,
      };
    }
  }

  /**
   * Abre uma sessão visual persistente do navegador com os cookies da conta injetados.
   */
  public async openAccountBrowser(
    accountId: string,
    accountEmail: string,
    cookieString?: string,
    targetUrl = 'https://m.uber.com/go/'
  ): Promise<{ success: boolean; message: string; isNewSession: boolean }> {
    logger.info({ accountId, accountEmail, targetUrl }, '[AccountBrowserService] Solicitada abertura de navegador para conta.');

    // 1. Verifica se já existe uma sessão ativa para essa conta
    const existing = this.activeSessions.get(accountId);
    if (existing) {
      try {
        if (!existing.page.isClosed()) {
          await existing.page.bringToFront();
          logger.info({ accountId }, '[AccountBrowserService] Sessão existente encontrada. Trazida para o primeiro plano.');
          return {
            success: true,
            message: `Navegador da conta ${accountEmail} já estava aberto e foi trazido para o foco.`,
            isNewSession: false,
          };
        }
      } catch {
        logger.debug({ accountId }, '[AccountBrowserService] Sessão anterior não responde, recriando contexto.');
        if (existing.syncInterval) clearInterval(existing.syncInterval);
        this.activeSessions.delete(accountId);
      }
    }

    // 2. Abre via Stealth Browser (Chrome real via CDP) para evitar detecção
    const profileId = await stealthBrowserService.acquireProfile(false);
    const stealthSession = await stealthBrowserService.startBrowser(profileId, config.proxyUrl);
    const { context, page } = stealthSession;

    // 3. Injeta os cookies da conta no contexto do browser
    if (cookieString && cookieString.trim().length > 0) {
      const parsedCookies = this.parseCookiesForPlaywright(cookieString);
      try {
        await context.addCookies(parsedCookies);
        logger.info(
          { accountId, totalCookies: parsedCookies.length },
          '[AccountBrowserService] Cookies da conta injetados com sucesso no navegador.'
        );
      } catch (cookieErr: any) {
        logger.warn(
          { accountId, error: cookieErr?.message },
          '[AccountBrowserService] Aviso ao injetar cookies no contexto do Playwright.'
        );
      }
    }

    const sessionData: ActiveBrowserSession = {
      context,
      page,
      openedAt: new Date(),
      stealthProfileId: profileId,
    };

    // Configura listeners automáticos para sincronizar cookies em cada navegação de página
    const attachPageListeners = (p: Page) => {
      p.on('load', () => {
        void this.extractAndSyncCookies(accountId, context, p.url()).catch(() => {});
      });
      p.on('domcontentloaded', () => {
        void this.extractAndSyncCookies(accountId, context, p.url()).catch(() => {});
      });
      p.on('close', () => {
        try {
          if (!context.pages().length || context.pages().length <= 1) {
            void this.extractAndSyncCookies(accountId, context, p.url()).catch(() => {});
          }
        } catch {}
      });
    };

    const pages = context.pages();
    pages.forEach(attachPageListeners);
    context.on('page', (newPage) => {
      attachPageListeners(newPage);
    });

    // Sincronização periódica suave a cada 4 segundos
    sessionData.syncInterval = setInterval(() => {
      try {
        if (!context || context.pages().length === 0) return;
        const currentUrl = page.isClosed() ? undefined : page.url();
        void this.extractAndSyncCookies(accountId, context, currentUrl).catch(() => {});
      } catch {}
    }, 4000);

    // Registra listener de fechamento para limpar o mapa em memória e parar o timer
    context.on('close', () => {
      if (sessionData.syncInterval) {
        clearInterval(sessionData.syncInterval);
      }
      if (sessionData.stealthProfileId) {
        stealthBrowserService.stopBrowser(sessionData.stealthProfileId).catch(() => {});
      }
      logger.info({ accountId }, '[AccountBrowserService] Navegador da conta foi fechado pelo usuário.');
      this.activeSessions.delete(accountId);
    });

    this.activeSessions.set(accountId, sessionData);

    // Navega em background para a URL inicial
    page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch((navErr) => {
      logger.warn({ accountId, error: navErr?.message }, '[AccountBrowserService] Falha na navegação inicial da página.');
    });

    return {
      success: true,
      message: `Navegador aberto com sucesso para a conta ${accountEmail}!`,
      isNewSession: true,
    };
  }
}

export const accountBrowserService = new AccountBrowserService();
