import { chromium, BrowserContext, Page } from 'playwright';
import { Cookie, CookieJar } from 'tough-cookie';
import { logger } from '../../../core/logger';
import { BrowserLoginResult, ISmsProvider } from '../../../core/types';
import { config } from '../../../config/env';
import { stealthBrowserService } from './stealth-browser.service';
import { BrowserSignupHelpers } from './browser-login-helpers';

export type BrowserProvider = 'adspower' | 'stealth';

export interface AdsPowerUserConfig {
  apiUrl?: string;
  apiKey?: string;
  profileId?: string;
}

/**
 * Configuração de proxy para perfis AdsPower.
 * Formato exigido pela API /api/v1/user/update e /api/v1/user/create.
 */
export interface AdsPowerProxyConfig {
  /** Software de proxy: 'no_proxy' para nenhum, 'other' para proxy genérico */
  proxy_soft: string;
  /** Protocolo do proxy: 'http', 'https' ou 'socks5' */
  proxy_type?: string;
  /** Hostname ou IP do servidor proxy */
  proxy_host?: string;
  /** Porta do servidor proxy */
  proxy_port?: string;
  /** Usuário de autenticação do proxy */
  proxy_user?: string;
  /** Senha de autenticação do proxy */
  proxy_password?: string;
}

/**
 * Parâmetros para o login via browser.
 */
export interface BrowserLoginParams {
  /** Número de telefone da conta recém-criada (com DDI, ex: "5521920273316") */
  phone: string;
  /** Senha definida durante o cadastro */
  password: string;
  /** ID da ativação SMS no Telegram bot (para capturar 2º OTP) */
  activationId: string;
  /** Provedor de SMS para capturar o OTP de login */
  smsProvider: ISmsProvider;
  /** Índice do OTP esperado (2 = segundo OTP para a mesma ativação) */
  expectedOtpIndex?: number;
}

/**
 * BrowserLoginService — Realiza login pós-cadastro via Playwright no Google Chrome real.
 */
export class BrowserLoginService {
  private proxyUrl?: string;
  private adspowerConfig?: AdsPowerUserConfig;
  private browserProvider: BrowserProvider;
  private abortSignal?: AbortSignal;
  private isAborted = false;
  private activeBrowser: any = null;
  private activeProfileId: string | null = null;
  private stealthProfileId: string | null = null;

  // Controle estático de concorrência e alocação de perfis AdsPower entre requisições
  private static activeProfilesInUse = new Set<string>();
  private static profileWaiters: Array<{
    resolve: (pid: string) => void;
    reject: (err: Error) => void;
    preferredId?: string;
  }> = [];

  private static markProfileInUse(profileId: string): void {
    BrowserLoginService.activeProfilesInUse.add(profileId);
  }

  public static releaseProfile(profileId: string): void {
    BrowserLoginService.activeProfilesInUse.delete(profileId);
    if (BrowserLoginService.profileWaiters.length > 0) {
      const waiterIdx = BrowserLoginService.profileWaiters.findIndex(
        (w) => !w.preferredId || w.preferredId === profileId
      );
      if (waiterIdx !== -1) {
        const [waiter] = BrowserLoginService.profileWaiters.splice(waiterIdx, 1);
        BrowserLoginService.activeProfilesInUse.add(profileId);
        waiter.resolve(profileId);
      }
    }
  }

  constructor(proxyUrl?: string, adspowerConfig?: AdsPowerUserConfig, abortSignal?: AbortSignal, browserProvider?: BrowserProvider) {
    this.proxyUrl = proxyUrl;
    this.adspowerConfig = adspowerConfig;
    this.browserProvider = browserProvider || 'adspower';
    this.abortSignal = abortSignal;

    if (abortSignal) {
      abortSignal.addEventListener('abort', () => {
        this.abort().catch(() => { });
      });
    }
  }

  /**
   * Interrompe imediatamente qualquer execução ativa do browser e desliga o perfil do AdsPower.
   */
  public async abort(): Promise<void> {
    this.isAborted = true;
    logger.warn('[BrowserLoginService] 🛑 Comando de parada imediata recebido! Fechando navegador e AdsPower...');
    try {
      if (this.activeBrowser) {
        await this.activeBrowser.close().catch(() => { });
        this.activeBrowser = null;
      }
    } catch { }

    if (this.activeProfileId) {
      const pid = this.activeProfileId;
      this.activeProfileId = null;
      await this.stopAdsPowerBrowser(pid).catch(() => { });
    }
    if (this.stealthProfileId) {
      const sid = this.stealthProfileId;
      this.stealthProfileId = null;
      await stealthBrowserService.stopBrowser(sid).catch(() => { });
    }
  }

  private checkAbort(): void {
    if (this.isAborted || this.abortSignal?.aborted) {
      throw new Error('PROCESSO_INTERROMPIDO_PELO_USUARIO');
    }
  }

