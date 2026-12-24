import { Router } from 'express';
import { uberWebhookController } from './uber-webhook.controller';

const router = Router();

/**
 * POST /api/webhooks/uber
 * Endpoint público protegido exclusivamente pela assinatura HMAC oficial da Uber (X-Uber-Signature).
 */
router.post('/uber', (req, res) => {
  uberWebhookController.handleUberWebhook(req, res);
});

export default router;
