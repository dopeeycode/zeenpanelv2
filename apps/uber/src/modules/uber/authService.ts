import { HttpClient } from '../../core/httpClient';
import { SignupSession } from '../../core/sessionState';
import { UberSubmitFormResponse } from '../../core/types';
import { logger } from '../../core/logger';
import { DebugLogCallback } from '../../orchestrator/signupOrchestrator';

export class UberApiError extends Error {
  public status?: number;
  public data?: any;
  public isOtpIncorrect?: boolean;

  constructor(message: string, status?: number, data?: any) {
    super(message);
    this.name = 'UberApiError';
    this.status = status;
    this.data = data;

    const dataStr = JSON.stringify(data || {});
    if (
      dataStr.includes('EMAIL_OTP_INCORRECT') ||
      dataStr.includes('SMS_OTP_INCORRECT') ||
      dataStr.includes('MOBILE_OTP_INCORRECT') ||
      dataStr.includes('PHONE_OTP_INCORRECT') ||
      dataStr.includes('código enviado')
    ) {
      this.isOtpIncorrect = true;
    }
  }
}

/**
 * Módulo de Autenticação para endpoints da auth.uber.com/v2.
 * Gerencia envio de e-mail, OTP de e-mail, telefone, senha, nome, termos legais e OTP de SMS.
 */
export class UberAuthService {
  private httpClient: HttpClient;
  private baseUrl = 'https://auth.uber.com/v2';
  private onDebugLog?: DebugLogCallback;

  constructor(httpClient: HttpClient, onDebugLog?: DebugLogCallback) {
    this.httpClient = httpClient;
    this.onDebugLog = onDebugLog;
  }

  private emitLog(type: 'info' | 'request' | 'response' | 'error', text: string) {
    if (this.onDebugLog) {
      this.onDebugLog(type, text);
    }
  }

  private getHeaders() {
    return {
      'x-csrf-token': 'x',
      'x-uber-client-name': 'usl_desktop',
      'x-uber-identity-entrypoint': 'usl_email_first_signup_required',
      'accept-language': 'pt-BR',
      'content-type': 'application/json',
      referer: 'https://auth.uber.com/',
      origin: 'https://auth.uber.com',
    };
  }

  /**
   * Garante a inicialização da sessão com GET em auth.uber.com para obter cookies nativos de sessão.
   * NOTA: O handshake em m.uber.com/go/login-redirect/ é feito SOMENTE após o cadastro
   * concluir (em verifySessionFinalization), nunca antes — caso contrário a Uber muda
   * o fluxo e exige EMAIL_OTP_CODE em vez de EMAIL simples.
   */
  public async initSession(session: SignupSession): Promise<void> {
    try {
      this.emitLog('info', '[UberAuth] GET inicial em https://auth.uber.com/ para carregar cookies de sessão...');
      logger.info('[UberAuth] GET inicial em auth.uber.com...');
      const getRes = await this.httpClient.client.get('https://auth.uber.com/', {
        validateStatus: () => true,
        headers: {
          'user-agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
          'sec-ch-ua': '"Not-A.Brand";v="99", "Google Chrome";v="157", "Chromium";v="157"',
          'sec-ch-ua-mobile': '?0',
          'sec-ch-ua-platform': '"macOS"',
          accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
          referer: 'https://m.uber.com/',
        },
      });

      const rawCookies = getRes.headers['set-cookie'];
      let cookieSummary = '';
      if (rawCookies && Array.isArray(rawCookies)) {
        cookieSummary = rawCookies.map((c) => c.split(';')[0]).join('; ');
      }
      this.emitLog('info', `[UberAuth GET 200] Session Cookies recebidos: ${cookieSummary || 'OK'}`);
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.emitLog('error', `[UberAuth GET Error]: ${errorMsg}`);
      logger.warn({ error: errorMsg }, '[UberAuth] Falha no GET inicial de sessão (prosseguindo de forma resiliente).');
    }
  }

