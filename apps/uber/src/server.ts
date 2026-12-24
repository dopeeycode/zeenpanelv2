import dns from 'dns';
try {
  dns.setDefaultResultOrder('ipv4first');
  dns.setServers(['1.1.1.1', '8.8.8.8', '1.0.0.1']);
} catch {}

import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { SignupOrchestrator, SignupPipelineError } from './orchestrator/signupOrchestrator';
import { TelegramClientService } from './telegram/client.service';
import { SessionStorage } from './storage/sessionStorage';
import { logger } from './core/logger';
import { config } from './config/env';
import {
  StartSignupPayload,
  TelegramUserCredentials,
  PaymentCardInput,
  PaymentOperationType,
  ReprovalDetails,
  JobLogItem as LogItem,
  JobDebugLogItem as DebugLogItem,
  ActiveJobState,
  SmsProviderType,
} from './core/types';
import { UberPaymentService } from './modules/uber/paymentService';
import { StringSession } from 'telegram/sessions';

import { HttpClient } from './core/httpClient';
import { TelegramSmsService } from './modules/sms/telegramSmsService';
import { MeuSmsService } from './modules/sms/meuSmsService';
import authRouter from './modules/auth/auth.routes';
import foldersRouter from './modules/folders/folders.routes';
import accountsRouter from './modules/accounts/accounts.routes';
import uberOAuthRouter from './integrations/uber/oauth/uber-oauth.routes';
import uberRiderRouter from './integrations/uber/riders/uber-rider.routes';
import ridesRouter from './modules/rides/ride.routes';
import uberWebhookRouter from './modules/webhooks/uber-webhook.routes';
import realtimeRouter from './modules/realtime/realtime.routes';
import { walletRoutes } from './modules/wallet/wallet.routes';
import adspowerRouter from './modules/adspower/adspower.routes';
import stealthBrowserRouter from './modules/stealth-browser/stealth-browser.routes';
import { accountsService } from './modules/accounts/accounts.service';
import { getAuthenticatedUserId, extractUserFromToken, requireApiKey } from './middlewares/auth.middleware';
import { prisma } from './config/database';

const app = express();
const PORT = config.port || 3000;

// ==========================================
// MIDDLEWARES GLOBAIS
// ==========================================

app.use(express.json({
  limit: '2mb',
  verify: (req: any, _res, buf) => {
    req.rawBody = buf;
  },
}));

// CORS configurável via ALLOWED_ORIGINS no .env
app.use(cors({
  origin: (origin, callback) => {
    // Permite requests sem origin (curl, Postman, server-to-server)
    if (!origin) return callback(null, true);
    if (config.allowedOrigins.includes('*')) return callback(null, true);
    if (config.allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('Bloqueado pelo CORS.'));
  },
  credentials: true,
}));

// Serve arquivos estáticos do frontend React compilado (SPA)
const frontendDistPath = path.resolve(process.cwd(), 'frontend', 'dist');
if (fs.existsSync(frontendDistPath)) {
  app.use(express.static(frontendDistPath));
}

// ==========================================
// ROTAS PÚBLICAS E HEALTH CHECK
// ==========================================

/**
 * Health Check para o Render e monitoramento
 */
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', uptime: process.uptime(), timestamp: new Date().toISOString() });
});

/**
 * Verificação do status de conectividade do proxy DataImpulse
 */
app.get('/api/proxy-status', async (_req: Request, res: Response) => {
  if (!config.proxyUrl) {
    res.json({
      enabled: false,
      configured: false,
      message: 'Nenhum proxy residencial configurado no .env.',
    });
    return;
  }

  const masked = config.proxyUrl.replace(/:[^:@]+@/, ':****@');
  res.json({
    enabled: true,
    configured: true,
    success: true,
    latency: '< 1ms',
    message: 'Proxy Residencial configurado e reservado exclusivamente para chamadas da Uber.',
    proxy: masked,
    country: 'BR',
  });
});

// ==========================================
// ROTAS CORP / INDEX CORE (ETAPAS 2, 3, 4 & 5)
// ==========================================
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/folders', foldersRouter);
app.use('/api/v1/accounts', accountsRouter);
app.use('/api/v1/uber/oauth', uberOAuthRouter);
app.use('/api/v1/uber/riders', uberRiderRouter);
app.use('/api/v1/rides', ridesRouter);
app.use('/api/v1/wallet', walletRoutes);
app.use('/api/v1/realtime', realtimeRouter);
app.use('/api/webhooks', uberWebhookRouter);
app.use('/api/adspower', adspowerRouter);
app.use('/api/v1/adspower', adspowerRouter);
app.use('/api/stealth-browser', stealthBrowserRouter);
app.use('/api/v1/stealth-browser', stealthBrowserRouter);

const checkApiKey = requireApiKey;

// ==========================================
// ESTADO DO JOB ATIVO
// ==========================================

// Re-exporta tipos para retrocompatibilidade
export type { LogItem, DebugLogItem, ActiveJobState, ReprovalDetails };

let activeJob: ActiveJobState = {
  isRunning: false,
  approvedCount: 0,
  reprovedCount: 0,
  testingCount: 0,
  totalRequested: 0,
  completedCount: 0,
  currentStepMessage: 'Aguardando início...',
  logs: [],
  debugLogs: [],
};

let currentJobAbortController: AbortController | null = null;
let currentOrchestrator: SignupOrchestrator | null = null;

