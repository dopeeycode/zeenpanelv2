/**
 * Tipos e Interfaces para os módulos Telegram (GramJS MTProto) e SMS-Bot.
 */

export interface TelegramClientConfig {
  apiId: number;
  apiHash: string;
  phoneNumber: string;
  sessionFile: string;
  botUsername: string;
}

export interface TelegramInlineButton {
  text: string;
  data?: Buffer;
  row: number;
  col: number;
}

export interface TelegramBotMessage {
  id: number;
  text: string;
  buttons?: TelegramInlineButton[][];
  date: number;
}

export interface SmsBotNumberResult {
  orderId?: string;
  phone: string;
  cleanPhone: string;
  rawText: string;
}

export interface SmsBotOtpResult {
  code: string;
  rawText: string;
  receivedAt: Date;
}
