import { Router } from 'express';
import { realtimeController } from './realtime.controller';
import { requireApiKey, requireAuth } from '../../middlewares/auth.middleware';

const router = Router();

/**
 * POST /api/v1/realtime/ticket
 * Gera ticket temporário de uso único (30s) para o operador autenticado
 */
router.post('/ticket', requireApiKey, requireAuth, (req, res) => {
  realtimeController.createTicket(req, res);
});

/**
 * GET /api/v1/realtime
 * Stream de eventos Server-Sent Events (SSE) autenticado por Ticket ou Header Authorization
 */
router.get('/', (req, res) => {
  realtimeController.connect(req, res);
});

export default router;