  /**
   * Executa o login completo e captura os cookies autenticados.
   */
  async loginAndCaptureCookies(params: BrowserLoginParams): Promise<BrowserLoginResult> {
    this.checkAbort();
    const { phone, password, activationId, smsProvider, expectedOtpIndex = 2 } = params;

    // Garante que o telefone sempre contenha o DDI 55 do Brasil (ex: +5531933013458)
    const rawDigits = phone.replace(/\D/g, '');
    const phoneWithDDI = rawDigits.startsWith('55') ? rawDigits : `55${rawDigits}`;
    const phoneFormatted = `+${phoneWithDDI}`;

    logger.info({ rawPhone: phone, phoneFormatted }, '[BrowserLoginService] Iniciando login pós-cadastro via Playwright...');

    let adsPowerSession: { browser: any; context: BrowserContext; page: Page; profileId: string } | null = null;
    let browser: any;
    let context: BrowserContext | undefined;
    let page: Page;

    try {
      const screenshotsDir = './storage/screenshots';
      try {
        const fs = await import('fs');
        if (!fs.existsSync(screenshotsDir)) {
          fs.mkdirSync(screenshotsDir, { recursive: true });
        }
      } catch { }

      this.checkAbort();

      // 1. Inicializa navegador conforme o provider configurado
      if (this.browserProvider === 'stealth') {
        logger.info('[BrowserLoginService] Usando Stealth Browser (Playwright nativo)...');
        const stealthId = await stealthBrowserService.acquireProfile();
        const stealthSession = await stealthBrowserService.startBrowser(stealthId, this.proxyUrl);
        this.stealthProfileId = stealthId;
        browser = stealthSession.browser;
        context = stealthSession.context;
        page = stealthSession.page;
        this.activeBrowser = browser;
        logger.info({ profileId: stealthId }, '[BrowserLoginService] Navegador Stealth iniciado com sucesso!');
      } else {
        adsPowerSession = await this.startAdsPowerBrowser(phoneFormatted);
        if (adsPowerSession) {
          browser = adsPowerSession.browser;
          context = adsPowerSession.context;
          page = adsPowerSession.page;
          this.activeBrowser = browser;
          this.activeProfileId = adsPowerSession.profileId;
          logger.info({ profileId: adsPowerSession.profileId }, '[BrowserLoginService] Usando navegador AdsPower Anti-Detect!');
        } else {
          throw new Error(
            'AdsPower Anti-Detect é OBRIGATÓRIO para a vinculação de cartões. Não foi possível conectar ao AdsPower Local API ou a API Key foi rejeitada. Verifique se o AdsPower e o Conector (.bat) estão ativos na sua máquina.'
          );
        }
      }

      this.checkAbort();

      // 3. Navega para auth.uber.com com next_url=wallet.uber.com
      await this.safeNavigate(page, 'https://auth.uber.com/v2/?next_url=https%3A%2F%2Fwallet.uber.com%2F', {
        timeout: 45000,
        waitUntil: 'domcontentloaded',
      });
      void page.screenshot({ path: `${screenshotsDir}/browser-sync-1-initial.png` }).catch(() => { });

      this.checkAbort();

      // 4. Inicia a escuta do 2º OTP IMEDIATAMENTE antes ou junto com o envio do telefone
      logger.info({ activationId, expectedOtpIndex }, '[BrowserLoginService] ⚡ Iniciando escuta em tempo real do 2º OTP SMS...');
      const otpPromise = smsProvider.pollForSms(activationId, 90000, expectedOtpIndex);

      // 5. Preenche o telefone com injeção instantânea atômica (0ms)
      logger.info({ phone: phoneFormatted }, '[BrowserLoginService] ⚡ Preenchendo número de telefone em alta velocidade instantânea...');
      await this.fillPhoneNumber(page, phoneFormatted);
      void page.screenshot({ path: `${screenshotsDir}/browser-sync-2-phone-submitted.png` }).catch(() => { });

      // 6. DETECÇÃO INTELIGENTE DE TELA (Email OTP vs Senha Direta vs SMS OTP)
      //    Ordem de prioridade: PASSWORD > EMAIL_OTP (tem 'Mais opções') > SMS_OTP > ARKOSE > LOADING
      //    IMPORTANTE: Email OTP e SMS OTP usam inputs similares, então detectamos pelo CONTEXTO da página.
      logger.info('[BrowserLoginService] ⚡ Analisando resposta da Uber (detecção atômica de tela)...');
      let bypassViaPassword = false;
      const screenDetectionStart = Date.now();
      let hasAttemptedMoreOptions = false;

      while (Date.now() - screenDetectionStart < 15000) {
        this.checkAbort();

        // UMA ÚNICA chamada detecta TUDO de uma vez
        const screenState = await page.evaluate(() => {
          const bodyText = (document.body.innerText || '').toLowerCase();

          // 1. Senha direta? (prioridade máxima)
          const passEl = document.querySelector<HTMLInputElement>('#PASSWORD, input[type="password"], input[name="password"]');
          if (passEl && passEl.offsetParent !== null) {
            return { type: 'PASSWORD' } as const;
          }

          // 2. Email OTP? A tela de Email OTP tem:
          //    - Texto "enviado para" + email com @
          //    - Botão "Mais opções" (SMS OTP NÃO tem esse botão)
          //    - Botão "Reenviar"
          //    Detectar ANTES de SMS OTP porque os inputs OTP são similares.
          //    A presença do botão "Mais opções" é o DIFERENCIADOR definitivo.
          const allClickables = Array.from(document.querySelectorAll('button, [role="button"], a, div[role="button"], span'));
          const hasMoreOptionsBtn = allClickables.some(el => {
            const txt = (el.textContent || '').trim().toLowerCase();
            return txt === 'mais opções' || txt === 'mais opcoes' || txt === 'more options' ||
                   txt.includes('mais opções') || txt.includes('more options');
          });
          
          if (hasMoreOptionsBtn) {
            // Se tem "Mais opções", é tela de Email OTP com certeza
            return { type: 'EMAIL_WITH_MORE_OPTIONS' } as const;
          }

          // 3. SMS OTP? (se chegou aqui, não é Email OTP pois "Mais opções" não foi encontrado)
          const otpEl = document.querySelector<HTMLInputElement>('#PHONE_SMS_OTP_CODE_0, #sms-code-input-0, input[autocomplete="one-time-code"]');
          if (otpEl && otpEl.offsetParent !== null) {
            return { type: 'SMS_OTP' } as const;
          }

          // 4. Desafio Arkose / Enigma de verificação humana?
          const hasChallenge =
            bodyText.includes('protegendo sua conta') ||
            bodyText.includes('resolva este enigma') ||
            bodyText.includes('iniciar desafio') ||
            document.querySelector('#arkose, iframe[src*="arkose"], iframe[src*="funcaptcha"]') !== null;
          if (hasChallenge) {
            return { type: 'CHALLENGE_ARKOSE' } as const;
          }

          return { type: 'LOADING' } as const;
        }).catch(() => ({ type: 'LOADING' as const }));

        if (screenState.type === 'PASSWORD') {
          logger.info('[BrowserLoginService] 🔑 Tela de senha direta detectada!');
          bypassViaPassword = true;
          break;
        }

        if (screenState.type === 'SMS_OTP') {
          logger.info('[BrowserLoginService] 📱 Tela de SMS OTP detectada com sucesso.');
          break;
        }

        if (screenState.type === 'CHALLENGE_ARKOSE') {
          logger.warn('[BrowserLoginService] Desafio Arkose (Protegendo sua conta) detectado! Tentando resolver via CapSolver...');
          void page.screenshot({ path: `${screenshotsDir}/browser-sync-challenge-arkose.png` }).catch(() => {});
          const solved = await BrowserSignupHelpers.solveArkoseChallenge(page);
          if (solved) {
            logger.info('[BrowserLoginService] Arkose challenge resolvido! Continuando login...');
            void page.screenshot({ path: `${screenshotsDir}/browser-sync-arkose-solved.png` }).catch(() => {});
            await page.waitForTimeout(500);
            continue;
          }
          throw new Error('Uber apresentou desafio Arkose (Protegendo sua conta) e nao foi possivel resolver. Verifique chave CapSolver e proxy.');
        }

        if (screenState.type === 'EMAIL_WITH_MORE_OPTIONS' && !hasAttemptedMoreOptions) {
          hasAttemptedMoreOptions = true;
          logger.info('[BrowserLoginService] 📧 Tela de OTP por Email detectada! Clicando em "Mais opções" → "Senha"...');
          void page.screenshot({ path: `${screenshotsDir}/browser-sync-email-otp-detected.png` }).catch(() => {});
          
          // Tenta até 3 vezes (a UI pode ter transição/animação)
          let switched = false;
          for (let attempt = 1; attempt <= 3 && !switched; attempt++) {
            logger.info({ attempt }, '[BrowserLoginService] 🎯 Tentativa de alternar para senha via "Mais opções"...');
            switched = await this.switchToPasswordViaMoreOptions(page);
            if (!switched && attempt < 3) {
              await page.waitForTimeout(500);
            }
          }
          
          if (switched) {
            bypassViaPassword = true;
            break;
          } else {
            logger.warn('[BrowserLoginService] ⚠️ Não conseguiu alternar para senha via "Mais opções" após 3 tentativas.');
            void page.screenshot({ path: `${screenshotsDir}/browser-sync-more-options-failed.png` }).catch(() => {});
          }
        }

        await page.waitForTimeout(100);
      }

      if (bypassViaPassword) {
        logger.info('[BrowserLoginService] 🔑 Inserindo senha da conta na Uber instantaneamente...');
        await this.fillPassword(page, password);
      } else {
        // Fluxo SMS OTP convencional
        logger.info('[BrowserLoginService] Aguardando chegada do OTP SMS...');
        const otpCode = await otpPromise;
        this.checkAbort();
        logger.info({ otpCode: otpCode.slice(0, 2) + '****' }, '[BrowserLoginService] ✅ OTP SMS recebido! Inserindo imediatamente...');

        await this.waitForOtpScreen(page);
        this.checkAbort();
        await this.fillOtpCode(page, otpCode);
        void page.screenshot({ path: `${screenshotsDir}/browser-sync-4-otp-filled.png` }).catch(() => { });

        // Verifica se pede senha pós-OTP
        const needsPassword = await this.waitForPasswordScreenOrRedirect(page);
        this.checkAbort();
        if (needsPassword) {
          logger.info('[BrowserLoginService] 🔑 Tela de senha detectada pós-OTP! Preenchendo instantaneamente...');
          void page.screenshot({ path: `${screenshotsDir}/browser-sync-5-password-screen.png` }).catch(() => { });
          await this.fillPassword(page, password);
        }
      }

      // 7. Aguarda o redirect SSO até wallet.uber.com (ou www.uber.com)
      logger.info('[BrowserLoginService] Aguardando conclusão do SSO redirect...');
      await this.waitForAuthCompletion(page);

      const currentUrl = page.url();
      logger.info({ currentUrl }, '[BrowserLoginService] SSO concluído. URL atual após login.');
      void page.screenshot({ path: `${screenshotsDir}/browser-sync-6-post-sso.png` }).catch(() => { });

      // 8. Se não está no wallet, navega de forma ágil
      const isOnWallet = (() => { try { return new URL(currentUrl).hostname === 'wallet.uber.com'; } catch { return false; } })();
      if (!isOnWallet) {
        logger.info('[BrowserLoginService] Navegando para wallet.uber.com...');
        await page.goto('https://wallet.uber.com/?cmlntqp=optimized-nav-control', {
          timeout: 30000,
          waitUntil: 'domcontentloaded',
        }).catch(() => { });
        void page.screenshot({ path: `${screenshotsDir}/browser-sync-7-wallet.png` }).catch(() => { });
      }

      // 9. Navega para payments.uber.com/add para emitir csid de pagamentos
      logger.info('[BrowserLoginService] Navegando para payments.uber.com/add para emitir csid...');
      await page.goto(
        'https://payments.uber.com/add?key=production_unwbby69bu4pr20b&postOrigin=https%3A%2F%2Fwallet.uber.com&role=spender&theme=light',
        { timeout: 30000, waitUntil: 'domcontentloaded' }
      ).catch(() => { });
      void page.screenshot({ path: `${screenshotsDir}/browser-sync-8-payments.png` }).catch(() => { });

      if (!context) {
        throw new Error('[BrowserLoginService] Contexto de navegador não inicializado.');
      }
      const activeContext = context;

      // Função auxiliar para extrair string limpa de cookies de um host específico.
      // O escopo real de domínio (hostOnly vs .uber.com) é preservado no cleanJar;
      // aqui capturamos apenas o que o navegador enviaria PARA aquele host.
      const extractUberCookies = async (scopeUrl?: string): Promise<{ cookieString: string; domains: string[]; uberCount: number }> => {
        const allCookies = await activeContext.cookies();
        const domains = Array.from(new Set(allCookies.map((c: { domain: string }) => c.domain)));
        const scoped = scopeUrl
          ? await activeContext.cookies(scopeUrl)
          : allCookies.filter((c: { domain: string }) => c.domain.includes('uber.com'));
        const uberCookies = scoped.filter((c: { domain: string }) => c.domain.includes('uber.com'));
        const cookieString = uberCookies.map((c: { name: string; value: string }) => `${c.name}=${c.value}`).join('; ');
        return { cookieString, domains, uberCount: uberCookies.length };
      };

      // 10. ESTÁGIO 1: Captura imediata e isolada dos cookies de Carteira/Pagamentos
      const walletData = await extractUberCookies('https://wallet.uber.com');
      const walletCookies = walletData.cookieString;
      const paymentsData = await extractUberCookies('https://payments.uber.com');
      const paymentsCookies = paymentsData.cookieString;
      const domains = walletData.domains;

      logger.info(
        {
          walletCookiesLength: walletCookies.length,
          paymentsCookiesLength: paymentsCookies.length,
          uberCookies: walletData.uberCount,
          hasSid: walletCookies.includes('sid='),
          hasCsid: walletCookies.includes('csid='),
        },
        '[BrowserLoginService] 💳 ESTÁGIO 1 CONCLUÍDO: Cookies de Wallet/Pagamentos capturados e isolados!'
      );

      // 11. ESTÁGIO 2: Navegação para m.uber.com/go/home para inicializar a sessão de Rider/Corridas
      logger.info('[BrowserLoginService] 🚗 ESTÁGIO 2: Navegando para m.uber.com/go/home para inicializar sessão de Rider...');
      let riderCookies = '';
      try {
        await page.goto('https://m.uber.com/go/home', {
          timeout: 30000,
          waitUntil: 'networkidle',
        }).catch(() => {});
        await page.waitForURL((url) => url.hostname.includes('m.uber.com') && !url.pathname.includes('/v2'), { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(5000);

        await page.goto('https://m.uber.com/go/home', {
          timeout: 20000,
          waitUntil: 'networkidle',
        }).catch(() => {});
        await page.waitForTimeout(3000);
        void page.screenshot({ path: `${screenshotsDir}/browser-sync-9-rider-go.png` }).catch(() => { });

        const riderData = await extractUberCookies('https://m.uber.com');
        riderCookies = riderData.cookieString;

        logger.info(
          {
            riderCookiesLength: riderCookies.length,
            hasSid: riderCookies.includes('sid='),
            hasCsid: riderCookies.includes('csid='),
            hasJwt: riderCookies.includes('jwt-session='),
          },
          '[BrowserLoginService] 🚗 ESTÁGIO 2 CONCLUÍDO: Sessão e cookies de Rider capturados com sucesso!'
        );
      } catch (riderNavErr: unknown) {
        logger.warn(
          { err: riderNavErr instanceof Error ? riderNavErr.message : String(riderNavErr) },
          '[BrowserLoginService] Aviso na navegação para m.uber.com/go/ (usando fallback seguro)...'
        );
        riderCookies = walletCookies;
      }

      // 12. Constrói um CookieJar virgem, puro e autêntico 100% originário do AdsPower
      const cleanJar = new CookieJar();
      const allFinalCookies = await activeContext.cookies();
      const uberCookies = allFinalCookies.filter((c: { domain: string }) => c.domain.includes('uber.com'));

      for (const pwCookie of uberCookies) {
        try {
          const cleanDomain = pwCookie.domain.replace(/^\./, '');
          const isWildcard = pwCookie.domain.startsWith('.') || cleanDomain === 'uber.com';
          const cookieInstance = new Cookie({
            key: pwCookie.name,
            value: pwCookie.value,
            domain: cleanDomain,
            path: pwCookie.path || '/',
            hostOnly: !isWildcard,
            secure: !!pwCookie.secure,
            httpOnly: !!pwCookie.httpOnly,
            // CRÍTICO: Nunca passar expires: undefined, pois o toJSON() do tough-cookie tenta chamar .toISOString()
            ...(pwCookie.expires && pwCookie.expires > 0 && !isNaN(pwCookie.expires)
              ? { expires: new Date(pwCookie.expires * 1000) }
              : {}),
          });
          const targetUrl = `https://${cleanDomain}${pwCookie.path || '/'}`;
          await cleanJar.setCookie(cookieInstance, targetUrl);
        } catch {}
      }

      let serializedJar = '';
      try {
        serializedJar = JSON.stringify(cleanJar.toJSON());
      } catch (serErr) {
        logger.warn({ serErr }, '[BrowserLoginService] Falha ao serializar cleanJar toJSON.');
      }

      if (this.stealthProfileId) {
        await stealthBrowserService.stopBrowser(this.stealthProfileId).catch(() => {});
        this.stealthProfileId = null;
      } else {
        await browser.close();
        if (adsPowerSession) {
          await this.stopAdsPowerBrowser(adsPowerSession.profileId);
        }
      }

      return {
        success: true,
        cookies: riderCookies || walletCookies,
        walletCookies,
        paymentsCookies,
        riderCookies,
        serializedJar,
        domains,
      };

    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      logger.error({ error: errorMsg }, '[BrowserLoginService] Falha no login via browser.');

      if (this.stealthProfileId) {
        await stealthBrowserService.stopBrowser(this.stealthProfileId).catch(() => {});
        this.stealthProfileId = null;
      } else {
        try {
          if (context) {
            const b = context.browser();
            if (b) await b.close();
          }
        } catch { }
        if (adsPowerSession) {
          await this.stopAdsPowerBrowser(adsPowerSession.profileId).catch(() => { });
        }
      }

      return {
        success: false,
        cookies: '',
        domains: [],
        error: errorMsg,
      };
    }
  }

  /**
   * Executa o CADASTRO COMPLETO + captura de cookies dentro do AdsPower (perfil iOS).
   * Fluxo: m.uber.com/signup → telefone → 1º OTP SMS → email → senha → nome → termos → wallet → payments → rider
   * Elimina device mismatch: conta nasce e vive no mesmo fingerprint/proxy/sessão.
   */
  async signupAndCaptureCookies(params: {
    phone: string;
    password: string;
    firstName: string;
    lastName: string;
    email: string;
    emailPassword: string;
    activationId: string;
    smsProvider: ISmsProvider;
  }): Promise<BrowserLoginResult> {
    this.checkAbort();
    const { phone, password, firstName, lastName, email, emailPassword, activationId, smsProvider } = params;

    const rawDigits = phone.replace(/\D/g, '');
    const phoneWithDDI = rawDigits.startsWith('55') ? rawDigits : `55${rawDigits}`;
    const phoneFormatted = `+${phoneWithDDI}`;

    const providerLabel = this.browserProvider === 'stealth' ? 'Stealth Browser' : 'AdsPower iOS';
    logger.info({ rawPhone: phone, phoneFormatted, email, provider: this.browserProvider }, `[BrowserLoginService] Iniciando CADASTRO COMPLETO via ${providerLabel}...`);

    let adsPowerSession: { browser: any; context: BrowserContext; page: Page; profileId: string } | null = null;
    let browser: any;
    let context: BrowserContext | undefined;
    let page: Page;

    try {
      const screenshotsDir = './storage/screenshots';
      try {
        const fs = await import('fs');
        if (!fs.existsSync(screenshotsDir)) {
          fs.mkdirSync(screenshotsDir, { recursive: true });
        }
      } catch { }

      this.checkAbort();

      // 1. Inicializa navegador conforme o provider configurado
      if (this.browserProvider === 'stealth') {
        logger.info('[BrowserLoginService] Usando Stealth Browser (Playwright nativo) para cadastro...');
        const stealthId = await stealthBrowserService.acquireProfile();
        const stealthSession = await stealthBrowserService.startBrowser(stealthId, this.proxyUrl);
        this.stealthProfileId = stealthId;
        browser = stealthSession.browser;
        context = stealthSession.context;
        page = stealthSession.page;
        this.activeBrowser = browser;
        logger.info({ profileId: stealthId }, '[BrowserLoginService] Navegador Stealth iniciado para cadastro!');
      } else {
        adsPowerSession = await this.startAdsPowerBrowser(phoneFormatted);
        if (adsPowerSession) {
          browser = adsPowerSession.browser;
          context = adsPowerSession.context;
          page = adsPowerSession.page;
          this.activeBrowser = browser;
          this.activeProfileId = adsPowerSession.profileId;
          logger.info({ profileId: adsPowerSession.profileId }, '[BrowserLoginService] Usando navegador AdsPower iOS Anti-Detect!');
        } else {
          throw new Error('AdsPower Anti-Detect iOS é OBRIGATÓRIO para cadastro. Verifique API Key e Conector.');
        }
      }

      this.checkAbort();

      // 2. Navega para página de cadastro mobile (m.uber.com/signup)
      await this.safeNavigate(page, 'https://m.uber.com/signup', {
        timeout: 45000,
        waitUntil: 'domcontentloaded',
      });
      void page.screenshot({ path: `${screenshotsDir}/browser-signup-1-signup-page.png` }).catch(() => { });

      this.checkAbort();

      // 3. Inicia escuta do 1º OTP IMEDIATAMENTE
      logger.info({ activationId }, '[BrowserLoginService] ⚡ Iniciando escuta do 1º OTP SMS...');
      const otp1Promise = smsProvider.pollForSms(activationId, 120000, 1);

      // 4. Preenche telefone
      logger.info({ phone: phoneFormatted }, '[BrowserLoginService] ⚡ Preenchendo número de telefone...');
      await this.fillPhoneNumber(page, phoneFormatted);
      void page.screenshot({ path: `${screenshotsDir}/browser-signup-2-phone-submitted.png` }).catch(() => { });

      // 5. Aguarda tela de OTP e preenche 1º OTP
      logger.info('[BrowserLoginService] Aguardando tela de SMS OTP...');
      await this.waitForOtpScreen(page);
      this.checkAbort();

      const otp1 = await otp1Promise;
      logger.info({ otp1: otp1.slice(0, 2) + '****' }, '[BrowserLoginService] ✅ 1º OTP SMS recebido! Inserindo...');
      await this.fillOtpCode(page, otp1);
      void page.screenshot({ path: `${screenshotsDir}/browser-signup-3-otp1-filled.png` }).catch(() => { });

      // 6. LOOP DINÂMICO DE TELAS DO CADASTRO (State-Driven Browser Signup Loop)
      // Baseado nas telas reais capturadas em elements.html (EMAIL_PROGRESSIVE, FULL_NAME_PROGRESSIVE, LEGAL)
      logger.info('[BrowserLoginService] 🔄 Iniciando loop dinâmico de telas pós-OTP...');
      const MAX_SIGNUP_STEPS = 16;
      let emailFilled = false;
      let nameFilled = false;
      let legalAccepted = false;
      let passwordFilled = false;

      for (let stepIndex = 1; stepIndex <= MAX_SIGNUP_STEPS; stepIndex++) {
        this.checkAbort();

        // Checa se já redirecionou para wallet ou área logada
        const isDone = await BrowserSignupHelpers.waitForSignupCompletion(page, 500);
        if (isDone) {
          logger.info('[BrowserLoginService] 🎉 Redirect de cadastro concluído com sucesso!');
          break;
        }

        // Detecta tela atual com os seletores oficiais
        const currentScreen = await BrowserSignupHelpers.detectCurrentScreen(page);
        logger.info({ stepIndex, currentScreen }, '[BrowserLoginService] 🖥️ Estado atual da tela de cadastro.');

        if (currentScreen === 'EMAIL') {
          logger.info({ email, attempt: stepIndex }, '[BrowserLoginService] Preenchendo tela de e-mail (EMAIL_PROGRESSIVE)...');
          const ok = await BrowserSignupHelpers.fillEmailInput(page, email);
          if (ok) emailFilled = true;
          void page.screenshot({ path: `${screenshotsDir}/browser-signup-email.png` }).catch(() => {});
          await page.waitForTimeout(200);
        } else if (currentScreen === 'FULL_NAME') {
          logger.info({ firstName, lastName, attempt: stepIndex }, '[BrowserLoginService] Preenchendo tela de nome (FULL_NAME_PROGRESSIVE)...');
          const ok = await BrowserSignupHelpers.fillFullName(page, firstName, lastName);
          if (ok) nameFilled = true;
          void page.screenshot({ path: `${screenshotsDir}/browser-signup-fullname.png` }).catch(() => {});
          await page.waitForTimeout(200);
        } else if (currentScreen === 'LEGAL') {
          logger.info('[BrowserLoginService] Aceitando termos legais (LEGAL / SIGN_UP)...');
          const ok = await BrowserSignupHelpers.acceptLegalTerms(page);
          if (ok) legalAccepted = true;
          void page.screenshot({ path: `${screenshotsDir}/browser-signup-legal.png` }).catch(() => {});
          await page.waitForTimeout(300);
        } else if (currentScreen === 'PASSWORD' && !passwordFilled) {
          logger.info('[BrowserLoginService] Preenchendo tela de senha...');
          await this.fillPassword(page, emailPassword);
          passwordFilled = true;
          void page.screenshot({ path: `${screenshotsDir}/browser-signup-password.png` }).catch(() => {});
          await page.waitForTimeout(200);
        } else if (currentScreen === 'SMS_OTP') {
          logger.info('[BrowserLoginService] Tela de OTP detectada no loop.');
          await BrowserSignupHelpers.fillOtpDigits(page, otp1);
          await page.waitForTimeout(300);
        } else if (currentScreen === 'COMPLETED') {
          logger.info('[BrowserLoginService] ✅ Cadastro concluído!');
          break;
        } else if (currentScreen === 'ARKOSE_CHALLENGE') {
          logger.warn('[BrowserLoginService] Arkose Labs "Protegendo sua conta" detectado! Resolvendo via CapSolver...');
          void page.screenshot({ path: `${screenshotsDir}/browser-signup-arkose-challenge.png` }).catch(() => {});
          const solved = await BrowserSignupHelpers.solveArkoseChallenge(page);
          if (!solved) {
            logger.error('[BrowserLoginService] Falha ao resolver Arkose challenge via CapSolver.');
            throw new Error('Uber apresentou desafio Arkose (Protegendo sua conta) e nao foi possivel resolver automaticamente. Verifique a chave CapSolver e o proxy.');
          }
          void page.screenshot({ path: `${screenshotsDir}/browser-signup-arkose-solved.png` }).catch(() => {});
          await page.waitForTimeout(500);
        } else if (currentScreen === 'BLOCKED_403') {
          logger.error('[BrowserLoginService] Uber bloqueou o cadastro com modal 403 (Falha na solicitacao / Risco).');
          void page.screenshot({ path: `${screenshotsDir}/browser-signup-blocked-403.png` }).catch(() => {});
          throw new Error('Uber recusou a solicitacao com erro 403 (Falha na solicitacao). Verifique o proxy ou utilize novo fingerprint.');
        } else {
          // Se a tela não for reconhecida imediatamente ou estiver em transição
          await page.waitForTimeout(300);
        }

        // Se já aceitou termos legais, aguarda conclusão final
        if (legalAccepted) {
          const completedAfterLegal = await BrowserSignupHelpers.waitForSignupCompletion(page, 15000);
          if (completedAfterLegal) break;
        }
      }
      this.checkAbort();

      // Checa se o cadastro de fato concluiu ou se os termos foram aceitos
      const isSignupDone = await BrowserSignupHelpers.waitForSignupCompletion(page, 3000);
      if (!isSignupDone && !legalAccepted) {
        logger.error('[BrowserLoginService] ❌ Cadastro não foi concluído dentro do limite de tentativas.');
        throw new Error('Cadastro não foi finalizado pela Uber (interrompido antes dos termos legais ou redirect).');
      }

      // 14. Navega para wallet.uber.com (garante sessão de wallet)
      logger.info('[BrowserLoginService] Navegando para wallet.uber.com...');
      await this.safeNavigate(page, 'https://wallet.uber.com/?cmlntqp=optimized-nav-control', {
        timeout: 30000,
        waitUntil: 'domcontentloaded',
      });
      void page.screenshot({ path: `${screenshotsDir}/browser-signup-8-wallet.png` }).catch(() => { });

      // 15. Verifica RAPIDAMENTE se precisa de 2º OTP (máx 3s de checagem)
      const needsOtp2 = await page.evaluate(() => {
        const otpEl = document.querySelector('#PHONE_SMS_OTP-0, [data-baseweb="pin-code"]');
        const loginForm = document.querySelector('#PHONE_NUMBER_or_EMAIL_ADDRESS, input[type="tel"]');
        return !!(otpEl || loginForm);
      }).catch(() => false);

      if (needsOtp2) {
        logger.info('[BrowserLoginService] ⚡ Tela de login/OTP detectada na wallet. Aguardando 2º OTP...');
        try {
          const otp2Promise = smsProvider.pollForSms(activationId, 30000, 2);
          await this.waitForOtpScreen(page);
          const otp2 = await otp2Promise;
          logger.info({ otp2: otp2.slice(0, 2) + '****' }, '[BrowserLoginService] ✅ 2º OTP SMS recebido! Inserindo...');
          await this.fillOtpCode(page, otp2);
          const needsPassword = await this.waitForPasswordScreenOrRedirect(page);
          if (needsPassword) {
            await this.fillPassword(page, emailPassword);
          }
        } catch {
          logger.info('[BrowserLoginService] 2º OTP não recebido a tempo ou não necessário.');
        }
      } else {
        logger.info('[BrowserLoginService] ✅ Sessão já ativa na wallet. 2º OTP não necessário.');
      }

      // 17. Navega para payments.uber.com/add para emitir csid
      logger.info('[BrowserLoginService] Navegando para payments.uber.com/add para emitir csid...');
      await page.goto(
        'https://payments.uber.com/add?key=production_unwbby69bu4pr20b&postOrigin=https%3A%2F%2Fwallet.uber.com&role=spender&theme=light',
        { timeout: 30000, waitUntil: 'domcontentloaded' }
      ).catch(() => { });
      void page.screenshot({ path: `${screenshotsDir}/browser-signup-9-payments.png` }).catch(() => { });

      // 18. Navega para m.uber.com/go/home para inicializar sessão de Rider e gerar telemetria
      logger.info('[BrowserLoginService] Navegando para m.uber.com/go/home para sessão Rider...');
      await page.goto('https://m.uber.com/go/home', {
        timeout: 30000,
        waitUntil: 'networkidle',
      }).catch(() => {});
      await page.waitForURL((url) => url.hostname.includes('m.uber.com') && !url.pathname.includes('/v2'), { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(5000);

      // Visita adicional para garantir geração dos cookies de telemetria WAF
      await page.goto('https://m.uber.com/go/home', {
        timeout: 20000,
        waitUntil: 'networkidle',
      }).catch(() => {});
      await page.waitForTimeout(3000);
      void page.screenshot({ path: `${screenshotsDir}/browser-signup-10-rider-go.png` }).catch(() => { });

      if (!context) {
        throw new Error('[BrowserLoginService] Contexto de navegador não inicializado.');
      }
      const activeContext = context;

      // 19. Extrai cookies por escopo (igual ao loginAndCaptureCookies)
      const extractUberCookies = async (scopeUrl?: string): Promise<{ cookieString: string; domains: string[]; uberCount: number }> => {
        const allCookies = await activeContext.cookies();
        const domains = Array.from(new Set(allCookies.map((c: { domain: string }) => c.domain)));
        const scoped = scopeUrl
          ? await activeContext.cookies(scopeUrl)
          : allCookies.filter((c: { domain: string }) => c.domain.includes('uber.com'));
        const uberCookies = scoped.filter((c: { domain: string }) => c.domain.includes('uber.com'));
        const cookieString = uberCookies.map((c: { name: string; value: string }) => `${c.name}=${c.value}`).join('; ');
        return { cookieString, domains, uberCount: uberCookies.length };
      };

      // ESTÁGIO 1: Wallet + Payments
      const walletData = await extractUberCookies('https://wallet.uber.com');
      const walletCookies = walletData.cookieString;
      const paymentsData = await extractUberCookies('https://payments.uber.com');
      const paymentsCookies = paymentsData.cookieString;
      const domains = walletData.domains;

      logger.info(
        {
          walletCookiesLength: walletCookies.length,
          paymentsCookiesLength: paymentsCookies.length,
          uberCookies: walletData.uberCount,
          hasSid: walletCookies.includes('sid='),
          hasCsid: walletCookies.includes('csid='),
        },
        '[BrowserLoginService] 💳 ESTÁGIO 1: Cookies Wallet/Pagamentos capturados!'
      );

      // ESTÁGIO 2: Rider
      const riderData = await extractUberCookies('https://m.uber.com');
      const riderCookies = riderData.cookieString;

      const telemetryKeys = ['_udeviceid', 'udi-fingerprint', 'udi-dd-aia', 'udi-dd-fjs', '_iidt', '_vid_t', 'udi-id', '_cc', '_ga', '_fbp'];
      const capturedTelemetry = telemetryKeys.filter(k => riderCookies.includes(`${k}=`));
      const missingTelemetry = telemetryKeys.filter(k => !riderCookies.includes(`${k}=`));

      logger.info(
        {
          riderCookiesLength: riderCookies.length,
          hasSid: riderCookies.includes('sid='),
          hasCsid: riderCookies.includes('csid='),
          hasJwt: riderCookies.includes('jwt-session='),
          capturedTelemetry,
          missingTelemetry,
          telemetryCoverage: `${capturedTelemetry.length}/${telemetryKeys.length}`,
        },
        '[BrowserLoginService] ESTÁGIO 2: Cookies Rider capturados!'
      );

      // 20. Constrói CookieJar puro do AdsPower
      const cleanJar = new CookieJar();
      const allFinalCookies = await activeContext.cookies();
      const uberCookies = allFinalCookies.filter((c: { domain: string }) => c.domain.includes('uber.com'));

      for (const pwCookie of uberCookies) {
        try {
          const cleanDomain = pwCookie.domain.replace(/^\./, '');
          const isWildcard = pwCookie.domain.startsWith('.') || cleanDomain === 'uber.com';
          const cookieInstance = new Cookie({
            key: pwCookie.name,
            value: pwCookie.value,
            domain: cleanDomain,
            path: pwCookie.path || '/',
            hostOnly: !isWildcard,
            secure: !!pwCookie.secure,
            httpOnly: !!pwCookie.httpOnly,
            ...(pwCookie.expires && pwCookie.expires > 0 && !isNaN(pwCookie.expires)
              ? { expires: new Date(pwCookie.expires * 1000) }
              : {}),
          });
          const targetUrl = `https://${cleanDomain}${pwCookie.path || '/'}`;
          await cleanJar.setCookie(cookieInstance, targetUrl);
        } catch { }
      }

      let serializedJar = '';
      try {
        serializedJar = JSON.stringify(cleanJar.toJSON());
      } catch (serErr) {
        logger.warn({ serErr }, '[BrowserLoginService] Falha ao serializar cleanJar toJSON.');
      }

      try { await browser.close(); } catch {}
      if (adsPowerSession) {
        await this.stopAdsPowerBrowser(adsPowerSession.profileId).catch(() => {});
      }
      if (this.stealthProfileId) {
        await stealthBrowserService.stopBrowser(this.stealthProfileId).catch(() => {});
        this.stealthProfileId = null;
      }

      return {
        success: true,
        cookies: riderCookies || walletCookies,
        walletCookies,
        paymentsCookies,
        riderCookies,
        serializedJar,
        domains,
      };

    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      logger.error({ error: errorMsg }, '[BrowserLoginService] Falha no cadastro via browser.');

      try {
        if (context) {
          const b = context.browser();
          if (b) await b.close();
        }
      } catch { }

      if (adsPowerSession) {
        await this.stopAdsPowerBrowser(adsPowerSession.profileId).catch(() => { });
      }
      if (this.stealthProfileId) {
        await stealthBrowserService.stopBrowser(this.stealthProfileId).catch(() => {});
        this.stealthProfileId = null;
      }

      return {
        success: false,
        cookies: '',
        domains: [],
        error: errorMsg,
      };
    }
  }

  // ==========================================
  // INTEGRAÇÃO ADSPOWER ANTI-DETECT BROWSER
  // ==========================================

  /**
   * Obtém a configuração ativa do AdsPower (configuração do usuário > fallback global).
   */
  private getAdsPowerConfig(): { apiUrl: string; apiKey?: string; profileId?: string } {
    return {
      apiUrl: (this.adspowerConfig?.apiUrl || config.adspower?.apiUrl || 'http://127.0.0.1:50325').replace(/\/+$/, ''),
      apiKey: this.adspowerConfig?.apiKey || config.adspower?.apiKey,
      profileId: this.adspowerConfig?.profileId || config.adspower?.profileId,
    };
  }

  /**
   * Inicializa uma sessão de navegador via AdsPower Local API.
   * Conecta o Playwright via CDP no WebSocket exposto pelo AdsPower.
   */
  private async startAdsPowerBrowser(accountPhone?: string): Promise<{ browser: any; context: BrowserContext; page: Page; profileId: string } | null> {
    const apConfig = this.getAdsPowerConfig();
    if (!apConfig.apiKey) return null;

    try {
      const axios = (await import('axios')).default;
      const headers: Record<string, string> = {
        Authorization: `Bearer ${apConfig.apiKey}`,
        'Bypass-Tunnel-Reminder': 'true',
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
      };
      let apiUrl = apConfig.apiUrl.trim();
      if (!apiUrl.startsWith('http://') && !apiUrl.startsWith('https://')) {
        apiUrl = `https://${apiUrl}`;
      }

      // Valida que apiUrl é uma URL válida antes de qualquer chamada HTTP
      try {
        new URL(apiUrl);
      } catch {
        logger.error(
          { apiUrl, hasApiKey: !!apConfig.apiKey },
          '[BrowserLoginService] ❌ apiUrl inválida ou vazia. Certifique-se de que o Conector (.bat) está aberto e o painel foi sincronizado.'
        );
        return null;
      }

      logger.info(
        { apiUrl, hasApiKey: !!apConfig.apiKey, profileId: apConfig.profileId },
        '[BrowserLoginService] 🔍 Conectando ao AdsPower...'
      );

      // Soft health-check: apenas loga aviso se o túnel estiver lento/inacessível.
      // NÃO faz fallback para 127.0.0.1 — em produção (Render) não há AdsPower local.
      if (apiUrl !== 'http://127.0.0.1:50325') {
        try {
          await axios.get(`${apiUrl}/status`, { headers, timeout: 5000 });
        } catch (healthErr: unknown) {
          const healthMsg = healthErr instanceof Error ? healthErr.message : String(healthErr);
          logger.warn(
            { apiUrl, error: healthMsg },
            '[BrowserLoginService] ⚠️ Health-check do túnel falhou, mas continuando com a URL configurada.'
          );
          // Não aborta aqui: o túnel pode responder às requests reais mesmo com health-check lento
        }
      }

      // 1. Resolução do Proxy Residencial para o perfil do AdsPower (OBRIGATÓRIO)
      const effectiveProxy = this.proxyUrl || config.proxyUrl;
      if (!effectiveProxy || !effectiveProxy.trim()) {
        throw new Error(
          'PROXY_URL residencial é OBRIGATÓRIA para automação com AdsPower e não foi encontrada configurada no ambiente.'
        );
      }

      let cleanProxyRecord: Record<string, string>;
      try {
        cleanProxyRecord = this.parseAdsPowerProxyConfig(effectiveProxy);
      } catch (proxyParseErr: unknown) {
        const parseMsg = proxyParseErr instanceof Error ? proxyParseErr.message : String(proxyParseErr);
        logger.error(
          { error: parseMsg, maskedProxy: effectiveProxy.replace(/:[^:@]+@/, ':****@') },
          '[BrowserLoginService] ❌ Erro ao processar PROXY_URL para AdsPower.'
        );
        throw new Error(`Configuração de Proxy Residencial inválida: ${parseMsg}`);
      }

      const user_proxy_config: AdsPowerProxyConfig = {
        proxy_soft: 'other',
        proxy_type: cleanProxyRecord.proxy_type as any,
        proxy_host: cleanProxyRecord.proxy_host,
        proxy_port: cleanProxyRecord.proxy_port,
        ...(cleanProxyRecord.proxy_user ? { proxy_user: cleanProxyRecord.proxy_user } : {}),
        ...(cleanProxyRecord.proxy_password ? { proxy_password: cleanProxyRecord.proxy_password } : {}),
      };

      logger.info(
        {
          host: user_proxy_config.proxy_host,
          port: user_proxy_config.proxy_port,
          type: user_proxy_config.proxy_type,
          hasCredentials: !!user_proxy_config.proxy_user,
        },
        '[BrowserLoginService] 🌐 Proxy residencial OBRIGATÓRIO configurado para o perfil AdsPower.'
      );

      // 2. Alocação e Reset Inteligente de Perfil (NUNCA EXCLUI PERFIS)
      // Se houver perfil existente, reseta e reutiliza; se não houver perfil nenhum, cria um inicial.
      let profileId: string | null = null;
      try {
        profileId = await this.acquireAndResetProfile(apiUrl, headers, user_proxy_config, accountPhone);
      } catch (acquireErr: unknown) {
        const errMsg = acquireErr instanceof Error ? acquireErr.message : String(acquireErr);
        logger.error({ error: errMsg }, '[BrowserLoginService] Falha ao alocar ou criar perfil no AdsPower.');
        return null;
      }

      if (!profileId) {
        logger.warn('[BrowserLoginService] Nenhum perfil encontrado ou criado no AdsPower.');
        return null;
      }

      // 3. Inicia o browser com abas históricas NUNCA restauradas (open_tabs=0) e resiliência a concorrência
      logger.info({ profileId }, '[BrowserLoginService] 🚀 Iniciando navegador limpo no AdsPower (open_tabs=0)...');
      
      let startRes: any = null;
      const maxStartAttempts = 3;

      const launchArgs = JSON.stringify([
        '--disable-blink-features=AutomationControlled',
        '--lang=pt-BR,pt',
        '--no-default-browser-check',
      ]);

      for (let attempt = 1; attempt <= maxStartAttempts; attempt++) {
        this.checkAbort();
        try {
          startRes = await axios.get(
            `${apiUrl}/api/v1/browser/start?user_id=${profileId}&open_tabs=0&clear_cache_after_closing=1&launch_args=${encodeURIComponent(launchArgs)}`,
            { headers, timeout: 35000 }
          );

          if (startRes.data?.code === 0 && startRes.data?.data?.ws?.puppeteer) {
            break; // Iniciado com sucesso!
          }
        } catch (startReqErr: any) {
          startRes = { data: { code: -1, msg: startReqErr?.message || 'Erro de rede ao iniciar browser' } };
        }

        const msg = startRes?.data?.msg || 'Falha ao iniciar';
        logger.warn(
          { attempt, maxStartAttempts, profileId, code: startRes?.data?.code, msg },
          `[BrowserLoginService] Tentativa ${attempt}/${maxStartAttempts} de iniciar AdsPower retornou aviso. Forçando stop e aguardando liberação...`
        );

        // Se o AdsPower reportar que o browser já está aberto ou ainda finalizando o anterior:
        await axios.get(`${apiUrl}/api/v1/browser/stop?user_id=${profileId}`, { headers, timeout: 5000 }).catch(() => {});
        if (attempt < maxStartAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 2500));
        }
      }

      if (startRes?.data?.code !== 0 || !startRes?.data?.data?.ws?.puppeteer) {
        logger.warn(
          { code: startRes?.data?.code, msg: startRes?.data?.msg, data: startRes?.data },
          '[BrowserLoginService] Falha ao iniciar perfil do AdsPower após todas as tentativas.'
        );
        BrowserLoginService.releaseProfile(profileId);
        return null;
      }

      // 4. WebSocket CDP: Resolve o endpoint correto para conectar ao Chrome via CDP.
      //    - LOCAL (dev): Usa o endpoint ws://127.0.0.1:PORT retornado pelo AdsPower diretamente.
      //    - REMOTO (produção/Render): Reescreve o endpoint para rotear pelo bridge/túnel,
      //      pois 127.0.0.1:PORT no cloud não existe. O bridge.js já multiplexa WS upgrades
      //      para a porta CDP correta capturada em /browser/start.
      const wsEndpoint: string = startRes.data.data.ws.puppeteer;
      let debugPort: number = startRes.data.data.debug_port;
      if (!debugPort && wsEndpoint) {
        const m = wsEndpoint.match(/:(\d+)\//);
        if (m) debugPort = parseInt(m[1], 10);
      }

      // Detecta se estamos usando um túnel remoto (não localhost) e reescreve o WS endpoint
      let effectiveWsEndpoint = wsEndpoint;
      const isRemoteApiUrl = !apiUrl.includes('127.0.0.1') && !apiUrl.includes('localhost');
      if (isRemoteApiUrl) {
        try {
          const wsUrl = new URL(wsEndpoint);
          const bridgeUrl = new URL(apiUrl);
          const wsScheme = bridgeUrl.protocol === 'https:' ? 'wss:' : 'ws:';
          const searchParams = new URLSearchParams(wsUrl.search);
          if (debugPort && !searchParams.has('cdp_port')) {
            searchParams.set('cdp_port', String(debugPort));
          }
          const queryStr = searchParams.toString() ? `?${searchParams.toString()}` : '';
          effectiveWsEndpoint = `${wsScheme}//${bridgeUrl.host}${wsUrl.pathname}${queryStr}`;
          logger.info(
            { original: wsEndpoint, rewritten: effectiveWsEndpoint, debugPort },
            '[BrowserLoginService] 🔄 WS endpoint reescrito para rotear pelo bridge/túnel remoto.'
          );
        } catch (urlRewriteErr) {
          logger.warn(
            { err: urlRewriteErr instanceof Error ? urlRewriteErr.message : String(urlRewriteErr) },
            '[BrowserLoginService] Falha ao reescrever WS endpoint, usando original (local).'
          );
        }
      }

      // Headers para passar sem bloqueio por túneis (localtunnel / pinggy / Cloudflare)
      const cdpHeaders: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
        'Bypass-Tunnel-Reminder': 'true',
        'bypass-tunnel-reminder': 'true',
      };
      if (apConfig.apiKey) {
        cdpHeaders['Authorization'] = `Bearer ${apConfig.apiKey}`;
      }
      if (debugPort) {
        cdpHeaders['X-CDP-Port'] = String(debugPort);
      }

      let browser: any = null;
      let lastCdpErr: unknown = null;
      const maxCdpAttempts = isRemoteApiUrl ? 3 : 1;

      for (let cdpAttempt = 1; cdpAttempt <= maxCdpAttempts; cdpAttempt++) {
        try {
          logger.info(
            { wsEndpoint: effectiveWsEndpoint, debugPort, attempt: cdpAttempt, maxAttempts: maxCdpAttempts, isRemote: isRemoteApiUrl },
            `[BrowserLoginService] Conectando Playwright ao AdsPower via CDP ${isRemoteApiUrl ? 'REMOTO (bridge/túnel)' : 'LOCAL'} (tentativa ${cdpAttempt}/${maxCdpAttempts})...`
          );
          browser = await chromium.connectOverCDP(effectiveWsEndpoint, {
            headers: isRemoteApiUrl ? cdpHeaders : undefined,
            timeout: isRemoteApiUrl ? 30000 : 45000,
          });
          if (browser) break;
        } catch (cdpErr: unknown) {
          lastCdpErr = cdpErr;
          const errMsg = cdpErr instanceof Error ? cdpErr.message : String(cdpErr);
          logger.warn({ attempt: cdpAttempt, error: errMsg }, '[BrowserLoginService] Tentativa de conexão WebSocket CDP falhou.');
          if (cdpAttempt < maxCdpAttempts) {
            await new Promise((resolve) => setTimeout(resolve, 2000));
          }
        }
      }

      if (!browser) {
        BrowserLoginService.releaseProfile(profileId);
        throw lastCdpErr || new Error('Não foi possível conectar ao AdsPower via CDP.');
      }
      const defaultContext = browser.contexts()[0] || await browser.newContext();
      
      // Cria uma nova aba limpa dedicada para a automação, isolada da aba de inicialização do AdsPower
      const existingPages = defaultContext.pages();
      const page = await defaultContext.newPage();

      // Define viewport desktop para compatibilidade com Mac (1920x1080)
      await page.setViewportSize({ width: 1920, height: 1080 }).catch(() => {});

      // Fecha as abas anteriores (incluindo a aba de startup do AdsPower para evitar conflitos de scripts ou extensões)
      for (const p of existingPages) {
        await p.close().catch(() => {});
      }

      // Pausa curta para estabilização do túnel/socket do proxy residencial
      await new Promise((r) => setTimeout(r, 1000));

      // Limpeza complementar via Playwright (camada extra, limitada à origem da página atual)
      await this.clearAllBrowserData(defaultContext, page);

      // Reseta permissões antes de conceder as necessárias (geolocalização mantida bloqueada)
      await defaultContext.clearPermissions().catch(() => {});

      // Concede apenas notificações para os domínios da Uber (geolocalização bloqueada conforme perfil)
      await defaultContext.grantPermissions(['notifications'], { origin: 'https://m.uber.com' }).catch(() => {});
      await defaultContext.grantPermissions(['notifications'], { origin: 'https://auth.uber.com' }).catch(() => {});
      await defaultContext.grantPermissions(['notifications'], { origin: 'https://wallet.uber.com' }).catch(() => {});
      await defaultContext.grantPermissions(['notifications'], { origin: 'https://payments.uber.com' }).catch(() => {});

      // Injeta evasões essenciais contra bot defense (Shape Security / F5, ThreatMetrix e DataDome)
      await defaultContext.addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', {
          get: () => undefined,
        });
        Object.defineProperty(navigator, 'platform', {
          get: () => 'MacIntel',
        });
        Object.defineProperty(navigator, 'maxTouchPoints', {
          get: () => 0,
        });
        Object.defineProperty(navigator, 'languages', {
          get: () => ['pt-BR', 'pt', 'en-US', 'en'],
        });
      }).catch(() => {});

