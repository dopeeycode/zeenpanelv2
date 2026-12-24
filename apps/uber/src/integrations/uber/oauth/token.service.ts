import axios from 'axios';
import { prisma } from '../../../config/database';
import { config } from '../../../config/env';
import { logger } from '../../../core/logger';
import { tokenCryptoService } from './token-crypto.service';
import { createHttpsProxyAgent } from '../../../core/httpClient';

export class TokenService {
  private readonly refreshMarginMs = 5 * 60 * 1000; // 5 minutos de margem antes do vencimento

  /**
   * Obtém um access token válido para comunicação autorizada com a Uber.
   *
   * FLUXO OFICIAL:
   * 1. Localiza a credencial OAuth da conta no PostgreSQL.
   * 2. Verifica se o access_token ainda é válido (considerando margem de 5 minutos).
   * 3. Se válido: descriptografa internamente e retorna.
   * 4. Se expirado: executa refresh token atômico contra o endpoint oficial da Uber.
   * 5. Se o refresh for bem-sucedido: criptografa os novos tokens e atualiza o banco.
   * 6. Se o refresh falhar (token revogado/inválido): remove/invalida a credencial e lança erro de reautorização.
   *
   * ⚠️ SEGURANÇA MÁXIMA:
   * O access token retornado por esta função é de uso estritamente INTERNO do backend
   * e NUNCA deve ser exposto em respostas HTTP ou registrado em logs.
   */
  async getValidAccessToken(accountId: string): Promise<string> {
    if (!accountId) {
      throw new Error('[TokenService] accountId é obrigatório.');
    }

    const credential = await prisma.oAuthCredential.findUnique({
      where: { accountId },
    });

    if (!credential) {
      throw new Error('Conta não possui autorização OAuth ativa.');
    }

    if (!credential.encryptionIv) {
      throw new Error('Metadados de criptografia da credencial corrompidos.');
    }

    const isTokenStillValid = Date.now() < credential.expiresAt.getTime() - this.refreshMarginMs;

    if (isTokenStillValid) {
      try {
        return tokenCryptoService.decrypt(credential.encryptedAccessToken, credential.encryptionIv);
      } catch (err: unknown) {
        logger.error({ accountId }, '[TokenService] Falha ao descriptografar access token existente.');
        throw new Error('Falha ao decodificar credencial de autorização.');
      }
    }

    // Token expirado ou prestes a expirar: executa o fluxo de refresh
    logger.info({ accountId }, '[TokenService] Access token expirado ou próximo do vencimento. Iniciando renovação (refresh_token)...');
    return this.refreshAccessToken(accountId, credential);
  }

  /**
   * Executa a renovação do access token junto ao endpoint oficial da Uber via grant_type=refresh_token.
   */
  private async refreshAccessToken(
    accountId: string,
    credential: {
      encryptedRefreshToken: string | null;
      encryptionIv: string | null;
      scope: string | null;
    }
  ): Promise<string> {
    if (!credential.encryptedRefreshToken || !credential.encryptionIv) {
      logger.warn({ accountId }, '[TokenService] Refresh token ausente. Reautorização necessária.');
      await this.handleFailedRefresh(accountId, 'Refresh token ausente no banco.');
      throw new Error('Token expirado e refresh token ausente. Reautorização necessária.');
    }

    let rawRefreshToken: string;
    try {
      rawRefreshToken = tokenCryptoService.decrypt(credential.encryptedRefreshToken, credential.encryptionIv);
    } catch {
      logger.error({ accountId }, '[TokenService] Falha ao descriptografar refresh token.');
      await this.handleFailedRefresh(accountId, 'Falha de decodificação do refresh token.');
      throw new Error('Falha de integridade no refresh token. Reautorização necessária.');
    }

    try {
      const params = new URLSearchParams({
        client_id: config.uber.clientId,
        client_secret: config.uber.clientSecret,
        grant_type: 'refresh_token',
        refresh_token: rawRefreshToken,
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
        throw new Error('Resposta de refresh da Uber não continha access_token.');
      }

      const expiresInSeconds = Number(data.expires_in) || 2592000; // Padrão 30 dias se omitido
      const newExpiresAt = new Date(Date.now() + expiresInSeconds * 1000);
      const newScope = data.scope || credential.scope;

      // Criptografa o novo access token
      const encAccess = tokenCryptoService.encrypt(data.access_token);

      // Criptografa o novo refresh token (se rotacionado) ou mantém o anterior re-criptografado
      const tokenToRefresh = data.refresh_token || rawRefreshToken;
      const encRefresh = tokenCryptoService.encrypt(tokenToRefresh);

      await prisma.oAuthCredential.update({
        where: { accountId },
        data: {
          encryptedAccessToken: encAccess.encrypted,
          encryptedRefreshToken: encRefresh.encrypted,
          encryptionIv: encAccess.iv,
          encryptionKeyId: encAccess.keyId,
          expiresAt: newExpiresAt,
          scope: newScope,
          updatedAt: new Date(),
        },
      });

      await prisma.account.update({
        where: { id: accountId },
        data: { lastSyncedAt: new Date() },
      });

      logger.info({ accountId, expiresAt: newExpiresAt }, '[TokenService] Access token renovado e re-criptografado com sucesso.');

      return data.access_token;
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      logger.warn({ accountId, error: errorMsg }, '[TokenService] Renovação de token rejeitada pela Uber. Marcando para reautorização.');
      await this.handleFailedRefresh(accountId, errorMsg);
      throw new Error('Token revogado ou inválido pela Uber. Reautorização obrigatória.');
    }
  }

  /**
   * Trata falha definitiva de renovação do token (revogado/expirado na Uber).
   * Invalida a credencial e registra auditoria.
   */
  private async handleFailedRefresh(accountId: string, reason: string): Promise<void> {
    try {
      // Remove a credencial expirada/revogada para forçar o fluxo de autorização limpo
      await prisma.oAuthCredential.deleteMany({
        where: { accountId },
      });

      const account = await prisma.account.findUnique({
        where: { id: accountId },
        select: { userId: true },
      });

      if (account) {
        await prisma.auditLog.create({
          data: {
            userId: account.userId,
            accountId,
            action: 'OAUTH_REFRESH_FAILED',
            details: { reason, status: 'REAUTH_REQUIRED' },
          },
        });
      }
    } catch (cleanErr: unknown) {
      logger.error({ error: cleanErr, accountId }, '[TokenService] Erro ao tratar falha de refresh da conta.');
    }
  }
}

export const tokenService = new TokenService();
