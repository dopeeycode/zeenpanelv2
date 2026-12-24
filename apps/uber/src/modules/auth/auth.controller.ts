import { Request, Response } from 'express';
import { authService } from './auth.service';
import { logger } from '../../core/logger';
import { prisma } from '../../config/database';

export class AuthController {
  /**
   * POST /api/v1/auth/register
   * Cria um novo usuário no ecossistema INDEX.
   * Inicializa automaticamente as pastas de sistema padrão.
   */
  async register(req: Request, res: Response): Promise<void> {
    try {
      const { email, password, name, role } = req.body;

      if (!email || !password) {
        res.status(400).json({
          success: false,
          error: 'E-mail e senha são obrigatórios.',
        });
        return;
      }

      const result = await authService.register({ email, password, name, role });

      res.status(201).json({
        success: true,
        data: result,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn({ error: msg }, '[AuthController] Falha no cadastro de usuário');
      res.status(400).json({ success: false, error: msg });
    }
  }

  /**
   * POST /api/v1/auth/login
   * Autentica com email e senha, retornando o Bearer JWT e o perfil sanitizado.
   */
  async login(req: Request, res: Response): Promise<void> {
    try {
      const { email, password } = req.body;

      if (!email || !password) {
        res.status(400).json({
          success: false,
          error: 'E-mail e senha são obrigatórios.',
        });
        return;
      }

      const result = await authService.login({ email, password });

      res.json({
        success: true,
        data: result,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn({ error: msg }, '[AuthController] Falha na autenticação');
      res.status(401).json({ success: false, error: msg });
    }
  }

  /**
   * GET /api/v1/auth/me
   * Retorna os dados do usuário autenticado a partir de req.user.id.
   * ⚠️ Protegido por requireAuth.
   */
  async me(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({ success: false, error: 'Usuário não autenticado.' });
        return;
      }

      const user = await authService.getCurrentUser(userId);
      if (!user) {
        res.status(404).json({ success: false, error: 'Usuário não encontrado.' });
        return;
      }

      res.json({
        success: true,
        data: user,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg }, '[AuthController] Erro ao obter dados do usuário autenticado');
      res.status(500).json({ success: false, error: msg });
    }
  }

  /**
   * POST /api/v1/auth/logout
   * Finaliza a sessão do usuário. Em arquitetura JWT stateless, invalida o contexto
   * do cliente e registra a auditoria.
   */
  async logout(req: Request, res: Response): Promise<void> {
    try {
      if (req.user?.id) {
        await prisma.auditLog.create({
          data: {
            userId: req.user.id,
            action: 'USER_LOGOUT',
            details: { email: req.user.email },
          },
        });
      }

      res.json({
        success: true,
        message: 'Logout realizado com sucesso.',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg }, '[AuthController] Erro ao registrar logout');
      res.status(500).json({ success: false, error: msg });
    }
  }
}

export const authController = new AuthController();
