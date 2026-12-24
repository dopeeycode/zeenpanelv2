import dotenv from 'dotenv';
import path from 'path';

// Carrega as variáveis do arquivo .env na raiz do projeto
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const rawMailDomain = process.env.MAILTM_DOMAIN?.trim();

/**
 * Interface fortemente tipada para as variáveis de ambiente do projeto.
 */
export interface Config {
  // API Server
  port: number;
  apiKey: string;
  allowedOrigins: string[];

  smsProvider: 'telegram' | 'sms-activate' | 'meusms';
  mailTmDomain?: string;
  smsActivateApiKey: string;
  meuSmsApiKey?: string;
  capSolverApiKey: string;

  // Telegram Config (fallback local/dev)
  tgApiId: number;
  tgApiHash: string;
  tgPhoneNumber: string;
  tgBotUsername: string;
  tgSessionFile: string;
  tgSessionString?: string;
  headless?: boolean;

  logLevel: string;
  nodeEnv: string;
  proxyUrl?: string;
  walletUseDirect?: boolean;
  riderUseDirect?: boolean;

  // Database (Supabase PostgreSQL / Prisma)
  databaseUrl?: string;
  directUrl?: string;

  // Autenticação INDEX (Auth Core)
  jwtSecret: string;
  jwtExpiresIn: string;

  // Uber OAuth 2.0 Oficial
  uber: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    authorizeUrl: string;
    tokenUrl: string;
    scopes: string[];
    tokenEncryptionKey: string;
  };

  // AdsPower Anti-Detect Browser Local API
  adspower?: {
    apiUrl: string;
    apiKey: string;
    profileId?: string;
  };
}

/**
 * Objeto centralizador das configurações da aplicação.
 */
