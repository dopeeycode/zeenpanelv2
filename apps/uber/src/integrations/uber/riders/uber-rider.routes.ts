import { Router } from 'express';
import { uberRiderController } from './uber-rider.controller';
import { requireApiKey, requireAuth } from '../../../middlewares/auth.middleware';

const router = Router();

// 1. Proteção de perímetro via API Key
router.use(requireApiKey);

// 2. Proteção de identidade / tenancy via JWT Bearer (todas as operações exigem operador autenticado)
router.use(requireAuth);

// GET /api/v1/uber/riders/me/:accountId
router.get('/me/:accountId', (req, res) => uberRiderController.getProfile(req, res));

// POST /api/v1/uber/riders/sync/:accountId
router.post('/sync/:accountId', (req, res) => uberRiderController.syncProfile(req, res));

// GET /api/v1/uber/riders/products/:accountId
router.get('/products/:accountId', (req, res) => uberRiderController.listProducts(req, res));

// GET /api/v1/uber/riders/products/:accountId/:productId
router.get('/products/:accountId/:productId', (req, res) => uberRiderController.getProduct(req, res));

// GET /api/v1/uber/riders/estimates/time/:accountId
router.get('/estimates/time/:accountId', (req, res) => uberRiderController.getTimeEstimates(req, res));

// GET /api/v1/uber/riders/estimates/price/:accountId
router.get('/estimates/price/:accountId', (req, res) => uberRiderController.getPriceEstimates(req, res));

// POST /api/v1/uber/riders/estimates/fare/:accountId
router.post('/estimates/fare/:accountId', (req, res) => uberRiderController.estimateFare(req, res));

// GET /api/v1/uber/riders/payment-methods/:accountId
router.get('/payment-methods/:accountId', (req, res) => uberRiderController.listPaymentMethods(req, res));

export default router;
