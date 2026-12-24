import { chromium, BrowserContext, Page, Browser } from 'playwright';
import { logger } from '../../../core/logger';
import { config } from '../../../config/env';
import * as path from 'path';
import * as fs from 'fs';
import * as crypto from 'crypto';
import { spawn, ChildProcess } from 'child_process';

export interface StealthProfile {
  id: string;
  name: string;
  profileDir: string;
  createdAt: number;
}

interface ActiveSession {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  profileId: string;
  chromeProcess?: ChildProcess;
}

const PROFILES_BASE_DIR = path.resolve(process.cwd(), 'storage', 'stealth-profiles');
const PROFILES_MANIFEST = path.join(PROFILES_BASE_DIR, 'profiles.json');

export class StealthBrowserService {
  private static instance: StealthBrowserService;
  private static activeSessions = new Map<string, ActiveSession>();
  private static profilesInUse = new Set<string>();
  private static waiters: Array<{ resolve: (id: string) => void; reject: (err: Error) => void }> = [];

  static getInstance(): StealthBrowserService {
    if (!StealthBrowserService.instance) {
      StealthBrowserService.instance = new StealthBrowserService();
    }
    return StealthBrowserService.instance;
  }

  private ensureBaseDir(): void {
    if (!fs.existsSync(PROFILES_BASE_DIR)) {
      fs.mkdirSync(PROFILES_BASE_DIR, { recursive: true });
    }
  }

  private loadManifest(): StealthProfile[] {
    this.ensureBaseDir();
    if (!fs.existsSync(PROFILES_MANIFEST)) return [];
    try {
      return JSON.parse(fs.readFileSync(PROFILES_MANIFEST, 'utf-8'));
    } catch {
      return [];
    }
  }

  private saveManifest(profiles: StealthProfile[]): void {
    this.ensureBaseDir();
    fs.writeFileSync(PROFILES_MANIFEST, JSON.stringify(profiles, null, 2));
  }

  listProfiles(): StealthProfile[] {
    return this.loadManifest();
  }

  createProfile(name?: string): StealthProfile {
    const profiles = this.loadManifest();
    const id = crypto.randomUUID().slice(0, 8);
    const profileDir = path.join(PROFILES_BASE_DIR, id);
    fs.mkdirSync(profileDir, { recursive: true });

    const profile: StealthProfile = {
      id,
      name: name || `Stealth Profile ${profiles.length + 1}`,
      profileDir,
      createdAt: Date.now(),
    };
    profiles.push(profile);
    this.saveManifest(profiles);
    logger.info({ profileId: id, name: profile.name }, '[StealthBrowser] Profile created.');
    return profile;
  }

  clearProfileData(profileId: string): void {
    const profiles = this.loadManifest();
    const profile = profiles.find((p) => p.id === profileId);
    if (!profile) return;

    if (fs.existsSync(profile.profileDir)) {
      fs.rmSync(profile.profileDir, { recursive: true, force: true });
      fs.mkdirSync(profile.profileDir, { recursive: true });
    }
    logger.info({ profileId }, '[StealthBrowser] Profile data cleared.');
  }

  deleteProfile(profileId: string): void {
    let profiles = this.loadManifest();
    const profile = profiles.find((p) => p.id === profileId);
    if (profile?.profileDir && fs.existsSync(profile.profileDir)) {
      fs.rmSync(profile.profileDir, { recursive: true, force: true });
    }
    profiles = profiles.filter((p) => p.id !== profileId);
    this.saveManifest(profiles);
    logger.info({ profileId }, '[StealthBrowser] Profile deleted.');
  }