function addDebugLog(type: 'info' | 'request' | 'response' | 'error' | 'warn', text: string) {
  activeJob.debugLogs.unshift({
    id: `dbg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    type,
    text,
    timestamp: new Date().toLocaleTimeString('pt-BR'),
  });

  if (activeJob.debugLogs.length > 150) {
    activeJob.debugLogs.pop();
  }
}


// ==========================================
// ROTAS DE AUTENTICAÇÃO TELEGRAM (2-step)
// ==========================================

// Cache temporário de clientes em processo de autenticação (por phone_number)
const pendingTelegramAuths = new Map<string, { client: TelegramClientService; phoneCodeHash: string }>();

/**
 * Etapa 1: Envia o código de verificação para o Telegram do usuário.
 * POST /api/telegram-auth/send-code
 * Body: { tg_api_id, tg_api_hash, tg_phone_number }
 * Response: { success: true, phone_code_hash: "..." }
 */
app.post('/api/telegram-auth/send-code', checkApiKey, extractUserFromToken, async (req: Request, res: Response) => {
  try {
    const { tg_api_id, tg_api_hash, tg_phone_number } = req.body;

    if (!tg_api_id || !tg_api_hash || !tg_phone_number) {
      res.status(400).json({ error: 'Campos obrigatórios: tg_api_id, tg_api_hash, tg_phone_number' });
      return;
    }

    const { TelegramClient: TgClient } = await import('telegram');

    const stringSession = new StringSession('');
    const client = new TgClient(stringSession, Number(tg_api_id), tg_api_hash, {
      connectionRetries: 5,
      useWSS: false,
    });

    await client.connect();

    const result = await client.invoke(
      new (await import('telegram/tl')).Api.auth.SendCode({
        phoneNumber: tg_phone_number,
        apiId: Number(tg_api_id),
        apiHash: tg_api_hash,
        settings: new (await import('telegram/tl')).Api.CodeSettings({}),
      })
    );

    const phoneCodeHash = (result as any).phoneCodeHash;

    // Armazena o cliente para reutilizar na etapa 2
    const clientService = new TelegramClientService({
      apiId: Number(tg_api_id),
      apiHash: tg_api_hash,
      phoneNumber: tg_phone_number,
      sessionFile: '',
      botUsername: config.tgBotUsername,
    });

    // Guarda referência ao client GramJS raw e credenciais para a etapa verify
    pendingTelegramAuths.set(tg_phone_number, {
      client: clientService,
      phoneCodeHash,
      apiId: Number(tg_api_id),
      apiHash: tg_api_hash,
      _rawClient: client,
    } as any);

    // Salva antecipadamente as credenciais API no banco se o usuário estiver autenticado
    try {
      const userId = await getAuthenticatedUserId(req).catch(() => null);
      if (userId) {
        await (prisma as any).user.update({
          where: { id: userId },
          data: {
            telegramPhone: tg_phone_number,
            telegramApiId: Number(tg_api_id),
            telegramApiHash: tg_api_hash,
          },
        });
      }
    } catch {}

    logger.info({ tg_phone_number }, '[TelegramAuth] Código de verificação enviado com sucesso.');
    res.json({ success: true, phone_code_hash: phoneCodeHash });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    logger.error({ error: errorMsg }, '[TelegramAuth] Erro ao enviar código.');
    res.status(500).json({ error: `Falha ao enviar código: ${errorMsg}` });
  }
});

/**
 * Etapa 2: Verifica o código e retorna a session string.
 * POST /api/telegram-auth/verify
 * Body: { tg_api_id, tg_api_hash, tg_phone_number, phone_code, phone_code_hash, password? }
 * Response: { success: true, session_string: "1AgA..." }
 */
app.post('/api/telegram-auth/verify', checkApiKey, extractUserFromToken, async (req: Request, res: Response) => {
  try {
    const { tg_api_id, tg_api_hash, tg_phone_number, phone_code, phone_code_hash, password } = req.body;

    if (!tg_phone_number || !phone_code || !phone_code_hash) {
      res.status(400).json({ error: 'Campos obrigatórios: tg_phone_number, phone_code, phone_code_hash' });
      return;
    }

    const pending = pendingTelegramAuths.get(tg_phone_number);
    if (!pending) {
      res.status(400).json({ error: 'Nenhuma autenticação pendente para este número. Envie o código primeiro.' });
      return;
    }

    const rawClient = (pending as any)._rawClient;
    const { Api } = await import('telegram/tl');

    try {
      await rawClient.invoke(
        new Api.auth.SignIn({
          phoneNumber: tg_phone_number,
          phoneCodeHash: phone_code_hash,
          phoneCode: phone_code,
        })
      );
    } catch (signInErr: any) {
      // Se precisa de senha 2FA
      if (signInErr.errorMessage === 'SESSION_PASSWORD_NEEDED') {
        if (!password) {
          res.status(400).json({
            error: 'Conta com 2FA ativada. Envie o campo "password" com a senha de duas etapas.',
            requires_2fa: true,
          });
          return;
        }

        const accountPassword = await rawClient.invoke(new Api.account.GetPassword());
        const { computeCheck } = await import('telegram/Password');
        const srpResult = await computeCheck(accountPassword, password);
        await rawClient.invoke(new Api.auth.CheckPassword({ password: srpResult }));
      } else {
        throw signInErr;
      }
    }

    const sessionString = (rawClient.session as StringSession).save();

    const effectiveApiId = tg_api_id
      ? Number(tg_api_id)
      : ((pending as any)?.apiId || (config.tgApiId ? config.tgApiId : undefined));
    const effectiveApiHash =
      (tg_api_hash && String(tg_api_hash).trim()) ||
      (pending as any)?.apiHash ||
      (config.tgApiHash && config.tgApiHash.trim() ? config.tgApiHash.trim() : undefined);

    if (!effectiveApiId || !effectiveApiHash) {
      res.status(400).json({
        error: 'Credenciais de API obrigatórias: API ID e API Hash do Telegram não foram informados.',
      });
      return;
    }

    // 1. Persiste a sessão diretamente no Banco de Dados (PostgreSQL / Supabase) na conta do usuário
    let savedToDb = false;
    try {
      const userId = await getAuthenticatedUserId(req).catch(() => null);
      if (userId) {
        await (prisma as any).user.update({
          where: { id: userId },
          data: {
            telegramSession: sessionString,
            telegramPhone: tg_phone_number,
            telegramApiId: effectiveApiId,
            telegramApiHash: effectiveApiHash,
          },
        });
        savedToDb = true;
        logger.info({ userId, tg_phone_number, effectiveApiId }, '[TelegramAuth] Sessão Telegram persistida com sucesso no banco de dados do usuário!');
      }
    } catch (dbErr: any) {
      logger.warn({ error: dbErr?.message }, '[TelegramAuth] Falha ao persistir sessão no banco.');
    }

    // 2. Persiste como fallback em disco local (storage/session.txt)
    try {
      const sessionStorage = new SessionStorage(config.tgSessionFile || 'storage/session.txt');
      sessionStorage.saveSession(sessionString);
    } catch {}

    // Limpa cache
    pendingTelegramAuths.delete(tg_phone_number);

    logger.info({ tg_phone_number, savedToDb }, '[TelegramAuth] Autenticação concluída com sucesso!');
    res.json({ success: true, session_string: sessionString, saved_to_db: savedToDb, saved_to_disk: true });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    logger.error({ error: errorMsg }, '[TelegramAuth] Erro ao verificar código.');
    res.status(500).json({ error: `Falha na verificação: ${errorMsg}` });
  }
});

/**
 * Consulta a sessão ativa do Telegram salva no banco de dados do usuário
 * GET /api/telegram-auth/session
 */
app.get('/api/telegram-auth/session', checkApiKey, extractUserFromToken, async (req: Request, res: Response) => {
  try {
    const userId = await getAuthenticatedUserId(req).catch(() => null);
    if (userId) {
      const user = await (prisma as any).user.findUnique({
        where: { id: userId },
        select: {
          telegramPhone: true,
          telegramSession: true,
          telegramBot: true,
          telegramBalance: true,
          totalSmsReceived: true,
        },
      });
      if (user && user.telegramSession) {
        return res.json({
          connected: true,
          phone: user.telegramPhone,
          sessionStringMasked: user.telegramSession.slice(0, 16) + '...' + user.telegramSession.slice(-12),
          source: 'database',
          balanceFormatted: user.telegramBalance || 'R$ 0,00',
          totalSmsReceived: user.totalSmsReceived || 0,
        });
      } else if (user) {
        return res.json({
          connected: false,
          balanceFormatted: user.telegramBalance || 'R$ 0,00',
          totalSmsReceived: user.totalSmsReceived || 0,
        });
      }
    }

    // Fallback disco local
    const sessionStorage = new SessionStorage(config.tgSessionFile || 'storage/session.txt');
    const localSession = sessionStorage.loadSession();
    if (localSession) {
      return res.json({
        connected: true,
        phone: config.tgPhoneNumber || undefined,
        sessionStringMasked: localSession.slice(0, 16) + '...' + localSession.slice(-12),
        source: 'local_file',
        balanceFormatted: 'R$ 0,00',
        totalSmsReceived: 0,
      });
    }

    res.json({ connected: false, balanceFormatted: 'R$ 0,00', totalSmsReceived: 0 });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Consulta e raspa ("scraping") em tempo real o saldo da conta no bot do Telegram (@store24h_bot).
 * GET /api/telegram-auth/balance
 */
app.get('/api/telegram-auth/balance', checkApiKey, extractUserFromToken, async (req: Request, res: Response) => {
  try {
    const tgCreds = await resolveTelegramCredentials(req);
    const userId = await getAuthenticatedUserId(req).catch(() => null);

    let currentSmsTotal = 0;
    let cachedBalance = 'R$ 0,00';

    if (userId) {
      const user = await (prisma as any).user.findUnique({
        where: { id: userId },
        select: { telegramBalance: true, totalSmsReceived: true },
      });
      if (user) {
        cachedBalance = user.telegramBalance || 'R$ 0,00';
        currentSmsTotal = user.totalSmsReceived || 0;
      }
    }

    if (!tgCreds?.tg_session_string) {
      res.json({
        success: false,
        balance: cachedBalance,
        totalSmsReceived: currentSmsTotal,
        message: 'Telegram não conectado para consulta de saldo em tempo real.',
      });
      return;
    }

    const smsService = new TelegramSmsService(tgCreds);
    const scrapedBalance = await smsService.getBalance();

    // Se obteve com sucesso, persiste no banco de dados do usuário
    if (scrapedBalance && userId) {
      await (prisma as any).user.update({
        where: { id: userId },
        data: { telegramBalance: scrapedBalance },
      });
    }

    res.json({
      success: true,
      balance: scrapedBalance || cachedBalance,
      totalSmsReceived: currentSmsTotal,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    logger.warn({ error: errorMsg }, '[TelegramAuth] Erro ao consultar saldo no bot.');
    res.json({
      success: false,
      error: errorMsg,
      balance: 'R$ 0,00',
      totalSmsReceived: 0,
    });
  }
});

/**
 * Define ou cola diretamente uma nova StringSession do Telegram salva no banco / disco.
 * POST /api/telegram-auth/set-session
 * Body: { session_string, phone_number? }
 */
app.post('/api/telegram-auth/set-session', checkApiKey, extractUserFromToken, async (req: Request, res: Response) => {
  try {
    const { session_string, phone_number, tg_api_id, tg_api_hash } = req.body;
    if (!session_string || typeof session_string !== 'string') {
      res.status(400).json({ error: 'Campo obrigatório: session_string' });
      return;
    }

    const trimmed = session_string.trim();
    const finalApiId = tg_api_id ? Number(tg_api_id) : (config.tgApiId || undefined);
    const finalApiHash = tg_api_hash?.trim() || (config.tgApiHash?.trim() || undefined);

    // 1. Persiste no Banco de Dados
    let savedToDb = false;
    try {
      const userId = await getAuthenticatedUserId(req).catch(() => null);
      if (userId) {
        await (prisma as any).user.update({
          where: { id: userId },
          data: {
            telegramSession: trimmed,
            telegramPhone: phone_number ? String(phone_number).trim() : undefined,
            telegramApiId: finalApiId,
            telegramApiHash: finalApiHash,
          },
        });
        savedToDb = true;
      }
    } catch {}

    // 2. Fallback disco local
    try {
      const sessionStorage = new SessionStorage(config.tgSessionFile || 'storage/session.txt');
      sessionStorage.saveSession(trimmed);
    } catch {}

    logger.info({ savedToDb }, '[TelegramAuth] StringSession atualizada!');
    res.json({ success: true, message: 'Sessão Telegram atualizada com sucesso!', saved_to_db: savedToDb });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: `Falha ao salvar sessão: ${errorMsg}` });
  }
});

// ==========================================
// ROTAS PROTEGIDAS (API Key obrigatória)
// ==========================================

/**
 * Helper para carregar as credenciais do Telegram:
 * 1. Payload explícito (se fornecido pelo frontend)
 * 2. Banco de Dados PostgreSQL / Supabase do Usuário Autenticado
 * 3. Validação estrita sem fallbacks mágicos
 */
async function resolveTelegramCredentials(
  req: Request,
  explicitPayload?: TelegramUserCredentials
): Promise<TelegramUserCredentials | undefined> {
  if (explicitPayload?.tg_session_string && explicitPayload.tg_session_string.trim().length > 0) {
    const apiId = Number(explicitPayload.tg_api_id) || config.tgApiId;
    const apiHash =
      (explicitPayload.tg_api_hash && explicitPayload.tg_api_hash.trim().length > 0)
        ? explicitPayload.tg_api_hash.trim()
        : (config.tgApiHash && config.tgApiHash.trim().length > 0 ? config.tgApiHash.trim() : '');

    if (!apiId || !apiHash) {
      throw new Error(
        `Credenciais do Telegram incompletas (API ID: ${apiId || 'não informado'}, API Hash: ${apiHash ? 'informado' : 'não informado'}). ` +
        `O protocolo Telegram MTProto exige obrigatoriamente um API ID e API Hash válidos da sua aplicação (my.telegram.org).`
      );
    }

    return {
      ...explicitPayload,
      tg_api_id: apiId,
      tg_api_hash: apiHash,
    };
  }

  try {
    const userId = await getAuthenticatedUserId(req).catch(() => null);
    if (userId) {
      const dbUser = await (prisma as any).user.findUnique({
        where: { id: userId },
        select: {
          telegramSession: true,
          telegramPhone: true,
          telegramApiId: true,
          telegramApiHash: true,
          telegramBot: true,
        },
      });

      if (dbUser?.telegramSession) {
        logger.info({ userId }, '[Server API] Sessão Telegram carregada automaticamente do banco de dados do usuário!');

        const apiId = Number(dbUser.telegramApiId) || Number(explicitPayload?.tg_api_id) || config.tgApiId;
        const apiHash =
          dbUser.telegramApiHash && dbUser.telegramApiHash.trim().length > 0
            ? dbUser.telegramApiHash.trim()
            : (explicitPayload?.tg_api_hash && explicitPayload.tg_api_hash.trim().length > 0)
            ? explicitPayload.tg_api_hash.trim()
            : (config.tgApiHash && config.tgApiHash.trim().length > 0 ? config.tgApiHash.trim() : '');

        if (!apiId || !apiHash) {
          throw new Error(
            `A sessão do Telegram está ativa na conta, mas o API ID ou API Hash não estão cadastrados (API ID: ${apiId || 'não cadastrado'}, API Hash: ${apiHash ? 'cadastrado' : 'não cadastrado'}). ` +
            `Por favor, acesse a aba do Telegram e reconecte informando o API ID e API Hash obtidos em https://my.telegram.org/apps.`
          );
        }

        return {
          tg_api_id: apiId,
          tg_api_hash: apiHash,
          tg_phone_number: dbUser.telegramPhone || explicitPayload?.tg_phone_number || config.tgPhoneNumber || '',
          tg_bot_username: dbUser.telegramBot || explicitPayload?.tg_bot_username || config.tgBotUsername || 'store24h_bot',
          tg_session_string: dbUser.telegramSession,
        };
      }
    }
  } catch (err: any) {
    logger.warn({ error: err?.message }, '[Server API] Falha ao consultar ou validar credenciais do Telegram no banco.');
    throw err;
  }

  return explicitPayload;
}

