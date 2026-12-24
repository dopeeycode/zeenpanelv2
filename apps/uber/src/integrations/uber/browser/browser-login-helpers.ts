import { Page } from 'playwright';
import { logger } from '../../../core/logger';
import { CapSolverService } from '../../../modules/captcha/capSolverService';
import { config } from '../../../config/env';

export type SignupScreenType = 'PHONE' | 'SMS_OTP' | 'EMAIL' | 'FULL_NAME' | 'PASSWORD' | 'LEGAL' | 'COMPLETED' | 'BLOCKED_403' | 'ARKOSE_CHALLENGE' | 'UNKNOWN';

export class BrowserSignupHelpers {
  /**
   * Detecta com precisão a tela atual do cadastro na Uber com base nos seletores reais
   * capturados em elements.html (Uber BaseWeb / Progressive Sign-Up).
   */
  static async detectCurrentScreen(page: Page): Promise<SignupScreenType> {
    // 1. Checa se o cadastro já terminou (redirect para wallet, home, m.uber.com)
    const currentUrl = page.url();
    if (
      currentUrl.includes('wallet.uber.com') ||
      currentUrl.includes('m.uber.com/go/home') ||
      (currentUrl.includes('m.uber.com') &&
        !currentUrl.includes('/signup') &&
        !currentUrl.includes('/signin') &&
        !currentUrl.includes('auth.uber.com'))
    ) {
      return 'COMPLETED';
    }

    return await page.evaluate((): SignupScreenType => {
      // Checa Arkose Labs / FunCaptcha challenge ("Protegendo sua conta")
      const bodyText = (document.body?.innerText || '').toLowerCase();
      const hasArkoseText = bodyText.includes('protegendo sua conta') || bodyText.includes('protecting your account') || bodyText.includes('iniciar desafio') || bodyText.includes('start challenge');
      const hasArkoseIframe = !!document.querySelector('iframe[src*="arkoselabs"], iframe[src*="funcaptcha"], iframe[data-e2e="enforcement-frame"]');
      if (hasArkoseText || hasArkoseIframe) {
        return 'ARKOSE_CHALLENGE';
      }

      // Checa modal de bloqueio 403 / Falha na solicitação (modal.html)
      const modal403 = document.querySelector('[modal-error="403"], [data-testid="support_form.button_start_over"]');
      if (modal403 || (bodyText.includes('falha na solicitação') && bodyText.includes('processar sua solicitação'))) {
        return 'BLOCKED_403';
      }

      // 2. Checa atributos oficiais de tela do BaseWeb (screen-test e flow-test)
      const mainEl = document.querySelector('[screen-test]');
      const screenTest = mainEl?.getAttribute('screen-test')?.toUpperCase() || '';

      if (screenTest.includes('EMAIL')) return 'EMAIL';
      if (screenTest.includes('FULL_NAME') || screenTest.includes('NAME')) return 'FULL_NAME';
      if (screenTest.includes('LEGAL')) return 'LEGAL';
      if (screenTest.includes('PASSWORD')) return 'PASSWORD';
      if (screenTest.includes('OTP')) return 'SMS_OTP';

      // 3. Checa por IDs exatos de inputs capturados em elements.html
      // OTP: #PHONE_SMS_OTP-0 ou div[data-baseweb="pin-code"]
      const otpInput = document.querySelector<HTMLInputElement>(
        '#PHONE_SMS_OTP-0, [data-baseweb="pin-code"] input, input[id^="PHONE_SMS_OTP"]'
      );
      if (otpInput && otpInput.offsetParent !== null) {
        return 'SMS_OTP';
      }

      // Email: #EMAIL_ADDRESS
      const emailInput = document.querySelector<HTMLInputElement>(
        '#EMAIL_ADDRESS, input[autocomplete="email"], input[type="email"]'
      );
      if (emailInput && emailInput.offsetParent !== null) {
        return 'EMAIL';
      }

      // Nome: #FIRST_NAME e #LAST_NAME
      const firstNameInput = document.querySelector<HTMLInputElement>(
        '#FIRST_NAME, input[autocomplete="given-name"]'
      );
      if (firstNameInput && firstNameInput.offsetParent !== null) {
        return 'FULL_NAME';
      }

      // Legal: #LEGAL_ACCEPT_TERMS ou div[role="checkbox"]
      const legalCheckbox = document.querySelector(
        '#LEGAL_ACCEPT_TERMS, div[role="checkbox"], label[data-baseweb="checkbox-v2"]'
      );
      const hasLegalText = (document.body.innerText || '').toLowerCase().includes('termos');
      if (legalCheckbox && (legalCheckbox as HTMLElement).offsetParent !== null && hasLegalText) {
        return 'LEGAL';
      }

      // Senha: #PASSWORD ou input[type="password"]
      const passInput = document.querySelector<HTMLInputElement>(
        '#PASSWORD, input[type="password"], input[name="password"]'
      );
      if (passInput && passInput.offsetParent !== null) {
        return 'PASSWORD';
      }

      // Telefone inicial: #PHONE_NUMBER_or_EMAIL_ADDRESS ou input[type="tel"]
      const phoneInput = document.querySelector<HTMLInputElement>(
        '#PHONE_NUMBER_or_EMAIL_ADDRESS, input[type="tel"]'
      );
      if (phoneInput && phoneInput.offsetParent !== null) {
        return 'PHONE';
      }

      return 'UNKNOWN';
    }).catch(() => 'UNKNOWN');
  }

