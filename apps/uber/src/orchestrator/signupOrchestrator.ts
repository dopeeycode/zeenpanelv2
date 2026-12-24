import { config } from '../config/env';
import { HttpClient } from '../core/httpClient';
import { SignupSession } from '../core/sessionState';
import { UserInfo, SmsActivateNumber, TelegramUserCredentials, ISmsProvider, SmsProviderType } from '../core/types';
import { logger } from '../core/logger';
import { resolveSmsProvider } from '../modules/sms/smsResolver';
import { CapSolverService } from '../modules/captcha/capSolverService';
import { UberAuthService } from '../modules/uber/authService';
import { UberAccountService } from '../modules/uber/accountService';
import { UberMService } from '../modules/uber/mService';
import { UberPaymentService } from '../modules/uber/paymentService';
import { BrowserLoginService, type AdsPowerUserConfig, type BrowserProvider } from '../integrations/uber/browser/browser-login.service';

import { generatePersonIdentity } from '../utils/nameGenerator';

export interface SignupPipelineErrorOptions {
  step: string;
  phone?: string;
  email?: string;
  inAuthSessionID?: string;
  screenType?: string;
  details?: unknown;
}

export class SignupPipelineError extends Error {
  public readonly step: string;
  public readonly phone?: string;
  public readonly email?: string;
  public readonly inAuthSessionID?: string;
  public readonly screenType?: string;
  public readonly details?: unknown;

  constructor(message: string, options: SignupPipelineErrorOptions) {
    super(message);
    this.name = 'SignupPipelineError';
    this.step = options.step;
    this.phone = options.phone;
    this.email = options.email;
    this.inAuthSessionID = options.inAuthSessionID;
    this.screenType = options.screenType;
    this.details = options.details;
  }
}

export type DebugLogCallback = (type: 'info' | 'request' | 'response' | 'error' | 'warn', text: string) => void;

/**
 * Orquestrador principal do pipeline de cadastro estado-dependente na Uber 2.0.
 * Utiliza o fluxo de Telefone Primeiro (SMS OTP) e geração de e-mail @outlook.com único sem necessidade de validação Mail.tm.
 * Suporta modo apenas criação ('CRIAR') ou criação + vinculação de cartão ('CRIAR_E_VINCULAR').
 * Aceita credenciais Telegram dinâmicas do payload (produção) ou usa .env como fallback (dev).
 */
export class SignupOrchestrator {
  private httpClient: HttpClient;
  private smsProvider: ISmsProvider;
  private capSolver: CapSolverService;
  private authService: UberAuthService;
  private accountService: UberAccountService;
  private mService: UberMService;
  private paymentService: UberPaymentService;
  private onDebugLog?: DebugLogCallback;
  private abortSignal?: AbortSignal;
  private onSmsReceived?: (code: string) => Promise<void> | void;
  private adspowerConfig?: AdsPowerUserConfig;
  private browserProvider: BrowserProvider;
  private currentBrowserLogin?: BrowserLoginService;
  private currentActivationId?: string;
  private isAborted = false;
  private smsProviderType: SmsProviderType;
  private smsProviderName: string;

  constructor(
    onDebugLog?: DebugLogCallback,
    telegramCredentials?: TelegramUserCredentials,
    abortSignal?: AbortSignal,
    onSmsReceived?: (code: string) => Promise<void> | void,
    adspowerConfig?: AdsPowerUserConfig,
    smsProviderType?: SmsProviderType,
    meuSmsApiKey?: string,
    browserProvider?: BrowserProvider
  ) {
    this.onDebugLog = onDebugLog;
    this.abortSignal = abortSignal;
    this.onSmsReceived = onSmsReceived;
    this.adspowerConfig = adspowerConfig;
    this.browserProvider = browserProvider || 'adspower';
    this.httpClient = new HttpClient(config.proxyUrl, abortSignal);

    this.smsProviderType = smsProviderType || (config.smsProvider as SmsProviderType) || 'telegram';
    this.smsProviderName =
      this.smsProviderType === 'meusms'
        ? 'MeuSMS (Servidor 1 / Brasil)'
        : this.smsProviderType === 'sms-activate'
        ? 'SMS-Activate'
        : 'Telegram MTProto';

    this.smsProvider = resolveSmsProvider({
      providerType: this.smsProviderType,
      telegramCredentials,
      meuSmsApiKey,
      abortSignal,
    });

    this.capSolver = new CapSolverService(config.capSolverApiKey);
    this.authService = new UberAuthService(this.httpClient, onDebugLog);
    this.accountService = new UberAccountService(this.httpClient, onDebugLog);
    this.mService = new UberMService(this.httpClient);
    this.paymentService = new UberPaymentService(this.httpClient, onDebugLog);
  }