export const config: Config = {
  port: parseInt(process.env.PORT || '3000', 10),
  apiKey: process.env.API_KEY || '',
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '*').split(',').map((s) => s.trim()),

  smsProvider: (process.env.SMS_PROVIDER as 'telegram' | 'sms-activate' | 'meusms') || 'telegram',
  mailTmDomain: rawMailDomain && rawMailDomain.length > 0 ? rawMailDomain : undefined,
  smsActivateApiKey: process.env.SMS_ACTIVATE_API_KEY || '',
  meuSmsApiKey: process.env.MEUSMS_API_KEY || '',
  capSolverApiKey: process.env.CAPSOLVER_API_KEY || '',

  tgApiId: parseInt(process.env.TG_API_ID || '0', 10),
  tgApiHash: process.env.TG_API_HASH?.trim() || '',
  tgPhoneNumber: process.env.TG_PHONE_NUMBER || '',
  tgBotUsername: process.env.TG_BOT_USERNAME || 'sms24h_bot',
  tgSessionFile: process.env.TG_SESSION_FILE || 'storage/session.txt',
  tgSessionString: process.env.TG_SESSION_STRING?.trim() || undefined,
  headless: process.env.HEADLESS ? process.env.HEADLESS === 'true' : process.env.NODE_ENV === 'production',

  logLevel: process.env.LOG_LEVEL || 'info',
  nodeEnv: process.env.NODE_ENV || 'development',
  proxyUrl: process.env.PROXY_URL?.replace(/^["']+|["']+$/g, '').trim() || undefined,
  walletUseDirect: process.env.WALLET_USE_DIRECT === 'true' || process.env.USE_DIRECT === 'true',
  riderUseDirect: process.env.RIDER_USE_DIRECT === 'true' || process.env.USE_DIRECT === 'true',
  databaseUrl: process.env.DATABASE_URL?.trim() || undefined,
  directUrl: process.env.DIRECT_URL?.trim() || undefined,

  jwtSecret: process.env.JWT_SECRET || 'index-platform-jwt-secret-key-2026-super-secure',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',

  // Uber OAuth 2.0 Oficial (sem fallback para chave de criptografia)
  uber: {
    clientId: process.env.UBER_CLIENT_ID?.trim() || '',
    clientSecret: process.env.UBER_CLIENT_SECRET?.trim() || '',
    redirectUri: process.env.UBER_REDIRECT_URI?.trim() || 'http://localhost:3000/api/v1/uber/oauth/callback',
    authorizeUrl: process.env.UBER_AUTHORIZE_URL?.trim() || 'https://auth.uber.com/oauth/v2/authorize',
    tokenUrl: process.env.UBER_TOKEN_URL?.trim() || 'https://auth.uber.com/oauth/v2/token',
    scopes: process.env.UBER_SCOPES
      ? process.env.UBER_SCOPES.split(' ').map((s) => s.trim()).filter(Boolean)
      : ['profile', 'offline_access'],
    tokenEncryptionKey: process.env.UBER_TOKEN_ENCRYPTION_KEY?.trim() || '',
  },

  // AdsPower Anti-Detect Browser Local API
  adspower: process.env.ADSPOWER_API_KEY
    ? {
        apiUrl: process.env.ADSPOWER_API_URL || 'http://127.0.0.1:50325',
        apiKey: process.env.ADSPOWER_API_KEY.trim(),
        profileId: process.env.ADSPOWER_PROFILE_ID?.trim(),
      }
    : undefined,
};

/**
 * Valida a chave de criptografia de tokens da Uber.
 * Deve possuir obrigatoriamente 32 bytes (256 bits).
 * Aceita:
 * - String hexadecimal de 64 caracteres (32 bytes em hex)
 * - String raw ou base64 de exatamente 32 bytes
 * Lança erro seguro imediatamente se a chave for inválida ou inexistente.
 * NUNCA utiliza fallback nem gera chaves efêmeras.
 */
export function validateTokenEncryptionKey(key?: string): Buffer {
  const secret = key || config.uber.tokenEncryptionKey;
  if (!secret) {
    throw new Error(
      '[Config] UBER_TOKEN_ENCRYPTION_KEY é obrigatória e não foi configurada no .env. ' +
      'Gere uma chave de 32 bytes (ex: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))") e configure no .env.'
    );
  }

  // Se for string hexadecimal de 64 caracteres (32 bytes)
  if (/^[0-9a-fA-F]{64}$/.test(secret)) {
    return Buffer.from(secret, 'hex');
  }

  const rawBuf = Buffer.from(secret, 'utf-8');
  if (rawBuf.length === 32) {
    return rawBuf;
  }

  const b64Buf = Buffer.from(secret, 'base64');
  if (b64Buf.length === 32) {
    return b64Buf;
  }

  throw new Error(
    `[Config] UBER_TOKEN_ENCRYPTION_KEY inválida: a chave deve ter exatamente 32 bytes (fornecido: ${rawBuf.length} bytes / ${secret.length} caracteres). ` +
    'Gere uma chave hexadecimal de 64 caracteres (32 bytes).'
  );
}

/**
 * Valida a presença das chaves de API necessárias para a execução real.
 */
export function validateConfig(requireKeys = false, requireUberOAuth = false): void {
  if (requireKeys) {
    const missing: string[] = [];
    if (config.smsProvider === 'sms-activate' && !config.smsActivateApiKey) {
      missing.push('SMS_ACTIVATE_API_KEY');
    }
    // Nota: TG_API_ID e TG_API_HASH são opcionais no .env pois o login do Telegram
    // é realizado dinamicamente pelo usuário no frontend via MTProto (/api/telegram-auth/*).
    if (!config.capSolverApiKey) missing.push('CAPSOLVER_API_KEY');

    if (missing.length > 0) {
      throw new Error(`[Config] Variáveis de ambiente obrigatórias ausentes: ${missing.join(', ')}`);
    }
  }

  if (requireUberOAuth) {
    validateTokenEncryptionKey();
  }
}