  /**
   * Aguarda até que a tela de cadastro mude para um dos tipos esperados.
   */
  static async waitForSignupScreen(
    page: Page,
    expectedScreens: Array<'EMAIL' | 'FULL_NAME' | 'PASSWORD' | 'LEGAL' | 'SMS_OTP' | 'COMPLETED'>,
    timeoutMs = 15000
  ): Promise<SignupScreenType> {
    const startTime = Date.now();
    while (Date.now() - startTime < timeoutMs) {
      const screen = await this.detectCurrentScreen(page);
      if (expectedScreens.includes(screen as any) || screen === 'COMPLETED') {
        logger.info({ screen }, '[BrowserLoginService] 🖥️ Tela esperada detectada.');
        return screen;
      }
      await page.waitForTimeout(100);
    }
    logger.warn({ expected: expectedScreens }, '[BrowserLoginService] Timeout aguardando tela. Continuando...');
    return 'UNKNOWN';
  }

  /**
   * Aguarda conclusão do cadastro (redirect para wallet.uber.com, m.uber.com ou home).
   */
  static async waitForSignupCompletion(page: Page, maxWaitMs = 45000): Promise<boolean> {
    const startTime = Date.now();
    while (Date.now() - startTime < maxWaitMs) {
      const url = page.url();
      if (
        url.includes('wallet.uber.com') ||
        url.includes('m.uber.com/go/home') ||
        (url.includes('m.uber.com/') &&
          !url.includes('/signup') &&
          !url.includes('/signin') &&
          !url.includes('auth.uber.com'))
      ) {
        logger.info({ finalUrl: url }, '[BrowserLoginService] ✅ Cadastro concluído - redirect detectado.');
        return true;
      }
      await page.waitForTimeout(200);
    }
    if (maxWaitMs > 5000) {
      logger.warn('[BrowserLoginService] Timeout aguardando redirect final. Verificando estado atual...');
    }
    return false;
  }

  /**
   * Preenche o campo de e-mail na tela EMAIL_PROGRESSIVE.
   * Utiliza digitação sequencial Playwright (pressSequentially) para atualizar o estado do React BaseWeb,
   * aguarda o botão Avançar ser habilitado e dispara clique garantido com espera de transição de tela.
   */
  static async fillEmailInput(page: Page, email: string): Promise<boolean> {
    let cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      cleanEmail = `user${Date.now()}@outlook.com`;
    }
    logger.info({ email: cleanEmail }, '[BrowserLoginService] ✉️ Preenchendo campo de e-mail...');