  public checkAbort(): void {
    if (this.isAborted || this.abortSignal?.aborted) {
      throw new Error('PROCESSO_INTERROMPIDO_PELO_USUARIO');
    }
  }

  public async abort(): Promise<void> {
    this.isAborted = true;
    this.emitLog('warn', '[Orchestrator] Parada imediata solicitada pelo usuário. Encerrando subprocessos...');
    if (this.currentBrowserLogin) {
      this.currentBrowserLogin.abort();
    }
    if (this.currentActivationId) {
      const actId = this.currentActivationId;
      this.currentActivationId = undefined;
      await this.smsProvider.setStatus(actId, 8).catch(() => {});
    }
  }

  private emitLog(type: 'info' | 'request' | 'response' | 'error' | 'warn', text: string) {
    if (this.onDebugLog) {
      this.onDebugLog(type, text);
    }
  }

  /**
   * Executa a sequência completa do pipeline de cadastro e ativação inicial do dispositivo por SMS.
   * @param partialUser Informações parciais do usuário (nome, sobrenome, gênero, cartão, etc)
   */
  public async run(partialUser?: Partial<UserInfo>): Promise<SignupSession> {
    this.emitLog('info', '====================================================');
    this.emitLog('info', '   INICIANDO ORQUESTRADOR DE CADASTRO NA UBER 2.0   ');
    this.emitLog('info', '   FLUXO: TELEFONE PRIMEIRO -> SMS OTP -> EMAIL OUTLOOK');
    this.emitLog('info', '====================================================');

    // 1. Geração de Identidade (Masculino, Feminino, Aleatório ou Customizado) + E-mail @outlook.com
    const identity = generatePersonIdentity(
      partialUser?.gender || 'aleatorio',
      partialUser?.firstName,
      partialUser?.lastName
    );

    const firstName = identity.firstName;
    const lastName = identity.lastName;
    const initialEmail = identity.email;
    const emailPassword = identity.emailPassword;

    this.emitLog('info', `[Gerador de Identidade] Perfil: ${partialUser?.gender || 'aleatório'} | Titular: ${firstName} ${lastName}`);
    this.emitLog('info', `[Gerador de Identidade] E-mail @outlook.com Gerado: ${initialEmail}`);

    const user: UserInfo = {
      firstName,
      lastName,
      email: initialEmail,
      emailPassword,
      countryCode: partialUser?.countryCode || 'BR',
      card: partialUser?.card,
      operationType: partialUser?.operationType || (partialUser?.card ? 'CRIAR_E_VINCULAR' : 'CRIAR'),
      gender: partialUser?.gender || 'aleatorio',
    };

    const session = new SignupSession(user);
    let smsData: SmsActivateNumber | null = null;

    // ⚠️ REGRA CRÍTICA: Garante isolamento absoluto de sessão para cada conta (CookieJar 100% virgem)
    // Elimina qualquer vazamento de cookies da conta anterior para a próxima conta em lotes sequenciais
    this.httpClient = new HttpClient(config.proxyUrl, this.abortSignal);
    this.authService = new UberAuthService(this.httpClient, this.onDebugLog);
    this.accountService = new UberAccountService(this.httpClient, this.onDebugLog);
    this.mService = new UberMService(this.httpClient);
    this.paymentService = new UberPaymentService(this.httpClient, this.onDebugLog);
    this.currentActivationId = undefined;
    this.currentBrowserLogin = undefined;

    try {
      this.checkAbort();

      // ETAPA 2: Obter Número de Telefone Descartável
      session.setStep('SMS_GET_NUMBER');
      this.emitLog('info', `[SMS Provider] Solicitando número descartável para Uber via ${this.smsProviderName}...`);
      smsData = await this.smsProvider.getNumber('ub', '73');
      this.currentActivationId = smsData.id;
      // Prioriza sempre o número COMPLETO com DDI 55 (ex: 5531933013458), NUNCA o 'sem DDI'
      const fullPhone = smsData.phone?.startsWith('55') ? smsData.phone : `55${smsData.cleanPhone || smsData.phone}`;
      session.updateSms({ id: smsData.id, phoneNumber: fullPhone });
      this.emitLog('info', `[SMS Provider] Número obtido com sucesso (com DDI 55): ${fullPhone}`);

      this.checkAbort();

      // ETAPA 3: Cadastro via Browser Anti-Detect (AdsPower ou Stealth Browser)
      session.setStep('BROWSER_SIGNUP');
      const providerSignupLabel = this.browserProvider === 'stealth' ? 'Stealth Browser (Playwright)' : 'AdsPower iOS';
      this.emitLog('info', `[Orchestrator] Iniciando cadastro 100% via ${providerSignupLabel} (anti-detect, proxy residencial)...`);

      const browserLogin = new BrowserLoginService(config.proxyUrl, this.adspowerConfig, this.abortSignal, this.browserProvider);
      this.currentBrowserLogin = browserLogin;

      let browserResult;
      try {
        browserResult = await browserLogin.signupAndCaptureCookies({
          phone: fullPhone,
          password: emailPassword,
          firstName,
          lastName,
          email: initialEmail,
          emailPassword,
          activationId: smsData.id,
          smsProvider: this.smsProvider,
        });
      } finally {
        this.currentBrowserLogin = undefined;
      }

      // 4. Verifica se o browser signup teve sucesso
      if (!browserResult.success) {
        throw new SignupPipelineError(
          `Cadastro via browser falhou: ${browserResult.error || 'Erro desconhecido'}`,
          { step: 'BROWSER_SIGNUP', phone: fullPhone, email: initialEmail }
        );
      }

      // 5. Marca SMS como validado na sessão
      session.updateSms({ code: 'VALIDATED_VIA_BROWSER' });

      // 6. Persistir cookies escopados capturados pelo browser na sessão
      session.setWalletCookies(browserResult.walletCookies || '');
      session.setRiderCookies(browserResult.riderCookies || '');
      session.setPaymentsCookies(browserResult.paymentsCookies || '');
      session.setSessionCookies(browserResult.cookies);
      if (browserResult.serializedJar) {
        session.setSerializedJar(browserResult.serializedJar);
        await this.httpClient.importSerializedJar(browserResult.serializedJar);
      }
      session.setBrowserSyncStatus('SUCCESS');

      this.emitLog('info', `[Orchestrator] Cadastro via ${providerSignupLabel} concluido com sucesso!`);
      this.emitLog(
        'info',
        `[Orchestrator] Wallet: ${browserResult.walletCookies?.length || 0}b | Rider: ${browserResult.riderCookies?.length || 0}b | Payments: ${browserResult.paymentsCookies?.length || 0}b`
      );

      // ETAPA FINAL: Validação HTTP (apenas se syncMethod=request ou se o browser não capturou cookies suficientes)
      const hasWalletCookies = (browserResult.walletCookies?.length || 0) > 0;
      const needsHttpFinalization = !hasWalletCookies;

      if (needsHttpFinalization) {
        session.setStep('UBER_FINALIZATION');
        this.emitLog('info', '[Orchestrator] Browser nao capturou cookies de Wallet. Tentando finalizacao HTTP...');
        try {
          await this.mService.verifySessionFinalization(session, this.httpClient, session.data.nextURL);
        } catch (finErr: unknown) {
          const finErrMsg = finErr instanceof Error ? finErr.message : String(finErr);
          this.emitLog('warn', `[Orchestrator] Finalizacao HTTP falhou (nao-critico, cookies do browser serao usados): ${finErrMsg}`);
        }
      } else {
        this.emitLog('info', '[Orchestrator] Cookies completos capturados pelo browser. Finalizacao HTTP nao necessaria.');
      }

      // 6. Vinculação opcional de Cartão de Pagamento
      if (user.card && user.operationType === 'CRIAR_E_VINCULAR') {
        this.checkAbort();
        this.emitLog('info', '====================================================');
        this.emitLog('info', '   INICIANDO VINCULAÇÃO DE CARTÃO DE PAGAMENTO (UBER) ');
        this.emitLog('info', '====================================================');

        session.setStep('UBER_CREATE_PAYMENT_PROFILE');
        try {
          this.emitLog('info', '[UberPayment] Utilizando cliente autenticado (com proxy residencial consistente) para vinculação de cartão.');
          await this.paymentService.createPaymentProfile(session, user.card, this.httpClient);
          session.setCardStatus({ success: true, message: 'Cartão vinculado com sucesso' });
        } catch (cardErr: unknown) {
          const cardErrorMsg = cardErr instanceof Error ? cardErr.message : String(cardErr);
          this.emitLog('error', `[UberPayment Atenção] Falha ao vincular cartão: ${cardErrorMsg}`);
          this.emitLog('info', `[UberPayment Preservado] ✅ Conta Uber criada e ativada com sucesso! Dados preservados.`);
          session.setCardStatus({ success: false, error: cardErrorMsg });
        }
      }

      const isCardSuccess = session.data.cardStatus?.success;
      const isCardFailed = session.data.cardStatus && !session.data.cardStatus.success;

      this.emitLog('info', '====================================================');
      if (isCardSuccess) {
        this.emitLog('info', '   CADASTRO + CARTÃO VINCULADO COM SUCESSO! 🔥');
      } else if (isCardFailed) {
        this.emitLog('info', '   CADASTRO CONCLUÍDO COM SUCESSO (ATENÇÃO: FALHA NO CARTÃO) ⚠️');
      } else {
        this.emitLog('info', '   CADASTRO CONCLUÍDO COM SUCESSO! 👤');
      }
      this.emitLog('info', `   Usuário: ${user.firstName} ${user.lastName}`);
      this.emitLog('info', `   E-mail: ${session.data.user.email}`);
      this.emitLog('info', `   Senha Uber: ${emailPassword}`);
      this.emitLog('info', `   Telefone: ${smsData?.phone || 'Registrado'}`);
      if (user.card) {
        const masked = `${user.card.number.substring(0, 6)}******${user.card.number.slice(-4)}`;
        if (isCardSuccess) {
          this.emitLog('info', `   Cartão Vinculado: ${masked} (${user.card.expMonth}/${user.card.expYear})`);
        } else {
          this.emitLog('error', `   Status Cartão: Falha (${session.data.cardStatus?.error})`);
        }
      }
      this.emitLog('info', '   Sessão Web (Cookies): ATIVA E AUTENTICADA (TOKEN WebSession SALVO)');
      this.emitLog('info', '====================================================');

      session.setStep('COMPLETED');
      return session;
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.emitLog('error', `[Orchestrator Error] Falha na etapa ${session.data.currentStep}: ${errorMsg}`);

      // Apenas cancela o número e pede reembolso se o SMS AINDA NÃO tiver chegado.
      // Se o código já foi entregue e a etapa falhou depois, o número é mantido.
      if (smsData?.id && !session.data.sms.code) {
        try {
          this.emitLog('warn', `[Orchestrator] Falha antes da validação do SMS. Cancelando e reembolsando número ${smsData.phone}...`);
          await this.smsProvider.setStatus(smsData.id, 8);
        } catch {
          // ignora falha de cancelamento no erro
        }
      }

      if (err instanceof SignupPipelineError) {
        throw err;
      }

      throw new SignupPipelineError(errorMsg, {
        step: session.data.currentStep,
        phone: session.data.sms.phoneNumber,
        email: session.data.user.email,
        inAuthSessionID: session.data.inAuthSessionID,
      });
    }
  }
}