  async acquireProfile(cleanData = true): Promise<string> {
    const profiles = this.loadManifest();
    const available = profiles.find((p) => !StealthBrowserService.profilesInUse.has(p.id));
    if (available) {
      if (cleanData) {
        this.clearProfileData(available.id);
      }
      StealthBrowserService.profilesInUse.add(available.id);
      return available.id;
    }

    if (profiles.length < 10) {
      const newProfile = this.createProfile();
      StealthBrowserService.profilesInUse.add(newProfile.id);
      return newProfile.id;
    }

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        const idx = StealthBrowserService.waiters.findIndex((w) => w.resolve === resolve);
        if (idx !== -1) StealthBrowserService.waiters.splice(idx, 1);
        reject(new Error('Timeout waiting for available stealth profile'));
      }, 120_000);
      StealthBrowserService.waiters.push({
        resolve: (id) => { clearTimeout(timeout); resolve(id); },
        reject,
      });
    });
  }

  releaseProfile(profileId: string): void {
    StealthBrowserService.profilesInUse.delete(profileId);
    if (StealthBrowserService.waiters.length > 0) {
      const [waiter] = StealthBrowserService.waiters.splice(0, 1);
      StealthBrowserService.profilesInUse.add(profileId);
      waiter.resolve(profileId);
    }
  }

  async startBrowser(
    profileId: string,
    proxyUrl?: string
  ): Promise<{ browser: Browser; context: BrowserContext; page: Page; profileId: string }> {
    const profiles = this.loadManifest();
    let profile = profiles.find((p) => p.id === profileId);
    if (!profile) {
      profile = this.createProfile();
      profileId = profile.id;
    }

    const proxyToUse = proxyUrl || config.proxyUrl;
    let proxyConfig: { server: string; username?: string; password?: string } | undefined;
    if (proxyToUse && proxyToUse !== 'direct' && proxyToUse !== 'none') {
      proxyConfig = this.parseProxyForPlaywright(proxyToUse);
    }

    const isHeadless = config.headless ?? (process.env.NODE_ENV === 'production' || !process.env.DISPLAY);

    // Estrategia: lanca Chrome real como processo EXTERNO normal (sem flags de automacao)
    // e conecta Playwright via CDP. Igual a como voce abre o Chrome manualmente.
    // Isso faz o TLS fingerprint, WebGL, e JS globals serem identicos a um Chrome normal.
    const chromePath = this.findChromeExecutable();
    let context: BrowserContext;
    let chromeProcess: ChildProcess | undefined;

    if (chromePath) {
      const debugPort = 9222 + Math.floor(Math.random() * 30000);

      const chromeArgs = [
        `--user-data-dir=${profile.profileDir}`,
        `--remote-debugging-port=${debugPort}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-networking',
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--disable-features=IsolateOrigins,site-per-process',
        '--lang=pt-BR',
        '--disable-infobars',
        // Proxy server sem auth (auth sera via CDP Fetch.authRequired)
        ...(proxyConfig ? [`--proxy-server=${proxyConfig.server}`] : []),
        ...(isHeadless ? ['--headless=new'] : []),
        'about:blank',
      ];

      logger.info({ chromePath, debugPort, hasProxy: !!proxyConfig }, '[StealthBrowser] Lancando Chrome REAL como processo externo...');

      chromeProcess = spawn(chromePath, chromeArgs, {
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: false,
      });

      // Aguarda Chrome iniciar e abrir a porta de debug
      const wsEndpoint = await this.waitForChromeDebugPort(debugPort, 15000);
      logger.info({ wsEndpoint: wsEndpoint.substring(0, 60) }, '[StealthBrowser] Chrome real iniciado. Conectando via CDP...');

      const browser = await chromium.connectOverCDP(wsEndpoint);
      const contexts = browser.contexts();
      context = contexts[0];

      if (!context) {
        throw new Error('[StealthBrowser] Nenhum context encontrado no Chrome conectado.');
      }

      await this.injectStealthScripts(context);

      const page = context.pages()[0] || await context.newPage();

      // Configura proxy auth via CDP Fetch (invisivel para fingerprint, funciona em qualquer Chrome)
      if (proxyConfig?.username && proxyConfig?.password) {
        await this.setupCdpProxyAuth(page, proxyConfig.username, proxyConfig.password);
        // Tambem configura para novas paginas/tabs que o Chrome abrir
        context.on('page', async (newPage) => {
          try {
            await this.setupCdpProxyAuth(newPage, proxyConfig!.username!, proxyConfig!.password!);
          } catch {}
        });
      }

      StealthBrowserService.activeSessions.set(profileId, { browser, context, page, profileId, chromeProcess });
      logger.info({ profileId, headless: isHeadless, proxy: !!proxyConfig }, '[StealthBrowser] Chrome REAL conectado via CDP (zero automation flags).');
      return { browser, context, page, profileId };
    }

    // Fallback: Playwright com channel chrome ou Chromium bundled
    logger.warn('[StealthBrowser] Chrome nao encontrado. Fallback para Playwright launcher (menos stealth).');
    const launchOptions = {
      headless: isHeadless,
      viewport: isHeadless ? { width: 1920, height: 1080 } : null as any,
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
      locale: 'pt-BR',
      timezoneId: 'America/Sao_Paulo',
      geolocation: { latitude: -22.9068, longitude: -43.1729 },
      permissions: ['geolocation' as const, 'notifications' as const],
      extraHTTPHeaders: {
        'sec-ch-ua': '"Not-A.Brand";v="99", "Google Chrome";v="157", "Chromium";v="157"',
        'sec-ch-ua-mobile': '?0',
        'sec-ch-ua-platform': '"macOS"',
      },
      args: [
        '--disable-blink-features=AutomationControlled',
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-infobars',
        '--lang=pt-BR',
      ],
      ignoreDefaultArgs: ['--enable-automation'],
      ...(proxyConfig ? { proxy: proxyConfig } : {}),
    };

    context = await chromium.launchPersistentContext(profile.profileDir, launchOptions);
    await this.injectStealthScripts(context);

    const page = context.pages()[0] || await context.newPage();
    const browser = context.browser()!;
    StealthBrowserService.activeSessions.set(profileId, { browser, context, page, profileId });

    logger.info({ profileId, headless: isHeadless, proxy: !!proxyConfig }, '[StealthBrowser] Browser (Chromium fallback) started.');
    return { browser, context, page, profileId };
  }

  /**
   * Encontra o executavel do Google Chrome real instalado no sistema.
   */
  private findChromeExecutable(): string | null {
    const isWin = process.platform === 'win32';
    const isMac = process.platform === 'darwin';

    const candidates: string[] = isWin
      ? [
          path.join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(process.env['LOCALAPPDATA'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
        ]
      : isMac
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium-browser', '/usr/bin/chromium'];

    for (const candidate of candidates) {
      if (candidate && fs.existsSync(candidate)) {
        logger.info({ path: candidate }, '[StealthBrowser] Chrome encontrado.');
        return candidate;
      }
    }

    logger.warn('[StealthBrowser] Google Chrome nao encontrado em nenhum caminho padrao.');
    return null;
  }

  /**
   * Aguarda o Chrome abrir a porta de debug e retorna o WebSocket endpoint.
   */
  private async waitForChromeDebugPort(port: number, timeoutMs: number): Promise<string> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        const http = await import('http');
        const data = await new Promise<string>((resolve, reject) => {
          const req = http.get(`http://127.0.0.1:${port}/json/version`, (res) => {
            let body = '';
            res.on('data', (chunk: Buffer) => { body += chunk.toString(); });
            res.on('end', () => resolve(body));
          });
          req.on('error', reject);
          req.setTimeout(1000, () => { req.destroy(); reject(new Error('timeout')); });
        });
        const json = JSON.parse(data);
        if (json.webSocketDebuggerUrl) {
          return json.webSocketDebuggerUrl;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`Chrome nao abriu porta de debug ${port} em ${timeoutMs}ms`);
  }

  /**
   * Configura proxy auth via CDP Fetch domain.
   * Intercepta 407 Proxy Auth Required e responde com credenciais.
   * Invisivel para paginas web — funciona em qualquer versao do Chrome.
   */
  private async setupCdpProxyAuth(page: Page, username: string, password: string): Promise<void> {
    const cdpSession = await page.context().newCDPSession(page);

    await cdpSession.send('Fetch.enable', {
      handleAuthRequests: true,
      patterns: [{ requestStage: 'Request' }],
    });

    cdpSession.on('Fetch.authRequired', async (event: any) => {
      logger.info('[StealthBrowser] Proxy auth requested via CDP Fetch. Fornecendo credenciais...');
      try {
        await cdpSession.send('Fetch.continueWithAuth', {
          requestId: event.requestId,
          authChallengeResponse: {
            response: 'ProvideCredentials',
            username,
            password,
          },
        });
      } catch (err) {
        logger.warn({ error: (err as Error).message }, '[StealthBrowser] Erro ao fornecer credenciais de proxy.');
      }
    });

    cdpSession.on('Fetch.requestPaused', async (event: any) => {
      try {
        await cdpSession.send('Fetch.continueRequest', { requestId: event.requestId });
      } catch {}
    });

    logger.info('[StealthBrowser] Proxy auth via CDP Fetch configurado.');
  }

  async stopBrowser(profileId: string, keepProfileData = false): Promise<void> {
    const session = StealthBrowserService.activeSessions.get(profileId);
    if (session) {
      try { await session.context.close(); } catch {}
      try { await session.browser.close(); } catch {}
      if (session.chromeProcess && !session.chromeProcess.killed) {
        try { session.chromeProcess.kill('SIGTERM'); } catch {}
      }
      StealthBrowserService.activeSessions.delete(profileId);
    }
    if (!keepProfileData) {
      this.clearProfileData(profileId);
    }
    this.releaseProfile(profileId);
    logger.info({ profileId, keepProfileData }, '[StealthBrowser] Browser stopped.');
  }

  getStatus(): {
    online: boolean;
    profilesCount: number;
    profiles: Array<{ id: string; name: string }>;
    activeSessions: number;
  } {
    const profiles = this.loadManifest();
    return {
      online: true,
      profilesCount: profiles.length,
      profiles: profiles.map((p) => ({ id: p.id, name: p.name })),
      activeSessions: StealthBrowserService.activeSessions.size,
    };
  }

  private async injectStealthScripts(context: BrowserContext): Promise<void> {
    await context.addInitScript(() => {
      // 1. Remove navigator.webdriver
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });

      // 2. Spoof navigator.languages
      Object.defineProperty(navigator, 'languages', {
        get: () => ['pt-BR', 'pt', 'en-US', 'en'],
      });

      // 3. Spoof navigator.plugins (Chrome has 5 default plugins)
      Object.defineProperty(navigator, 'plugins', {
        get: () => {
          const plugins = [
            { name: 'Chrome PDF Plugin', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
            { name: 'Chrome PDF Viewer', filename: 'mhjfbmdgcfjbbpaeojofohoefgiehjai', description: '' },
            { name: 'Chromium PDF Plugin', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
            { name: 'Chromium PDF Viewer', filename: 'mhjfbmdgcfjbbpaeojofohoefgiehjai', description: '' },
            { name: 'Native Client', filename: 'internal-nacl-plugin', description: '' },
          ];
          const arr: any = plugins;
          arr.item = (i: number) => arr[i] || null;
          arr.namedItem = (name: string) => arr.find((p: any) => p.name === name) || null;
          arr.refresh = () => {};
          return arr;
        },
      });

      // 4. Spoof window.chrome runtime
      if (!(window as any).chrome) {
        (window as any).chrome = {};
      }
      (window as any).chrome.runtime = {
        connect: () => {},
        sendMessage: () => {},
        onMessage: { addListener: () => {}, removeListener: () => {} },
        id: undefined,
      };
      (window as any).chrome.loadTimes = function () {
        return {
          commitLoadTime: Date.now() / 1000,
          connectionInfo: 'h2',
          finishDocumentLoadTime: Date.now() / 1000 + 0.1,
          finishLoadTime: Date.now() / 1000 + 0.2,
          firstPaintAfterLoadTime: 0,
          firstPaintTime: Date.now() / 1000 + 0.05,
          navigationType: 'Other',
          npnNegotiatedProtocol: 'h2',
          requestTime: Date.now() / 1000 - 0.5,
          startLoadTime: Date.now() / 1000 - 0.4,
          wasAlternateProtocolAvailable: false,
          wasFetchedViaSpdy: true,
          wasNpnNegotiated: true,
        };
      };
      (window as any).chrome.csi = function () {
        return {
          onloadT: Date.now(),
          startE: Date.now() - 500,
          pageT: 500,
          tran: 15,
        };
      };

      // 5. Spoof permissions API
      const originalQuery = Permissions.prototype.query;
      Permissions.prototype.query = function (desc: any) {
        if (desc.name === 'notifications') {
          return Promise.resolve({ state: 'default', onchange: null } as unknown as PermissionStatus);
        }
        return originalQuery.call(this, desc);
      };

      // 6. Spoof navigator.connection
      Object.defineProperty(navigator, 'connection', {
        get: () => ({
          effectiveType: '4g',
          rtt: 50,
          downlink: 10,
          saveData: false,
          onchange: null,
        }),
      });

      // 7. Spoof navigator.hardwareConcurrency
      Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 });

      // 8. Spoof navigator.deviceMemory
      Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 });

      // 9. Spoof navigator.maxTouchPoints (desktop = 0)
      Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 0 });

      // 10. Spoof navigator.platform (macOS)
      Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' });

      // 11. Spoof navigator.vendor
      Object.defineProperty(navigator, 'vendor', { get: () => 'Google Inc.' });

      // 12. Prevent iframe detection of automation
      const origCreateElement = document.createElement.bind(document);
      const origAttachShadow = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function (init: ShadowRootInit) {
        if (init && init.mode === 'closed') {
          init = { ...init, mode: 'open' };
        }
        return origAttachShadow.call(this, init);
      };

      // 13. Spoof screen dimensions
      Object.defineProperty(screen, 'width', { get: () => 1920 });
      Object.defineProperty(screen, 'height', { get: () => 1080 });
      Object.defineProperty(screen, 'availWidth', { get: () => 1920 });
      Object.defineProperty(screen, 'availHeight', { get: () => 1055 });
      Object.defineProperty(screen, 'colorDepth', { get: () => 24 });
      Object.defineProperty(screen, 'pixelDepth', { get: () => 24 });

      // 14. Fix prototype toString leaks
      const patchFn = (fn: Function, name: string) => {
        Object.defineProperty(fn, 'toString', {
          value: () => `function ${name}() { [native code] }`,
        });
      };
      try {
        patchFn(Permissions.prototype.query, 'query');
      } catch {}

      // 15. Spoof WebGL renderer/vendor (SwiftShader is a dead giveaway for headless)
      const getParameterOrig = WebGLRenderingContext.prototype.getParameter;
      WebGLRenderingContext.prototype.getParameter = function (param: number) {
        if (param === 37445) return 'Google Inc. (Apple)';
        if (param === 37446) return 'ANGLE (Apple, Apple M1 Pro, OpenGL 4.1)';
        return getParameterOrig.call(this, param);
      };
      try {
        const getParameterOrig2 = WebGL2RenderingContext.prototype.getParameter;
        WebGL2RenderingContext.prototype.getParameter = function (param: number) {
          if (param === 37445) return 'Google Inc. (Apple)';
          if (param === 37446) return 'ANGLE (Apple, Apple M1 Pro, OpenGL 4.1)';
          return getParameterOrig2.call(this, param);
        };
      } catch {}

      // 16. Hide Playwright/automation globals
      const automationProps = [
        '__playwright', '__pw_manual', '__PW_inspect', '_playwright',
        '__webdriver_evaluate', '__selenium_evaluate', '__fxdriver_evaluate',
        '__driver_evaluate', '__webdriver_unwrap', '__driver_unwrap',
        '__selenium_unwrap', '__fxdriver_unwrap', '_Selenium_IDE_Recorder',
        '_selenium', 'calledSelenium', '__nightmare', '__phantomas',
        'callPhantom', '_phantom', 'Buffer', 'emit', 'spawn',
        'domAutomation', 'domAutomationController',
      ];
      for (const prop of automationProps) {
        try { delete (window as any)[prop]; } catch {}
        try { delete (navigator as any)[prop]; } catch {}
      }

      // 16b. Remove cdc_ prefixed variables (CDP/ChromeDriver traces)
      for (const key of Object.keys(window)) {
        if (key.startsWith('cdc_') || key.startsWith('$cdc_')) {
          try { delete (window as any)[key]; } catch {}
        }
      }
      for (const key of Object.keys(document)) {
        if (key.startsWith('cdc_') || key.startsWith('$cdc_') || key.startsWith('__cdc_')) {
          try { delete (document as any)[key]; } catch {}
        }
      }

      // 17. Spoof navigator.getBattery (macOS laptop)
      (navigator as any).getBattery = () => Promise.resolve({
        charging: true,
        chargingTime: 0,
        dischargingTime: Infinity,
        level: 0.87 + Math.random() * 0.1,
        onchargingchange: null,
        onchargingtimechange: null,
        ondischargingtimechange: null,
        onlevelchange: null,
      });
      patchFn((navigator as any).getBattery, 'getBattery');

      // 18. Disable WebRTC IP leak (prevents real IP detection behind proxy)
      const origRTC = (window as any).RTCPeerConnection || (window as any).webkitRTCPeerConnection;
      if (origRTC) {
        const wrappedRTC = function (this: any, config: any, ...args: any[]) {
          if (config && config.iceServers) {
            config.iceServers = [];
          }
          return new origRTC(config, ...args);
        };
        wrappedRTC.prototype = origRTC.prototype;
        (window as any).RTCPeerConnection = wrappedRTC;
        if ((window as any).webkitRTCPeerConnection) {
          (window as any).webkitRTCPeerConnection = wrappedRTC;
        }
      }

      // 19. Add subtle canvas noise to prevent fingerprint matching
      const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
      HTMLCanvasElement.prototype.toDataURL = function (type?: string, quality?: any) {
        const ctx = this.getContext('2d');
        if (ctx && this.width > 0 && this.height > 0) {
          try {
            const imgData = ctx.getImageData(0, 0, Math.min(this.width, 2), 1);
            imgData.data[0] = (imgData.data[0] + 1) % 256;
            ctx.putImageData(imgData, 0, 0);
          } catch {}
        }
        return origToDataURL.call(this, type, quality);
      };

      // 20. Spoof navigator.userAgentData (Chrome 157)
      if ('userAgentData' in navigator) {
        Object.defineProperty(navigator, 'userAgentData', {
          get: () => ({
            brands: [
              { brand: 'Not-A.Brand', version: '99' },
              { brand: 'Google Chrome', version: '157' },
              { brand: 'Chromium', version: '157' },
            ],
            mobile: false,
            platform: 'macOS',
            getHighEntropyValues: (hints: string[]) => Promise.resolve({
              architecture: 'arm',
              bitness: '64',
              brands: [
                { brand: 'Not-A.Brand', version: '99.0.0.0' },
                { brand: 'Google Chrome', version: '157.0.0.0' },
                { brand: 'Chromium', version: '157.0.0.0' },
              ],
              fullVersionList: [
                { brand: 'Not-A.Brand', version: '99.0.0.0' },
                { brand: 'Google Chrome', version: '157.0.0.0' },
                { brand: 'Chromium', version: '157.0.0.0' },
              ],
              mobile: false,
              model: '',
              platform: 'macOS',
              platformVersion: '14.5.0',
              uaFullVersion: '157.0.0.0',
            }),
          }),
        });
      }
    });
  }

  private parseProxyForPlaywright(proxyUrl: string): { server: string; username?: string; password?: string } {
    let raw = proxyUrl.trim().replace(/^["']+|["']+$/g, '').trim();

    // Format: host:port:user:pass (DataImpulse style)
    const colonParts = raw.split(':');
    if (colonParts.length === 4 && !raw.includes('@') && !raw.includes('://')) {
      const [host, port, user, pass] = colonParts;
      return { server: `http://${host}:${port}`, username: user, password: pass };
    }

    // Add protocol if missing
    if (!raw.startsWith('http://') && !raw.startsWith('https://') && !raw.startsWith('socks5://')) {
      raw = `http://${raw}`;
    }

    try {
      const parsed = new URL(raw);
      if (parsed.username && parsed.password) {
        return {
          server: `${parsed.protocol}//${parsed.hostname}:${parsed.port || '80'}`,
          username: decodeURIComponent(parsed.username),
          password: decodeURIComponent(parsed.password),
        };
      }
      return { server: raw };
    } catch {
      return { server: raw };
    }
  }
}

export const stealthBrowserService = StealthBrowserService.getInstance();