    // 1. Aguarda input no DOM
    const inputFound = await page.waitForFunction(() => {
      const input = document.querySelector<HTMLInputElement>(
        '#EMAIL_ADDRESS, input[autocomplete="email"], input[type="email"]'
      );
      return input && input.offsetParent !== null;
    }, { timeout: 15000 }).catch(() => null);

    if (!inputFound) {
      logger.error('[BrowserLoginService] ❌ Campo #EMAIL_ADDRESS não visível no DOM.');
      return false;
    }

    const emailLocator = page.locator('#EMAIL_ADDRESS, input[autocomplete="email"], input[type="email"]').first();

    // 2. Foca, limpa e digita com pressSequentially (dispara eventos CDP reais que o React escuta)
    await emailLocator.click({ timeout: 5000 }).catch(() => {});
    await page.keyboard.press('ControlOrMeta+A').catch(() => {});
    await page.keyboard.press('Backspace').catch(() => {});
    await page.waitForTimeout(100);

    await emailLocator.fill(cleanEmail, { timeout: 3000 }).catch(async () => {
      await emailLocator.pressSequentially(cleanEmail, { delay: 10 }).catch(() => {});
    });

    await page.waitForTimeout(100);

    // 3. Aguarda o BaseWeb validar o e-mail e habilitar o botão Avançar (remove disabled)
    logger.info('[BrowserLoginService] ⏳ Aguardando botão Avançar ficar habilitado após digitar e-mail...');
    await page.waitForFunction(() => {
      const btn = document.querySelector<HTMLButtonElement>(
        '#forward-button, button[data-testid="forward-button"], button[type="submit"]'
      );
      return btn && !btn.disabled && !btn.hasAttribute('disabled');
    }, { timeout: 8000 }).catch(() => {
      logger.warn('[BrowserLoginService] ⚠️ Botão Avançar ainda com disabled ou timeout.');
    });

    // 4. Clique triplo garantido no botão Avançar
    logger.info('[BrowserLoginService] ➡️ Clicando no botão Avançar da tela de e-mail...');
    const forwardBtn = page.locator('#forward-button, button[data-testid="forward-button"], button[type="submit"]').first();
    await forwardBtn.click({ force: true, timeout: 3000 }).catch(() => {});

    await page.evaluate(() => {
      const btn = document.querySelector<HTMLButtonElement>(
        '#forward-button, button[data-testid="forward-button"], button[type="submit"]'
      );
      if (btn) {
        btn.removeAttribute('disabled');
        btn.disabled = false;
        btn.click();
      }
    }).catch(() => false);

    await page.keyboard.press('Enter').catch(() => {});

    // 5. Aguarda transição para fora da tela de e-mail (ou checa erro de validação)
    logger.info('[BrowserLoginService] ⏳ Aguardando transição para fora da tela de e-mail...');
    const transitioned = await page.waitForFunction(() => {
      const emailInput = document.querySelector('#EMAIL_ADDRESS');
      const isStillEmail = emailInput && (emailInput as HTMLElement).offsetParent !== null;
      const nextScreen = document.querySelector(
        '#FIRST_NAME, #LAST_NAME, #LEGAL_ACCEPT_TERMS, [screen-test="FULL_NAME_PROGRESSIVE"], [screen-test="LEGAL"]'
      );
      return !isStillEmail || nextScreen !== null;
    }, { timeout: 10000 }).catch(() => false);

    if (!transitioned) {
      // Checa se a Uber exibiu mensagem de erro inline
      const errorText = await page.evaluate(() => {
        const errEl = document.querySelector(
          '#EMAIL_ADDRESS-error, [data-testid="EMAIL_ADDRESS_ERROR"], [data-testid="inline_error"]'
        );
        return errEl?.textContent?.trim() || '';
      }).catch(() => '');

      if (errorText) {
        logger.warn({ errorText, email: cleanEmail }, '[BrowserLoginService] ⚠️ Erro retornado pela Uber no e-mail.');
        return false;
      }
    }

