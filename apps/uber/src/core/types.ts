/**
 * Tipos e Interfaces globais para a automação de cadastro na Uber.
 */

// ==========================================
// ESTADO DA SESSÃO
// ==========================================
export interface PaymentCardInput {
  number: string;
  expMonth: string;
  expYear: string;
  cvv: string;
  billingCountryIso2?: string;
}

export type PaymentOperationType = 'CRIAR' | 'CRIAR_E_VINCULAR';

export interface UserInfo {
  firstName: string;
  lastName: string;
  email: string;
  emailPassword?: string;
  phoneNumber?: string;
  countryCode: string;
  card?: PaymentCardInput;
  operationType?: PaymentOperationType;
  syncMethod?: 'request' | 'adspower' | 'stealth';
  gender?: 'aleatorio' | 'masculino' | 'feminino' | 'customizado';
}

export interface ArkoseState {
  enabled: boolean;
  publicKey?: string;
  blob?: string;
  subdomain?: string;
  solvedToken?: string;
}

export interface SmsActivationState {
  id?: string;
  phoneNumber?: string;
  code?: string;
}

export interface CardStatusInfo {
  success: boolean;
  message?: string;
  error?: string;
}

export interface SignupSessionData {
  inAuthSessionID?: string;
  csid?: string;
  marketingVisitorId?: string;
  user: UserInfo;
  arkose: ArkoseState;
  sms: SmsActivationState;
  currentStep: string;
  cardStatus?: CardStatusInfo;
  sessionCookies?: string;
  walletCookies?: string;
  riderCookies?: string;
  paymentsCookies?: string;
  paymentProfileUuid?: string;
  nextURL?: string;
  browserSyncStatus?: 'SUCCESS' | 'FAILED' | 'SKIPPED';
  browserSyncError?: string;
  walletPrepared?: boolean;
  userWarning?: string;
  serializedJar?: string;
}

// ==========================================
// UBER AUTH V2 API (auth.uber.com/v2/submit-form)
// ==========================================
export interface UberSubmitFormPayload {
  answer: {
    fieldType: string;
    emailAddress?: { emailAddress: string };
    emailOTPCode?: { code: string };
    firstAndLastName?: { firstName: string; lastName: string };
    legalConfirmation?: { legalConfirmed: boolean };
    [key: string]: unknown;
  };
  inAuthSessionID?: string;
}

export interface UberSubmitFormData {
  screenType?: string;
  inAuthSessionID?: string;
  nextURL?: string;
  arkoseEnabled?: boolean;
  arkosePublicKey?: string;
  arkoseBlob?: string;
  errors?: Array<{ message: string; code?: string }>;
  [key: string]: unknown;
}

export interface UberSubmitFormResponse {
  data?: UberSubmitFormData;
  screenType?: string;
  inAuthSessionID?: string;
  nextURL?: string;
  arkoseEnabled?: boolean;
  arkosePublicKey?: string;
  arkoseBlob?: string;
  status?: string;
  error?: unknown;
  [key: string]: unknown;
}

// ==========================================
// UBER ACCOUNT API (account.uber.com)
// ==========================================
export interface UberPhoneWorkflowData {
  status?: string;
  nextStep?: string;
  arkoseRequired?: boolean;
  arkosePublicKey?: string;
  inAuthSessionID?: string;
  [key: string]: unknown;
}

export interface UberPhoneWorkflowResponse {
  data?: UberPhoneWorkflowData;
  status?: string;
  nextStep?: string;
  arkoseRequired?: boolean;
  arkosePublicKey?: string;
  inAuthSessionID?: string;
  [key: string]: unknown;
}

export interface UberPhoneOtpWorkflowPayload {
  otp: string;
  inAuthSessionID?: string;
}

export interface UberShadowTokenPayload {
  token: string;
}

// ==========================================
// MAIL.TM SERVICE
// ==========================================
export interface MailTmDomain {
  id: string;
  domain: string;
  isActive: boolean;
  isPrivate?: boolean;
}

export interface MailTmAccount {
  id: string;
  address: string;
  quota: number;
  used: number;
  createdAt: string;
  updatedAt: string;
}

export interface MailTmMessage {
  id: string;
  from: { address: string; name: string };
  to: Array<{ address: string; name: string }>;
  subject: string;
  intro: string;
  text?: string;
  html?: string[];
  createdAt: string;
}

// ==========================================
// SMS SERVICE (TELEGRAM / SMS-ACTIVATE / MEUSMS)
// ==========================================
export type SmsProviderType = 'telegram' | 'sms-activate' | 'meusms';

export interface SmsActivateNumber {
  id: string;
  phone: string;
  cleanPhone?: string;
}

