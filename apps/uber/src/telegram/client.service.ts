import { TelegramClient, Api } from 'telegram';
import { StringSession } from 'telegram/sessions';
import { NewMessage } from 'telegram/events';
import { EditedMessage } from 'telegram/events/EditedMessage';
import type { NewMessageEvent } from 'telegram/events/NewMessage';
import type { EditedMessageEvent } from 'telegram/events/EditedMessage';
import input from 'input';
import { logger } from '../core/logger';
import { SessionStorage } from '../storage/sessionStorage';
import { TelegramClientConfig, TelegramBotMessage, TelegramInlineButton } from './types';

function sanitizePhoneNumber(rawPhone: string): string {
  let digits = rawPhone.replace(/\D/g, '');
  if (!digits) return '';

  if (digits.length === 10 || digits.length === 11) {
    digits = `55${digits}`;
  }

  return `+${digits}`;
}

/**
 * Encapsula o cliente GramJS (MTProto) para conexão e envio/recebimento de mensagens no Telegram.
 */
export class TelegramClientService {
  private client: TelegramClient | null = null;
  private sessionStorage: SessionStorage;
  private config: TelegramClientConfig;
  private dynamicSessionString?: string;

  constructor(config: TelegramClientConfig, sessionString?: string) {
    this.config = config;
    this.dynamicSessionString = sessionString;
    this.sessionStorage = new SessionStorage(config.sessionFile || 'storage/session.txt');
  }

  /**
   * Conecta ao Telegram utilizando a StringSession armazenada em disco.
   */
  public async connect(): Promise<TelegramClient> {
    if (this.client && this.client.connected) {
      return this.client;
    }

    logger.info('[TelegramClient] Inicializando conexão MTProto via GramJS...');

    // Se há session string dinâmica (do payload), usa ela. Senão, carrega do arquivo em disco.
    const savedSessionStr = this.dynamicSessionString || this.sessionStorage.loadSession();
    const stringSession = new StringSession(savedSessionStr);

    const apiId = Number(this.config.apiId);
    const apiHash = this.config.apiHash ? String(this.config.apiHash).trim() : '';

    if (!apiId || !apiHash) {
      throw new Error(
        `[TelegramClient] Credenciais do Telegram incompletas ou ausentes (API ID: ${apiId || 'não configurado'}, API Hash: ${apiHash ? 'configurado' : 'não configurado'}). ` +
        `O protocolo Telegram MTProto exige obrigatoriamente um API ID e API Hash válidos. ` +
        `Por favor, configure as credenciais da sua conta obtidas em https://my.telegram.org/apps ou conecte-se pelo painel informando seus dados.`
      );
    }

    this.client = new TelegramClient(
      stringSession,
      apiId,
      apiHash,
      {
        connectionRetries: 5,
        useWSS: false,
      }
    );

    try {
      await this.client.start({
        phoneNumber: async () => {
          let phone = this.config.phoneNumber;
          if (!phone) {
            phone = await input.text('Digite o número de telefone do Telegram com DDD (+55...): ');
          }
          const formatted = sanitizePhoneNumber(phone);
          logger.info({ raw: phone, formatted }, '[TelegramClient] Número de telefone formatado para o Telegram.');
          return formatted;
        },
        password: async () => await input.text('Digite a senha de 2FA do Telegram (se houver): '),
        phoneCode: async () => await input.text('Digite o código de verificação enviado ao seu Telegram: '),
        onError: (err: Error) => logger.error({ error: err.message }, '[TelegramClient Auth Error]'),
      });

      const currentSessionStr = (this.client.session as StringSession).save();
      // Só persiste em disco se não estiver usando credenciais dinâmicas do payload
      if (!this.dynamicSessionString) {
        this.sessionStorage.saveSession(currentSessionStr);
      } else {
        this.dynamicSessionString = currentSessionStr;
      }

      logger.info('[TelegramClient] Conectado e autenticado com sucesso no Telegram MTProto!');
      return this.client;
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      if (errorMsg.includes('FLOOD_WAIT') || errorMsg.includes('FloodWaitError')) {
        const secondsMatch = errorMsg.match(/\d+/);
        const waitTime = secondsMatch ? parseInt(secondsMatch[0], 10) : 60;
        logger.error({ waitTime }, `[TelegramClient] Limite de FloodWait atingido! Aguarde ${waitTime}s.`);
      }
      logger.error({ error: errorMsg }, '[TelegramClient] Falha ao conectar no Telegram.');
      throw err;
    }
  }