  /**
   * Trata respostas de erro Axios com empacotamento detalhado de mensagens.
   */
  private handleAxiosError(actionName: string, err: any): never {
    if (err.response) {
      const status = err.response.status;
      const data = err.response.data;
      const errorDetail = typeof data === 'object' ? JSON.stringify(data, null, 2) : String(data);
      if (status === 407) {
        this.emitLog('error', `[${actionName} HTTP 407] ERRO DE AUTENTICAÇÃO NO PROXY: O servidor de proxy configurado recusou a requisição (HTTP 407 Proxy Authentication Required). Desative o proxy no .env ou verifique usuário/senha.`);
        logger.error({ actionName, status }, '[UberAuth] Falha no servidor de Proxy (HTTP 407)');
        throw new UberApiError(`Falha de autenticação no Proxy (HTTP 407). Verifique o PROXY_URL ou desative o proxy no .env.`, status, data);
      }
      this.emitLog('error', `[${actionName} HTTP ${status}] Resposta de erro da Uber:\n${errorDetail}`);
      logger.error({ actionName, status, data }, `[UberAuth] Resposta de erro HTTP ${status} em ${actionName}`);
      throw new UberApiError(`Uber ${actionName} retornou HTTP ${status}: ${errorDetail}`, status, data);
    }
    const msg = err instanceof Error ? err.message : String(err);
    this.emitLog('error', `[${actionName} Error]: ${msg}`);
    throw err;
  }

  /**
   * Envia requisição POST para ${this.baseUrl}/submit-form com resiliência a oscilações de proxy e retry automático.
   */
  private async postSubmitForm(
    payload: any,
    actionName: string,
    maxRetries = 3
  ): Promise<UberSubmitFormResponse> {
    let lastErr: any;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const res = await this.httpClient.client.post<UberSubmitFormResponse>(
          `${this.baseUrl}/submit-form`,
          payload,
          { headers: this.getHeaders() }
        );
        return res.data;
      } catch (err: any) {
        lastErr = err;
        const errMsg = err instanceof Error ? err.message : String(err);
        const isTimeoutOrNetwork =
          errMsg.includes('timeout') ||
          errMsg.includes('ECONNRESET') ||
          errMsg.includes('ETIMEDOUT') ||
          errMsg.includes('socket hang up') ||
          errMsg.includes('Network Error') ||
          err?.code === 'ECONNABORTED' ||
          err?.code === 'ETIMEDOUT';

        // Não retenta se for erro 4xx da aplicação Uber (exceto 408 Timeout e 429 Too Many Requests)
        const status = err?.response?.status;
        if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
          throw err;
        }