export interface ISmsProvider {
  getNumber(service?: string, country?: string): Promise<SmsActivateNumber>;
  pollForSms(
    activationId: string,
    timeoutMs?: number,
    expectedOtpIndex?: number,
    abortSignal?: AbortSignal
  ): Promise<string>;
  setStatus(activationId: string, status: 6 | 8): Promise<void>;
}

// ==========================================
// CAPSOLVER SERVICE
// ==========================================
export interface CapSolverTaskPayload {
  clientKey: string;
  task: {
    type: string;
    websiteURL: string;
    websitePublicKey: string;
    data?: string;
  };
}

export interface CapSolverResponse {
  errorId: number;
  errorCode?: string;
  errorDescription?: string;
  taskId?: string;
  status?: string;
  solution?: {
    token: string;
    [key: string]: unknown;
  };
}

// ==========================================
// UBER PAYMENTS API (payments.uber.com)
// ==========================================
export interface PaymentProfileCreateResponse {
  status?: string;
  data?: {
    uuid?: string;
    paymentProfileUuid?: string;
    tokenType?: string;
    cardBin?: string;
    cardLast4?: string;
    cardNumber?: string;
    cardType?: string;
    displayable?: {
      displayName?: string;
      iconURL?: string;
    };
    challengeUrl?: string;
    action?: string;
    [key: string]: unknown;
  };
  uuid?: string;
  paymentProfileUuid?: string;
  errors?: Array<{
    code?: string;
    message?: string;
    [key: string]: unknown;
  }>;
  [key: string]: unknown;
}

// ==========================================
// API PAYLOAD (Frontend → Backend)
// ==========================================

/**
 * Credenciais Telegram enviadas pelo usuário no payload.
 * Em modo local/dev, se não enviado, usa as credenciais do .env como fallback.
 */
export interface TelegramUserCredentials {
  tg_api_id: number;
  tg_api_hash: string;
  tg_phone_number: string;
  tg_bot_username?: string;
  tg_session_string?: string;
}

/**
 * Payload principal do endpoint POST /api/start-signup.
 * Suporta modo apenas criação ('CRIAR') ou criação + vinculação ('CRIAR_E_VINCULAR').
 */
export interface StartSignupPayload {
  nome?: string;
  sobrenome?: string;
  tipo_operacao?: PaymentOperationType;
  sync_method?: 'request' | 'adspower';
  cartao?: string;
  lista?: string; // Sinônimo para retrocompatibilidade
  dados_telegram?: TelegramUserCredentials;
  gender?: 'aleatorio' | 'masculino' | 'feminino' | 'customizado';
  quantidade?: number;
  folderId?: string;
  sms_provider?: SmsProviderType;
  meusms_api_key?: string;
}

// ==========================================
// MONITORAMENTO & DIAGNÓSTICO DETALHADO DO JOB
// ==========================================

export interface ReprovalDetails {
  step: string;
  reason: string;
  phone?: string;
  email?: string;
  inAuthSessionID?: string;
  screenType?: string;
  errorTimestamp: string;
  recentDebugLogs?: string[];
}

export interface JobLogItem {
  id: string;
  status: 'approved' | 'reproved';
  message: string;
  timestamp: string;
  reprovalDetails?: ReprovalDetails;
  isUnprepared?: boolean;
  warning?: string;
}

export interface JobDebugLogItem {
  id: string;
  type: 'info' | 'request' | 'response' | 'error' | 'warn';
  text: string;
  timestamp: string;
}

export interface ActiveJobState {
  id?: string;
  isRunning: boolean;
  approvedCount: number;
  reprovedCount: number;
  testingCount: number;
  totalRequested: number;
  completedCount: number;
  currentStepMessage: string;
  logs: JobLogItem[];
  debugLogs: JobDebugLogItem[];
}

// ==========================================
// BROWSER LOGIN (Playwright pós-cadastro)
// ==========================================

/**
 * Resultado do login via Playwright pós-cadastro.
 * Captura cookies autenticados de todos os subdomínios da Uber
 * (wallet.uber.com, payments.uber.com, etc.) para operações de Wallet.
 */
export interface BrowserLoginResult {
  /** Se o login e captura de cookies foram bem-sucedidos */
  success: boolean;
  /** Cookie string consolidada de todos os domínios da Uber */
  cookies: string;
  /** Cookies exclusivos capturados em payments.uber.com/add para operações de cartão/wallet */
  walletCookies?: string;
  /** Cookies com escopo de host payments.uber.com (pré-checkout de pagamentos) */
  paymentsCookies?: string;
  /** Cookies exclusivos capturados em m.uber.com/go/ para operações de passageiro/corridas */
  riderCookies?: string;
  /** CookieJar completo serializado em JSON com fidelidade nativa de subdomínios */
  serializedJar?: string;
  /** Domínios dos quais cookies foram capturados */
  domains: string[];
  /** Mensagem de erro em caso de falha */
  error?: string;
}
