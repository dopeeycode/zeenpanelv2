import axios from 'axios';
import { prisma } from '../../../config/database';
import { config } from '../../../config/env';
import { logger } from '../../../core/logger';
import { oauthStateStore } from './oauth-state.store';
import { tokenCryptoService } from './token-crypto.service';
import { createHttpsProxyAgent } from '../../../core/httpClient';

export interface AuthorizeUrlResult {
  authorizeUrl: string;
  state: string;
}

export interface TokenExchangeResult {
  accountId: string;
  scopes: string;
}

export interface AuthorizationStatusResult {
  hasOAuth: boolean;
  authorizationStatus: 'AUTHORIZED' | 'UNAUTHORIZED' | 'EXPIRED' | 'REAUTH_REQUIRED';
  expiresAt?: Date;
  isExpired?: boolean;
  scopes?: string | null;
}

export class UberOAuthService {
  /**
   * Gera a URL oficial de autorização da Uber com state seguro anti-CSRF.
   *
   * ⚠️ TENANCY & ANTI-IDOR / ANTI-BOLA:
   * Valida obrigatoriamente se a conta pertence ao usuário autenticado (account.userId === userId).
   */
  async generateAuthorizeUrl(userId: string, accountId: string): Promise<AuthorizeUrlResult> {
    if (!userId || !accountId) {
      throw new Error('userId e accountId são obrigatórios para iniciar autorização OAuth.');
    }

    const account = await prisma.account.findFirst({
      where: {
        id: accountId,
        userId,
      },
    });

    if (!account) {
      logger.warn({ userId, accountId }, '[UberOAuth] Tentativa de autorizar conta inexistente ou de outro usuário.');
      throw new Error('Conta não encontrada ou não pertence ao usuário autenticado.');
    }

    // 1. Gera state criptográfico imprevisível de 32 bytes associado a (userId, accountId) com TTL de 10 min
    const state = await oauthStateStore.createState(userId, accountId);

    // 2. Monta a URL oficial da Uber (Authorization Code Flow)
    const url = new URL(config.uber.authorizeUrl);
    url.searchParams.set('client_id', config.uber.clientId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', config.uber.redirectUri);
    url.searchParams.set('scope', config.uber.scopes.join(' '));
    url.searchParams.set('state', state);

    await prisma.auditLog.create({
      data: {
        userId,
        accountId,
        action: 'OAUTH_AUTHORIZE_INITIATED',
        details: {
          scopes: config.uber.scopes,
          redirectUri: config.uber.redirectUri,
        },
      },
    });

    logger.info({ userId, accountId, scopes: config.uber.scopes }, '[UberOAuth] URL de autorização gerada com sucesso.');

    return {
      authorizeUrl: url.toString(),
      state,
    };
  }

  /**
   * Processa o callback oficial da Uber: valida o state (uso único) e troca o code por tokens.
   *
   * ⚠️ SEGURANÇA:
   * - Consome atômica e exclusivamente o state.
   * - Não confia em dados externos vindos do callback; recupera userId e accountId do state.
   * - Criptografa imediatamente access_token e refresh_token com AES-256-GCM.
   * - NUNCA retorna tokens na resposta.
   */
  async exchangeCodeForTokens(code: string, state: string): Promise<TokenExchangeResult> {
    if (!code || !state) {
      throw new Error('Código de autorização e state são obrigatórios no callback.');
    }

    // Consumo atômico do state: invalidação imediata (uso único)
    const context = await oauthStateStore.consumeState(state);
    if (!context) {
      logger.warn({ statePreview: state.slice(0, 8) + '...' }, '[UberOAuth] Callback rejeitado: state inválido, expirado ou reutilizado.');
      throw new Error('State de autorização inválido ou expirado.');
    }

    const { userId, accountId } = context;

    logger.info({ userId, accountId }, '[UberOAuth] State validado. Trocando authorization code por tokens...');

    try {
      const params = new URLSearchParams({
        client_id: config.uber.clientId,
        client_secret: config.uber.clientSecret,
        grant_type: 'authorization_code',
        redirect_uri: config.uber.redirectUri,
        code,
      });

      const httpsAgent = createHttpsProxyAgent(config.proxyUrl);

      const response = await axios.post(config.uber.tokenUrl, params.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        timeout: 15000,
        proxy: false,
        httpsAgent,
        httpAgent: httpsAgent,
      });

      const data = response.data;
      if (!data || !data.access_token) {
        throw new Error('Resposta de autenticação da Uber inválida (access_token ausente).');
      }

      const expiresInSeconds = Number(data.expires_in) || 2592000;
      const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);
      const scopes = data.scope || config.uber.scopes.join(' ');

      // Criptografia simétrica com AES-256-GCM
      const encAccess = tokenCryptoService.encrypt(data.access_token);
      const encRefresh = data.refresh_token ? tokenCryptoService.encrypt(data.refresh_token) : null;

      // Persistência das credenciais criptografadas
      await prisma.oAuthCredential.upsert({
        where: { accountId },
        create: {
          accountId,
          encryptedAccessToken: encAccess.encrypted,
          encryptedRefreshToken: encRefresh ? encRefresh.encrypted : null,
          encryptionIv: encAccess.iv,
          encryptionKeyId: encAccess.keyId,
          tokenType: data.token_type || 'Bearer',
          expiresAt,
          scope: scopes,
        },
        update: {
          encryptedAccessToken: encAccess.encrypted,
          encryptedRefreshToken: encRefresh ? encRefresh.encrypted : null,
          encryptionIv: encAccess.iv,
          encryptionKeyId: encAccess.keyId,
          tokenType: data.token_type || 'Bearer',
          expiresAt,
          scope: scopes,
          updatedAt: new Date(),
        },
      });

      // Atualiza data de sincronização da conta
      await prisma.account.update({
        where: { id: accountId },
        data: { lastSyncedAt: new Date() },
      });

      await prisma.auditLog.create({
        data: {
          userId,
          accountId,
          action: 'OAUTH_AUTHORIZED',
          details: {
            scopes,
            expiresAt,
            tokenType: data.token_type || 'Bearer',
          },
        },
      });

      logger.info({ userId, accountId, scopes }, '[UberOAuth] Conta Uber autorizada com sucesso! Tokens persistidos com criptografia AES-256-GCM.');

      return {
        accountId,
        scopes,
      };
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      logger.error({ userId, accountId, error: errorMsg }, '[UberOAuth] Erro durante troca de authorization code na Uber.');
      throw new Error('Falha na troca de código por credenciais da Uber: ' + errorMsg);
    }
  }

  /**
   * Revoga a autorização localmente.
   *
   * ⚠️ DOCUMENTAÇÃO OFICIAL:
   * NOT CONFIRMED BY CURRENT UBER RIDERS API DOCUMENTATION:
   * O endpoint de revogação remota não está confirmado na especificação oficial da Riders API.
   * Portanto, a revogação realiza a invalidação e exclusão local segura da credencial no banco de dados.
   */
  async revokeLocalAuthorization(userId: string, accountId: string): Promise<boolean> {
    if (!userId || !accountId) {
      throw new Error('userId e accountId são obrigatórios.');
    }

    const account = await prisma.account.findFirst({
      where: { id: accountId, userId },
    });

    if (!account) {
      throw new Error('Conta não encontrada ou não pertence ao usuário.');
    }

    logger.info(
      { userId, accountId },
      '[UberOAuth] NOT CONFIRMED BY CURRENT UBER RIDERS API DOCUMENTATION: Revogação remota não confirmada na doc oficial da Riders API. Executando revogação local.'
    );

    await prisma.oAuthCredential.deleteMany({
      where: { accountId },
    });

    await prisma.account.update({
      where: { id: accountId },
      data: { lastSyncedAt: new Date() },
    });

    await prisma.auditLog.create({
      data: {
        userId,
        accountId,
        action: 'OAUTH_REVOKED_LOCALLY',
        details: {
          note: 'Revogação de credencial local concluída com sucesso.',
        },
      },
    });

    return true;
  }

  /**
   * Consulta o status de autorização da conta sem expor nenhum token ou dado sensível.
   */
  async getAccountAuthorizationStatus(userId: string, accountId: string): Promise<AuthorizationStatusResult> {
    const account = await prisma.account.findFirst({
      where: { id: accountId, userId },
      include: {
        oauthCredential: {
          select: {
            expiresAt: true,
            scope: true,
          },
        },
      },
    });

    if (!account) {
      throw new Error('Conta não encontrada.');
    }

    const credential = account.oauthCredential;
    if (!credential) {
      return {
        hasOAuth: false,
        authorizationStatus: 'UNAUTHORIZED',
      };
    }

    const isExpired = credential.expiresAt.getTime() < Date.now();

    return {
      hasOAuth: true,
      authorizationStatus: isExpired ? 'EXPIRED' : 'AUTHORIZED',
      expiresAt: credential.expiresAt,
      isExpired,
      scopes: credential.scope,
    };
  }
}

export const uberOAuthService = new UberOAuthService();