  /**
   * Retorna a StringSession atual (útil para o endpoint /api/telegram-auth/verify).
   */
  public getSessionString(): string {
    if (this.client) {
      return (this.client.session as StringSession).save();
    }
    return this.dynamicSessionString || '';
  }

  /**
   * Envia uma mensagem de texto para um bot ou usuário.
   */
  public async sendMessage(peer: string, text: string): Promise<Api.Message> {
    const client = await this.connect();

    if (!this.config.apiId || this.config.apiId === 0) {
      logger.warn({ peer, text }, '[TelegramClient MOCK] Enviando mensagem...');
      return {} as Api.Message;
    }

    try {
      const result = await client.sendMessage(peer, { message: text });
      logger.info({ peer, text }, '[TelegramClient] Mensagem enviada.');
      return result;
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      logger.error({ peer, text, error: errorMsg }, '[TelegramClient] Erro ao enviar mensagem.');
      throw err;
    }
  }

  /**
   * Clica em um botão inline de uma mensagem enviada por um bot de forma assíncrona e não-bloqueante.
   */
  public async clickButton(peer: string, messageId: number, dataBuffer?: Buffer): Promise<void> {
    const client = await this.connect();

    if (!this.config.apiId || this.config.apiId === 0) {
      logger.warn({ peer, messageId }, '[TelegramClient MOCK] Clicando em botão inline...');
      return;
    }

    if (dataBuffer) {
      // Dispara o callback para o Telegram de forma assíncrona para não bloquear waitForMessage
      client.invoke(
        new Api.messages.GetBotCallbackAnswer({
          peer,
          msgId: messageId,
          data: dataBuffer,
        })
      ).catch((err: unknown) => {
        const errorMsg = err instanceof Error ? err.message : String(err);
        logger.debug({ peer, messageId, error: errorMsg }, '[TelegramClient Callback Answer Ignored]');
      });

      logger.info({ peer, messageId }, '[TelegramClient] Botão inline ativado com sucesso.');
    }
  }

