import { Request, Response } from 'express';
import { uberOAuthService } from './uber-oauth.service';
import { logger } from '../../../core/logger';

export class UberOAuthController {
  /**
   * GET /api/v1/uber/oauth/authorize/:accountId
   * Inicia o fluxo oficial de autorização OAuth 2.0 da Uber para a conta especificada.
   *
   * ⚠️ Protegido por requireApiKey + requireAuth.
   * Valida rigorosamente se accountId pertence a req.user.id.
   */
  async authorize(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({ success: false, error: 'Usuário não autenticado.' });
        return;
      }

      const accountId = req.params.accountId;
      if (!accountId) {
        res.status(400).json({ success: false, error: 'Parâmetro accountId é obrigatório.' });
        return;
      }

      const result = await uberOAuthService.generateAuthorizeUrl(userId, accountId);

      // Se o cliente solicitou redirecionamento direto (navegador)
      if (req.query.redirect === 'true') {
        res.redirect(result.authorizeUrl);
        return;
      }

      res.json({
        success: true,
        data: result,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn({ error: msg, accountId: req.params.accountId }, '[UberOAuthController] Falha ao iniciar autorização OAuth.');
      const status = msg.includes('não encontrada ou não pertence') ? 403 : 400;
      res.status(status).json({ success: false, error: msg });
    }
  }

  /**
   * GET /api/v1/uber/oauth/callback
   * Processa o redirecionamento oficial da Uber após consentimento do operador.
   * Valida o state atômico anti-CSRF e troca o code por tokens OAuth 2.0.
   */
  async callback(req: Request, res: Response): Promise<void> {
    try {
      const { code, state, error, error_description } = req.query as {
        code?: string;
        state?: string;
        error?: string;
        error_description?: string;
      };

      if (error) {
        logger.warn({ error, error_description }, '[UberOAuthController] Erro retornado pela Uber no callback de autorização.');
        res.status(400).json({
          success: false,
          error: `Autorização cancelada ou recusada pela Uber: ${error_description || error}`,
        });
        return;
      }

      if (!code || !state) {
        res.status(400).json({
          success: false,
          error: 'Parâmetros "code" e "state" são obrigatórios no callback da Uber.',
        });
        return;
      }

      const result = await uberOAuthService.exchangeCodeForTokens(code, state);

      res.json({
        success: true,
        message: 'Conta Uber autorizada com sucesso!',
        data: result,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg }, '[UberOAuthController] Falha ao processar callback de autorização OAuth.');
      res.status(400).json({ success: false, error: msg });
    }
  }

  /**
   * GET /api/v1/accounts/:accountId/authorization
   * Retorna os metadados públicos de autorização OAuth da conta (sem tokens sensíveis).
   */
  async getAuthorizationStatus(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({ success: false, error: 'Usuário não autenticado.' });
        return;
      }

      const accountId = req.params.accountId;
      const status = await uberOAuthService.getAccountAuthorizationStatus(userId, accountId);

      res.json({
        success: true,
        data: status,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(400).json({ success: false, error: msg });
    }
  }

  /**
   * POST /api/v1/uber/oauth/revoke/:accountId
   * Executa a revogação e exclusão local segura da credencial OAuth.
   */
  async revoke(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({ success: false, error: 'Usuário não autenticado.' });
        return;
      }

      const accountId = req.params.accountId;
      await uberOAuthService.revokeLocalAuthorization(userId, accountId);

      res.json({
        success: true,
        message: 'Autorização da conta revogada com sucesso.',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(400).json({ success: false, error: msg });
    }
  }
}

export const uberOAuthController = new UberOAuthController();
