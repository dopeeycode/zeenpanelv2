/**
 * Tipos e interfaces estritas para o Uber Wallet & Payments API (wallet.uber.com e payments.uber.com).
 * Capturados de sessões autênticas (llms-txt-uber-riders.txt linhas 5097–6558).
 */

import { PaymentCardInput } from '../../../core/types';

export interface UberPaymentProfileItem {
  paymentProfileUuid: string;
  tokenType: string; // "bank_card", "braintree", etc.
  cardBin?: string;
  cardLast4?: string;
  cardBrand?: string;
  cardNamespace?: string;
  useCase?: string;
  billingCountryIso2?: string;
  isDefault?: boolean;
  status?: string;
}

export interface UberPaymentProfilesResponse {
  data?: {
    paymentProfiles?: UberPaymentProfileItem[];
  };
  status?: string;
}

export interface UberCashBalanceResponse {
  data?: {
    balance?: number;
    currencyCode?: string;
    displayBalance?: string;
    formattedBalance?: string;
  };
  status?: string;
}

export interface UberPaymentPreferencesResponse {
  data?: {
    defaultPaymentProfileUuid?: string;
    useUberCashByDefault?: boolean;
  };
  status?: string;
}

export interface UberWalletSummary {
  accountId: string;
  uberCash: {
    balance: number;
    currencyCode: string;
    displayBalance: string;
  };
  paymentProfiles: UberPaymentProfileItem[];
  defaultPaymentProfileUuid?: string;
}

export interface PaymentProfileCreatePayload {
  body: {
    tokenType: 'bank_card';
    tokenData: {
      useCase: 'personal';
      cardBin: string;
      cardLast4: string;
      cardio: boolean;
      billingCountryIso2: string;
      userInputCountryIso2: string;
      uber: {
        card: string;
        cardNamespace: string;
        verification: string;
        verificationNamespace: string;
      };
      braintree: {
        cardNumber: string;
        cardExpirationMonth: string;
        cardExpirationYear: string;
        cardCode: string;
      };
    };
  };
  headers: Record<string, string>;
  params: Record<string, string>;
  [key: string]: unknown;
}

export interface PaymentProfileCreateApiResponse {
  status?: string;
  data?: {
    uuid?: string;
    paymentProfileUuid?: string;
    status?: string;
    message?: string;
    code?: string;
    accountName?: string;
    cardBin?: string;
    cardNumber?: string;
    cardType?: string;
    displayable?: {
      displayName?: string;
      iconURL?: string;
    };
    meta?: {
      response?: {
        code?: string;
        errorKey?: string;
      };
    };
  };
  error?: {
    code?: string;
    message?: string;
    meta?: {
      response?: {
        code?: string;
        title?: string;
        message?: string;
        errorKey?: string;
      };
    };
  };
  uuid?: string;
  paymentProfileUuid?: string;
  errors?: Array<{
    code?: string;
    message?: string;
  }>;
}

export interface AddCardResult {
  paymentProfileUuid: string;
  cardLastFour: string;
  cardBrand: string;
  cardBin: string;
  type: string;
  cardType: 'debito' | 'credito';
  wasOverridden?: boolean;
  overrideNotice?: string;
  displayName?: string;
  isDefault: boolean;
}

