import { HttpClient } from '../../core/httpClient';
import { SignupSession } from '../../core/sessionState';
import { UberPhoneWorkflowResponse, UberPhoneWorkflowData, UberShadowTokenPayload, UberPhoneOtpWorkflowPayload } from '../../core/types';
import { logger } from '../../core/logger';
import { AxiosError } from 'axios';

export interface ShadowTokenResponse {
  status: string;
  message?: string;
  [key: string]: string | number | boolean | undefined;
}

export interface PhoneOtpWorkflowResponse {
  status: string;
  nextURL?: string;
  [key: string]: string | number | boolean | undefined;
}

/**
 * Serviços específicos da API account.uber.com (Fluxo de telefone, shadow token de CAPTCHA e OTP de SMS).
 */
export class UberAccountService {
  private httpClient: HttpClient;
  private baseUrl = 'https://account.uber.com';
  public onDebugLog?: (type: 'info' | 'request' | 'response' | 'error', text: string) => void;

  constructor(httpClient: HttpClient, onDebugLog?: (type: 'info' | 'request' | 'response' | 'error', text: string) => void) {
    this.httpClient = httpClient;
    this.onDebugLog = onDebugLog;
  }

  private emitLog(type: 'info' | 'request' | 'response' | 'error', text: string) {
    if (this.onDebugLog) {
      this.onDebugLog(type, text);
    }
  }

  private getHeaders(): Record<string, string> {
    return {
      'x-csrf-token': 'x',
      'x-uber-client-name': 'uam_desktop',
      'x-uber-country-iso2': 'BR',
      'content-type': 'application/json',
      'referer': 'https://account.uber.com/workflow',
      'origin': 'https://account.uber.com',
    };
  }

  private extractPhoneWorkflowData(resData: UberPhoneWorkflowResponse): UberPhoneWorkflowData {
    return (resData?.data || resData || {}) as UberPhoneWorkflowData;
  }

  private handleAxiosError(context: string, err: unknown): never {
    if (err instanceof AxiosError && err.response) {
      const status = err.response.status;
      const dataStr = JSON.stringify(err.response.data, null, 2);
      const logText = `[${context} HTTP ${status}] Resposta de erro da Uber:\n${dataStr}`;

      this.emitLog('error', logText);
      logger.error({ status, data: err.response.data }, `[${context} HTTP ${status}]`);
      throw new Error(`Uber ${context} retornou HTTP ${status}: ${dataStr}`);
    }

    const msg = err instanceof Error ? err.message : String(err);
    this.emitLog('error', `[${context} Error] ${msg}`);
    logger.error({ error: msg }, `[${context}]`);
    throw err;
  }

  /**
   * Envia o número de telefone móvel para verificação por SMS (Step 5).
   */
  public async submitPhoneNumber(
    session: SignupSession,
    phone: string,
    countryISO = 'BR'
  ): Promise<UberPhoneWorkflowResponse> {
    this.emitLog('request', `[UberAccount POST] Submetendo telefone: ${phone} (ISO: ${countryISO})`);
    logger.info({ phone, countryISO }, '[UberAccount] Submetendo número de telefone...');

    const payload = {
      mobileLegacy: phone,
      countryISO2: countryISO,
      inAuthSessionID: session.data.inAuthSessionID,
    };

    try {
      const res = await this.httpClient.client.post<UberPhoneWorkflowResponse>(
        `${this.baseUrl}/api/phoneNumberWorkflow?localeCode=pt-BR`,
        payload,
        { headers: this.getHeaders() }
      );

      this.emitLog('response', `[UberAccount POST 200] Resposta submitPhoneNumber:\n${JSON.stringify(res.data, null, 2)}`);

      const workflowData = this.extractPhoneWorkflowData(res.data);
      if (workflowData.inAuthSessionID) {
        session.setInAuthSessionID(workflowData.inAuthSessionID);
      }

      if (workflowData.arkoseRequired || workflowData.arkosePublicKey) {
        session.updateArkose({
          enabled: true,
          publicKey: workflowData.arkosePublicKey || '1BE2475D-0F5A-4188-B20A-A9943639840C',
        });
      }

      logger.info({ status: workflowData.status }, '[UberAccount] Número de telefone submetido.');
      return res.data;
    } catch (err: unknown) {
      this.handleAxiosError('submitPhoneNumber', err);
    }
  }

  /**
   * Envia o token resolvido do Arkose CAPTCHA para o endpoint submit-shadow-token (Step 6).
   */
  public async submitShadowToken(session: SignupSession, captchaToken: string): Promise<ShadowTokenResponse> {
    this.emitLog('request', `[UberAccount POST] Submetendo Shadow Token Arkose: ${captchaToken.substring(0, 30)}...`);
    logger.info('[UberAccount] Submetendo Shadow Token do CAPTCHA Arkose...');

    const payload: UberShadowTokenPayload = {
      token: captchaToken,
    };

    try {
      const res = await this.httpClient.client.post<ShadowTokenResponse>(
        `${this.baseUrl}/captcha/submit-shadow-token`,
        payload,
        { headers: this.getHeaders() }
      );

      this.emitLog('response', `[UberAccount POST 200] Resposta submitShadowToken:\n${JSON.stringify(res.data, null, 2)}`);

      logger.info('[UberAccount] Shadow Token de CAPTCHA validado com sucesso pela Uber!');
      session.updateArkose({ solvedToken: captchaToken });
      return res.data;
    } catch (err: unknown) {
      this.handleAxiosError('submitShadowToken', err);
    }
  }

  /**
   * Valida o OTP recebido via SMS no telefone descartável (Step 7).
   */
  public async submitPhoneOtp(session: SignupSession, otp: string): Promise<PhoneOtpWorkflowResponse> {
    this.emitLog('request', `[UberAccount POST] Submetendo OTP de SMS: ${otp}`);
    logger.info({ otp }, '[UberAccount] Submetendo OTP de SMS...');

    const payload: UberPhoneOtpWorkflowPayload = {
      otp,
      inAuthSessionID: session.data.inAuthSessionID,
    };

    try {
      const res = await this.httpClient.client.post<PhoneOtpWorkflowResponse>(
        `${this.baseUrl}/api/phoneOtpWorkflow?localeCode=pt-BR`,
        payload,
        { headers: this.getHeaders() }
      );

      this.emitLog('response', `[UberAccount POST 200] Resposta submitPhoneOtp:\n${JSON.stringify(res.data, null, 2)}`);

      logger.info('[UberAccount] OTP de SMS validado com sucesso!');
      return res.data;
    } catch (err: unknown) {
      this.handleAxiosError('submitPhoneOtp', err);
    }
  }
}