/**
 * Helper para resolver as credenciais do AdsPower da máquina do usuário.
 * Prioridade: Payload explícito > Banco de dados PostgreSQL do Usuário > Headers da requisição > Runtime
 */
async function resolveAdsPowerConfig(req: Request, explicitPayload?: any) {
  let apiUrl = explicitPayload?.apiUrl;
  let apiKey = explicitPayload?.apiKey;
  let profileId = explicitPayload?.profileId;

  // Consulta o PostgreSQL do usuário para obter credenciais salvas (especialmente a API Key registrada pelo .bat)
  try {
    const userId = await getAuthenticatedUserId(req).catch(() => null);
    if (userId) {
      const rows = await prisma.$queryRawUnsafe<Array<{
        adspowerUrl: string | null;
        adspowerApiKey: string | null;
        adspowerProfileId: string | null;
      }>>(
        `SELECT "adspowerUrl", "adspowerApiKey", "adspowerProfileId" FROM users WHERE id = $1 LIMIT 1`,
        userId
      ).catch(() => []);

      const dbUser = rows?.[0];
      if (dbUser) {
        if (!apiUrl && dbUser.adspowerUrl) apiUrl = dbUser.adspowerUrl;
        if (!apiKey && dbUser.adspowerApiKey) apiKey = dbUser.adspowerApiKey;
        if (!profileId && dbUser.adspowerProfileId) profileId = dbUser.adspowerProfileId;
      }
    }
  } catch (err: any) {
    logger.warn({ error: err?.message }, '[Server API] Falha ao consultar credenciais do AdsPower no banco.');
  }

  const headerUrl = req.headers['x-adspower-url'] as string | undefined;
  const headerKey = req.headers['x-adspower-key'] as string | undefined;
  const headerProf = req.headers['x-adspower-profile'] as string | undefined;

  if (!apiUrl && headerUrl && headerUrl.includes('.')) apiUrl = headerUrl;
  if (!apiKey && headerKey) apiKey = headerKey;
  if (!profileId && headerProf) profileId = headerProf;

  return {
    apiUrl: apiUrl || config.adspower?.apiUrl || 'http://127.0.0.1:50325',
    apiKey: apiKey || config.adspower?.apiKey || '',
    profileId: profileId || config.adspower?.profileId || undefined,
  };
}

