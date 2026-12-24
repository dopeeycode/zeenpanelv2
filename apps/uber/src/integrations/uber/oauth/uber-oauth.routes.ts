import { Router } from 'express';
import { uberOAuthController } from './uber-oauth.controller';
import { requireApiKey, requireAuth } from '../../../middlewares/auth.middleware';

const router = Router();

// Perímetro corporativo via API Key
router.use(requireApiKey);

// 1. Inicia fluxo de autorização oficial (requer operador INDEX autenticado)
router.get('/authorize/:accountId', requireAuth, (req, res) => uberOAuthController.authorize(req, res));

// 2. Callback de retorno oficial da Uber (redirecionamento)
router.get('/callback', (req, res) => uberOAuthController.callback(req, res));

// 3. Consulta status de autorização da conta
router.get('/status/:accountId', requireAuth, (req, res) => uberOAuthController.getAuthorizationStatus(req, res));

// 4. Revogação de autorização
router.post('/revoke/:accountId', requireAuth, (req, res) => uberOAuthController.revoke(req, res));

export default router;
