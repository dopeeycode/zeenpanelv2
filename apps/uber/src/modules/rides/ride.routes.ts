import { Router } from 'express';
import { rideController } from './ride.controller';
import { requireApiKey, extractUserFromToken } from '../../middlewares/auth.middleware';

const router = Router();

// Todas as rotas de gerenciamento de corridas exigem API Key e extraem o operador INDEX
router.use(requireApiKey);
router.use(extractUserFromToken);

/**
 * POST /api/v1/rides/estimates
 * Cotação em tempo real com identificadores vinculantes (Upfront Fare)
 */
router.post('/estimates', (req, res) => rideController.getFareEstimates(req, res));

/**
 * POST /api/v1/rides/places
 * Busca e autocomplete de endereços (Uber Places)
 */
router.post('/places', (req, res) => rideController.searchPlaces(req, res));

/**
 * POST /api/v1/rides/places/resolve
 * Resolve local para coordenadas geográficas exatas
 */
router.post('/places/resolve', (req, res) => rideController.resolvePlace(req, res));

/**
 * POST /api/v1/rides
 * Solicita uma nova corrida via motor Uber (Web GraphQL ou API Oficial)
 */
router.post('/', (req, res) => rideController.requestRide(req, res));

/**
 * GET /api/v1/rides
 * Lista corridas do operador autenticado (respeitando tenancy)
 */
router.get('/', (req, res) => rideController.listRides(req, res));

/**
 * GET /api/v1/rides/metrics
 * Métricas consolidadas reais de corridas (faturado, concluídas, em andamento)
 */
router.get('/metrics', (req, res) => rideController.getRideMetrics(req, res));

/**
 * GET /api/v1/rides/:id
 * Consulta detalhes de uma corrida específica
 */
router.get('/:id', (req, res) => rideController.getRide(req, res));

/**
 * POST /api/v1/rides/:id/refresh
 * Sincroniza estado em tempo real da Uber
 */
router.post('/:id/refresh', (req, res) => rideController.refreshRide(req, res));

/**
 * POST /api/v1/rides/:id/cancel
 * Cancela corrida ativa na Uber e no banco local
 */
router.post('/:id/cancel', (req, res) => rideController.cancelRide(req, res));

/**
 * GET /api/v1/rides/:id/share-link
 * Obtém a URL pública assinada de compartilhamento em tempo real (ShareTrip)
 */
router.get('/:id/share-link', (req, res) => rideController.getShareLink(req, res));

/**
 * GET /api/v1/rides/:id/chat
 * Lê histórico de mensagens com o motorista parceiro (getThread)
 */
router.get('/:id/chat', (req, res) => rideController.getDriverChat(req, res));

/**
 * POST /api/v1/rides/:id/chat
 * Envia mensagem em tempo real para o motorista parceiro (sendTextMessage)
 */
router.post('/:id/chat', (req, res) => rideController.sendDriverChatMessage(req, res));

export default router;
