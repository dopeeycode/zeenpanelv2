import { Request, Response } from 'express';
import { realtimeService } from './realtime.service';
import { getAuthenticatedUserId } from '../../middlewares/auth.middleware';
import { authService } from '../auth/auth.service';
import { logger } from '../../core/logger';
import { config } from '../../config/env';

export class RealtimeController {
  /**
   * POST /api/v1/realtime/ticket
   * Gera um ticket efêmero de uso único (30 segundos) associado ao operador autenticado.
   * Permite que o frontend conecte via EventSource nativo sem expor JWT na query string.
   */
  async createTicket(req: Request, res: Response) {
    try {
      const userId = await getAuthenticatedUserId(req);
      const ticketData = realtimeService.createTicket(userId);

      return res.status(201).json({
        ticket: ticketData.ticket,
        expiresIn: ticketData.expiresIn,
        message: 'Ticket de conexão SSE gerado com sucesso. Válido por 30 segundos e de uso único.',
      });
    } catch (err: any) {
      logger.warn({ error: err.message }, '[RealtimeController] Falha ao gerar ticket de conexão SSE.');
      return res.status(401).json({
        error: 'UNAUTHORIZED',
        message: err.message || 'Autenticação necessária para gerar ticket SSE.',
      });
    }
  }

  /**
   * GET /api/v1/realtime
   * Estabelece a conexão HTTP Server-Sent Events (SSE).
   * 
   * Suporta múltiplos métodos de autenticação seguros:
   * 1. Ticket efêmero de uso único: ?ticket=rtt_...
   * 2. Header Authorization padrão: Authorization: Bearer <jwt>
   * 3. Token Bearer na query string (?token=...)
   * 4. API Key corporativa (?apiKey=... ou header x-api-key)
   */
  async connect(req: Request, res: Response) {
    let resolvedUserId: string | null = null;

    // 1. Tenta autenticar por Ticket de uso único
    const ticketParam = req.query.ticket as string | undefined;
    if (ticketParam) {
      resolvedUserId = realtimeService.consumeTicket(ticketParam);
      if (!resolvedUserId) {
        logger.warn('[RealtimeController] Conexão SSE rejeitada: ticket inválido ou expirado.');
        return res.status(401).json({
          error: 'UNAUTHORIZED',
          message: 'Ticket de conexão SSE inválido, expirado ou já utilizado.',
        });
      }
    }

    // 2. Se não houver ticket, tenta autenticar pelo Header Authorization tradicional
    if (!resolvedUserId) {
      const authHeader = req.headers['authorization'];
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.substring(7).trim();
        if (token) {
          try {
            const payload = authService.verifyToken(token);
            resolvedUserId = payload.userId;
          } catch {
            // Token inválido ou expirado
          }
        }
      }
    }

    // 3. Suporte a token em query string (?token=...)
    if (!resolvedUserId) {
      const tokenParam = req.query.token as string | undefined;
      if (tokenParam) {
        try {
          const payload = authService.verifyToken(tokenParam);
          resolvedUserId = payload.userId;
        } catch {
          // Token inválido
        }
      }
    }

    // 4. Suporte a API Key corporativa em query string (?apiKey=...) ou header x-api-key
    if (!resolvedUserId) {
      const apiKeyParam =
        (req.query.apiKey as string | undefined) ||
        (req.headers['x-api-key'] as string | undefined);

      if (!config.apiKey || apiKeyParam === config.apiKey) {
        try {
          resolvedUserId = await getAuthenticatedUserId(req);
        } catch {}
      }
    }

    // Se nenhuma das formas seguras autenticou, rejeita
    if (!resolvedUserId) {
      logger.warn('[RealtimeController] Tentativa de conexão SSE sem autenticação válida.');
      return res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Autenticação obrigatória para conectar ao stream de realtime. Forneça um ticket válido, apiKey ou token.',
      });
    }

    // Conecta o cliente ao pool SSE exclusivo do seu userId
    realtimeService.addClient(resolvedUserId, res);
  }
}

export const realtimeController = new RealtimeController();