    return true;
  }

  /**
   * Preenche nome e sobrenome na tela FULL_NAME_PROGRESSIVE.
   * Utiliza pressSequentially individual para cada campo garantindo que o React BaseWeb
   * atualize o estado interno e elimine o erro "Este campo é obrigatório".
   */
  static async fillFullName(page: Page, firstName: string, lastName: string): Promise<boolean> {
    const fn = (firstName || 'Laura').trim();
    const ln = (lastName || 'Silva').trim();
    logger.info({ firstName: fn, lastName: ln }, '[BrowserLoginService] 👤 Preenchendo nome e sobrenome...');

    // 1. Aguarda campos no DOM
    const fieldsFound = await page.waitForFunction(() => {
      const f = document.querySelector<HTMLInputElement>('#FIRST_NAME, input[autocomplete="given-name"]');
      const l = document.querySelector<HTMLInputElement>('#LAST_NAME, input[autocomplete="family-name"]');
      return f && f.offsetParent !== null && l && l.offsetParent !== null;
    }, { timeout: 15000 }).catch(() => null);

    if (!fieldsFound) {
      logger.error('[BrowserLoginService] ❌ Campos #FIRST_NAME e #LAST_NAME não visíveis no DOM.');
      return false;
    }

    // 2. Preenche FIRST_NAME via Playwright fill() (compatível com React BaseWeb)
    const fnLocator = page.locator('#FIRST_NAME, input[autocomplete="given-name"]').first();
    await fnLocator.click({ timeout: 3000 }).catch(() => {});
    await fnLocator.fill(fn, { timeout: 3000 }).catch(async () => {
      await fnLocator.pressSequentially(fn, { delay: 10 }).catch(() => {});
    });

    // 3. Preenche LAST_NAME via Playwright fill()
    const lnLocator = page.locator('#LAST_NAME, input[autocomplete="family-name"]').first();
    await lnLocator.click({ timeout: 3000 }).catch(() => {});
    await lnLocator.fill(ln, { timeout: 3000 }).catch(async () => {
      await lnLocator.pressSequentially(ln, { delay: 10 }).catch(() => {});
    });

    await page.waitForTimeout(100);

    // 5. Clica no botão Avançar: DOM + Playwright + Enter (CLIQUE TRIPLO GARANTIDO)
    logger.info('[BrowserLoginService] ➡️ Clicando no botão Avançar da tela de nome completo...');
    const forwardBtn = page.locator('#forward-button, button[data-testid="forward-button"], button[type="submit"]').first();
    await forwardBtn.click({ force: true, timeout: 3000 }).catch(() => {});

    await page.evaluate(() => {
      const btn = document.querySelector<HTMLButtonElement>(
        '#forward-button, button[data-testid="forward-button"], button[type="submit"]'
      );
      if (btn) {
        btn.removeAttribute('disabled');
        btn.disabled = false;
        btn.click();
      }
    }).catch(() => {});

    await page.keyboard.press('Enter').catch(() => {});

    // 6. Aguarda transição para fora da tela de nome completo
    logger.info('[BrowserLoginService] ⏳ Aguardando transição pós-nome completo...');
    const transitioned = await page.waitForFunction(() => {
      const fnInput = document.querySelector('#FIRST_NAME');
      const isStillOnName = fnInput && (fnInput as HTMLElement).offsetParent !== null;
      const nextScreen = document.querySelector(
        '#LEGAL_ACCEPT_TERMS, [screen-test="LEGAL"], div[role="checkbox"]'
      );
      return !isStillOnName || nextScreen !== null;
    }, { timeout: 8000 }).catch(() => false);

    return !!transitioned;
  }

  /**
   * Aceita termos legais (LEGAL / SIGN_UP) inteiramente no DOM.
   */
  static async acceptLegalTerms(page: Page): Promise<boolean> {
    logger.info('[BrowserLoginService] 📜 Aceitando termos de uso e privacidade da Uber no DOM...');

    // 1. Aguarda container de termos
    await page.waitForFunction(() => {
      const cb = document.querySelector('#LEGAL_ACCEPT_TERMS, div[role="checkbox"], label[data-baseweb="checkbox-v2"]');
      return cb && (cb as HTMLElement).offsetParent !== null;
    }, { timeout: 15000 }).catch(() => null);

    // 2. Clica no checkbox via Playwright locator
    const checkboxLocator = page.locator('div[role="checkbox"], #LEGAL_ACCEPT_TERMS, label[data-baseweb="checkbox-v2"]').first();
    await checkboxLocator.click({ force: true, timeout: 3000 }).catch(() => {});

    // Fallback in-DOM se não marcou
    await page.evaluate(() => {
      const checkboxRole = document.querySelector('div[role="checkbox"]');
      const isAriaChecked = checkboxRole?.getAttribute('aria-checked') === 'true';

      if (!isAriaChecked) {
        if (checkboxRole) {
          (checkboxRole as HTMLElement).click();
        }
        const labelEl = document.querySelector<HTMLElement>(
          '#LEGAL_ACCEPT_TERMS, [data-baseweb="checkbox-v2"], div[role="checkbox"]'
        );
        if (labelEl) {
          labelEl.click();
        }
        const inputEl = document.querySelector<HTMLInputElement>(
          '#LEGAL_ACCEPT_TERMS input[type="checkbox"], input[type="checkbox"]'
        );
        if (inputEl && !inputEl.checked) {
          inputEl.click();
        }
      }
    }).catch(() => {});

    await page.waitForTimeout(150);

    // 3. Clica no botão Avançar via DOM (atômico: habilita + clica + submit)
    await page.evaluate(() => {
      const btn = document.querySelector<HTMLButtonElement>(
        '#forward-button, button[data-testid="forward-button"], button[type="submit"]'
      );
      if (btn) {
        btn.removeAttribute('disabled');
        btn.disabled = false;
        btn.click();
      }
      const form = document.querySelector('form');
      if (form && typeof form.requestSubmit === 'function') {
        try { form.requestSubmit(); } catch {}
      }
    }).catch(() => {});

    const forwardBtn = page.locator('#forward-button, button[data-testid="forward-button"], button[type="submit"]').first();
    await forwardBtn.click({ force: true, timeout: 1000 }).catch(() => {});
    await page.keyboard.press('Enter').catch(() => {});

    logger.info('[BrowserLoginService] ➡️ Termos aceitos e formulário final submetido.');
    await page.waitForTimeout(300);
    return true;
  }

  /**
   * Preenche o código OTP de 4 dígitos nos campos individuais (#PHONE_SMS_OTP-0 .. #PHONE_SMS_OTP-3)
   * e garante clique no botão Avançar.
   */
  static async fillOtpDigits(page: Page, code: string): Promise<boolean> {
    const cleanDigits = code.trim().replace(/\D/g, '').slice(0, 4);
    if (cleanDigits.length < 4) {
      logger.warn({ code, cleanDigits }, '[OTP] ⚠️ Código OTP inválido (menos de 4 dígitos).');
      return false;
    }
    logger.info({ cleanDigits }, '[OTP] 🔢 Inserindo OTP de 4 dígitos...');

    // ========== Aguarda #PHONE_SMS_OTP-0 aparecer no DOM ==========
    const boxFound = await page.waitForFunction(() => {
      const b0 = document.querySelector<HTMLInputElement>('#PHONE_SMS_OTP-0, [data-baseweb="pin-code"] input');
      return b0 && b0.offsetParent !== null;
    }, { timeout: 12000 }).catch(() => null);

    if (!boxFound) {
      logger.error('[OTP] ❌ Campo #PHONE_SMS_OTP-0 NÃO encontrado no DOM!');
      return false;
    }

    // 1. Injeção atômica de todos os dígitos OTP via DOM (máxima velocidade)
    await page.evaluate((digits: string) => {
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;

      for (let i = 0; i < digits.length; i++) {
        const el = document.querySelector<HTMLInputElement>(`#PHONE_SMS_OTP-${i}`);
        if (!el || el.value === digits[i]) continue;

        el.focus();
        el.select();

        const tracker = (el as any)._valueTracker;
        if (tracker) {
          tracker.setValue('');
        }

        if (nativeSetter) {
          nativeSetter.call(el, digits[i]);
        } else {
          el.value = digits[i];
        }

        el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: digits[i] }));
        el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      }
    }, cleanDigits).catch(() => {});

    await page.waitForTimeout(100);

    // 2. Submete e aguarda transição
    await this.submitOtpAndWaitTransition(page);
    return true;
  }

  /**
   * Clica no botão Avançar após preencher OTP via DOM + Playwright + Enter e aguarda transição.
   */
  private static async submitOtpAndWaitTransition(page: Page): Promise<void> {
    logger.info('[OTP] ➡️ Submetendo OTP (DOM + Playwright click + Enter)...');

    // 1. Aguarda o botão Avançar ficar habilitado no DOM
    await page.waitForFunction(() => {
      const btn = document.querySelector<HTMLButtonElement>(
        '#forward-button, button[data-testid="forward-button"], button[type="submit"]'
      );
      return btn && !btn.disabled && !btn.hasAttribute('disabled');
    }, { timeout: 5000 }).catch(() => {});

    // 2. Clique redundante via Playwright locator
    const forwardBtn = page.locator('#forward-button, button[data-testid="forward-button"], button[type="submit"]').first();
    await forwardBtn.click({ force: true, timeout: 3000 }).catch(() => {});

    // 3. Clica no botão Avançar via DOM
    await page.evaluate(() => {
      const btn = document.querySelector<HTMLButtonElement>(
        '#forward-button, button[data-testid="forward-button"], button[type="submit"]'
      );
      if (btn) {
        btn.removeAttribute('disabled');
        btn.disabled = false;
        btn.click();
      }
    }).catch(() => {});

    // 4. Pressiona Enter
    await page.keyboard.press('Enter').catch(() => {});

    // 5. Aguarda transição de tela (pin-code desaparece ou próxima tela surge)
    logger.info('[OTP] ⏳ Aguardando transição de tela pós-OTP...');
    await page.waitForFunction(() => {
      const pinCodeEl = document.querySelector('[data-baseweb="pin-code"]');
      const nextScreenEl = document.querySelector('#EMAIL_ADDRESS, #FIRST_NAME, #LEGAL_ACCEPT_TERMS, [screen-test]');
      return !pinCodeEl || nextScreenEl !== null;
    }, { timeout: 8000 }).catch(() => {
      logger.warn('[OTP] ⚠️ Timeout aguardando transição pós-OTP.');
    });
  }

  /**
   * Detecta e resolve o Arkose Labs FunCaptcha ("Protegendo sua conta") via CapSolver.
   * Extrai o blob da pagina, envia para CapSolver, e injeta o token de volta.
   * Retorna true se resolveu, false se falhou ou nao havia challenge.
   */
  static async solveArkoseChallenge(page: Page): Promise<boolean> {
    logger.info('[Arkose] Detectado desafio Arkose Labs "Protegendo sua conta". Iniciando resolucao via CapSolver...');

    const capSolver = new CapSolverService(config.capSolverApiKey);

    try {
      // 1. Extrai o blob/data do challenge da pagina (esta no script ou no iframe src)
      const arkoseData = await page.evaluate(() => {
        // Tenta extrair de meta tags, scripts inline, ou URL params
        const scripts = Array.from(document.querySelectorAll('script'));
        for (const s of scripts) {
          const text = s.textContent || '';
          // Procura por blob data no script da Arkose
          const blobMatch = text.match(/"data"\s*:\s*"(\{[^"]+\})"/);
          if (blobMatch) return { blob: blobMatch[1] };
          const dataMatch = text.match(/data:\s*"([^"]+)"/);
          if (dataMatch) return { blob: dataMatch[1] };
        }

        // Tenta extrair da URL do iframe
        const iframe = document.querySelector('iframe[src*="arkoselabs"], iframe[src*="funcaptcha"]') as HTMLIFrameElement;
        if (iframe?.src) {
          try {
            const url = new URL(iframe.src);
            const data = url.searchParams.get('data');
            if (data) return { blob: data };
          } catch {}
        }

        // Extrai public key da URL se possivel
        const pageUrl = window.location.href;
        const pkMatch = pageUrl.match(/pk=([A-F0-9-]+)/i);

        return { blob: undefined, publicKey: pkMatch?.[1] };
      }).catch(() => ({ blob: undefined }));

      // 2. Resolve via CapSolver
      const websiteURL = page.url();
      const publicKey = '1BE2475D-0F5A-4188-B20A-A9943639840C';

      logger.info({ websiteURL, hasBlob: !!arkoseData.blob }, '[Arkose] Enviando challenge para CapSolver...');
      const token = await capSolver.solveArkose(websiteURL, publicKey, arkoseData.blob);

      if (!token || token.startsWith('mock_')) {
        logger.warn('[Arkose] CapSolver retornou token mock ou vazio. Nao foi possivel resolver.');
        return false;
      }

      logger.info('[Arkose] Token obtido do CapSolver. Injetando na pagina...');

      // 3. Injeta o token na pagina via callback do Arkose
      const injected = await page.evaluate((arkoseToken: string) => {
        // Metodo 1: Callback global do Arkose
        const win = window as any;
        if (typeof win.onArkoseSuccess === 'function') {
          win.onArkoseSuccess(arkoseToken);
          return 'callback';
        }
        if (typeof win.arkoseCallback === 'function') {
          win.arkoseCallback({ token: arkoseToken });
          return 'arkoseCallback';
        }
        // Metodo 2: Enforcement callback
        if (win.ArkoseEnforcement && typeof win.ArkoseEnforcement.setConfig === 'function') {
          win.ArkoseEnforcement.setConfig({ data: { token: arkoseToken } });
          return 'enforcement';
        }
        // Metodo 3: Preenche input hidden com o token
        const tokenInput = document.querySelector<HTMLInputElement>(
          'input[name="fc-token"], input[name="verification-token"], input[name="arkose_token"]'
        );
        if (tokenInput) {
          tokenInput.value = arkoseToken;
          tokenInput.dispatchEvent(new Event('input', { bubbles: true }));
          tokenInput.dispatchEvent(new Event('change', { bubbles: true }));
          return 'input';
        }
        // Metodo 4: Dispatch CustomEvent com o token
        document.dispatchEvent(new CustomEvent('arkose-token', { detail: { token: arkoseToken } }));
        window.postMessage({ type: 'arkose-token', token: arkoseToken }, '*');
        return 'postMessage';
      }, token);

      logger.info({ method: injected }, '[Arkose] Token injetado na pagina.');

      // 4. Aguarda a pagina processar o token (redirect ou transicao de tela)
      await page.waitForTimeout(1000);

      // 5. Se ainda na mesma pagina, tenta clicar no botao "Iniciar desafio" / submit
      const stillOnChallenge = await page.evaluate(() => {
        const text = (document.body?.innerText || '').toLowerCase();
        return text.includes('protegendo sua conta') || text.includes('protecting your account');
      }).catch(() => false);

      if (stillOnChallenge) {
        logger.info('[Arkose] Pagina ainda mostra challenge. Tentando submit forcado...');
        // Tenta submeter o form
        await page.evaluate(() => {
          const form = document.querySelector('form');
          if (form) form.submit();
          const submitBtn = document.querySelector<HTMLButtonElement>(
            'button[type="submit"], button:not([disabled])'
          );
          if (submitBtn) submitBtn.click();
        }).catch(() => {});
        await page.waitForTimeout(2000);
      }

      // 6. Verifica se saiu da tela de challenge
      const resolved = await page.evaluate(() => {
        const text = (document.body?.innerText || '').toLowerCase();
        return !text.includes('protegendo sua conta') && !text.includes('protecting your account');
      }).catch(() => false);

      if (resolved) {
        logger.info('[Arkose] Challenge Arkose resolvido com sucesso!');
        return true;
      }

      logger.warn('[Arkose] Token injetado mas pagina nao transitou. Challenge pode precisar de interacao adicional.');
      return false;
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      logger.error({ error: errMsg }, '[Arkose] Falha ao resolver challenge Arkose via CapSolver.');
      return false;
    }
  }
}