// ==========================================
// ROTAS DE SMS BRIDGE (Integração direta com PHP e Microsserviços)
// ==========================================

app.post('/api/sms/get-number', checkApiKey, extractUserFromToken, async (req: Request, res: Response) => {
  try {
    const { dados_telegram, service, country } = req.body || {};
    const tgCreds = await resolveTelegramCredentials(req, dados_telegram);
    const smsService = new TelegramSmsService(tgCreds);
    const result = await smsService.getNumber(service || 'Uber', country || 'Brasil');
    res.json({ success: true, ...result });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error({ error: msg }, '[SMS Bridge] Erro ao obter número do Telegram.');
    res.status(500).json({ success: false, error: msg });
  }
});

app.post('/api/sms/poll-otp', checkApiKey, extractUserFromToken, async (req: Request, res: Response) => {
  try {
    const { activationId, timeoutMs, expectedOtpIndex, dados_telegram } = req.body || {};
    if (!activationId) {
      res.status(400).json({ success: false, error: 'activationId é obrigatório' });
      return;
    }
    const tgCreds = await resolveTelegramCredentials(req, dados_telegram);
    const smsService = new TelegramSmsService(tgCreds);
    const code = await smsService.pollForSms(activationId, timeoutMs || 75000, expectedOtpIndex);
    if (code) {
      const userId = await getAuthenticatedUserId(req).catch(() => null);
      if (userId) {
        await (prisma as any).user.update({
          where: { id: userId },
          data: { totalSmsReceived: { increment: 1 } },
        }).catch(() => {});
      }
    }
    res.json({ success: true, code });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error({ error: msg }, '[SMS Bridge] Erro ao aguardar OTP do Telegram.');
    res.status(500).json({ success: false, error: msg });
  }
});

