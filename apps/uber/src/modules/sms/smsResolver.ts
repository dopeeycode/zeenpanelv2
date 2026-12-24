import { ISmsProvider, SmsProviderType, TelegramUserCredentials } from '../../core/types';
import { TelegramSmsService } from './telegramSmsService';
import { SmsActivateService } from './smsActivateService';
import { MeuSmsService } from './meuSmsService';
import { config } from '../../config/env';
import { logger } from '../../core/logger';

export interface ResolveSmsProviderOptions {
  providerType?: SmsProviderType;
  telegramCredentials?: TelegramUserCredentials;
  meuSmsApiKey?: string;
  abortSignal?: AbortSignal;
}

/**
 * Factory / Resolver central de provedores de SMS.
 * Respeita ESTRITAMENTE a escolha manual do usuário.
 *
 * ⚠️ REGRA CRÍTICA DO PROJETO:
 * NÃO IMPLEMENTAR FALLBACK AUTOMÁTICO.
 * Se o provedor escolhido falhar ou estiver indisponível, o sistema NÃO deve
 * tentar comutar para outro provedor. A escolha manual do usuário é soberana.
 */
export function resolveSmsProvider(options: ResolveSmsProviderOptions = {}): ISmsProvider {
  const selectedProvider: SmsProviderType =
    options.providerType || (config.smsProvider as SmsProviderType) || 'telegram';

  logger.info({ provider: selectedProvider }, '[SmsResolver] Resolvendo provedor de SMS selecionado manualmente...');

  switch (selectedProvider) {
    case 'telegram':
      return new TelegramSmsService(options.telegramCredentials, options.abortSignal);

    case 'sms-activate':
      return new SmsActivateService(config.smsActivateApiKey);

    case 'meusms': {
      const apiKey = options.meuSmsApiKey || config.meuSmsApiKey || '';
      return new MeuSmsService(apiKey, options.abortSignal);
    }

    default: {
      const exhaustiveCheck: never = selectedProvider;
      throw new Error(`[SmsResolver] Provedor de SMS desconhecido ou não suportado: ${exhaustiveCheck}`);
    }
  }
}
