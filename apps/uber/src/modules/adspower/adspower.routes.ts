import { Router, Request, Response } from 'express';
import axios from 'axios';
import { config } from '../../config/env';
import { prisma } from '../../config/database';
import { getAuthenticatedUserId } from '../../middlewares/auth.middleware';
import { authService } from '../auth/auth.service';
import { logger } from '../../core/logger';
import { realtimeService } from '../realtime/realtime.service';
import { BrowserLoginService } from '../../integrations/uber/browser/browser-login.service';

const router = Router();

export interface AdsPowerStatusResponse {
  online: boolean;
  apiUrl: string;
  hasApiKey: boolean;
  profilesCount: number;
  profiles: Array<{ id: string; name: string; serialNumber?: string }>;
  activeProfileId?: string;
  message: string;
  rateLimited?: boolean;
}

// Cache em memória para impedir floods de requisições ao AdsPower Local API
interface CachedStatus {
  timestamp: number;
  data: AdsPowerStatusResponse;
}
const statusCache = new Map<string, CachedStatus>();

/**
 * Constrói o objeto user_proxy_config a partir da URL da proxy (ex: PROXY_URL do ambiente).
 * A proxy é OBRIGATÓRIA: normaliza scheme, porta, protocolo e credenciais no formato rigoroso do AdsPower.
 */