        if (attempt < maxRetries && isTimeoutOrNetwork) {
          this.emitLog('info', `[UberAuth] ⚠️ Oscilação de rede/timeout na etapa ${actionName} (${errMsg}). Retentando (tentativa ${attempt + 1}/${maxRetries}) em 2.5s...`);
          logger.warn({ actionName, attempt, maxRetries, errMsg }, '[UberAuth] Retentando submit-form após timeout ou falha de socket.');
          await new Promise((r) => setTimeout(r, 2500));
          continue;
        }
        throw err;
      }
    }
    throw lastErr;
  }

  /**
   * Extrai de forma resiliente as informações do form e do inAuthSessionID das respostas da Uber.
   */
  public extractFormData(data: UberSubmitFormResponse): {
    screenType?: string;
    eventType?: string;
    flowType?: string;
    fields?: any[];
    inAuthSessionID?: string;
    nextURL?: string;
    arkosePublicKey?: string;
    arkoseBlob?: string;
    arkoseEnabled?: boolean;
  } {
    const rawData = data as any;
    const form = rawData?.form || rawData?.data?.form;
    const screens = form?.screens || [];
    const firstScreen = screens.length > 0 ? screens[0] : undefined;
    const screenType = firstScreen?.screenType;
    const eventType = firstScreen?.eventType;
    const flowType = form?.flowType;
    const fields = firstScreen?.fields;
    const inAuthSessionID = rawData?.inAuthSessionID || rawData?.data?.inAuthSessionID;
    const nextURL =
      rawData?.data?.nextURL ||
      rawData?.nextURL ||
      rawData?.form?.nextURL ||
      rawData?.data?.form?.nextURL ||
      rawData?.redirectURL ||
      rawData?.data?.redirectURL ||
      rawData?.targetURL ||
      rawData?.data?.targetURL;

    let arkosePublicKey: string | undefined;
    let arkoseBlob: string | undefined;

    if (firstScreen?.fields) {
      for (const field of firstScreen.fields) {
        if (field.fieldType === 'ARKOSE' && field.arkose) {
          arkosePublicKey = field.arkose.publicKey;
          arkoseBlob = field.arkose.blob;
        }
      }
    }

    return {
      screenType,
      eventType,
      flowType,
      fields,
      inAuthSessionID,
      nextURL,
      arkosePublicKey,
      arkoseBlob,
      arkoseEnabled: !!arkosePublicKey,
    };
  }

  /**
   * Submete o número de telefone no formulário inicial (Fluxo 2.0: Telefone Primeiro).
   * Dispara o envio imediato do SMS OTP pela Uber.
   */
  public async submitInitialPhone(session: SignupSession, phone: string, countryCode = '+55'): Promise<UberSubmitFormResponse> {
    await this.initSession(session);

    const digits = phone.replace(/\D/g, '');
    let cleanPhone = digits;
    if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
      cleanPhone = digits.substring(2);
    }

    this.emitLog('request', `[UberAuth POST] Enviando formulário inicial com telefone: ${cleanPhone} (DDI: ${countryCode})`);
    logger.info({ phone: cleanPhone, countryCode }, '[UberAuth] Submetendo telefone no form inicial (Fluxo 2.0)...');

    const payload = {
      formContainerAnswer: {
        inAuthSessionID: session.data.inAuthSessionID || '',
        formAnswer: {
          flowType: 'INITIAL',
          standardFlow: true,
          screenAnswers: [
            {
              screenType: 'PHONE_NUMBER',
              eventType: 'TypeInputMobile',
              fieldAnswers: [
                {
                  fieldType: 'PHONE_COUNTRY_CODE',
                  phoneCountryCode: countryCode,
                },
                {
                  fieldType: 'PHONE_NUMBER',
                  phoneNumber: cleanPhone,
                },
              ],
            },
          ],
        },
      },
    };

    this.emitLog('request', `[Payload submitInitialPhone]: ${JSON.stringify(payload)}`);

    try {
      const resData = await this.postSubmitForm(payload, 'submitInitialPhone');

      this.emitLog('response', `[UberAuth POST 200] Resposta submitInitialPhone:\n${JSON.stringify(resData, null, 2)}`);

      const formData = this.extractFormData(resData);
      if (formData.inAuthSessionID) {
        session.setInAuthSessionID(formData.inAuthSessionID);
      }

      logger.info({ screenType: formData.screenType }, '[UberAuth] Telefone inicial submetido com sucesso!');
      return resData;
    } catch (err: unknown) {
      this.handleAxiosError('submitInitialPhone', err);
    }
  }

  /**
   * Submete o endereço de e-mail na tela pós-validação de SMS (Fluxo 2.0).
   * Como o SMS já foi validado, a Uber NÃO solicita código OTP de e-mail.
   */
  public async submitEmailInput(
    session: SignupSession,
    email: string,
    screenType = 'EMAIL',
    eventType?: string,
    flowType = 'SIGN_UP'
  ): Promise<UberSubmitFormResponse> {
    const finalEventType = eventType || (screenType === 'EMAIL' ? 'TypeInputExistingEmail' : 'TypeInputEmail');
    this.emitLog('request', `[UberAuth POST] Preenchendo e-mail pós-validação SMS (${screenType}, eventType: ${finalEventType}): ${email}`);
    logger.info({ email, screenType, eventType: finalEventType, flowType }, '[UberAuth] Submetendo e-mail no fluxo pós-SMS...');

    const payload = {
      formContainerAnswer: {
        inAuthSessionID: session.data.inAuthSessionID || '',
        formAnswer: {
          flowType: flowType,
          standardFlow: true,
          screenAnswers: [
            {
              screenType: screenType,
              eventType: finalEventType,
              fieldAnswers: [
                {
                  fieldType: 'EMAIL_ADDRESS',
                  emailAddress: email,
                },
              ],
            },
          ],
        },
      },
    };

    this.emitLog('request', `[Payload submitEmailInput]: ${JSON.stringify(payload)}`);

    try {
      const resData = await this.postSubmitForm(payload, 'submitEmailInput');

      this.emitLog('response', `[UberAuth POST 200] Resposta submitEmailInput:\n${JSON.stringify(resData, null, 2)}`);

      const formData = this.extractFormData(resData);
      if (formData.inAuthSessionID) {
        session.setInAuthSessionID(formData.inAuthSessionID);
      }

      logger.info({ screenType: formData.screenType }, '[UberAuth] E-mail pós-SMS enviado com sucesso!');
      return resData;
    } catch (err: unknown) {
      this.handleAxiosError('submitEmailInput', err);
    }
  }

  /**
   * Submete o e-mail do usuário para iniciar o cadastro (Legado - PHONE_NUMBER_INITIAL / TypeInputEmail).
   */
  public async submitEmail(session: SignupSession): Promise<UberSubmitFormResponse> {
    await this.initSession(session);

    const email = session.data.user.email;
    this.emitLog('request', `[UberAuth POST] Enviando e-mail: ${email}`);
    logger.info({ email }, '[UberAuth] Enviando formulário de e-mail...');

    const payload = {
      formContainerAnswer: {
        inAuthSessionID: session.data.inAuthSessionID || '',
        formAnswer: {
          flowType: 'SIGN_UP',
          standardFlow: true,
          screenAnswers: [
            {
              screenType: 'PHONE_NUMBER_INITIAL',
              eventType: 'TypeInputEmail',
              fieldAnswers: [
                {
                  fieldType: 'EMAIL_ADDRESS',
                  emailAddress: email,
                },
              ],
            },
          ],
        },
      },
    };

    this.emitLog('request', `[Payload submitEmail]: ${JSON.stringify(payload)}`);

    try {
      const resData = await this.postSubmitForm(payload, 'submitEmail');

      this.emitLog('response', `[UberAuth POST 200] Resposta submitEmail:\n${JSON.stringify(resData, null, 2)}`);

      const formData = this.extractFormData(resData);
      if (formData.inAuthSessionID) {
        session.setInAuthSessionID(formData.inAuthSessionID);
      }

      logger.info({ screenType: formData.screenType }, '[UberAuth] E-mail enviado com sucesso!');
      return resData;
    } catch (err: unknown) {
      this.handleAxiosError('submitEmail', err);
    }
  }

  /**
   * Submete o código OTP recebido por e-mail (Step 2 - EMAIL_OTP_CODE / TypeEmailOTP).
   */
  public async submitEmailOtp(session: SignupSession, code: string): Promise<UberSubmitFormResponse> {
    this.emitLog('request', `[UberAuth POST] Submetendo OTP de e-mail: ${code}`);
    logger.info({ code }, '[UberAuth] Submetendo OTP de e-mail...');

    const payload = {
      formContainerAnswer: {
        inAuthSessionID: session.data.inAuthSessionID || '',
        formAnswer: {
          flowType: 'SIGN_UP',
          standardFlow: true,
          screenAnswers: [
            {
              screenType: 'EMAIL_OTP_CODE',
              eventType: 'TypeEmailOTP',
              fieldAnswers: [
                {
                  fieldType: 'EMAIL_OTP_CODE',
                  emailOTPCode: code,
                },
              ],
            },
          ],
        },
      },
    };

    try {
      const resData = await this.postSubmitForm(payload, 'submitEmailOtp');

      this.emitLog('response', `[UberAuth POST 200] Resposta submitEmailOtp:\n${JSON.stringify(resData, null, 2)}`);

      const formData = this.extractFormData(resData);
      if (formData.inAuthSessionID) {
        session.setInAuthSessionID(formData.inAuthSessionID);
      }

      logger.info({ screenType: formData.screenType }, '[UberAuth] OTP de e-mail verificado!');
      return resData;
    } catch (err: unknown) {
      this.handleAxiosError('submitEmailOtp', err);
    }
  }

  /**
   * Submete o número de telefone móvel descartável (Step 3 - PHONE_NUMBER / TypeInputMobile)
   */
  public async submitPhoneNumber(session: SignupSession, phone: string, countryCode = '+55'): Promise<UberSubmitFormResponse> {
    const digits = phone.replace(/\D/g, '');
    let cleanPhone = digits;
    // Se tiver 12 ou 13 dígitos e começar com 55 (DDI + DDD + número), remove apenas o DDI inicial
    if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
      cleanPhone = digits.substring(2);
    }
    this.emitLog('request', `[UberAuth POST] Submetendo telefone na auth.uber.com: ${cleanPhone} (DDI: ${countryCode})`);
    logger.info({ phone: cleanPhone, countryCode }, '[UberAuth] Submetendo número de telefone...');

    const payload = {
      formContainerAnswer: {
        inAuthSessionID: session.data.inAuthSessionID || '',
        formAnswer: {
          flowType: 'SIGN_UP',
          standardFlow: true,
          screenAnswers: [
            {
              screenType: 'PHONE_NUMBER',
              eventType: 'TypeInputMobile',
              fieldAnswers: [
                {
                  fieldType: 'PHONE_COUNTRY_CODE',
                  phoneCountryCode: countryCode,
                },
                {
                  fieldType: 'PHONE_NUMBER',
                  phoneNumber: cleanPhone,
                },
              ],
            },
          ],
        },
      },
    };

    try {
      const resData = await this.postSubmitForm(payload, 'submitPhoneNumber');

      this.emitLog('response', `[UberAuth POST 200] Resposta submitPhoneNumber:\n${JSON.stringify(resData, null, 2)}`);

      const formData = this.extractFormData(resData);
      if (formData.inAuthSessionID) {
        session.setInAuthSessionID(formData.inAuthSessionID);
      }

      logger.info({ screenType: formData.screenType }, '[UberAuth] Número de telefone submetido com sucesso!');
      return resData;
    } catch (err: unknown) {
      this.handleAxiosError('submitPhoneNumber', err);
    }
  }

  /**
   * Submete a senha padrão para a nova conta (SIGN_UP ou SIGN_IN).
   */
  public async submitPassword(
    session: SignupSession,
    password = 'UberAccount2026!',
    flowType = 'SIGN_UP',
    eventType = 'TypeInputNewUserPassword',
    inAuthSessionID?: string
  ): Promise<UberSubmitFormResponse> {
    const targetSessionId = inAuthSessionID || session.data.inAuthSessionID || '';
    
    // Regra crítica para Uber: se o flowType for SIGN_IN, o eventType aceito é TypeVerifyPassword
    const finalEventType = flowType === 'SIGN_IN' && eventType === 'TypeInputNewUserPassword'
      ? 'TypeVerifyPassword'
      : eventType;

    this.emitLog('request', `[UberAuth POST] Submetendo senha da conta Uber (${flowType}, ${finalEventType})...`);
    logger.info({ flowType, eventType: finalEventType }, '[UberAuth] Submetendo senha da conta...');

    const payload = {
      formContainerAnswer: {
        inAuthSessionID: targetSessionId,
        formAnswer: {
          flowType: flowType,
          standardFlow: true,
          screenAnswers: [
            {
              screenType: 'PASSWORD',
              eventType: finalEventType,
              fieldAnswers: [
                {
                  fieldType: 'PASSWORD',
                  password: password,
                },
              ],
            },
          ],
        },
      },
    };

    try {
      const resData = await this.postSubmitForm(payload, 'submitPassword');

      this.emitLog('response', `[UberAuth POST 200] Resposta submitPassword:\n${JSON.stringify(resData, null, 2)}`);

      const formData = this.extractFormData(resData);
      if (formData.inAuthSessionID) {
        session.setInAuthSessionID(formData.inAuthSessionID);
      }

      logger.info({ screenType: formData.screenType }, '[UberAuth] Senha da conta submetida com sucesso!');
      return resData;
    } catch (err: unknown) {
      this.handleAxiosError('submitPassword', err);
    }
  }

  /**
   * Submete o OTP recebido por SMS na auth.uber.com/v2/submit-form (Step 5 - PHONE_OTP / PHONE_SMS_OTP).
   * Para telas do tipo PHONE_OTP, a Uber exige estritamente eventType: TypeSMSOTP e fieldType: PHONE_SMS_OTP.
   */
  public async submitPhoneOtp(
    session: SignupSession,
    code: string,
    screenType = 'PHONE_OTP',
    eventType = 'TypeSMSOTP',
    flowType = 'INITIAL',
    fieldTypeName?: string
  ): Promise<UberSubmitFormResponse> {
    const activeFlowType = flowType || (screenType === 'PHONE_OTP' ? 'INITIAL' : 'SIGN_UP');

    // Regra crítica para Uber: Para PHONE_OTP ou PHONE_SMS_OTP, o eventType aceito é SEMPRE TypeSMSOTP
    const finalEventType =
      (screenType === 'PHONE_OTP' || screenType === 'PHONE_SMS_OTP') && (!eventType || eventType === 'TypeMobileOTP')
        ? 'TypeSMSOTP'
        : (eventType || 'TypeSMSOTP');

    const targetFieldType = fieldTypeName || 'PHONE_SMS_OTP';
    const fieldAnswer: Record<string, any> = { fieldType: targetFieldType };

    if (targetFieldType === 'PHONE_SMS_OTP') {
      fieldAnswer.phoneSMSOTP = code;
    } else if (targetFieldType === 'SMS_OTP') {
      fieldAnswer.smsOTP = code;
    } else if (targetFieldType === 'PHONE_OTP') {
      fieldAnswer.phoneOTP = code;
    } else {
      fieldAnswer.phoneSMSOTP = code;
    }

    this.emitLog(
      'request',
      `[UberAuth POST] Submetendo OTP de SMS (${screenType}, eventType: ${finalEventType}, flowType: ${activeFlowType}, fieldType: ${targetFieldType}): ${code}`
    );
    logger.info(
      { code, screenType, eventType: finalEventType, flowType: activeFlowType, fieldType: targetFieldType },
      '[UberAuth] Submetendo OTP do SMS...'
    );

    const payload = {
      formContainerAnswer: {
        inAuthSessionID: session.data.inAuthSessionID || '',
        formAnswer: {
          flowType: activeFlowType,
          standardFlow: true,
          screenAnswers: [
            {
              screenType: screenType,
              eventType: finalEventType,
              fieldAnswers: [fieldAnswer],
            },
          ],
        },
      },
    };

    this.emitLog('request', `[Payload submitPhoneOtp]: ${JSON.stringify(payload)}`);

    try {
      const resData = await this.postSubmitForm(payload, 'submitPhoneOtp');

      this.emitLog('response', `[UberAuth POST 200] Resposta submitPhoneOtp:\n${JSON.stringify(resData, null, 2)}`);

      const formData = this.extractFormData(resData);
      if (formData.inAuthSessionID) {
        session.setInAuthSessionID(formData.inAuthSessionID);
      }

      logger.info({ screenType: formData.screenType }, '[UberAuth] OTP de SMS validado com sucesso!');
      return resData;
    } catch (err: unknown) {
      this.handleAxiosError('submitPhoneOtp', err);
    }
  }

  /**
   * Submete o nome completo do usuário (Step 6).
   */
  public async submitFullName(
    session: SignupSession,
    screenType = 'FULL_NAME',
    eventType = 'TypeInputNewUserFullName',
    flowType = 'SIGN_UP'
  ): Promise<UberSubmitFormResponse> {
    const firstName = session.data.user.firstName || 'Carlos';
    const lastName = session.data.user.lastName || 'Silva';

    this.emitLog('request', `[UberAuth POST] Submetendo nome do usuário: ${firstName} ${lastName} (${screenType}, ${eventType}, flow: ${flowType})`);
    logger.info({ firstName, lastName, screenType, eventType, flowType }, '[UberAuth] Submetendo nome do usuário...');

    const payload = {
      formContainerAnswer: {
        inAuthSessionID: session.data.inAuthSessionID || '',
        formAnswer: {
          flowType: flowType,
          standardFlow: true,
          screenAnswers: [
            {
              screenType: screenType,
              eventType: eventType,
              fieldAnswers: [
                {
                  fieldType: 'FIRST_NAME',
                  firstName: firstName,
                },
                {
                  fieldType: 'LAST_NAME',
                  lastName: lastName,
                },
              ],
            },
          ],
        },
      },
    };

    try {
      const resData = await this.postSubmitForm(payload, 'submitFullName');

      this.emitLog('response', `[UberAuth POST 200] Resposta submitFullName:\n${JSON.stringify(resData, null, 2)}`);

      const formData = this.extractFormData(resData);
      if (formData.inAuthSessionID) {
        session.setInAuthSessionID(formData.inAuthSessionID);
      }

      logger.info({ screenType: formData.screenType }, '[UberAuth] Nome do usuário gravado.');
      return resData;
    } catch (err: unknown) {
      this.handleAxiosError('submitFullName', err);
    }
  }

  /**
   * Aceita os termos legais da plataforma (Step 7 - LEGAL / TypeSignupLegal).
   * Conforme especificação em inforamções.txt, envia LEGAL_CONFIRMATION e LEGAL_CONFIRMATIONS.
   */
  public async submitLegalTerms(
    session: SignupSession,
    eventType?: string,
    flowType = 'SIGN_UP',
    screenFields?: any[]
  ): Promise<UberSubmitFormResponse> {
    const finalEventType = eventType || 'TypeSignupLegal';

    // Busca disclosureVersionUUID dinamicamente nos campos retornados pela Uber, ou usa o UUID padrão de inforamções.txt
    let disclosureUuid = 'ef1d61c9-b09e-4d44-8cfb-ddfa15cc7523';
    if (screenFields && Array.isArray(screenFields)) {
      for (const field of screenFields) {
        if (field.disclosureVersionUUID) {
          disclosureUuid = field.disclosureVersionUUID;
        } else if (field.legalConfirmations && Array.isArray(field.legalConfirmations)) {
          const first = field.legalConfirmations[0];
          if (first?.disclosureVersionUUID) disclosureUuid = first.disclosureVersionUUID;
        }
      }
    }

    this.emitLog('request', `[UberAuth POST] Aceitando termos legais (eventType: ${finalEventType}, flow: ${flowType}, disclosureUUID: ${disclosureUuid})...`);
    logger.info({ eventType: finalEventType, flowType, disclosureUuid }, '[UberAuth] Aceitando termos legais...');

    const payload = {
      formContainerAnswer: {
        inAuthSessionID: session.data.inAuthSessionID || '',
        formAnswer: {
          flowType: flowType,
          standardFlow: true,
          screenAnswers: [
            {
              screenType: 'LEGAL',
              eventType: finalEventType,
              fieldAnswers: [
                {
                  fieldType: 'LEGAL_CONFIRMATION',
                  legalConfirmation: true,
                },
                {
                  fieldType: 'LEGAL_CONFIRMATIONS',
                  legalConfirmations: {
                    legalConfirmations: [
                      {
                        disclosureVersionUUID: disclosureUuid,
                        isAccepted: true,
                      },
                    ],
                  },
                },
              ],
            },
          ],
        },
      },
    };

    try {
      const resData = await this.postSubmitForm(payload, 'submitLegalTerms');

      this.emitLog('response', `[UberAuth POST 200] Resposta submitLegalTerms:\n${JSON.stringify(resData, null, 2)}`);

      const formData = this.extractFormData(resData);
      if (formData.inAuthSessionID) {
        session.setInAuthSessionID(formData.inAuthSessionID);
      }

      if (formData.arkoseEnabled || formData.arkosePublicKey) {
        session.updateArkose({
          enabled: true,
          publicKey: formData.arkosePublicKey,
          blob: formData.arkoseBlob,
        });
      }

      if (formData.nextURL) {
        session.setNextUrl(formData.nextURL);
      }

      logger.info({ screenType: formData.screenType, nextURL: formData.nextURL }, '[UberAuth] Termos legais aceitos.');
      return resData;
    } catch (err: unknown) {
      this.handleAxiosError('submitLegalTerms', err);
    }
  }

  /**
   * Submete a verificação de sessão web (WEB_SESSION_VERIFICATION / TypeVerifyWebSession) para finalizar a emissão dos cookies autenticados.
   */
  public async submitWebSessionVerification(
    session: SignupSession,
    flowType = 'SIGN_IN',
    inAuthSessionID?: string
  ): Promise<UberSubmitFormResponse> {
    const targetSessionId = inAuthSessionID || session.data.inAuthSessionID || '';
    this.emitLog('request', `[UberAuth POST] Finalizando sessão web (WEB_SESSION_VERIFICATION, ${flowType})...`);
    logger.info({ flowType }, '[UberAuth] Finalizando sessão web...');

    const payload = {
      formContainerAnswer: {
        inAuthSessionID: targetSessionId,
        formAnswer: {
          flowType: flowType,
          standardFlow: true,
          screenAnswers: [
            {
              screenType: 'WEB_SESSION_VERIFICATION',
              eventType: 'TypeVerifyWebSession',
              fieldAnswers: [
                {
                  fieldType: 'WEB_SESSION_TOKEN',
                  webSessionToken: '',
                },
              ],
            },
          ],
        },
      },
    };

    try {
      const resData = await this.postSubmitForm(payload, 'submitWebSessionVerification');

      this.emitLog('response', `[UberAuth POST 200] Resposta submitWebSessionVerification:\n${JSON.stringify(resData, null, 2)}`);

      const formData = this.extractFormData(resData);
      if (formData.inAuthSessionID) {
        session.setInAuthSessionID(formData.inAuthSessionID);
      }
      if (formData.nextURL) {
        session.setNextUrl(formData.nextURL);
      }

      return resData;
    } catch (err: unknown) {
      this.handleAxiosError('submitWebSessionVerification', err);
    }
  }

}

