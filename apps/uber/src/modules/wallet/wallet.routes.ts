import { Router } from 'express';
import { walletController } from './wallet.controller';
import { requireApiKey, requireAuth } from '../../middlewares/auth.middleware';

const router = Router();

// Todas as rotas de wallet exigem API Key e autenticação do operador INDEX
router.use(requireApiKey);
router.use(requireAuth);

/**
 * GET /api/v1/wallet/:accountId
 * Consulta saldo de Uber Cash, perfis de pagamento e preferências da carteira.
 */
router.get('/:accountId', (req, res) => walletController.getWallet(req, res));

/**
 * POST /api/v1/wallet/:accountId/cards
 * Vincula um novo cartão de crédito/débito na conta Uber.
 */
router.post('/:accountId/cards', (req, res) => walletController.addCard(req, res));

/**
 * PUT /api/v1/wallet/:accountId/cards/:paymentMethodId/default
 * Define um método de pagamento como padrão da conta.
 */
router.put('/:accountId/cards/:paymentMethodId/default', (req, res) =>
  walletController.setDefaultMethod(req, res)
);

export const walletRoutes = router;