  /**
   * Aguarda por uma mensagem (nova ou editada) do bot que atenda a um critério / predicado dentro do tempo limite.
   * Inclui evento NewMessage e polling periódico de 2s no histórico MTProto para captura instantânea de edições de mensagens feitas pelo bot.
   */
  public async waitForMessage(
    peer: string,
    predicate: (msg: TelegramBotMessage) => boolean,
    timeoutMs = 60000,
    minMsgId?: number,
    abortSignal?: AbortSignal
  ): Promise<TelegramBotMessage> {
    if (abortSignal?.aborted) {
      throw new Error('PROCESSO_INTERROMPIDO_PELO_USUARIO');
    }

    const client = await this.connect();

    if (!this.config.apiId || this.config.apiId === 0) {
      logger.warn({ peer }, '[TelegramClient MOCK] Retornando mensagem mock simulada.');
      return {
        id: 999,
        text: 'Opção: 1 País: 🇧🇷 Brasil\nServiço: Uber\nNúmero: 5514959780340\n1° Código SMS: 7241',
        date: Math.floor(Date.now() / 1000),
      };
    }

    const startTimestamp = Math.floor(Date.now() / 1000) - 2; // tolerância de 2 segundos
    const newMessageMatcher = new NewMessage({});
    const editedMessageMatcher = new EditedMessage({});

    return new Promise((resolve, reject) => {
      let isResolved = false;
      let isPolling = false;

      const onAbort = () => {
        cleanup();
        reject(new Error('PROCESSO_INTERROMPIDO_PELO_USUARIO'));
      };

      const cleanup = () => {
        isResolved = true;
        clearTimeout(timer);
        clearInterval(pollInterval);
        if (abortSignal) {
          abortSignal.removeEventListener('abort', onAbort);
        }
        try {
          client.removeEventHandler(handler, newMessageMatcher);
          client.removeEventHandler(handler, editedMessageMatcher);
        } catch {
          // ignora erro se já desvinculado
        }
      };

      if (abortSignal) {
        abortSignal.addEventListener('abort', onAbort);
      }

      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`[TelegramClient] Timeout de ${timeoutMs}ms aguardando resposta de ${peer}.`));
      }, timeoutMs);

      const checkMsg = (msg: Api.Message) => {
        if (isResolved || !msg) return;

        // Se especificado minMsgId, ignora mensagens estritamente anteriores
        if (minMsgId && msg.id < minMsgId) {
          return;
        }

        // Se a mensagem for anterior com tolerância de 30s para evitar discrepâncias de fuso horário/clock skew
        if (!minMsgId && msg.date && msg.date < (startTimestamp - 30)) {
          return;
        }

        const parsedMsg: TelegramBotMessage = {
          id: msg.id,
          text: msg.message || '',
          date: msg.date,
          buttons: this.extractButtons(msg),
        };

        if (predicate(parsedMsg)) {
          cleanup();
          logger.info({ msgId: parsedMsg.id, text: parsedMsg.text.substring(0, 100) }, '[TelegramClient] Mensagem correspondente recebida (nova ou editada via push/polling)!');
          resolve(parsedMsg);
        }
      };

      const handler = (event: NewMessageEvent | EditedMessageEvent) => {
        try {
          if (event.message && event.message instanceof Api.Message) {
            checkMsg(event.message);
          }
        } catch (err: unknown) {
          logger.debug({ error: err }, '[TelegramClient Event Handler error]');
        }
      };

      // Escuta push em tempo real tanto para mensagens novas quanto editadas pelo bot
      client.addEventHandler(handler, newMessageMatcher);
      client.addEventHandler(handler, editedMessageMatcher);

      // Polling de fallback com intervalo seguro de 3500ms e trava de concorrência anti-FloodWait
      const pollInterval = setInterval(async () => {
        if (isResolved || isPolling) return;
        isPolling = true;
        try {
          const history = await client.getMessages(peer, { limit: 4 });
          if (history && Array.isArray(history)) {
            for (const msg of history) {
              if (!isResolved && msg instanceof Api.Message) {
                checkMsg(msg);
              }
            }
          }
        } catch (err: unknown) {
          const errStr = String(err);
          if (errStr.includes('FLOOD_WAIT') || errStr.includes('FloodWait')) {
            logger.warn({ error: errStr }, '[TelegramClient Polling] Rate limit detectado, aguardando push do Telegram...');
          } else {
            logger.debug({ error: err }, '[TelegramClient History Polling Error]');
          }
        } finally {
          isPolling = false;
        }
      }, 3500);
    });
  }

  /**
   * Extrai os botões inline presentes na mensagem de um bot.
   */
  private extractButtons(msg: Api.Message): TelegramInlineButton[][] | undefined {
    if (!msg.replyMarkup || !(msg.replyMarkup instanceof Api.ReplyInlineMarkup)) {
      return undefined;
    }

    const result: TelegramInlineButton[][] = [];
    msg.replyMarkup.rows.forEach((row, rowIndex) => {
      const rowButtons: TelegramInlineButton[] = [];
      row.buttons.forEach((btn, colIndex) => {
        if (btn instanceof Api.KeyboardButtonCallback) {
          rowButtons.push({
            text: btn.text,
            data: btn.data as Buffer,
            row: rowIndex,
            col: colIndex,
          });
        }
      });
      if (rowButtons.length > 0) {
        result.push(rowButtons);
      }
    });

    return result;
  }
}