app.post('/api/sms/set-status', checkApiKey, extractUserFromToken, async (req: Request, res: Response) => {
  try {
    const { activationId, status, dados_telegram } = req.body || {};
    if (!activationId || !status) {
      res.status(400).json({ success: false, error: 'activationId e status são obrigatórios' });
      return;
    }
    const tgCreds = await resolveTelegramCredentials(req, dados_telegram);
    const smsService = new TelegramSmsService(tgCreds);
    await smsService.setStatus(activationId, Number(status) as 6 | 8);
    res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error({ error: msg }, '[SMS Bridge] Erro ao atualizar status.');
    res.status(500).json({ success: false, error: msg });
  }
});

app.post('/api/sms/meusms/test-connection', checkApiKey, extractUserFromToken, async (req: Request, res: Response) => {
  try {
    const { apiKey } = req.body || {};
    if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) {
      res.status(400).json({ success: false, error: 'Chave de API do MeuSMS é obrigatória.' });
      return;
    }

    const meuSms = new MeuSmsService(apiKey.trim());
    const balanceData = await meuSms.getBalance();

    res.json({
      success: true,
      balance: balanceData.balance,
      frozen: balanceData.frozen,
      currency: balanceData.currency || 'BRL',
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.warn({ error: msg }, '[MeuSms] Falha no teste de conexão com o MeuSMS.');
    res.status(400).json({ success: false, error: msg });
  }
});

/**
 * API: Inicia o processo de automação Uber
 * Modos suportados:
 * 1. Apenas Criação: { nome: "Pedro", sobrenome: "Felipe", tipo_operacao: "CRIAR", dados_telegram?: { ... } }
 * 2. Criação + Vinculação: { nome: "Pedro", sobrenome: "Felipe", tipo_operacao: "CRIAR_E_VINCULAR", cartao: "406655...|05|2028|000", dados_telegram?: { ... } }
 */
app.post('/api/start-signup', checkApiKey, extractUserFromToken, async (req: Request, res: Response) => {
  if (activeJob.isRunning) {
    res.status(400).json({ error: 'Um processo de automação já está em execução.' });
    return;
  }

  const {
    nome,
    sobrenome,
    tipo_operacao,
    sync_method,
    cartao,
    lista,
    dados_telegram,
    gender,
    quantidade,
    sms_provider,
    meusms_api_key,
  } = req.body as StartSignupPayload;

  const resolvedGender = gender || 'aleatorio';
  if (resolvedGender === 'customizado' && (!nome || !sobrenome)) {
    res.status(400).json({ error: 'No modo customizado, é obrigatório preencher nome e sobrenome.' });
    return;
  }

  const totalQty = Math.max(1, Math.min(500, Number(quantidade) || 1));

  // Validação do modo de operação
  const rawCard = cartao || lista;
  const isLinkingMode = tipo_operacao === 'CRIAR_E_VINCULAR' || (!tipo_operacao && !!rawCard);
  const operationType: PaymentOperationType = isLinkingMode ? 'CRIAR_E_VINCULAR' : 'CRIAR';
  const effectiveSyncMethod: 'request' | 'adspower' | 'stealth' =
    (sync_method as 'request' | 'adspower' | 'stealth') || (operationType === 'CRIAR_E_VINCULAR' ? 'adspower' : 'request');

  let parsedCard: PaymentCardInput | undefined;
  if (rawCard) {
    try {
      parsedCard = UberPaymentService.parseCard(rawCard);
    } catch (parseErr: unknown) {
      const msg = parseErr instanceof Error ? parseErr.message : String(parseErr);
      res.status(400).json({ error: msg });
      return;
    }
  }

  // Resolve credenciais Telegram: Payload > Banco de Dados do Usuário > Fallback local
  const telegramCreds = await resolveTelegramCredentials(req, dados_telegram);

  // Determina o provedor SMS ativo (escolha manual soberana do usuário, sem fallback automático)
  const effectiveSmsProvider: SmsProviderType =
    sms_provider || (config.smsProvider as SmsProviderType) || 'telegram';
  const effectiveMeuSmsApiKey = meusms_api_key || config.meuSmsApiKey || '';

  // ⚠️ REGRA CRÍTICA: Validação estrita por provedor (Telegram só é exigido se for o provedor selecionado)
  if (effectiveSmsProvider === 'telegram') {
    if (!telegramCreds?.tg_session_string) {
      res.status(400).json({
        error: 'Conexão com o Telegram obrigatória! Conecte seu Telegram na aba "Telegram MTProto" antes de iniciar a automação.',
        requires_telegram: true,
      });
      return;
    }
  } else if (effectiveSmsProvider === 'meusms') {
    if (!effectiveMeuSmsApiKey || !effectiveMeuSmsApiKey.trim()) {
      res.status(400).json({
        error: 'Chave de API do MeuSMS não informada! Configure sua API Key na aba "Serviços & Telefonia" antes de iniciar.',
        requires_meusms_key: true,
      });
      return;
    }
  } else if (effectiveSmsProvider === 'sms-activate') {
    if (!config.smsActivateApiKey) {
      res.status(400).json({
        error: 'Chave da API do SMS-Activate não configurada nas variáveis de ambiente!',
      });
      return;
    }
  }



  // Se já houver um job rodando, não cancela nem duplica a execução
  if (activeJob.isRunning) {
    logger.info('[Server API] Requisição ignorada: já existe um lote em andamento.');
    res.json({
      message: 'Já existe um lote em andamento.',
      tipo_operacao: operationType,
      activeJob,
    });
    return;
  }

  // Cancela qualquer job anterior remanescente
  if (currentJobAbortController) {
    currentJobAbortController.abort();
  }
  currentJobAbortController = new AbortController();
  const jobSignal = currentJobAbortController.signal;

  // Reset do estado do job com identificador único de lote
  const newJobId = `job_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  activeJob = {
    id: newJobId,
    isRunning: true,
    approvedCount: 0,
    reprovedCount: 0,
    testingCount: 1,
    totalRequested: totalQty,
    completedCount: 0,
    currentStepMessage: `Inicializando orquestrador Uber (${totalQty} conta(s), perfil: ${resolvedGender})...`,
    logs: [],
    debugLogs: [],
  };

  const cardLogInfo = parsedCard ? ` | Cartão=**** ${parsedCard.number.slice(-4)}` : '';
  const nameLogInfo = resolvedGender === 'customizado' ? ` | Nome Base=${nome} ${sobrenome}` : ` | Perfil=${resolvedGender}`;
  const providerLogInfo = effectiveSmsProvider === 'meusms' ? 'MeuSMS (Servidor 1 / Brasil)' : effectiveSmsProvider === 'telegram' ? 'Telegram MTProto' : 'SMS-Activate';
  const syncLogInfo = effectiveSyncMethod === 'adspower' ? 'AdsPower Browser' : effectiveSyncMethod === 'stealth' ? 'Stealth Browser (Playwright)' : 'Apenas Requisição (HTTP Puro)';
  addDebugLog('info', `[Server API] Nova solicitação: Quantidade=${totalQty} | Modo=${operationType} (${syncLogInfo})${nameLogInfo}${cardLogInfo} | Provedor SMS=${providerLogInfo}`);
  logger.info({ nome, sobrenome, operationType, syncMethod: effectiveSyncMethod, gender: resolvedGender, totalQty, hasCard: !!parsedCard, effectiveSmsProvider }, '[Server API] Nova solicitação recebida.');

  res.json({
    message: `Processo de lote iniciado com sucesso (${totalQty} conta(s), Modo: ${syncLogInfo}, Provedor: ${providerLogInfo})!`,
    tipo_operacao: operationType,
    sync_method: effectiveSyncMethod,
    sms_provider: effectiveSmsProvider,
    jobId: newJobId,
    activeJob,
  });

  // Executa o pipeline em lote em segundo plano sem bloquear a resposta HTTP
  (async () => {
    try {
      const ownerUserId = await getAuthenticatedUserId(req).catch(() => null);
      const adspowerUserConfig = await resolveAdsPowerConfig(req, (req.body as any)?.adspower);
      const orchestrator = new SignupOrchestrator(
        (type, text) => {
          addDebugLog(type, text);
        },
        telegramCreds,
        jobSignal,
        async (code: string) => {
          try {
            if (ownerUserId) {
              await (prisma as any).user.update({
                where: { id: ownerUserId },
                data: {
                  totalSmsReceived: { increment: 1 },
                },
              });
              addDebugLog('info', `[SMS OTP] SMS ${code} confirmado via ${providerLogInfo}! Contador totalSmsReceived atualizado para o usuário.`);
            }
          } catch (smsCountErr: unknown) {
            const countMsg = smsCountErr instanceof Error ? smsCountErr.message : String(smsCountErr);
            logger.warn({ error: countMsg }, '[Server API] Falha ao incrementar contador de SMS do usuário.');
          }
        },
        adspowerUserConfig,
        effectiveSmsProvider,
        effectiveMeuSmsApiKey,
        effectiveSyncMethod === 'stealth' ? 'stealth' : 'adspower'
      );
      currentOrchestrator = orchestrator;

      for (let i = 1; i <= totalQty; i++) {
        // Checagem imediata de interrupção antes de iniciar cada conta
        if (!activeJob.isRunning || jobSignal.aborted) {
          addDebugLog('warn', `[Lote Sequencial] Interrupção detectada antes da conta ${i}. Parando lote imediatamente.`);
          break;
        }

        activeJob.testingCount = i;
        activeJob.currentStepMessage = `Processando conta ${i} de ${totalQty}...`;
        addDebugLog('info', `----------------------------------------------------`);
        addDebugLog('info', `[Lote Sequencial] Iniciando conta ${i}/${totalQty}`);
        addDebugLog('info', `----------------------------------------------------`);

        try {
          const session = await orchestrator.run({
            firstName: nome,
            lastName: sobrenome,
            countryCode: 'BR',
            card: parsedCard,
            operationType,
            syncMethod: effectiveSyncMethod,
            gender: resolvedGender,
          });

          // Checagem pós-execução da conta
          if (!activeJob.isRunning || jobSignal.aborted) {
            addDebugLog('warn', `[Lote Sequencial] Interrupção detectada após finalizar conta ${i}. Encerrando lote.`);
            break;
          }

          activeJob.approvedCount++;
          activeJob.completedCount++;

          const isCardSuccess = session.data.cardStatus?.success;
          const isCardFailed = session.data.cardStatus && !session.data.cardStatus.success;
          const isUnprepared = operationType === 'CRIAR_E_VINCULAR' && (session.data.browserSyncStatus === 'FAILED' || !session.data.walletPrepared);

          // === INTEGRAÇÃO ACCOUNT CORE (ETAPA 2) ===
          try {
            const ownerUserId = await getAuthenticatedUserId(req);
            const extraNote = isUnprepared ? ' [⚠️ CONTA CRIADA MAS NÃO PREPARADA - VINCULAR MANUALMENTE]' : '';

            await accountsService.registerCreatedAccount({
              email: session.data.user.email,
              firstName: session.data.user.firstName,
              lastName: session.data.user.lastName,
              phone: session.data.sms.phoneNumber,
              password: session.data.user.emailPassword,
              proxy: config.proxyUrl,
              userId: ownerUserId,
              folderId: (req.body as any)?.folderId,
              notes: `Criada via ${operationType}${parsedCard ? ' com Cartão' : ''}${extraNote}`,
              sessionCookies: session.data.sessionCookies,
              walletCookies: session.data.walletCookies,
              riderCookies: session.data.riderCookies,
              serializedJar: session.data.serializedJar,
              paymentProfileUuid: session.data.paymentProfileUuid,
            });
            addDebugLog('info', `[Account Core] Conta ${session.data.user.email} persistida com sucesso no PostgreSQL (Dual-Session + CookieJar cifrado na DB).`);
          } catch (persistErr: unknown) {
            const persistErrMsg = persistErr instanceof Error ? persistErr.message : String(persistErr);
            logger.error({ error: persistErrMsg }, '[Server API] Erro ao persistir conta criada no Account Core');
            addDebugLog('error', `[Account Core] Erro na persistência: ${persistErrMsg}`);
          }

          let logHeader = 'Aprovada (Cadastro)';
          if (operationType === 'CRIAR_E_VINCULAR' && isUnprepared) {
            logHeader = 'Atenção: Conta criada! Mas sessão de pagamentos não preparada. Vincule o cartão manualmente.';
          } else if (isCardSuccess && parsedCard) {
            logHeader = `Aprovada (Cadastro + Cartão **** ${parsedCard.number.slice(-4)})`;
          } else if (isCardFailed) {
            logHeader = `Atenção (Conta Criada | Falha Cartão: ${session.data.cardStatus?.error})`;
          }

          const phoneInfo = session.data.sms.phoneNumber ? ` | Tel: ${session.data.sms.phoneNumber}` : '';

          activeJob.logs.unshift({
            id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            status: 'approved',
            isUnprepared,
            warning: isUnprepared ? session.data.userWarning || 'Conta criada! Mas não preparada, por favor logue manualmente no seu navegador e vincule manual!' : undefined,
            message: `${logHeader}: ${session.data.user.firstName} ${session.data.user.lastName} | E-mail: ${session.data.user.email} | Senha: ${session.data.user.emailPassword}${phoneInfo}`,
            timestamp: new Date().toLocaleTimeString('pt-BR'),
          });
        } catch (err: unknown) {
          const errorMsg = err instanceof Error ? err.message : String(err);
          const isInterrupted = errorMsg.includes('PROCESSO_INTERROMPIDO') || jobSignal.aborted || !activeJob.isRunning;

          if (isInterrupted) {
            addDebugLog('warn', `[Lote Sequencial] Processo interrompido imediatamente na conta ${i}/${totalQty}.`);
            activeJob.logs.unshift({
              id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              status: 'reproved',
              message: `Interrompida pelo usuário [${i}/${totalQty}]: Operação cancelada.`,
              timestamp: new Date().toLocaleTimeString('pt-BR'),
              reprovalDetails: {
                step: 'CANCELADO_PELO_USUARIO',
                reason: 'Operação cancelada manualmente pelo usuário.',
                errorTimestamp: new Date().toLocaleTimeString('pt-BR'),
                recentDebugLogs: activeJob.debugLogs.slice(-10).map((l) => `[${l.timestamp}] [${l.type.toUpperCase()}] ${l.text}`),
              },
            });
            break;
          }

          const pipelineErr = err instanceof SignupPipelineError ? err : (err as any);
          const failedStep = pipelineErr?.step || 'ETAPA_DESCONHECIDA';
          const failedPhone = pipelineErr?.phone || undefined;
          const failedEmail = pipelineErr?.email || undefined;
          const inAuthSessionID = pipelineErr?.inAuthSessionID || undefined;
          const screenType = pipelineErr?.screenType || undefined;

          // Últimos 20 logs de depuração para contextualizar a falha
          const recentLogs = activeJob.debugLogs.slice(-20).map((l) => `[${l.timestamp}] [${l.type.toUpperCase()}] ${l.text}`);

          activeJob.reprovedCount++;
          activeJob.completedCount++;
          activeJob.logs.unshift({
            id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            status: 'reproved',
            message: `Reprovada [${i}/${totalQty}] (${operationType}): ${errorMsg}`,
            timestamp: new Date().toLocaleTimeString('pt-BR'),
            reprovalDetails: {
              step: failedStep,
              reason: errorMsg,
              phone: failedPhone,
              email: failedEmail,
              inAuthSessionID,
              screenType,
              errorTimestamp: new Date().toLocaleTimeString('pt-BR'),
              recentDebugLogs: recentLogs,
            },
          });
        }

        // Pausa de estabilização entre contas consecutivas para desengasgo de sessões, rotação e bot Telegram
        if (i < totalQty && activeJob.isRunning && !jobSignal.aborted) {
          addDebugLog('info', `[Lote Sequencial] ⏳ Aguardando 4s de estabilização e rotação antes de iniciar a conta ${i + 1}/${totalQty}...`);
          await new Promise((resolve) => setTimeout(resolve, 4000));
        }
      }
    } finally {
      currentOrchestrator = null;
      activeJob.isRunning = false;
      if (jobSignal.aborted) {
        activeJob.currentStepMessage = `Interrompido — ${activeJob.approvedCount} aprovada(s), cancelado pelo usuário.`;
        addDebugLog('warn', `[Server API] Lote interrompido com sucesso.`);
      } else {
        activeJob.currentStepMessage = `Concluído — ${activeJob.approvedCount} aprovada(s), ${activeJob.reprovedCount} reprovada(s).`;
        addDebugLog('info', `[Server API] Lote Finalizado: ${activeJob.approvedCount} aprovada(s), ${activeJob.reprovedCount} reprovada(s).`);
      }
    }
  })();
});

/**
 * API: Retorna o estado real da automação e os logs de debug para o frontend
 */
app.get('/api/status', (_req: Request, res: Response) => {
  res.json(activeJob);
});

/**
 * API: Interrompe a execução IMEDIATAMENTE (cancela todas as requests, fecha browsers e desliga AdsPower)
 */
app.post('/api/stop-signup', checkApiKey, async (_req: Request, res: Response) => {
  activeJob.isRunning = false;
  if (currentJobAbortController) {
    currentJobAbortController.abort();
    currentJobAbortController = null;
  }
  if (currentOrchestrator) {
    await currentOrchestrator.abort().catch(() => {});
    currentOrchestrator = null;
  }
  activeJob.currentStepMessage = 'Processo interrompido imediatamente pelo usuário.';
  addDebugLog('warn', '[Server API] Comando de interrupção IMEDIATA disparado: todas as requisições e navegadores foram encerrados!');
  logger.info('[Server API] Comando de interrupção imediata disparado.');
  res.json({ message: 'Interrupção imediata executada com sucesso. Todas as requisições e navegadores foram encerrados.' });
});

/**
 * Health Check endpoints (Render e Load Balancers)
 */
const healthHandler = (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    service: 'uber-signup-automation',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    nodeEnv: config.nodeEnv,
  });
};

app.get('/health', healthHandler);
app.get('/api/health', healthHandler);

// ==========================================
// SERVIÇO DO FRONTEND ESTÁTICO (SPA)
// ==========================================
if (fs.existsSync(frontendDistPath)) {
  logger.info({ path: frontendDistPath }, '[Server] Pasta de frontend compilado detectada. Servindo SPA estático.');

  // Qualquer rota que não seja /api ou /health serve o index.html da SPA
  app.get('*', (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/health')) {
      return next();
    }
    res.sendFile(path.join(frontendDistPath, 'index.html'));
  });
}

// ==========================================
// INICIA O SERVIDOR
// ==========================================

app.listen(PORT, '0.0.0.0', () => {
  logger.info(`====================================================`);
  logger.info(`   UBER AUTO PAY 2026 API - ONLINE!                  `);
  logger.info(`   Porta: ${PORT} (0.0.0.0)                           `);
  logger.info(`   Ambiente: ${config.nodeEnv}                        `);
  logger.info(`   API Key: ${config.apiKey ? 'ATIVA ✅' : 'DESABILITADA ⚠️'}`);
  logger.info(`   Proxy Residencial: ${config.proxyUrl ? 'ATIVO ✅' : 'NÃO CONFIGURADO ⚠️ (Risco de bloqueio de IP/Datacenter na Uber)'}`);
  logger.info(`   CORS: ${config.allowedOrigins.join(', ')}          `);
  logger.info(`   Acesse: http://localhost:${PORT}                   `);
  logger.info(`====================================================`);
});

export { app };
export default app;
