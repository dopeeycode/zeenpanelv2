import { SignupSessionData, UserInfo, ArkoseState, SmsActivationState } from './types';
import { logger } from './logger';

/**
 * Gerencia o estado transicional da sessão de cadastro na Uber.
 * Mantém identificadores de sessão (`inAuthSessionID`), tokens de CAPTCHA e dados de usuário.
 */
export class SignupSession {
  public data: SignupSessionData;

  constructor(user: UserInfo) {
    this.data = {
      user,
      arkose: { enabled: false },
      sms: {},
      currentStep: 'INITIALIZED',
    };
    logger.info({ email: user.email }, '[SessionState] Nova sessão de cadastro criada.');
  }

  /**
   * Atualiza o identificador de sessão inAuthSessionID exigido pela Uber nas etapas encadeadas.
   */
  public setInAuthSessionID(sessionId?: string): void {
    this.data.inAuthSessionID = sessionId || undefined;
    logger.info({ inAuthSessionID: this.data.inAuthSessionID }, '[SessionState] inAuthSessionID atualizado.');
  }

  /**
   * Atualiza as informações do desafio CAPTCHA Arkose / FunCaptcha.
   */
  public updateArkose(arkoseInfo: Partial<ArkoseState>): void {
    this.data.arkose = { ...this.data.arkose, ...arkoseInfo };
    logger.info(this.data.arkose, '[SessionState] Estado Arkose CAPTCHA atualizado.');
  }

  /**
   * Atualiza o estado da ativação SMS.
   */
  public updateSms(smsInfo: Partial<SmsActivationState>): void {
    this.data.sms = { ...this.data.sms, ...smsInfo };
    logger.info(this.data.sms, '[SessionState] Estado SMS atualizado.');
  }

  /**
   * Define o passo atual do fluxo orquestrado.
   */
  public setStep(step: string): void {
    this.data.currentStep = step;
    logger.info({ step }, '[SessionState] Etapa atual do pipeline.');
  }

  /**
   * Registra o resultado da vinculação do cartão.
   */
  public setCardStatus(status: { success: boolean; message?: string; error?: string }): void {
    this.data.cardStatus = status;
    logger.info(status, '[SessionState] Status da vinculação do cartão atualizado.');
  }

  /**
   * Armazena os cookies autenticados da sessão web da Uber (legado / consolidado).
   */
  public setSessionCookies(cookies: string): void {
    this.data.sessionCookies = cookies;
    logger.info({ hasCookies: !!cookies }, '[SessionState] Cookies de sessão web atualizados.');
  }

  /**
   * Armazena permanentemente os cookies exclusivos de pagamentos/carteira (wallet.uber.com / payments.uber.com).
   */
  public setWalletCookies(cookies: string): void {
    this.data.walletCookies = cookies;
    if (!this.data.sessionCookies) {
      this.data.sessionCookies = cookies;
    }
    logger.info({ hasWalletCookies: !!cookies, length: cookies.length }, '[SessionState] 💳 Cookies de Wallet/Pagamentos atualizados.');
  }

  /**
   * Armazena permanentemente os cookies exclusivos de passageiro/corridas (m.uber.com).
   */
  public setRiderCookies(cookies: string): void {
    this.data.riderCookies = cookies;
    logger.info({ hasRiderCookies: !!cookies, length: cookies.length }, '[SessionState] 🚗 Cookies de Rider/Corridas atualizados.');
  }

  /**
   * Armazena permanentemente os cookies exclusivos de pagamentos (payments.uber.com).
   */
  public setPaymentsCookies(cookies: string): void {
    this.data.paymentsCookies = cookies;
    logger.info({ hasPaymentsCookies: !!cookies, length: cookies.length }, '[SessionState] 💳 Cookies de Payments atualizados.');
  }

  /**
   * Armazena o UUID do perfil de pagamento vinculado.
   */
  public setPaymentProfileUuid(uuid: string): void {
    this.data.paymentProfileUuid = uuid;
    logger.info({ paymentProfileUuid: uuid }, '[SessionState] Payment profile UUID atualizado.');
  }

  /**
   * Armazena a nextURL de redirecionamento/verificação de sessão retornada pela Uber.
   */
  public setNextUrl(url: string): void {
    this.data.nextURL = url;
    logger.info({ nextURL: url }, '[SessionState] nextURL da sessão web atualizada.');
  }

  /**
   * Registra o status da sincronização via browser (Playwright / AdsPower).
   */
  public setBrowserSyncStatus(status: 'SUCCESS' | 'FAILED' | 'SKIPPED', error?: string): void {
    this.data.browserSyncStatus = status;
    this.data.browserSyncError = error;
    this.data.walletPrepared = status === 'SUCCESS';
    logger.info({ status, error, walletPrepared: this.data.walletPrepared }, '[SessionState] Status do BrowserSync atualizado.');
  }

  /**
   * Define uma mensagem de alerta orientativa para o usuário.
   */
  public setUserWarning(warning: string): void {
    this.data.userWarning = warning;
    logger.info({ warning }, '[SessionState] Aviso ao usuário configurado.');
  }

  /**
   * Armazena a serialização JSON completa e fiel do CookieJar.
   */
  public setSerializedJar(serialized: string): void {
    this.data.serializedJar = serialized;
    logger.info({ length: serialized?.length || 0 }, '[SessionState] 🍪 CookieJar serializado atualizado na sessão.');
  }
}
