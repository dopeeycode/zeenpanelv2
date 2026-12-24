import { SmsBotService } from '../../telegram/sms-bot.service';
import { TelegramClientService } from '../../telegram/client.service';
import { ISmsProvider, SmsActivateNumber, TelegramUserCredentials } from '../../core/types';
import { logger } from '../../core/logger';
import { config } from '../../config/env';

/**
 * Adaptador para integrar o SmsBotService (Telegram) à interface padrão de serviços de SMS do projeto.
 * Aceita credenciais dinâmicas do usuário ou usa as credenciais do .env como fallback em modo local/dev.
 */
export class TelegramSmsService implements ISmsProvider {
  private botService: SmsBotService;
  private abortSignal?: AbortSignal;

  constructor(userCredentials?: TelegramUserCredentials, abortSignal?: AbortSignal) {
    this.abortSignal = abortSignal;
    if (userCredentials) {
      const apiId = Number(userCredentials.tg_api_id) || config.tgApiId;
      const apiHash =
        userCredentials.tg_api_hash && userCredentials.tg_api_hash.trim().length > 0
          ? userCredentials.tg_api_hash.trim()
          : config.tgApiHash && config.tgApiHash.trim().length > 0
          ? config.tgApiHash.trim()
          : '';

      if (!apiId || !apiHash) {
        throw new Error(
          `[TelegramSmsService] Credenciais da API do Telegram ausentes (API ID: ${apiId || 'não configurado'}, API Hash: ${apiHash ? 'configurado' : 'não configurado'}). ` +
          `Para utilizar o Telegram MTProto, é obrigatório fornecer o API ID e o API Hash da aplicação Telegram.`
        );
      }

      // Credenciais dinâmicas do payload do usuário (produção)
      const clientService = new TelegramClientService({
        apiId,
        apiHash,
        phoneNumber: userCredentials.tg_phone_number,
        sessionFile: '', // Não usa arquivo em disco para credenciais dinâmicas
        botUsername: userCredentials.tg_bot_username || config.tgBotUsername,
      }, userCredentials.tg_session_string);

      const botUsername = userCredentials.tg_bot_username || config.tgBotUsername;
      this.botService = new SmsBotService(clientService, botUsername);
      logger.info('[TelegramSmsService] Inicializado com credenciais do payload do usuário.');
    } else {
      if (!config.tgApiId || !config.tgApiHash || !config.tgApiHash.trim()) {
        throw new Error(
          `[TelegramSmsService] Credenciais globais do Telegram ausentes no .env (TG_API_ID e TG_API_HASH). ` +
          `Configure as variáveis de ambiente ou passe as credenciais do usuário autenticado.`
        );
      }
      this.botService = new SmsBotService();
      logger.info('[TelegramSmsService] Inicializado com credenciais do .env.');
    }
  }

  /**
   * Solicita um novo número de telefone via bot do Telegram.
   */
  public async getNumber(service = 'Uber', country = 'Brasil'): Promise<SmsActivateNumber> {
    logger.info({ service, country }, '[TelegramSmsService] Solicitando número pelo bot Telegram...');
    const result = await this.botService.getNewNumber(service, country);
    return {
      id: result.orderId || `tg_${Date.now()}`,
      phone: result.phone,
      cleanPhone: result.cleanPhone,
    };
  }

  /**
   * Aguarda o recebimento do código SMS OTP via Telegram.
   * Suporta especificar o índice esperado do OTP (1°, 2°, etc).
   */
  public async pollForSms(activationId: string, timeoutMs = 90000, expectedOtpIndex?: number, abortSignal?: AbortSignal): Promise<string> {
    const signal = abortSignal || this.abortSignal;
    logger.info({ activationId, expectedOtpIndex }, '[TelegramSmsService] Aguardando OTP SMS pelo Telegram...');
    const result = await this.botService.waitForSms(activationId, timeoutMs, expectedOtpIndex, signal);
    return result.code;
  }

  /**
   * Atualização de status e auto-cancelamento com reembolso no Telegram bot.
   * Status 6: Concluído / Ativado
   * Status 8: Cancelar ativação e solicitar reembolso no bot
   */
  public async setStatus(activationId: string, status: 6 | 8): Promise<void> {
    logger.info({ activationId, status }, '[TelegramSmsService] Atualização de status (Telegram bot).');
    if (status === 8) {
      logger.info({ activationId }, '[TelegramSmsService] Solicitando cancelamento e reembolso no Telegram Bot...');
      await this.botService.cancelActiveNumber(activationId);
    }
  }

  /**
   * Consulta e retorna o saldo em conta do bot de telefonia.
   */
  public async getBalance(): Promise<string> {
    return this.botService.getBotBalance();
  }
}