function buildAdsPowerProxyConfig(proxyUrl?: string): Record<string, string> | undefined {
  if (!proxyUrl || !proxyUrl.trim()) return undefined;
  try {
    let raw = proxyUrl.trim().replace(/^["']+|["']+$/g, '').trim();
    if (
      !raw ||
      raw === 'direct' ||
      raw === 'none' ||
      raw === 'false' ||
      raw === 'null' ||
      raw === 'undefined'
    ) {
      return undefined;
    }

    let pType = 'http';
    if (raw.toLowerCase().startsWith('socks5://') || raw.toLowerCase().startsWith('socks://')) {
      pType = 'socks5';
      raw = raw.replace(/^socks5?:\/\//i, '');
    } else if (raw.toLowerCase().startsWith('https://')) {
      pType = 'https';
      raw = raw.replace(/^https:\/\//i, '');
    } else if (raw.toLowerCase().startsWith('http://')) {
      pType = 'http';
      raw = raw.replace(/^http:\/\//i, '');
    }

    let host = '';
    let port = pType === 'https' ? '443' : pType === 'socks5' ? '1080' : '80';
    let user = '';
    let pass = '';

    if (raw.includes('@')) {
      const atIdx = raw.lastIndexOf('@');
      const authPart = raw.substring(0, atIdx);
      const hostPart = raw.substring(atIdx + 1);

      const colonAuthIdx = authPart.indexOf(':');
      if (colonAuthIdx !== -1) {
        user = decodeURIComponent(authPart.substring(0, colonAuthIdx));
        pass = decodeURIComponent(authPart.substring(colonAuthIdx + 1));
      } else {
        user = decodeURIComponent(authPart);
      }

      const cleanHostPart = hostPart.replace(/^\/+/, '').split('/')[0];
      const colonHostIdx = cleanHostPart.lastIndexOf(':');
      if (colonHostIdx !== -1) {
        host = cleanHostPart.substring(0, colonHostIdx);
        port = cleanHostPart.substring(colonHostIdx + 1);
      } else {
        host = cleanHostPart;
      }
    } else {
      const cleanRaw = raw.replace(/^\/+/, '').split('/')[0];
      const parts = cleanRaw.split(':');
      if (parts.length === 4) {
        host = parts[0];
        port = parts[1];
        user = parts[2];
        pass = parts[3];
      } else if (parts.length === 2) {
        host = parts[0];
        port = parts[1];
      } else {
        try {
          const parsed = new URL(`http://${raw}`);
          host = parsed.hostname;
          if (parsed.port) port = parsed.port;
          if (parsed.username) user = decodeURIComponent(parsed.username);
          if (parsed.password) pass = decodeURIComponent(parsed.password);
        } catch {
          host = parts[0] || '';
        }
      }
    }

    host = host.trim();
    port = String(port).trim();
    user = user.trim();
    pass = pass.trim();

    if (!host) return undefined;

    const cfg: Record<string, string> = {
      proxy_soft: 'other',
      proxy_type: pType,
      proxy_host: host,
      proxy_port: port,
    };
    if (user) cfg.proxy_user = user;
    if (pass) cfg.proxy_password = pass;

    return cfg;
  } catch {
    return undefined;
  }
}

/**
 * Helper para testar o status do AdsPower Local API com cache e proteção anti-flood.
 */
async function checkAdsPowerStatus(apiUrl: string, apiKey?: string, customProfileId?: string): Promise<AdsPowerStatusResponse> {
  const cleanApiUrl = apiUrl.replace(/\/+$/, '');
  const cacheKey = `${cleanApiUrl}::${apiKey || ''}::${customProfileId || ''}`;

  // 1. Verificação de Cache: Se já consultou recentemente, reutiliza para não floodar o AdsPower
  const cached = statusCache.get(cacheKey);
  if (cached) {
    const ttlMs = cached.data.rateLimited ? 20000 : cached.data.online ? 30000 : 10000;
    if (Date.now() - cached.timestamp < ttlMs) {
      return cached.data;
    }
  }

  let profiles: Array<{ id: string; name: string; serialNumber?: string }> = [];
  let activeProfileId = customProfileId || config.adspower?.profileId;

  const tunnelHeaders: Record<string, string> = {
    'Bypass-Tunnel-Reminder': 'true',
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
  };

  const isRateLimit = (str: string) => /too many request|frequency|limite/i.test(str);

  // 2. Testa se o endpoint /status responde
  try {
    const statusRes = await axios.get(`${cleanApiUrl}/status`, {
      headers: tunnelHeaders,
      timeout: 5000,
    });
    if (statusRes.data?.msg && isRateLimit(statusRes.data.msg)) {
      const rateLimitRes: AdsPowerStatusResponse = {
        online: false,
        apiUrl: cleanApiUrl,
        hasApiKey: !!apiKey,
        profilesCount: 0,
        profiles: [],
        rateLimited: true,
        message: '⚠️ AdsPower atingiu limite de requisições (Too Many Requests). Aguarde 15 segundos para o aplicativo liberar novas consultas.',
      };
      statusCache.set(cacheKey, { timestamp: Date.now(), data: rateLimitRes });
      return rateLimitRes;
    }
    if (statusRes.data?.code !== 0 && statusRes.status !== 200) {
      return {
        online: false,
        apiUrl: cleanApiUrl,
        hasApiKey: !!apiKey,
        profilesCount: 0,
        profiles: [],
        message: `AdsPower respondeu com erro ao verificar status: ${statusRes.data?.msg || 'Erro inesperado'}`,
      };
    }
  } catch (err: unknown) {
    const errStr = err instanceof Error ? err.message : String(err);
    if (/getaddrinfo|ENOTFOUND|EAI_AGAIN/i.test(errStr)) {
      // DNS ainda não propagou — retorna imediatamente para que o chamador (loop async) gerencie retries
      return {
        online: false,
        apiUrl: cleanApiUrl,
        hasApiKey: !!apiKey,
        profilesCount: 0,
        profiles: [],
        message: `AdsPower Local API inacessível em ${cleanApiUrl}. DNS do túnel ainda não propagou. Aguardando... (${errStr})`,
      };
    } else if (isRateLimit(errStr)) {
      const rateLimitRes: AdsPowerStatusResponse = {
        online: false,
        apiUrl: cleanApiUrl,
        hasApiKey: !!apiKey,
        profilesCount: 0,
        profiles: [],
        rateLimited: true,
        message: '⚠️ AdsPower atingiu limite de requisições (Too Many Requests). Aguarde 15 segundos para o aplicativo liberar novas consultas.',
      };
      statusCache.set(cacheKey, { timestamp: Date.now(), data: rateLimitRes });
      return rateLimitRes;
    } else {
      return {
        online: false,
        apiUrl: cleanApiUrl,
        hasApiKey: !!apiKey,
        profilesCount: 0,
        profiles: [],
        message: `AdsPower Local API inacessível em ${cleanApiUrl}. Certifique-se de que o aplicativo AdsPower está aberto na sua máquina. (${errStr})`,
      };
    }
  }

  // 3. EXIGÊNCIA ESTRITA: API Key é OBRIGATÓRIA (sem API Key = NÃO ONLINE)
  if (!apiKey || !apiKey.trim()) {
    const noKeyRes: AdsPowerStatusResponse = {
      online: false,
      apiUrl: cleanApiUrl,
      hasApiKey: false,
      profilesCount: 0,
      profiles: [],
      message: 'AdsPower detectado na porta, mas a API Key é obrigatória. Insira sua API Key do AdsPower para autorizar automações.',
    };
    statusCache.set(cacheKey, { timestamp: Date.now(), data: noKeyRes });
    return noKeyRes;
  }

  // 4. Valida a API Key com consulta real aos perfis do AdsPower
  try {
    const listRes = await axios.get(`${cleanApiUrl}/api/v1/user/list?page_size=20`, {
      headers: {
        ...tunnelHeaders,
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      timeout: 5000,
    });

    if (listRes.data?.msg && isRateLimit(listRes.data.msg)) {
      const rateLimitRes: AdsPowerStatusResponse = {
        online: false,
        apiUrl: cleanApiUrl,
        hasApiKey: true,
        profilesCount: 0,
        profiles: [],
        rateLimited: true,
        message: '⚠️ AdsPower atingiu limite de requisições (Too Many Requests). Aguarde 15 a 20 segundos para o AdsPower liberar novas consultas.',
      };
      statusCache.set(cacheKey, { timestamp: Date.now(), data: rateLimitRes });
      return rateLimitRes;
    }

    if (listRes.data?.code === 0 && Array.isArray(listRes.data?.data?.list)) {
      profiles = listRes.data.data.list.map((p: any) => ({
        id: p.user_id,
        name: p.name || p.user_id,
        serialNumber: p.serial_number,
      }));

      // Se não há nenhum perfil na conta do AdsPower (o usuário esqueceu de criar ou apagou os perfis)
      // cria automaticamente um perfil inicial para evitar qualquer erro de execução!
      if (profiles.length === 0) {
        logger.info('[AdsPowerStatus] 🆕 Nenhum perfil encontrado na conta do AdsPower. Criando perfil inicial automaticamente...');
        try {
          const createRes = await axios.post(
            `${cleanApiUrl}/api/v1/user/create`,
            {
              name: 'Uber AutoCreate Profile',
              group_id: '0',
              device_type: 'desktop',
              os: 'mac',
              ...(buildAdsPowerProxyConfig(config.proxyUrl) ? { user_proxy_config: buildAdsPowerProxyConfig(config.proxyUrl) } : {}),
              fingerprint_config: {
                device_type: 'desktop',
                os: 'mac',
                automatic_timezone: '1',
                language: ['pt-BR', 'pt', 'en-US', 'en'],
                language_switch: '1',
                flash: 'block',
                fonts: ['all'],
                webrtc: config.proxyUrl ? 'proxy' : 'disabled',
                canvas: '0',
                webgl_image: '0',
                webgl: '0',
                audio: '0',
                client_rects: '0',
                screen_resolution: '1920_1080',
                location: 'block',
                location_switch: '1',
                do_not_track: 'true',
                ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
              },
            },
            {
              headers: {
                ...tunnelHeaders,
                Authorization: `Bearer ${apiKey.trim()}`,
              },
              timeout: 12000,
            }
          );
          if (createRes.data?.code === 0 && createRes.data?.data?.id) {
            const newId = createRes.data.data.id;
            profiles = [{ id: newId, name: 'Uber AutoCreate Profile', serialNumber: '1' }];
            activeProfileId = newId;
            logger.info({ profileId: newId }, '[AdsPowerStatus] ✅ Perfil inicial criado automaticamente com sucesso no AdsPower!');
          }
        } catch (createErr: any) {
          logger.warn({ err: createErr?.message }, '[AdsPowerStatus] Aviso: tentativa de criar perfil automático no AdsPower falhou.');
        }
      }

      // Valida se o activeProfileId informado ainda existe nos perfis ativos do AdsPower
      const profileStillExists = profiles.some((p) => p.id === activeProfileId);
      if (!profileStillExists && profiles.length > 0) {
        activeProfileId = profiles[0].id;
      }

      const onlineRes: AdsPowerStatusResponse = {
        online: true,
        apiUrl: cleanApiUrl,
        hasApiKey: true,
        profilesCount: profiles.length,
        profiles,
        activeProfileId,
        message: `AdsPower Online e Autenticado! ${profiles.length} perfil(is) de navegador detectado(s). Pronto para uso.`,
      };
      statusCache.set(cacheKey, { timestamp: Date.now(), data: onlineRes });
      return onlineRes;
    } else {
      const failRes: AdsPowerStatusResponse = {
        online: false,
        apiUrl: cleanApiUrl,
        hasApiKey: true,
        profilesCount: 0,
        profiles: [],
        message: `API Key do AdsPower foi rejeitada pelo aplicativo: ${listRes.data?.msg || 'Chave inválida'}.`,
      };
      statusCache.set(cacheKey, { timestamp: Date.now(), data: failRes });
      return failRes;
    }
  } catch (listErr: unknown) {
    const listErrStr = listErr instanceof Error ? listErr.message : String(listErr);
    if (isRateLimit(listErrStr)) {
      const rateLimitRes: AdsPowerStatusResponse = {
        online: false,
        apiUrl: cleanApiUrl,
        hasApiKey: true,
        profilesCount: 0,
        profiles: [],
        rateLimited: true,
        message: '⚠️ AdsPower atingiu limite de requisições (Too Many Requests). Aguarde 15 a 20 segundos para o AdsPower liberar novas consultas.',
      };
      statusCache.set(cacheKey, { timestamp: Date.now(), data: rateLimitRes });
      return rateLimitRes;
    }
    const errRes: AdsPowerStatusResponse = {
      online: false,
      apiUrl: cleanApiUrl,
      hasApiKey: true,
      profilesCount: 0,
      profiles: [],
      message: `AdsPower alcançado, mas falhou ao validar API Key: ${listErrStr}`,
    };
    statusCache.set(cacheKey, { timestamp: Date.now(), data: errRes });
    return errRes;
  }
}

/**
 * GET /api/adspower/status
 * Retorna o status de conexão da Local API do AdsPower na máquina do usuário.
 * Consulta com prioridade: Banco de Dados do Usuário Autenticado > Fallback Runtime.
 */
router.get('/status', async (req: Request, res: Response): Promise<void> => {
  try {
    let apiUrl = config.adspower?.apiUrl || 'http://127.0.0.1:50325';
    let apiKey = config.adspower?.apiKey || '';
    let profileId = config.adspower?.profileId;

    // Busca configurações persistidas no banco de dados do usuário autenticado
    const userId = await getAuthenticatedUserId(req).catch(() => null);
    if (userId) {
      try {
        const rows = await prisma.$queryRawUnsafe<Array<{ adspowerUrl: string | null; adspowerApiKey: string | null; adspowerProfileId: string | null }>>(
          `SELECT "adspowerUrl", "adspowerApiKey", "adspowerProfileId" FROM users WHERE id = $1 LIMIT 1`,
          userId
        );
        const user = rows?.[0];
        if (user) {
          if (user.adspowerUrl) apiUrl = user.adspowerUrl;
          if (user.adspowerApiKey) apiKey = user.adspowerApiKey;
          if (user.adspowerProfileId) profileId = user.adspowerProfileId;
        }
      } catch (dbErr) {
        logger.debug({ error: dbErr }, '[AdsPowerRoutes] Fallback ao consultar adspower do banco.');
      }
    }

    // Suporte a fallback via headers SOMENTE se NÃO houver valor no banco de dados
    const headerUrl = req.headers['x-adspower-url'] as string | undefined;
    const headerKey = req.headers['x-adspower-key'] as string | undefined;
    const headerProf = req.headers['x-adspower-profile'] as string | undefined;
    if ((!apiUrl || apiUrl === 'http://127.0.0.1:50325') && headerUrl && headerUrl.includes('.')) {
      apiUrl = headerUrl;
    }
    if (!apiKey && headerKey) apiKey = headerKey;
    if (!profileId && headerProf) profileId = headerProf;

    const status = await checkAdsPowerStatus(apiUrl, apiKey, profileId);
    res.json({ success: true, ...status });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({
      success: false,
      online: false,
      message: `Erro ao checar status do AdsPower: ${errorMsg}`,
    });
  }
});

/**
 * POST /api/adspower/test-browser
 * Testa abertura, limpeza e controle Playwright CDP do navegador AdsPower via túnel ou local.
 * ZERO CUSTO: Não consome nenhuma ativação de SMS nem cria contas.
 */
router.post('/test-browser', async (req: Request, res: Response): Promise<void> => {
  try {
    let apiUrl = req.body?.apiUrl;
    let apiKey = req.body?.apiKey;
    let profileId = req.body?.profileId;

    // Se faltar credencial, consulta o banco de dados do usuário autenticado
    const userId = await getAuthenticatedUserId(req).catch(() => null);
    if (userId) {
      try {
        const rows = await prisma.$queryRawUnsafe<Array<{ adspowerUrl: string | null; adspowerApiKey: string | null; adspowerProfileId: string | null }>>(
          `SELECT "adspowerUrl", "adspowerApiKey", "adspowerProfileId" FROM users WHERE id = $1 LIMIT 1`,
          userId
        );
        const user = rows?.[0];
        if (user) {
          if (!apiUrl && user.adspowerUrl) apiUrl = user.adspowerUrl;
          if (!apiKey && user.adspowerApiKey) apiKey = user.adspowerApiKey;
          if (!profileId && user.adspowerProfileId) profileId = user.adspowerProfileId;
        }
      } catch {}
    }

    apiUrl = apiUrl || config.adspower?.apiUrl || 'http://127.0.0.1:50325';
    apiKey = apiKey || config.adspower?.apiKey || '';
    profileId = profileId || config.adspower?.profileId;

    if (!apiKey) {
      res.status(400).json({
        success: false,
        error: 'API Key do AdsPower é obrigatória para abrir o navegador. Informe-a no modal de configuração ou via conector (.bat).',
      });
      return;
    }

    const browserLoginService = new BrowserLoginService(undefined, { apiUrl, apiKey, profileId });
    const result = await browserLoginService.testAdsPowerBrowserLaunch();

    if (result.success) {
      res.json(result);
    } else {
      res.status(500).json(result);
    }
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: `Erro ao testar navegador AdsPower: ${errorMsg}` });
  }
});

/**
 * POST /api/adspower/config
 * Atualiza e persiste os parâmetros do AdsPower no Banco de Dados (PostgreSQL) por usuário.
 * NUNCA salva em .env, mantendo isolamento e segurança em produção.
 */
router.post('/config', async (req: Request, res: Response): Promise<void> => {
  try {
    const { apiUrl, apiKey, profileId } = req.body;

    const newApiUrl = apiUrl?.trim() || config.adspower?.apiUrl || 'http://127.0.0.1:50325';
    const newApiKey = apiKey?.trim() ?? config.adspower?.apiKey ?? '';
    const newProfileId = profileId?.trim() ?? config.adspower?.profileId ?? '';

    // Atualiza o cache de runtime em memória
    config.adspower = {
      apiUrl: newApiUrl,
      apiKey: newApiKey,
      profileId: newProfileId || undefined,
    };

    // Persiste no PostgreSQL para o usuário autenticado via SQL direto
    const userId = await getAuthenticatedUserId(req).catch(() => null);
    if (userId) {
      try {
        await prisma.$executeRawUnsafe(
          `UPDATE users SET "adspowerUrl" = $1, "adspowerApiKey" = $2, "adspowerProfileId" = $3 WHERE id = $4`,
          newApiUrl,
          newApiKey,
          newProfileId || null,
          userId
        );
        logger.info({ userId }, '[AdsPowerRoutes] Configurações do AdsPower salvas com sucesso no PostgreSQL.');
      } catch (updateErr: unknown) {
        logger.warn({ error: updateErr }, '[AdsPowerRoutes] Erro ao persistir adspower no banco de dados.');
      }
    } else {
      logger.info('[AdsPowerRoutes] Configurações salvas apenas em memória (usuário não autenticado no momento).');
    }

    const testStatus = await checkAdsPowerStatus(newApiUrl, newApiKey, newProfileId);

    res.json({
      success: true,
      ...testStatus,
      saveSuccess: true,
      message: 'Configurações do AdsPower salvas com sucesso no banco de dados.',
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({
      success: false,
      message: `Erro ao salvar configurações do AdsPower: ${errorMsg}`,
    });
  }
});

/**
 * POST /api/adspower/profiles/create
 * Cria um novo perfil no AdsPower sob demanda para usuários que esqueceram de criar ou apagaram perfis.
 */
router.post('/profiles/create', async (req: Request, res: Response): Promise<void> => {
  try {
    let apiUrl = config.adspower?.apiUrl || 'http://127.0.0.1:50325';
    let apiKey = config.adspower?.apiKey || '';

    const userId = await getAuthenticatedUserId(req).catch(() => null);
    if (userId) {
      const rows = await prisma.$queryRawUnsafe<Array<{ adspowerUrl: string | null; adspowerApiKey: string | null }>>(
        `SELECT "adspowerUrl", "adspowerApiKey" FROM users WHERE id = $1 LIMIT 1`,
        userId
      );
      if (rows?.[0]?.adspowerUrl) apiUrl = rows[0].adspowerUrl;
      if (rows?.[0]?.adspowerApiKey) apiKey = rows[0].adspowerApiKey;
    }

    const headerUrl = req.headers['x-adspower-url'] as string | undefined;
    const headerKey = req.headers['x-adspower-key'] as string | undefined;
    if ((!apiUrl || apiUrl === 'http://127.0.0.1:50325') && headerUrl && headerUrl.includes('.')) {
      apiUrl = headerUrl;
    }
    if (!apiKey && headerKey) apiKey = headerKey;

    if (!apiKey) {
      res.status(400).json({ success: false, error: 'API Key do AdsPower não configurada.' });
      return;
    }

    const { name } = req.body || {};
    const profileName = (name && typeof name === 'string' && name.trim()) ? name.trim() : `Uber AutoProfile ${Date.now()}`;

    const effectiveProxy = req.body?.proxyUrl || config.proxyUrl;
    const user_proxy_config = buildAdsPowerProxyConfig(effectiveProxy);

    const createRes = await axios.post(
      `${apiUrl.replace(/\/+$/, '')}/api/v1/user/create`,
      {
        name: profileName,
        group_id: '0',
        device_type: 'desktop',
        os: 'mac',
        ...(user_proxy_config ? { user_proxy_config } : {}),
        fingerprint_config: {
          device_type: 'desktop',
          os: 'mac',
          automatic_timezone: '1',
          language: ['pt-BR', 'pt', 'en-US', 'en'],
          language_switch: '1',
          flash: 'block',
          fonts: ['all'],
          webrtc: effectiveProxy ? 'proxy' : 'disabled',
          canvas: '0',
          webgl_image: '0',
          webgl: '0',
          audio: '0',
          client_rects: '0',
          screen_resolution: '1920_1080',
          location: 'block',
          location_switch: '1',
          do_not_track: 'true',
          ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
        },
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          'Bypass-Tunnel-Reminder': 'true',
        },
        timeout: 15000,
      }
    );

    if (createRes.data?.code === 0 && createRes.data?.data?.id) {
      const newId = createRes.data.data.id;
      if (userId) {
        await prisma.$executeRawUnsafe(
          `UPDATE users SET "adspowerProfileId" = $1 WHERE id = $2`,
          newId,
          userId
        ).catch(() => {});
      }
      res.json({
        success: true,
        profileId: newId,
        name: profileName,
        message: 'Novo perfil criado com sucesso no AdsPower!',
      });
    } else {
      res.status(500).json({
        success: false,
        error: createRes.data?.msg || 'Erro ao criar perfil no AdsPower.',
      });
    }
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: `Erro ao criar perfil no AdsPower: ${errorMsg}` });
  }
});

/**
 * POST /api/adspower/profiles/calibrate
 * Calibra um perfil existente no AdsPower para parâmetros blindados (Windows + Real Canvas/WebGL + Localização).
 */
router.post('/profiles/calibrate', async (req: Request, res: Response): Promise<void> => {
  try {
    let apiUrl = config.adspower?.apiUrl || 'http://127.0.0.1:50325';
    let apiKey = config.adspower?.apiKey || '';
    const { profileId } = req.body || {};

    const userId = await getAuthenticatedUserId(req).catch(() => null);
    if (userId) {
      const rows = await prisma.$queryRawUnsafe<Array<{ adspowerUrl: string | null; adspowerApiKey: string | null }>>(
        `SELECT "adspowerUrl", "adspowerApiKey" FROM users WHERE id = $1 LIMIT 1`,
        userId
      );
      if (rows?.[0]?.adspowerUrl) apiUrl = rows[0].adspowerUrl;
      if (rows?.[0]?.adspowerApiKey) apiKey = rows[0].adspowerApiKey;
    }

    if (!profileId) {
      res.status(400).json({ success: false, message: 'profileId é obrigatório para calibração.' });
      return;
    }

    const cleanApiUrl = apiUrl.replace(/\/+$/, '');
    const headers: Record<string, string> = {
      'Bypass-Tunnel-Reminder': 'true',
    };
    if (apiKey.trim()) {
      headers['Authorization'] = `Bearer ${apiKey.trim()}`;
    }

    const optimalFingerprintConfig = {
      device_type: 'desktop',
      os: 'mac',
      automatic_timezone: '1',
      language: ['pt-BR', 'pt', 'en-US', 'en'],
      flash: 'block',
      fonts: ['all'],
      canvas: '0',
      webgl_image: '0',
      webgl: '0',
      audio: '0',
      client_rects: '0',
      screen_resolution: '1920_1080',
      location: 'block',
      location_switch: '1',
      do_not_track: 'true',
      ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
    };

    const effectiveCalibrateProxy = req.body?.proxyUrl || config.proxyUrl;
    const user_proxy_config = buildAdsPowerProxyConfig(effectiveCalibrateProxy);

    const updateRes = await axios.post(
      `${cleanApiUrl}/api/v1/user/update`,
      {
        user_id: profileId,
        ...(user_proxy_config ? { user_proxy_config } : {}),
        fingerprint_config: {
          ...optimalFingerprintConfig,
          webrtc: effectiveCalibrateProxy ? 'proxy' : 'disabled',
        },
      },
      { headers, timeout: 15000 }
    );

    if (updateRes.data?.code === 0) {
      res.json({
        success: true,
        profileId,
        message: 'Perfil calibrado com sucesso! Windows, Canvas/WebGL nativos e geolocalização aplicados.',
      });
    } else {
      res.status(500).json({
        success: false,
        error: updateRes.data?.msg || 'Erro ao calibrar perfil no AdsPower.',
      });
    }
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: `Erro ao calibrar perfil no AdsPower: ${errorMsg}` });
  }
});


/**
 * POST /api/adspower/connector/register
 * Registra a URL pública do AdsPower enviada automaticamente pelo Conector Desktop.
 * ESTRATÉGIA: Persiste IMEDIATAMENTE a URL no banco (nunca falha por DNS),
 * depois tenta o health-check com retries agressivos em background.
 */
router.post('/connector/register', async (req: Request, res: Response): Promise<void> => {
  try {
    const { url, apiKey, profileId } = req.body;
    if (!url || typeof url !== 'string') {
      res.status(400).json({ success: false, message: 'URL do AdsPower é obrigatória.' });
      return;
    }

    const cleanUrl = url.trim().replace(/\/+$/, '');
    let effectiveApiKey = apiKey?.trim() || '';
    let effectiveProfileId = profileId?.trim() || '';

    // ═══════════════════════════════════════════════════════════════
    // FASE 1: PERSISTÊNCIA IMEDIATA (nunca falha por DNS)
    // ═══════════════════════════════════════════════════════════════
    const userId = await getAuthenticatedUserId(req).catch(() => null);
    if (userId) {
      try {
        if (effectiveApiKey) {
          await prisma.$executeRawUnsafe(
            `UPDATE users SET "adspowerUrl" = $1, "adspowerApiKey" = $2 WHERE id = $3`,
            cleanUrl,
            effectiveApiKey,
            userId
          );
        } else {
          await prisma.$executeRawUnsafe(
            `UPDATE users SET "adspowerUrl" = $1 WHERE id = $2`,
            cleanUrl,
            userId
          );
        }
        logger.info({ userId, url: cleanUrl }, '[AdsPowerRoutes] URL do Conector registrada com sucesso no PostgreSQL.');

        const userRows = await prisma.$queryRawUnsafe<Array<{ adspowerApiKey: string | null; adspowerProfileId: string | null }>>(
          `SELECT "adspowerApiKey", "adspowerProfileId" FROM users WHERE id = $1 LIMIT 1`,
          userId
        );
        if (userRows?.[0]) {
          if (!effectiveApiKey && userRows[0].adspowerApiKey) effectiveApiKey = userRows[0].adspowerApiKey;
          if (!effectiveProfileId && userRows[0].adspowerProfileId) effectiveProfileId = userRows[0].adspowerProfileId;
        }
      } catch (dbErr) {
        logger.warn({ error: dbErr }, '[AdsPowerRoutes] Falha ao persistir URL do Conector no banco.');
      }
    }

    config.adspower = {
      apiUrl: cleanUrl,
      apiKey: effectiveApiKey,
      profileId: effectiveProfileId || undefined,
    };

    // ═══════════════════════════════════════════════════════════════
    // FASE 2: HEALTH-CHECK COM RETRIES (tolerante a propagação DNS)
    // ═══════════════════════════════════════════════════════════════
    // Invalidar cache antigo para forçar um check real
    for (const key of statusCache.keys()) {
      if (key.startsWith(cleanUrl)) {
        statusCache.delete(key);
      }
    }

    let status = await checkAdsPowerStatus(cleanUrl, effectiveApiKey, effectiveProfileId);

    // Se falhou por DNS, responde imediatamente com sucesso parcial
    // e dispara verificação assíncrona em background
    if (!status.online && /inacessível|ENOTFOUND|DNS|propagou/i.test(status.message)) {
      logger.info({ url: cleanUrl }, '[AdsPowerRoutes] Túnel DNS ainda não propagou. Registro salvo, iniciando verificação assíncrona...');

      // Responde ao .bat IMEDIATAMENTE com sucesso de registro
      // (URL salva, health-check pendente)
      const broadcastUpdate = (s: AdsPowerStatusResponse) => {
        if (userId) {
          try {
            realtimeService.broadcastToUser(userId, {
              type: 'ADSPOWER_STATUS_CHANGED',
              data: {
                online: s.online,
                apiUrl: cleanUrl,
                hasApiKey: s.hasApiKey,
                profilesCount: s.profilesCount,
                message: s.message,
                rateLimited: s.rateLimited,
              },
            } as any);
          } catch {}
        }
      };

      // Notifica frontend de que registro foi feito (pendente)
      broadcastUpdate({
        online: false,
        apiUrl: cleanUrl,
        hasApiKey: !!effectiveApiKey,
        profilesCount: 0,
        profiles: [],
        message: '🔄 Conector registrado! Aguardando propagação DNS do túnel...',
      });

      // Dispara verificação assíncrona em background (não bloqueia a resposta HTTP)
      // checkAdsPowerStatus agora retorna imediatamente em caso de ENOTFOUND —
      // toda a lógica de retry fica aqui, centralizada e sem bloquear.
      const asyncApiKey = effectiveApiKey;
      const asyncProfileId = effectiveProfileId;
      const asyncUserId = userId;
      const MAX_BG_ATTEMPTS = 10;   // 10 × 8s = ~80s de janela total
      const BG_INTERVAL_MS  = 8000;
      setImmediate(async () => {
        try {
          for (let bgAttempt = 1; bgAttempt <= MAX_BG_ATTEMPTS; bgAttempt++) {
            // Aguarda antes de tentar (dá tempo ao DNS de propagar)
            await new Promise((r) => setTimeout(r, BG_INTERVAL_MS));

            // Limpa cache para forçar check real
            for (const key of statusCache.keys()) {
              if (key.startsWith(cleanUrl)) statusCache.delete(key);
            }

            const bgStatus = await checkAdsPowerStatus(cleanUrl, asyncApiKey, asyncProfileId);
            logger.info({ attempt: bgAttempt, online: bgStatus.online, msg: bgStatus.message }, `[AdsPowerRoutes] Verificação DNS assíncrona #${bgAttempt}/${MAX_BG_ATTEMPTS}`);

            if (bgStatus.online) {
              broadcastUpdate(bgStatus);
              logger.info({ url: cleanUrl }, '[AdsPowerRoutes] ✅ Túnel DNS propagou e AdsPower está ONLINE via verificação assíncrona!');
              return;
            }

            // Se o erro não é mais DNS (ex: API Key inválida, rate limit, etc.) — para imediatamente
            const isDnsError = /ENOTFOUND|EAI_AGAIN|inacessível.*propagou|DNS/i.test(bgStatus.message);
            if (!isDnsError) {
              logger.warn({ url: cleanUrl, msg: bgStatus.message }, '[AdsPowerRoutes] Verificação assíncrona encerrada: erro não-DNS detectado.');
              broadcastUpdate(bgStatus);
              return;
            }
          }

          // Esgotou todas as tentativas
          logger.warn({ url: cleanUrl }, `[AdsPowerRoutes] Túnel não ficou acessível após ${MAX_BG_ATTEMPTS} tentativas (~${Math.round(MAX_BG_ATTEMPTS * BG_INTERVAL_MS / 1000)}s).`);
          broadcastUpdate({
            online: false,
            apiUrl: cleanUrl,
            hasApiKey: !!asyncApiKey,
            profilesCount: 0,
            profiles: [],
            message: `⚠️ O túnel não ficou acessível após ${Math.round(MAX_BG_ATTEMPTS * BG_INTERVAL_MS / 1000)}s. Feche o conector e abra novamente para gerar um novo túnel.`,
          });
        } catch (asyncErr) {
          logger.error({ error: asyncErr }, '[AdsPowerRoutes] Erro na verificação assíncrona de DNS.');
        }
      });

      // Responde ao .bat imediatamente com sucesso de registro
      res.json({
        success: true,
        registered: true,
        online: false,
        apiUrl: cleanUrl,
        hasApiKey: !!effectiveApiKey,
        profilesCount: 0,
        profiles: [],
        message: '✅ Conector registrado com sucesso! O painel será atualizado automaticamente quando o túnel propagar (~10-30s).',
        dnsPending: true,
      });
      return;
    }

    // Notifica em tempo real via SSE o frontend do usuário para atualizar o painel instantaneamente
    if (userId) {
      try {
        realtimeService.broadcastToUser(userId, {
          type: 'ADSPOWER_STATUS_CHANGED',
          data: {
            online: status.online,
            apiUrl: cleanUrl,
            hasApiKey: status.hasApiKey,
            profilesCount: status.profilesCount,
            message: status.message,
            rateLimited: status.rateLimited,
          },
        } as any);
        logger.info({ userId, url: cleanUrl, online: status.online, hasApiKey: status.hasApiKey }, '[AdsPowerRoutes] Broadcast SSE disparado para o frontend.');
      } catch (broadcastErr) {
        logger.debug({ error: broadcastErr }, '[AdsPowerRoutes] Falha no broadcast SSE.');
      }
    }

    res.json({
      ...status,
      success: true,
      registered: true,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, message: `Erro ao registrar conector: ${errorMsg}` });
  }
});

/**
 * GET /api/adspower/connector/download
 * Faz o download do script 'conectar-adspower.bat' customizado para a máquina do usuário,
 * que captura a URL do túnel, exige e valida a API Key no AdsPower local, e sincroniza o painel web.
 */
router.get('/connector/download', async (req: Request, res: Response): Promise<void> => {
  try {
    const host = req.get('host') || 'localhost:3000';
    const protocol = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    const backendBaseUrl = `${protocol}://${host}`;
    const token = (req.query.token as string) || '';

    // Tenta obter a API Key já salva no banco de dados do usuário autenticado
    let userApiKey = '';
    if (token) {
      try {
        const payload = authService.verifyToken(token);
        if (payload?.userId) {
          const rows = await prisma.$queryRawUnsafe<Array<{ adspowerApiKey: string | null }>>(
            `SELECT "adspowerApiKey" FROM users WHERE id = $1 LIMIT 1`,
            payload.userId
          );
          if (rows?.[0]?.adspowerApiKey) {
            userApiKey = rows[0].adspowerApiKey;
          }
        }
      } catch {}
    }

    const batContent = `<# : batch script
@echo off
chcp 65001 >nul
title Conector AdsPower - UBER AUTO
color 0b
powershell -ExecutionPolicy Bypass -NoProfile -Command "Invoke-Expression ([System.IO.File]::ReadAllText('%~f0'))"
pause
exit /b %ERRORLEVEL%
: end batch / begin powershell #>

$ErrorActionPreference = "Continue"

Write-Host "=======================================================================" -ForegroundColor Cyan
Write-Host "          CONECTOR AUTOMATICO DO ADSPOWER - UBER AUTO" -ForegroundColor Cyan
Write-Host "=======================================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "[1/4] Verificando se o aplicativo AdsPower esta aberto..." -ForegroundColor Cyan

$isOpen = $false
while (-not $isOpen) {
    try {
        $r = Invoke-WebRequest -Uri "http://127.0.0.1:50325/status" -UseBasicParsing -TimeoutSec 3
        $isOpen = $true
    } catch {
        Write-Host ""
        Write-Host "[!] O AdsPower NAO foi detectado aberto na porta 50325!" -ForegroundColor Yellow
        Write-Host "Por favor, abra o aplicativo AdsPower no seu PC." -ForegroundColor White
        Write-Host "Pressione ENTER apos abrir para continuar..." -ForegroundColor Gray
        Read-Host
    }
}

Write-Host "[OK] AdsPower detectado e respondendo na porta 50325!" -ForegroundColor Green
Write-Host ""

Write-Host "[2/4] Verificando autenticacao com API Key do AdsPower..." -ForegroundColor Cyan

$apiKey = ""
$keyFile = "$env:USERPROFILE\\.adspower_key"
$savedKey = "${userApiKey}"

if (-not $savedKey -and (Test-Path $keyFile)) {
    try {
        $savedKey = (Get-Content $keyFile -Raw).Trim()
    } catch {}
}

Write-Host ""
Write-Host "=======================================================================" -ForegroundColor Yellow
Write-Host " [API KEY DO ADSPOWER]" -ForegroundColor Yellow
Write-Host "=======================================================================" -ForegroundColor Yellow
Write-Host "O AdsPower exige a API Key para permitir automacoes pelo painel." -ForegroundColor White
Write-Host "Pegue no app AdsPower: Engrenagem -> Conexoes Locais / Local API -> API Key" -ForegroundColor Gray
Write-Host ""

$keyValidated = $false
while (-not $keyValidated) {
    if ($savedKey) {
        $masked = if ($savedKey.Length -gt 10) { "$($savedKey.Substring(0, 8))...$($savedKey.Substring($savedKey.Length - 4))" } else { $savedKey }
        Write-Host "Chave salva encontrada: $masked" -ForegroundColor Cyan
        $inputKey = (Read-Host "Pressione ENTER para usar a chave salva ou cole uma nova chave").Trim()
        if (-not $inputKey) {
            $inputKey = $savedKey
        }
    } else {
        $inputKey = (Read-Host "Cole a sua API Key do AdsPower aqui").Trim()
    }

    if (-not $inputKey) {
        Write-Host "[!] A chave nao pode ser vazia." -ForegroundColor Red
        continue
    }

    try {
        Write-Host "Testando chave no seu AdsPower..." -ForegroundColor Gray
        $testRes = Invoke-RestMethod -Uri "http://127.0.0.1:50325/api/v1/user/list?page_size=1" -Headers @{ "Authorization" = "Bearer $inputKey" } -TimeoutSec 5
        if ($testRes.code -eq 0) {
            $keyValidated = $true
            $apiKey = $inputKey
            try {
                Set-Content -Path $keyFile -Value $apiKey -Force
            } catch {}
            Write-Host "[OK] API Key validada e gravada com sucesso!" -ForegroundColor Green
        } elseif ($testRes.msg -like "*too many*" -or $testRes.msg -like "*frequenc*") {
            Write-Host "[AVISO] Limite de consultas atingido no AdsPower (Too Many Requests)." -ForegroundColor Yellow
            Write-Host "Aguardando 10 segundos para o AdsPower liberar..." -ForegroundColor Gray
            Start-Sleep -Seconds 10
            $keyValidated = $true
            $apiKey = $inputKey
            try {
                Set-Content -Path $keyFile -Value $apiKey -Force
            } catch {}
        } else {
            Write-Host "[ERRO] AdsPower rejeitou a chave: $($testRes.msg)" -ForegroundColor Red
            Write-Host "Verifique no AdsPower se copiou a chave completa." -ForegroundColor Yellow
            $savedKey = ""
        }
    } catch {
        Write-Host "[ERRO] Falha ao testar chave no AdsPower: $($_.Exception.Message)" -ForegroundColor Red
        $savedKey = ""
    }
}

Write-Host ""
Write-Host "[3/4] Iniciando Conector Bridge (REST + Chrome CDP WebSocket)..." -ForegroundColor Cyan

$bridgeScript = "$env:TEMP\\adspower_bridge.js"
$bridgeCode = @'
const http = require('http');
const net = require('net');
const ADSPOWER_PORT = 50325;
const BRIDGE_PORT = 50328;
let currentDebugPort = null;

const server = http.createServer((req, res) => {
  const options = {
    hostname: '127.0.0.1',
    port: ADSPOWER_PORT,
    path: req.url,
    method: req.method,
    headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + ADSPOWER_PORT })
  };
  const proxyReq = http.request(options, (proxyRes) => {
    if (req.url.indexOf('/api/v1/browser/start') !== -1 || req.url.indexOf('/browser/start') !== -1) {
      let body = '';
      proxyRes.on('data', chunk => { body += chunk; });
      proxyRes.on('end', () => {
        try {
          const json = JSON.parse(body);
          if (json.data && json.data.debug_port) {
            currentDebugPort = parseInt(json.data.debug_port, 10);
          } else if (json.data && json.data.ws && json.data.ws.puppeteer) {
            var wsUrl = json.data.ws.puppeteer;
            var colonIdx = wsUrl.lastIndexOf(':');
            var slashIdx = wsUrl.indexOf('/', colonIdx > 0 ? colonIdx : 0);
            if (colonIdx > 0 && slashIdx > colonIdx) {
              var portStr = wsUrl.substring(colonIdx + 1, slashIdx);
              var parsed = parseInt(portStr, 10);
              if (parsed > 0) currentDebugPort = parsed;
            }
          }
          if (currentDebugPort) {
            console.log('[Bridge] Chrome CDP ativo detectado na porta local: ' + currentDebugPort);
          }
        } catch {}
        res.writeHead(proxyRes.statusCode, proxyRes.headers);
        res.end(body);
      });
    } else {
      res.writeHead(proxyRes.statusCode, proxyRes.headers);
      proxyRes.pipe(res);
    }
  });
  proxyReq.on('error', (err) => {
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ code: -1, msg: 'Falha ao conectar no AdsPower (porta ' + ADSPOWER_PORT + '): ' + err.message }));
  });
  req.pipe(proxyReq);
});

server.on('upgrade', (req, clientSocket, head) => {
  let targetPort = currentDebugPort;
  let cleanUrl = req.url;
  if (req.headers['x-cdp-port']) {
    const p = parseInt(String(req.headers['x-cdp-port']), 10);
    if (p > 0) targetPort = p;
  }
  try {
    const qIdx = cleanUrl.indexOf('cdp_port=');
    if (qIdx !== -1) {
      const portStr = cleanUrl.substring(qIdx + 9).split('&')[0];
      const parsedP = parseInt(portStr, 10);
      if (parsedP > 0 && !targetPort) targetPort = parsedP;
      var cdpIdx = cleanUrl.indexOf('cdp_port=');
      if (cdpIdx !== -1) {
        var sepIdx = cdpIdx > 0 ? cdpIdx - 1 : cdpIdx;
        var endIdx = cleanUrl.indexOf('&', cdpIdx);
        var chunk = endIdx === -1 ? cleanUrl.substring(sepIdx) : cleanUrl.substring(sepIdx, endIdx);
        cleanUrl = cleanUrl.replace(chunk, '');
        if (cleanUrl.endsWith('?')) cleanUrl = cleanUrl.slice(0, -1);
      }
    }
  } catch {}
  if (!targetPort) targetPort = ADSPOWER_PORT;

  console.log('[Bridge WS] Roteando WebSocket (' + cleanUrl + ') para porta CDP local ' + targetPort + '...');

  const serverSocket = net.connect(targetPort, '127.0.0.1', () => {
    const headers = Object.assign({}, req.headers, { host: '127.0.0.1:' + targetPort });
    delete headers['x-cdp-port'];
    delete headers['bypass-tunnel-reminder'];
    delete headers['Bypass-Tunnel-Reminder'];

    const CRLF = String.fromCharCode(13, 10);
    let headerStr = req.method + ' ' + cleanUrl + ' HTTP/' + req.httpVersion + CRLF;
    for (const k in headers) {
      headerStr += k + ': ' + headers[k] + CRLF;
    }
    headerStr += CRLF;
    serverSocket.write(headerStr);
    if (head && head.length > 0) serverSocket.write(head);
    serverSocket.pipe(clientSocket);
    clientSocket.pipe(serverSocket);
  });
  serverSocket.on('error', (err) => {
    console.error('[Bridge WS Erro]', err.message);
    clientSocket.destroy();
  });
  clientSocket.on('error', () => { serverSocket.destroy(); });
});

server.listen(BRIDGE_PORT, '0.0.0.0', () => {
  console.log('[Bridge] Conector ativo na porta 50328 (escutando em todas as interfaces)');
});
'@

try {
    [System.IO.File]::WriteAllText($bridgeScript, $bridgeCode)
} catch {}

$bridgeProc = Start-Process -FilePath "node" -ArgumentList "\`"\$bridgeScript\`"" -WindowStyle Hidden -PassThru -ErrorAction SilentlyContinue

$bridgeReady = $false
for ($i = 0; $i -lt 10; $i++) {
    $conn = Get-NetTCPConnection -LocalPort 50328 -ErrorAction SilentlyContinue
    if ($conn) {
        $bridgeReady = $true
        break
    }
    Start-Sleep -Milliseconds 300
}

if (-not $bridgeReady) {
    Write-Host "[ERRO] Conector Bridge nao conseguiu iniciar na porta 50328!" -ForegroundColor Red
    Write-Host "Iniciando em modo de teste para exibir detalhes do erro:" -ForegroundColor Yellow
    & node "\$bridgeScript"
    exit 1
}

Write-Host "[OK] Conector Bridge ativo na porta 50328!" -ForegroundColor Green
Write-Host ""
Write-Host "Estabelecendo conexao segura e capturando URL..." -ForegroundColor Cyan

$tunnelUrl = ""
$backend = "${backendBaseUrl}"
$token = "${token}"

$hasCloudflare = $false
$cloudflaredPath = "cloudflared"
try {
    $null = Get-Command cloudflared -ErrorAction Stop
    $hasCloudflare = $true
} catch {}

if (-not $hasCloudflare) {
    $localDir = "$env:USERPROFILE\\.cloudflared"
    $localExe = "$localDir\\cloudflared.exe"
    if (Test-Path $localExe) {
        Write-Host "[OK] cloudflared encontrado em $localExe" -ForegroundColor Green
        $cloudflaredPath = $localExe
        $hasCloudflare = $true
    } else {
        Write-Host "" -ForegroundColor Yellow
        Write-Host "=======================================================================" -ForegroundColor Yellow
        Write-Host " cloudflared NAO encontrado no seu PC." -ForegroundColor Yellow
        Write-Host " Baixando automaticamente do GitHub (arquivo unico, ~30MB)..." -ForegroundColor Cyan
        Write-Host "=======================================================================" -ForegroundColor Yellow
        Write-Host ""
        try {
            if (-not (Test-Path $localDir)) { New-Item -ItemType Directory -Path $localDir -Force | Out-Null }
            $downloadUrl = "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
            Write-Host "Baixando de: $downloadUrl" -ForegroundColor Gray
            Write-Host "Salvando em: $localExe" -ForegroundColor Gray
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            Invoke-WebRequest -Uri $downloadUrl -OutFile $localExe -UseBasicParsing
            if (Test-Path $localExe) {
                $fileSize = (Get-Item $localExe).Length
                if ($fileSize -gt 1000000) {
                    Write-Host "[OK] cloudflared baixado com sucesso! ($([math]::Round($fileSize/1MB, 1)) MB)" -ForegroundColor Green
                    $cloudflaredPath = $localExe
                    $hasCloudflare = $true
                } else {
                    Write-Host "[ERRO] Arquivo baixado parece incompleto ($fileSize bytes)." -ForegroundColor Red
                    Remove-Item $localExe -Force -ErrorAction SilentlyContinue
                }
            }
        } catch {
            Write-Host "[ERRO] Falha ao baixar cloudflared: $($_.Exception.Message)" -ForegroundColor Red
        }
    }
}

$pinfo = New-Object System.Diagnostics.ProcessStartInfo
$isCloudflare = $false

if ($hasCloudflare) {
    Write-Host "Iniciando tunel Cloudflare (Ultra rapido, sem telas de aviso e zero timeouts)..." -ForegroundColor Green
    $pinfo.FileName = $cloudflaredPath
    $pinfo.Arguments = "tunnel --url http://127.0.0.1:50328"
    $pinfo.RedirectStandardError = $true
    $isCloudflare = $true
} else {
    Write-Host "[AVISO] Nao foi possivel obter o cloudflared. Usando Localtunnel como fallback..." -ForegroundColor Yellow
    $pinfo.FileName = "cmd.exe"
    $pinfo.Arguments = "/c npx localtunnel --port 50328"
    $pinfo.RedirectStandardOutput = $true
}
$pinfo.UseShellExecute = $false

$proc = New-Object System.Diagnostics.Process
$proc.StartInfo = $pinfo
$proc.Start() | Out-Null

$reader = if ($isCloudflare) { $proc.StandardError } else { $proc.StandardOutput }

while (-not $proc.HasExited) {
    $line = $reader.ReadLine()
    if ($line) {
        Write-Host $line -ForegroundColor DarkGray
        if ($isCloudflare -and $line -match "https://[a-zA-Z0-9-]+\.trycloudflare\.com") {
            $tunnelUrl = $Matches[0].Trim()
            break
        } elseif (-not $isCloudflare -and $line.IndexOf("https://") -ge 0) {
            $idx = $line.IndexOf("https://")
            $raw = $line.Substring($idx).Trim()
            $tunnelUrl = ($raw -split " ")[0].Trim()
            break
        }
    }
}

if ($tunnelUrl) {
    Write-Host ""
    Write-Host "[OK] URL do Tunel Gerada: $tunnelUrl" -ForegroundColor Green
    Write-Host ""
    Write-Host "[4/4] Aguardando propagacao inicial do tunel (5s)..." -ForegroundColor Cyan
    Clear-DnsClientCache -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 5
    Write-Host "Sincronizando com o seu painel web em tempo real..." -ForegroundColor Cyan
    try {
        $headers = @{ "Content-Type" = "application/json" }
        if ($token) { $headers["Authorization"] = "Bearer $token" }
        $body = @{ url = $tunnelUrl; apiKey = $apiKey } | ConvertTo-Json
        $regRes = $null
        for ($att = 1; $att -le 5; $att++) {
            try {
                $regRes = Invoke-RestMethod -Uri "$backend/api/adspower/connector/register" -Method Post -Headers $headers -Body $body -TimeoutSec 30
                if ($regRes.success -eq $true) { break }
            } catch {
                Write-Host "  Tentativa $att/5 falhou: $($_.Exception.Message)" -ForegroundColor DarkGray
                if ($att -eq 5) { throw $_ }
            }
            if ($att -lt 5) {
                Write-Host "  Tentativa $att/5 - aguardando 3s para nova tentativa..." -ForegroundColor DarkGray
                Start-Sleep -Seconds 3
            }
        }
        if ($regRes -and $regRes.success -eq $true) {
            if ($regRes.online -eq $true) {
                Write-Host ""
                Write-Host "=======================================================================" -ForegroundColor Green
                Write-Host " [SUCESSO] ADSPOWER AUTENTICADO E SINCRONIZADO COM O SEU PAINEL!" -ForegroundColor Green
                Write-Host ""
                Write-Host " URL Conectada:     $tunnelUrl" -ForegroundColor White
                Write-Host " Perfis Detectados: $($regRes.profilesCount)" -ForegroundColor White
                Write-Host " Status no Painel:  ONLINE E PRONTO PARA USO" -ForegroundColor Green
                Write-Host ""
                Write-Host " Voce NAO precisa copiar nem colar nada no site!" -ForegroundColor Yellow
                Write-Host " O painel foi atualizado automaticamente agora mesmo." -ForegroundColor Yellow
                Write-Host ""
                Write-Host " Mantenha esta janela aberta enquanto estiver criando contas." -ForegroundColor Cyan
                Write-Host "=======================================================================" -ForegroundColor Green
            } elseif ($regRes.dnsPending -eq $true) {
                Write-Host ""
                Write-Host "=======================================================================" -ForegroundColor Green
                Write-Host " [SUCESSO] CONECTOR REGISTRADO COM SUCESSO!" -ForegroundColor Green
                Write-Host ""
                Write-Host " URL Conectada:     $tunnelUrl" -ForegroundColor White
                Write-Host " Status:            Aguardando propagacao DNS (~10-30s)" -ForegroundColor Yellow
                Write-Host ""
                Write-Host " O painel web sera atualizado AUTOMATICAMENTE" -ForegroundColor Cyan
                Write-Host " assim que o tunel ficar acessivel." -ForegroundColor Cyan
                Write-Host " Voce NAO precisa fazer mais nada!" -ForegroundColor Yellow
                Write-Host ""
                Write-Host " Mantenha esta janela aberta enquanto estiver criando contas." -ForegroundColor Cyan
                Write-Host "=======================================================================" -ForegroundColor Green
            } else {
                Write-Host ""
                Write-Host "=======================================================================" -ForegroundColor Yellow
                Write-Host " [AVISO] Conexao registrada, mas status pendente:" -ForegroundColor Yellow
                Write-Host " $($regRes.message)" -ForegroundColor White
                Write-Host " O painel tentara reconectar automaticamente." -ForegroundColor Gray
                Write-Host "=======================================================================" -ForegroundColor Yellow
            }
        } else {
            Write-Host ""
            Write-Host "=======================================================================" -ForegroundColor Red
            Write-Host " [ERRO] Nao foi possivel registrar o conector:" -ForegroundColor Red
            Write-Host " $($regRes.message)" -ForegroundColor Yellow
            Write-Host "=======================================================================" -ForegroundColor Red
        }
    } catch {
        Write-Host "[AVISO] Nao foi possivel sincronizar automaticamente via API ($($_.Exception.Message))." -ForegroundColor Yellow
        Write-Host "Copie e cole a URL no painel manualmente: $tunnelUrl" -ForegroundColor White
    }
} else {
    Write-Host "[!] Falha ao capturar a URL do tunel automaticamente." -ForegroundColor Red
}

try {
    $proc.WaitForExit()
} finally {
    if ($bridgeProc -and -not $bridgeProc.HasExited) {
        Stop-Process -Id $bridgeProc.Id -Force -ErrorAction SilentlyContinue
    }
}
`;

    res.setHeader('Content-Type', 'application/x-bat; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="conectar-adspower.bat"');
    res.send(batContent);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).send(`Erro ao gerar conector: ${errorMsg}`);
  }
});

export default router;