      logger.info({ profileId }, '[BrowserLoginService] ✅ Perfil preparado: Mac Desktop ativo, ruídos de hardware desativados, localização bloqueada, Do Not Track ativado.');

      return { browser, context: defaultContext, page, profileId };
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      const errorStack = err instanceof Error ? err.stack : undefined;
      logger.warn({ error: errorMsg, stack: errorStack }, '[BrowserLoginService] Erro ao conectar ao AdsPower. Usando navegador padrão.');
      return null;
    }
  }

  /**
   * Aloca ou cria um perfil no AdsPower respeitando as regras:
   * 1. ⚠️ NUNCA excluir perfis existentes!
   * 2. Se houver perfil existente, reseta e reutiliza.
   * 3. Se não houver nenhum perfil cadastrado no AdsPower, cria um perfil inicial.
   * 4. Se houver concorrência (múltiplas contas simultâneas), aloca perfis diferentes
   *    ou aguarda na fila de forma ordenada até o perfil ser liberado.
   */
  private async acquireAndResetProfile(
    apiUrl: string,
    headers: Record<string, string>,
    user_proxy_config: AdsPowerProxyConfig,
    accountPhone?: string
  ): Promise<string> {
    const axios = (await import('axios')).default;
    const preferredId = this.getAdsPowerConfig().profileId;

    // 1. Consulta a lista atual de perfis no AdsPower
    let profiles: Array<{ user_id: string; name?: string }> = [];
    try {
      const listRes = await axios.get(`${apiUrl}/api/v1/user/list?page_size=100`, { headers, timeout: 8000 });
      if (listRes.data?.code === 0 && Array.isArray(listRes.data?.data?.list)) {
        profiles = listRes.data.data.list;
      }
    } catch (listErr: any) {
      logger.warn({ err: listErr?.message }, '[BrowserLoginService] Aviso ao listar perfis do AdsPower.');
    }

    // 2. Se o usuário tinha um perfil preferencial configurado, verifica se ele AINDA EXISTE na conta
    if (preferredId) {
      const preferredExists = profiles.some((p) => p.user_id === preferredId);
      if (preferredExists) {
        if (!BrowserLoginService.activeProfilesInUse.has(preferredId)) {
          BrowserLoginService.markProfileInUse(preferredId);
          await this.resetExistingProfile(apiUrl, headers, preferredId, user_proxy_config, accountPhone);
          return preferredId;
        }
      } else {
        logger.warn(
          { preferredId },
          '[BrowserLoginService] ⚠️ O perfil configurado anteriormente não foi encontrado no AdsPower (foi apagado pelo usuário). Buscando outro perfil livre ou criando novo perfil...'
        );
      }
    }

    // 3. Se existem perfis cadastrados no AdsPower:
    if (profiles.length > 0) {
      // Procura primeiro um perfil livre (que não esteja em uso no momento)
      // Prioriza perfil com 'Uber' no nome, senão qualquer um livre
      const availableProfile = 
        profiles.find(p => !BrowserLoginService.activeProfilesInUse.has(p.user_id) && (p.name?.toLowerCase().includes('uber'))) ||
        profiles.find(p => !BrowserLoginService.activeProfilesInUse.has(p.user_id));

      if (availableProfile) {
        const selectedId = availableProfile.user_id;
        BrowserLoginService.markProfileInUse(selectedId);
        logger.info(
          { profileId: selectedId, profileName: availableProfile.name },
          '[BrowserLoginService] 🔄 Perfil existente selecionado para reset e reutilização (NÃO será excluído).'
        );
        await this.resetExistingProfile(apiUrl, headers, selectedId, user_proxy_config, accountPhone);
        return selectedId;
      }

      // Se TODOS os perfis existentes estiverem ocupados por requisições simultâneas:
      logger.info(
        { inUseCount: BrowserLoginService.activeProfilesInUse.size, totalProfiles: profiles.length },
        '[BrowserLoginService] ⏳ Todos os perfis AdsPower estão em uso por outras contas simultâneas. Aguardando liberação na fila...'
      );

      // Aguarda na fila até um perfil ser liberado (timeout de 90 segundos)
      const queuedId = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = BrowserLoginService.profileWaiters.findIndex(w => w.resolve === resolve);
          if (idx !== -1) BrowserLoginService.profileWaiters.splice(idx, 1);
          reject(new Error('Timeout aguardando liberação de perfil AdsPower na fila de concorrência.'));
        }, 90000);

        BrowserLoginService.profileWaiters.push({
          resolve: (pid) => {
            clearTimeout(timer);
            resolve(pid);
          },
          reject: (err) => {
            clearTimeout(timer);
            reject(err);
          },
          preferredId: profiles.some(p => p.user_id === preferredId) ? preferredId : undefined,
        });
      });

      await this.resetExistingProfile(apiUrl, headers, queuedId, user_proxy_config, accountPhone);
      return queuedId;
    }

    // 2. Se NÃO houver perfil nenhum no AdsPower (profiles.length === 0): CRIA UM!
    const newProfileName = accountPhone ? `Uber - ${accountPhone}` : 'Uber AutoCreate Profile';
    logger.info({ profileName: newProfileName }, '[BrowserLoginService] 🆕 Nenhum perfil existente encontrado no AdsPower. Criando perfil inicial...');

    const optimalFingerprintConfig = this.getOptimalFingerprintConfig(user_proxy_config);

    try {
      const createPayload: Record<string, unknown> = {
        name: newProfileName,
        group_id: '0',
        device_type: 'desktop',
        os: 'mac',
        user_proxy_config: user_proxy_config,
        fingerprint_config: optimalFingerprintConfig,
      };

      const createRes = await axios.post(
        `${apiUrl}/api/v1/user/create`,
        createPayload,
        { headers, timeout: 15000 }
      );

      if (createRes.data?.code === 0 && createRes.data?.data?.id) {
        const createdId = createRes.data.data.id;
        BrowserLoginService.markProfileInUse(createdId);
        logger.info({ profileId: createdId }, '[BrowserLoginService] ✅ Novo perfil inicial criado no AdsPower! Ele será mantido e reutilizado.');
        return createdId;
      }
      throw new Error(createRes.data?.msg || 'Falha ao criar perfil inicial no AdsPower');
    } catch (createErr: any) {
      logger.error({ err: createErr?.message }, '[BrowserLoginService] Erro ao criar perfil inicial no AdsPower.');
      throw createErr;
    }
  }

  /**
   * Converte a URL da proxy residencial (ex: PROXY_URL do ambiente) no formato rigoroso exigido pela API do AdsPower.
   * Suporta todos os formatos comuns com resiliência total contra caracteres especiais e sem quebras de `new URL`:
   * 1. host:port:user:pass (ex: gw.dataimpulse.com:823:usuario:senha)
   * 2. http://user:pass@host:port ou socks5://user:pass@host:port
   * 3. user:pass@host:port
   * 4. host:port
   */
  private parseAdsPowerProxyConfig(proxyUrl?: string): Record<string, string> {
    if (!proxyUrl || !proxyUrl.trim()) {
      throw new Error('PROXY_URL residencial é OBRIGATÓRIA e não está configurada no ambiente.');
    }

    let raw = proxyUrl.trim().replace(/^["']+|["']+$/g, '').trim();
    if (
      !raw ||
      raw === 'direct' ||
      raw === 'none' ||
      raw === 'false' ||
      raw === 'null' ||
      raw === 'undefined'
    ) {
      throw new Error('PROXY_URL residencial está desativada ou vazia no ambiente.');
    }

    let pType = 'http';
    if (raw.toLowerCase().startsWith('socks5://') || raw.toLowerCase().startsWith('socks://')) {
      pType = 'socks5';
      raw = raw.replace(/^socks5?:\/\//i, '');
    } else if (raw.toLowerCase().startsWith('https://')) {
      pType = 'https';
      raw = raw.replace(/^https:\/\//i, '');
    } else if (raw.toLowerCase().startsWith('http://')) {
      pType = 'http';
      raw = raw.replace(/^http:\/\//i, '');
    }

    let host = '';
    let port = pType === 'https' ? '443' : pType === 'socks5' ? '1080' : '80';
    let user = '';
    let pass = '';

    // Formato 1: Com autenticação antes do @ -> user:pass@host:port ou user@host:port
    if (raw.includes('@')) {
      const atIdx = raw.lastIndexOf('@');
      const authPart = raw.substring(0, atIdx);
      const hostPart = raw.substring(atIdx + 1);

      const colonAuthIdx = authPart.indexOf(':');
      if (colonAuthIdx !== -1) {
        user = decodeURIComponent(authPart.substring(0, colonAuthIdx));
        pass = decodeURIComponent(authPart.substring(colonAuthIdx + 1));
      } else {
        user = decodeURIComponent(authPart);
      }

      const cleanHostPart = hostPart.replace(/^\/+/, '').split('/')[0];
      const colonHostIdx = cleanHostPart.lastIndexOf(':');
      if (colonHostIdx !== -1) {
        host = cleanHostPart.substring(0, colonHostIdx);
        port = cleanHostPart.substring(colonHostIdx + 1);
      } else {
        host = cleanHostPart;
      }
    } else {
      // Formato 2: Sem @ -> host:port:user:pass ou host:port
      const cleanRaw = raw.replace(/^\/+/, '').split('/')[0];
      const parts = cleanRaw.split(':');
      if (parts.length === 4) {
        host = parts[0];
        port = parts[1];
        user = parts[2];
        pass = parts[3];
      } else if (parts.length === 2) {
        host = parts[0];
        port = parts[1];
      } else {
        // Fallback seguro via URL parser se possível
        try {
          const parsed = new URL(`http://${raw}`);
          host = parsed.hostname;
          if (parsed.port) port = parsed.port;
          if (parsed.username) user = decodeURIComponent(parsed.username);
          if (parsed.password) pass = decodeURIComponent(parsed.password);
        } catch {
          host = parts[0] || '';
        }
      }
    }

    host = host.trim();
    port = String(port).trim();
    user = user.trim();
    pass = pass.trim();

    if (!host) {
      throw new Error(`PROXY_URL residencial inválida (hostname ausente): "${proxyUrl}"`);
    }

    const cfg: Record<string, string> = {
      proxy_soft: 'other',
      proxy_type: pType,
      proxy_host: host,
      proxy_port: port,
    };
    if (user) cfg.proxy_user = user;
    if (pass) cfg.proxy_password = pass;

    return cfg;
  }

  /**
   * Constrói a configuração ótima de fingerprint para o AdsPower (iOS iPhone).
   * Blindada contra detecção do Shape Security (F5), ThreatMetrix e DataDome:
   * - SO: iOS 18 (iPhone) — coerente com o User-Agent mobile oficial da Uber
   * - Canvas & WebGL: Real / Nativo (sem ruído artificial)
   * - Geolocalização: Permitida e sincronizada com o IP do proxy
   * - Idiomas: pt-BR prioritário
   * - User-Agent: iOS Safari / Chrome iOS (CriOS)
   */
  private getOptimalFingerprintConfig(user_proxy_config: AdsPowerProxyConfig): Record<string, string | string[]> {
    return {
      device_type: 'desktop',
      os: 'mac',
      automatic_timezone: '1',
      language: ['pt-BR', 'pt', 'en-US', 'en'],
      language_switch: '1',
      flash: 'block',
      fonts: ['all'],
      webrtc: user_proxy_config.proxy_soft === 'other' ? 'proxy' : 'disabled',
      canvas: '0',
      webgl_image: '0',
      webgl: '0',
      audio: '0',
      client_rects: '0',
      screen_resolution: '1920_1080',
      location: 'block',
      location_switch: '1',
      do_not_track: 'true',
      ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
    };
  }

  /**
   * Reseta o perfil existente com o ciclo completo:
   *
   * 1. browser/stop — Garante que qualquer navegador anterior deste perfil foi parado.
   * 2. delete-cache (V2 com fallback V1) — Limpa dados de navegação do perfil.
   *    - Falha na limpeza impede o início da sessão.
   * 3. user/update — Injeta proxy + fingerprint + nome.
   *    - Falha no update impede o início da sessão.
   *
   * O perfil NUNCA é excluído. Apenas dados de navegação são removidos.
   */
  private async resetExistingProfile(
    apiUrl: string,
    headers: Record<string, string>,
    profileId: string,
    user_proxy_config: AdsPowerProxyConfig,
    accountPhone?: string
  ): Promise<void> {
    const axios = (await import('axios')).default;

    // ═══════════════════════════════════════════════════════════════
    // PASSO 1: browser/stop — Garante que o browser esteja parado
    // ═══════════════════════════════════════════════════════════════
    logger.info({ profileId }, '[BrowserLoginService] 🛑 Parando browser do perfil...');
    try {
      const stopRes = await axios.get(`${apiUrl}/api/v1/browser/stop?user_id=${profileId}`, { headers, timeout: 8000 });
      if (stopRes.data?.code === 0) {
        logger.info({ profileId }, '[BrowserLoginService] Browser do perfil parado com sucesso.');
      } else if (stopRes.data?.code === -1 && /not running|not open|already/i.test(stopRes.data?.msg || '')) {
        // O browser já estava parado — isso é aceitável
        logger.info({ profileId }, '[BrowserLoginService] Browser do perfil já estava parado.');
      } else {
        logger.warn(
          { profileId, code: stopRes.data?.code, msg: stopRes.data?.msg },
          '[BrowserLoginService] Resposta inesperada ao parar browser (continuando com limpeza).'
        );
      }
    } catch (stopErr: unknown) {
      const stopErrMsg = stopErr instanceof Error ? stopErr.message : String(stopErr);
      // Erro de conexão ao AdsPower é diferente de "browser já parado"
      // Se não conseguimos nem comunicar com o AdsPower, o pipeline não deve continuar
      if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT/i.test(stopErrMsg)) {
        throw new Error(`Falha crítica ao comunicar com AdsPower para parar o perfil ${profileId}: ${stopErrMsg}`);
      }
      logger.warn({ profileId, err: stopErrMsg }, '[BrowserLoginService] Aviso ao parar browser do perfil (pode já estar parado).');
    }

    // Pausa para o AdsPower finalizar processos e liberar portas
    await new Promise((r) => setTimeout(r, 1500));

    // ═══════════════════════════════════════════════════════════════
    // PASSO 2: delete-cache — Limpa dados de navegação do perfil
    // Tenta V2 (limpeza por perfil específico) com fallback para V1
    // O browser DEVE estar parado para esta API funcionar
    // ═══════════════════════════════════════════════════════════════
    logger.info({ profileId }, '[BrowserLoginService] 🧹 Limpando dados do perfil...');
    let cacheCleanSuccess = false;

    // Tentativa 1: API V2 — limpeza granular por perfil específico
    try {
      const v2Res = await axios.post(
        `${apiUrl}/api/v2/browser-profile/delete-cache`,
        {
          profile_id: [profileId],
          type: ['local_storage', 'indexeddb', 'extension_cache', 'cookie', 'history', 'image_file'],
        },
        { headers, timeout: 15000 }
      );
      if (v2Res.data?.code === 0) {
        cacheCleanSuccess = true;
        logger.info({ profileId }, '[BrowserLoginService] ✅ Dados do perfil limpos (API V2 por perfil).');
      } else {
        logger.warn(
          { profileId, code: v2Res.data?.code, msg: v2Res.data?.msg },
          '[BrowserLoginService] API V2 delete-cache retornou código inesperado. Tentando V1...'
        );
      }
    } catch (v2Err: unknown) {
      const v2ErrMsg = v2Err instanceof Error ? v2Err.message : String(v2Err);
      // 404 ou 400 indica que a versão do AdsPower não suporta V2 — fallback para V1
      if (/404|400|not found|cannot POST/i.test(v2ErrMsg) || (v2Err instanceof Error && 'response' in v2Err)) {
        logger.info({ profileId }, '[BrowserLoginService] API V2 não disponível nesta versão do AdsPower. Usando V1...');
      } else {
        logger.warn({ profileId, err: v2ErrMsg }, '[BrowserLoginService] Erro na API V2 delete-cache. Tentando V1...');
      }
    }

    // Tentativa 2: API V1 — limpeza global (limpa cache de todos os perfis)
    if (!cacheCleanSuccess) {
      try {
        const v1Res = await axios.post(
          `${apiUrl}/api/v1/user/delete-cache`,
          {},
          { headers, timeout: 15000 }
        );
        if (v1Res.data?.code === 0) {
          cacheCleanSuccess = true;
          logger.info({ profileId }, '[BrowserLoginService] ✅ Dados do perfil limpos (API V1 global).');
        } else {
          const msg = v1Res.data?.msg || '';
          // Alguns erros indicam que não há dados para limpar — tratamos como sucesso
          if (/no cache|no data|empty|nothing/i.test(msg)) {
            cacheCleanSuccess = true;
            logger.info({ profileId }, '[BrowserLoginService] ✅ Perfil já estava sem dados de cache.');
          } else {
            logger.error(
              { profileId, code: v1Res.data?.code, msg },
              '[BrowserLoginService] ❌ API V1 delete-cache falhou com código de erro.'
            );
          }
        }
      } catch (v1Err: unknown) {
        const v1ErrMsg = v1Err instanceof Error ? v1Err.message : String(v1Err);
        logger.error(
          { profileId, err: v1ErrMsg },
          '[BrowserLoginService] ❌ Falha ao limpar cache do perfil via API V1.'
        );
      }
    }

    if (!cacheCleanSuccess) {
      throw new Error(
        `Não foi possível limpar os dados de navegação do perfil AdsPower ${profileId} antes de iniciar a sessão. ` +
        'Verifique se o AdsPower está acessível e se não há browsers abertos.'
      );
    }

    // Pausa para o AdsPower finalizar I/O de limpeza de cache em disco
    await new Promise((r) => setTimeout(r, 1000));

    // ═══════════════════════════════════════════════════════════════
    // PASSO 3: user/update — Injeta proxy + fingerprint + nome (OBRIGATÓRIO)
    // ═══════════════════════════════════════════════════════════════
    const optimalFingerprintConfig = this.getOptimalFingerprintConfig(user_proxy_config);

    const updatePayload: Record<string, unknown> = {
      user_id: profileId,
      device_type: 'desktop',
      os: 'mac',
      user_proxy_config: user_proxy_config,
      fingerprint_config: optimalFingerprintConfig,
    };
    if (accountPhone) {
      updatePayload.name = `Uber - ${accountPhone}`;
    }

    logger.info(
      {
        profileId,
        proxyType: user_proxy_config.proxy_type,
        proxyHost: user_proxy_config.proxy_host,
        proxyPort: user_proxy_config.proxy_port,
        hasCredentials: !!user_proxy_config.proxy_user,
      },
      '[BrowserLoginService] 🌐 Aplicando proxy residencial OBRIGATÓRIO + fingerprint no AdsPower...'
    );

    try {
      const updateRes = await axios.post(`${apiUrl}/api/v1/user/update`, updatePayload, { headers, timeout: 10000 });
      if (updateRes.data?.code === 0) {
        logger.info({ profileId }, '[BrowserLoginService] ✅ Perfil atualizado (proxy residencial + fingerprint aplicados).');
      } else {
        throw new Error(
          `AdsPower user/update rejeitou proxy residencial (code=${updateRes.data?.code}): ${updateRes.data?.msg || 'Erro desconhecido'}`
        );
      }
    } catch (updateErr: unknown) {
      const updateErrMsg = updateErr instanceof Error ? updateErr.message : String(updateErr);
      throw new Error(
        `Falha ao aplicar proxy residencial no perfil AdsPower ${profileId}: ${updateErrMsg}`
      );
    }
  }

  /**
   * Finaliza e fecha o perfil do AdsPower (NUNCA exclui o perfil!).
   */
  private async stopAdsPowerBrowser(profileId: string): Promise<void> {
    const apConfig = this.getAdsPowerConfig();
    try {
      if (apConfig.apiKey) {
        const axios = (await import('axios')).default;
        const headers: Record<string, string> = {
          Authorization: `Bearer ${apConfig.apiKey}`,
          'Bypass-Tunnel-Reminder': 'true',
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
        };
        // Fecha o navegador de forma limpa
        await axios.get(`${apConfig.apiUrl}/api/v1/browser/stop?user_id=${profileId}`, { headers, timeout: 8000 }).catch(() => {});
        logger.info({ profileId }, '[BrowserLoginService] Navegador AdsPower parado com sucesso. Perfil preservado para reutilização.');
      }
    } catch (err: unknown) {
      logger.warn({ profileId, err: err instanceof Error ? err.message : String(err) }, '[BrowserLoginService] Aviso ao parar navegador AdsPower.');
    } finally {
      // ⚠️ REGRA CRÍTICA: NUNCA excluir perfis do AdsPower!
      // Libera o perfil no gerenciador de concorrência para a próxima conta da fila
      BrowserLoginService.releaseProfile(profileId);
    }
  }

  /**
   * Limpeza complementar de dados de navegação via Playwright CDP.
   *
   * IMPORTANTE: Esta é uma camada COMPLEMENTAR, não substitui a limpeza via API AdsPower.
   * - context.clearCookies() remove cookies de todos os domínios acessíveis pelo contexto.
   * - localStorage/sessionStorage/indexedDB/CacheAPI são limitados à ORIGEM da página atual.
   *   Ou seja, se a página está em about:blank, a limpeza de storage não afeta uber.com.
   *
   * Falhas neste método NÃO bloqueiam o pipeline, pois a limpeza principal já foi feita
   * pela API AdsPower em resetExistingProfile().
   */
  private async clearAllBrowserData(context: BrowserContext, page: Page): Promise<void> {
    logger.info('[BrowserLoginService] 🧼 Executando limpeza complementar Playwright...');
    try {
      // 1. Remove cookies do contexto do browser (todos os domínios acessíveis)
      await context.clearCookies();

      // 2. Limpa storage da origem da página atual (limitado à origem ativa)
      //    Em about:blank ou nova aba, isso pode não afetar domínios da Uber
      await page.evaluate(async () => {
        // localStorage e sessionStorage — limitados à origem atual
        try { localStorage.clear(); } catch { /* origem pode não suportar storage */ }
        try { sessionStorage.clear(); } catch { /* origem pode não suportar storage */ }

        // indexedDB — operações assíncronas, limitadas à origem atual
        try {
          if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
            const dbs = await indexedDB.databases();
            for (const db of dbs) {
              if (db.name) {
                indexedDB.deleteDatabase(db.name);
              }
            }
          }
        } catch { /* indexedDB.databases() pode não ser suportado */ }

        // Cache API — limitada à origem atual
        try {
          if (typeof caches !== 'undefined') {
            const cacheNames = await caches.keys();
            for (const name of cacheNames) {
              await caches.delete(name);
            }
          }
        } catch { /* Cache API pode não estar disponível */ }
      }).catch(() => {
        // page.evaluate pode falhar se a página estiver em estado inválido
      });

      logger.info('[BrowserLoginService] 🧼 Limpeza complementar Playwright concluída (cookies do contexto + storage da origem ativa).');
    } catch (err: unknown) {
      // Falha na limpeza complementar NÃO bloqueia o pipeline
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        '[BrowserLoginService] ⚠️ Aviso na limpeza complementar Playwright (a limpeza principal AdsPower já foi executada).'
      );
    }
  }

  /**
   * Navega para uma URL com resiliência a net::ERR_ABORTED e redirects rápidos.
   * Em navegadores anti-detect com proxies residenciais rotativos ou abas iniciais do AdsPower,
   * a primeira requisição pode sofrer abort por concorrência de navegação interna ou handshake do proxy.
   */
  private async safeNavigate(
    page: Page,
    url: string,
    options: { timeout?: number; waitUntil?: 'domcontentloaded' | 'load' | 'networkidle' | 'commit' } = {}
  ): Promise<void> {
    const maxAttempts = 3;
    const timeout = options.timeout ?? 45000;
    const waitUntil = options.waitUntil ?? 'domcontentloaded';

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      this.checkAbort();
      try {
        logger.info(
          { url, attempt, maxAttempts },
          `[BrowserLoginService] Navegando para ${url} (tentativa ${attempt}/${maxAttempts})...`
        );
        await page.goto(url, { timeout, waitUntil });
        return;
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : String(err);
        const isAbort = /net::ERR_ABORTED|ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED|ERR_EMPTY_RESPONSE/i.test(errMsg);

        // Se a página já navegou para o destino mesmo com aviso de abort (ex: redirect imediato 302 da Uber)
        try {
          const currentUrl = page.url();
          if (
            currentUrl &&
            (currentUrl.includes('uber.com') ||
              currentUrl.includes('auth.uber.com') ||
              currentUrl.includes('wallet.uber.com'))
          ) {
            logger.info(
              { currentUrl, errMsg },
              '[BrowserLoginService] ✅ Navegação para Uber completada com sucesso (redirect seguido pelo navegador).'
            );
            return;
          }
        } catch {}

        if (attempt < maxAttempts && isAbort) {
          logger.warn(
            { attempt, maxAttempts, err: errMsg },
            `[BrowserLoginService] ⚠️ Aviso transitório ao navegar (${errMsg}). Aguardando 2s antes da próxima tentativa...`
          );
          await new Promise((r) => setTimeout(r, 2000));
        } else {
          throw err;
        }
      }
    }
  }

  /**
   * Método de Teste Diagnóstico Completo (ZERO CUSTO SMS)
   * Abre o AdsPower via túnel ou local, limpa o perfil, conecta o Playwright via CDP,
   * navega até auth.uber.com e valida que a automação tem controle pleno do navegador.
   */
  public async testAdsPowerBrowserLaunch(customConfig?: AdsPowerUserConfig): Promise<{
    success: boolean;
    pageTitle?: string;
    pageUrl?: string;
    profileId?: string;
    message?: string;
    error?: string;
  }> {
    if (customConfig) {
      this.adspowerConfig = customConfig;
    }
    const apConfig = this.getAdsPowerConfig();
    logger.info({ apiUrl: apConfig.apiUrl, profileId: apConfig.profileId }, '[BrowserLoginService] 🧪 Iniciando teste de navegador AdsPower sem SMS...');

    let session: { browser: any; context: BrowserContext; page: Page; profileId: string } | null = null;
    try {
      session = await this.startAdsPowerBrowser('TESTE_DIAGNOSTICO_SEM_SMS');
      if (!session) {
        throw new Error('Falha ao iniciar perfil do AdsPower. Verifique se o AdsPower e o Conector (.bat) estão em execução.');
      }

      const { browser, page, profileId } = session;
      this.activeBrowser = browser;
      this.activeProfileId = profileId;

      await this.safeNavigate(page, 'https://auth.uber.com/v2/?next_url=https%3A%2F%2Fwallet.uber.com%2F', {
        timeout: 45000,
        waitUntil: 'domcontentloaded',
      });

      const pageTitle = await page.title();
      const pageUrl = page.url();

      // Aguarda 3 segundos para que o usuário veja a página aberta no monitor
      await page.waitForTimeout(3000);

      await browser.close().catch(() => { });
      this.activeBrowser = null;
      await this.stopAdsPowerBrowser(profileId).catch(() => { });
      this.activeProfileId = null;

      logger.info({ pageTitle, pageUrl }, '[BrowserLoginService] ✅ Teste de diagnóstico do AdsPower concluído com sucesso!');
      return {
        success: true,
        pageTitle,
        pageUrl,
        profileId,
        message: 'Navegador AdsPower aberto, limpo e controlado via CDP com 100% de sucesso! Nenhuma cobrança de SMS foi efetuada.',
      };
    } catch (err: unknown) {
      if (session?.browser) {
        await session.browser.close().catch(() => { });
      }
      if (session?.profileId) {
        await this.stopAdsPowerBrowser(session.profileId).catch(() => { });
      }
      this.activeBrowser = null;
      this.activeProfileId = null;
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg }, '[BrowserLoginService] ❌ Falha no teste de diagnóstico do AdsPower.');
      return {
        success: false,
        error: msg,
      };
    }
  }

  // ==========================================
  // MÉTODOS PRIVADOS DE INTERAÇÃO COM A PÁGINA
  // ==========================================

  /**
   * Encontra o caminho do Google Chrome instalado.
   */
  private async findChromePath(): Promise<string | undefined> {
    const paths = [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium-browser',
    ];

    for (const p of paths) {
      try {
        const fs = await import('fs');
        if (fs.existsSync(p)) return p;
      } catch { }
    }

    return undefined;
  }

  /**
   * Preenche o campo de telefone na tela de login da Uber em velocidade instantânea (0ms) e clica no botão Avançar.
   * Detecta preventivamente se a página já abriu diretamente na tela de senha ou OTP.
   * Usa uma única chamada page.evaluate() atômica para detectar tela + injetar valor + clicar botão.
   */
  private async fillPhoneNumber(page: Page, phone: string): Promise<void> {
    // 1. Checagem rápida via hostname (NÃO usar includes() pois next_url contém wallet.uber.com no query string!)
    try {
      const currentHost = new URL(page.url()).hostname;
      if (currentHost === 'wallet.uber.com' || currentHost === 'www.uber.com') {
        logger.info('[BrowserLoginService] 🌐 Já redirecionado para wallet/uber. Pulando telefone.');
        return;
      }
    } catch { }

    // 2. Aguarda a página carregar e detecta a tela atual em um loop atômico ultra-rápido (máx 20s)
    const startTime = Date.now();
    const MAX_WAIT = 20000;

    while (Date.now() - startTime < MAX_WAIT) {
      this.checkAbort();

      // Uma ÚNICA chamada page.evaluate faz TUDO: detecta tela + injeta valor + clica botão
      const result = await page.evaluate((phoneVal: string) => {
        // Detecta se já está em tela de senha
        const passInput = document.querySelector<HTMLInputElement>('input[type="password"], #PASSWORD, #password');
        if (passInput && passInput.offsetParent !== null) {
          return { screen: 'PASSWORD' } as const;
        }

        // Detecta se já está em tela de OTP
        const otpInput = document.querySelector<HTMLInputElement>('#PHONE_SMS_OTP_CODE_0, #sms-code-input-0, input[autocomplete="one-time-code"]');
        if (otpInput && otpInput.offsetParent !== null) {
          return { screen: 'OTP' } as const;
        }

        // Procura o campo de telefone com todos os seletores possíveis
        const selectors = [
          '#PHONE_NUMBER_or_EMAIL_ADDRESS',
          'input[name="textPhone"]',
          'input[type="tel"]',
          'input[autocomplete="username"]',
          'input[autocomplete="tel"]',
        ];

        let phoneInput: HTMLInputElement | null = null;
        for (const sel of selectors) {
          const el = document.querySelector<HTMLInputElement>(sel);
          if (el && el.offsetParent !== null) {
            phoneInput = el;
            break;
          }
        }

        if (!phoneInput) {
          return { screen: 'LOADING' } as const;
        }

        // INJEÇÃO ATÔMICA: Focus + Set value via prototype + Dispatch events + Click Avançar
        phoneInput.focus();
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        if (nativeSetter) {
          nativeSetter.call(phoneInput, phoneVal);
        } else {
          phoneInput.value = phoneVal;
        }
        phoneInput.dispatchEvent(new Event('input', { bubbles: true }));
        phoneInput.dispatchEvent(new Event('change', { bubbles: true }));
        phoneInput.dispatchEvent(new Event('blur', { bubbles: true }));

        // Clica no botão Avançar no mesmo tick
        const btn = document.getElementById('forward-button') ||
          document.querySelector('[data-testid="forward-button"]') ||
          document.querySelector('button[type="submit"]');
        if (btn) {
          (btn as HTMLElement).removeAttribute('disabled');
          (btn as HTMLElement).click();
        }

        return { screen: 'PHONE_FILLED' } as const;
      }, phone).catch(() => ({ screen: 'ERROR' as const }));

      if (result.screen === 'PASSWORD') {
        logger.info('[BrowserLoginService] 🔑 Página já está na tela de senha. Pulando preenchimento de telefone.');
        return;
      }
      if (result.screen === 'OTP') {
        logger.info('[BrowserLoginService] 📱 Página já está na tela de OTP. Pulando preenchimento de telefone.');
        return;
      }
      if (result.screen === 'PHONE_FILLED') {
        logger.info('[BrowserLoginService] ✅ Telefone injetado e botão Avançar clicado atomicamente!');

        // Clique complementar via Playwright para garantir
        const forwardBtn = page.locator('#forward-button, [data-testid="forward-button"], button[type="submit"]').first();
        await forwardBtn.click({ force: true, timeout: 800 }).catch(() => { });
        await page.keyboard.press('Enter').catch(() => { });
        return;
      }

      // screen === 'LOADING' ou 'ERROR': aguarda 150ms e tenta de novo
      await page.waitForTimeout(150);
    }

    // Fallback: tenta uma última vez com Playwright fill direto
    logger.warn('[BrowserLoginService] Campo de telefone não detectado após 20s. Tentando fallback Playwright...');
    const phoneInput = page.locator('#PHONE_NUMBER_or_EMAIL_ADDRESS, input[type="tel"]').first();
    await phoneInput.fill(phone, { timeout: 3000 }).catch(() => { });
    const forwardBtn = page.locator('#forward-button, [data-testid="forward-button"], button[type="submit"]').first();
    await forwardBtn.click({ force: true, timeout: 800 }).catch(() => { });
    await page.keyboard.press('Enter').catch(() => { });
  }

  /**
   * Alterna da tela de Email OTP diretamente para a tela de Senha.
   * Fluxo: Clica "Mais opções" → Aguarda menu → Clica "Senha" → Aguarda input de senha.
   * Baseado na screenshot real: botão "Mais opções" abre lista com opção "Senha".
   */
  private async switchToPasswordViaMoreOptions(page: Page): Promise<boolean> {
    const screenshotsDir = './storage/screenshots';
    
    // ========== PASSO 1: Clicar em "Mais opções" ==========
    logger.info('[BrowserLoginService] 🎯 PASSO 1: Clicando em "Mais opções"...');
    
    const clickedMore = await page.evaluate(() => {
      // Busca todos os elementos clicáveis com texto "Mais opções"
      const candidates = Array.from(document.querySelectorAll('button, [role="button"], a, div, span'));
      const found = candidates.find(el => {
        const t = (el.textContent || '').trim().toLowerCase();
        // Match exato ou parcial (pode ter espaços/caracteres extras)
        return t === 'mais opções' || t === 'mais opcoes' || t === 'more options' ||
               t.includes('mais opções') || t.includes('more options');
      });
      if (found) {
        (found as HTMLElement).click();
        return true;
      }
      return false;
    }).catch(() => false);

    if (!clickedMore) {
      // Fallback via Playwright locator
      const moreBtn = page.locator('button:has-text("Mais opções"), button:has-text("More options"), [data-testid="more-options"]').first();
      if (await moreBtn.isVisible({ timeout: 500 }).catch(() => false)) {
        await moreBtn.click({ force: true, timeout: 1000 }).catch(() => { });
      } else {
        logger.warn('[BrowserLoginService] ❌ Botão "Mais opções" não encontrado na página.');
        return false;
      }
    }

    logger.info('[BrowserLoginService] ✅ Clique em "Mais opções" executado. Aguardando menu expandir...');
    void page.screenshot({ path: `${screenshotsDir}/browser-sync-more-options-clicked.png` }).catch(() => {});

    // ========== PASSO 2: Aguardar menu e clicar em "Senha" ==========
    // A Uber abre um menu/lista com opções como "Senha", "SMS", etc.
    // Precisamos aguardar a animação do menu e então clicar em "Senha".
    logger.info('[BrowserLoginService] 🎯 PASSO 2: Procurando opção "Senha" no menu...');
    
    let clickedPass = false;
    const menuStart = Date.now();
    const MAX_MENU_WAIT = 4000; // 4s para o menu aparecer
    
    while (Date.now() - menuStart < MAX_MENU_WAIT && !clickedPass) {
      await page.waitForTimeout(300); // Aguarda animação do menu
      
      clickedPass = await page.evaluate(() => {
        // Procura por elementos que contenham "Senha" / "Password" como opção clicável
        // Ordem de prioridade: elementos menores/mais específicos primeiro
        const allElements = Array.from(document.querySelectorAll(
          'li, [data-baseweb="list-item"], div[role="button"], div[role="option"], ' +
          'button, a, [role="menuitem"], [role="listbox"] > *, [data-testid*="password"]'
        ));
        
        // Filtra para encontrar o elemento mais específico com texto "Senha"
        const passwordOption = allElements.find(el => {
          const text = (el.textContent || '').trim().toLowerCase();
          // Precisa ter "senha" ou "password" mas NÃO ser o título da página toda
          // (evita clicar no body inteiro que também contém "senha")
          const isSmallElement = (el.textContent || '').trim().length < 100;
          return isSmallElement && (
            text === 'senha' ||
            text === 'password' ||
            text.includes('entrar com senha') ||
            text.includes('usar senha') ||
            text.includes('fazer login com senha') ||
            text.includes('login with password') ||
            text.includes('enter password')
          );
        });
        
        if (passwordOption) {
          (passwordOption as HTMLElement).click();
          return true;
        }
        return false;
      }).catch(() => false);
    }

    if (!clickedPass) {
      // Fallback via Playwright locator
      logger.info('[BrowserLoginService] Tentando fallback Playwright para encontrar "Senha"...');
      const passLocators = [
        page.locator('li:has-text("Senha")').first(),
        page.locator('[role="button"]:has-text("Senha")').first(),
        page.locator('button:has-text("Senha")').first(),
        page.locator('div:has-text("Senha")').first(),
        page.locator('text="Senha"').first(),
      ];
      for (const loc of passLocators) {
        if (await loc.isVisible({ timeout: 300 }).catch(() => false)) {
          await loc.click({ force: true, timeout: 1000 }).catch(() => { });
          clickedPass = true;
          break;
        }
      }
    }

    void page.screenshot({ path: `${screenshotsDir}/browser-sync-password-option-clicked.png` }).catch(() => {});

    if (!clickedPass) {
      logger.warn('[BrowserLoginService] ❌ Opção "Senha" não encontrada no menu de opções.');
      return false;
    }

    logger.info('[BrowserLoginService] ✅ Opção "Senha" clicada! Aguardando campo de senha aparecer...');

    // ========== PASSO 3: Aguardar o input de senha aparecer ==========
    const passInput = page.locator('#PASSWORD, input[type="password"], input[name="password"]').first();
    const isReady = await passInput.isVisible({ timeout: 3000 }).catch(() => false);
    
    if (isReady) {
      logger.info('[BrowserLoginService] ✅ Tela de senha ativada com sucesso!');
      void page.screenshot({ path: `${screenshotsDir}/browser-sync-password-screen-ready.png` }).catch(() => {});
      return true;
    }

    // Última chance: verifica se apareceu com atraso
    await page.waitForTimeout(500);
    const isReadyLate = await passInput.isVisible({ timeout: 1000 }).catch(() => false);
    if (isReadyLate) {
      logger.info('[BrowserLoginService] ✅ Tela de senha ativada (com leve atraso).');
      return true;
    }

    logger.warn('[BrowserLoginService] ⚠️ Campo de senha não apareceu após clicar em "Senha".');
    void page.screenshot({ path: `${screenshotsDir}/browser-sync-password-not-found.png` }).catch(() => {});
    return false;
  }

  /**
   * Aguarda a tela de OTP SMS aparecer (com verificação precisa e múltiplos seletores específicos).
   */
  private async waitForOtpScreen(page: Page): Promise<void> {
    const otpSelectors = [
      '#PHONE_SMS_OTP-0',
      '[data-baseweb="pin-code"]',
      'input[id^="PHONE_SMS_OTP"]',
      '#PHONE_SMS_OTP_CODE_0',
      '#sms-code-input-0'
    ].join(', ');

    const isAlreadyVisible = await page.locator(otpSelectors).first().isVisible({ timeout: 500 }).catch(() => false);
    if (isAlreadyVisible) return;

    try {
      await page.waitForSelector(otpSelectors, { state: 'visible', timeout: 15000 });
    } catch {
      const hasOtpText = await page.locator('text="Digite código", text="código de 4 dígitos", text="SMS"').first().isVisible().catch(() => false);
      if (hasOtpText) {
        logger.info('[BrowserLoginService] Tela de OTP detectada via texto.');
        return;
      }
    }
  }

  /**
   * Preenche o código OTP de 4 dígitos delegando para o helper especializado do BaseWeb React.
   */
  private async fillOtpCode(page: Page, code: string): Promise<void> {
    const cleanCode = code.trim();
    logger.info({ codeLength: cleanCode.length }, '[BrowserLoginService] Inserindo OTP na página...');
    await BrowserSignupHelpers.fillOtpDigits(page, cleanCode);
  }

  /**
   * Monitora em tempo real se a Uber pediu senha ou se já redirecionou (loop atômico de ~50ms).
   */
  private async waitForPasswordScreenOrRedirect(page: Page): Promise<boolean> {
    const startTime = Date.now();
    const maxWait = 10000;

    while (Date.now() - startTime < maxWait) {
      if (this.isAborted || this.abortSignal?.aborted) {
        return false;
      }

      const url = page.url();
      if (!url.includes('auth.uber.com')) {
        return false;
      }

      // Detecção atômica via DOM (sem overhead de locator)
      const hasPassword = await page.evaluate(() => {
        const el = document.querySelector<HTMLInputElement>('#PASSWORD, input[type="password"], input[name="password"]');
        return !!(el && el.offsetParent !== null);
      }).catch(() => false);

      if (hasPassword) {
        return true;
      }

      await page.waitForTimeout(50);
    }

    return false;
  }

  /**
   * Preenche a senha de forma instantânea (0ms) e submete imediatamente o formulário.
   * Tudo é feito em UMA ÚNICA chamada page.evaluate() atômica para máxima velocidade.
   */
  private async fillPassword(page: Page, password: string): Promise<void> {
    logger.info('[BrowserLoginService] ⚡ Preenchendo senha e submetendo formulário instantaneamente...');

    // 1. TUDO em uma única chamada atômica: injetar senha + clicar Avançar + submit form
    await page.evaluate(({ passVal }) => {
      const el = document.querySelector<HTMLInputElement>('input[type="password"]') ||
        document.querySelector<HTMLInputElement>('#PASSWORD') ||
        document.querySelector<HTMLInputElement>('#password') ||
        document.querySelector<HTMLInputElement>('input[name="password"]');
      if (el) {
        el.focus();
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        if (nativeSetter) {
          nativeSetter.call(el, passVal);
        } else {
          el.value = passVal;
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('blur', { bubbles: true }));
      }

      // Clica no Avançar e submete o form no mesmo tick
      const btn = document.getElementById('forward-button') ||
        document.querySelector('[data-testid="forward-button"]') ||
        document.querySelector('button[type="submit"]') ||
        Array.from(document.querySelectorAll('button')).find(b => (b.textContent || '').includes('Avançar'));
      if (btn) {
        btn.removeAttribute('disabled');
        (btn as HTMLElement).click();
      }
      const form = document.querySelector('form');
      if (form && typeof form.requestSubmit === 'function') {
        try { form.requestSubmit(); } catch { }
      }
    }, { passVal: password }).catch(() => { });

    // 2. Confirmação rápida via Playwright (clique + Enter como backup)
    const forwardBtn = page.locator('#forward-button, [data-testid="forward-button"], button[type="submit"]').first();
    await forwardBtn.click({ force: true, timeout: 800 }).catch(() => { });
    await page.keyboard.press('Enter').catch(() => { });
  }

  /**
   * Aguarda a conclusão do fluxo de autenticação (redirect para fora de auth.uber.com) com re-acionamento proativo.
   */
  private async waitForAuthCompletion(page: Page): Promise<void> {
    const maxWait = 35000;
    const startTime = Date.now();
    let lastRetry = Date.now();

    while (Date.now() - startTime < maxWait) {
      const url = page.url();
      if (!url.includes('auth.uber.com')) {
        logger.info({ finalUrl: url }, '[BrowserLoginService] Saída do auth.uber.com detectada.');
        return;
      }

      // Se ainda estiver na tela de senha ou login após 600ms, força novo clique para destravar
      if (Date.now() - lastRetry > 600) {
        lastRetry = Date.now();
        // Detecção + clique atômico em uma única chamada
        await page.evaluate(() => {
          const passEl = document.querySelector<HTMLInputElement>('input[type="password"], #PASSWORD, #password');
          if (passEl && passEl.offsetParent !== null) {
            const btn = document.getElementById('forward-button') ||
              document.querySelector('[data-testid="forward-button"]') ||
              document.querySelector('button[type="submit"]');
            if (btn) {
              btn.removeAttribute('disabled');
              (btn as HTMLElement).click();
            }
            const form = document.querySelector('form');
            if (form && typeof form.requestSubmit === 'function') {
              try { form.requestSubmit(); } catch { }
            }
          }
        }).catch(() => { });
      }

      await page.waitForTimeout(50);
    }

    logger.warn('[BrowserLoginService] Timeout aguardando saída de auth.uber.com. Continuando...');
  }
}