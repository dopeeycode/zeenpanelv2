import { Request, Response } from 'express';
import { uberWebhookService } from './uber-webhook.service';
import { logger } from '../../core/logger';

export class UberWebhookController {
  /**
   * POST /api/webhooks/uber
   * Endpoint de entrada do webhook oficial da Uber.
   * 
   * ⚠️ SEGURANÇA E CONFORMIDADE:
   * - Não requer JWT da INDEX nem X-API-Key de operador.
   * - Autenticado exclusivamente via assinatura HMAC SHA-256 no header X-Uber-Signature.
   * - Utiliza o raw body para evitar inconsistências de encoding/formatação.
   * - Zero vazamento de segredos ou chaves em logs ou respostas.
   */
  async handleUberWebhook(req: Request, res: Response) {
    try {
      const signature = (req.headers['x-uber-signature'] || req.headers['X-Uber-Signature']) as string | undefined;

      if (!signature) {
        logger.warn('[UberWebhookController] Webhook rejeitado: cabeçalho X-Uber-Signature ausente.');
        return res.status(401).json({
          error: 'MISSING_SIGNATURE',
          message: 'Cabeçalho X-Uber-Signature ausente.',
        });
      }

      // Obtém o raw body preservado pelo middleware express.json
      const rawBody = (req as any).rawBody || Buffer.from(JSON.stringify(req.body));

      // Validação estrita da assinatura HMAC SHA-256
      const isValid = uberWebhookService.verifySignature(rawBody, signature);
      if (!isValid) {
        logger.warn('[UberWebhookController] Webhook rejeitado: assinatura HMAC inválida.');
        return res.status(401).json({
          error: 'INVALID_SIGNATURE',
          message: 'Assinatura oficial Uber inválida ou payload adulterado.',
        });
      }

      const payload = req.body;
      if (!payload || typeof payload !== 'object') {
        return res.status(400).json({
          error: 'INVALID_PAYLOAD',
          message: 'Payload do webhook em formato inválido.',
        });
      }

      // Processa o evento oficial (idempotência, anti-stale, atualização Ride e realtime SSE)
      const result = await uberWebhookService.processWebhook(payload);

      return res.status(200).json({
        received: true,
        duplicate: result.duplicate,
        stale: result.stale,
        message: result.message,
      });
    } catch (err: any) {
      logger.error({ error: err.message }, '[UberWebhookController] Erro inesperado ao processar webhook da Uber.');
      return res.status(400).json({
        error: 'WEBHOOK_PROCESSING_ERROR',
        message: err.message || 'Falha ao processar webhook.',
      });
    }
  }
}

export const uberWebhookController = new UberWebhookController();
