import { Request, Response } from 'express';
import { getAuthenticatedUserId } from '../../../middlewares/auth.middleware';
import { uberRiderService } from './uber-rider.service';
import { UberApiError } from '../client/uber-client';
import { logger } from '../../../core/logger';

export class UberRiderController {
  /**
   * Trata erros lançados pelos serviços
   */
  private handleError(res: Response, error: any, contextMsg: string) {
    if (error instanceof UberApiError) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
        details: error.details,
      });
    }

    const errorMsg = error?.message || 'Erro interno no processamento.';
    const statusCode = errorMsg.includes('não encontrada ou não pertence') ? 404
      : errorMsg.includes('não possui autorização') ? 401
      : errorMsg.includes('inválid') || errorMsg.includes('obrigatório') ? 400
      : 500;

    logger.warn({ errorMsg, statusCode }, `[UberRiderController] ${contextMsg}`);

    return res.status(statusCode).json({
      success: false,
      error: errorMsg,
    });
  }

  /**
   * GET /me/:accountId
   * Consulta perfil do passageiro na Uber (sem sincronização automática)
   */
  async getProfile(req: Request, res: Response): Promise<any> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { accountId } = req.params;

      const profile = await uberRiderService.getProfile(userId, accountId);
      return res.status(200).json({
        success: true,
        data: profile,
      });
    } catch (error) {
      return this.handleError(res, error, 'Falha ao buscar perfil na Uber.');
    }
  }

  /**
   * POST /sync/:accountId
   * Sincronização explícita do perfil do passageiro
   */
  async syncProfile(req: Request, res: Response): Promise<any> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { accountId } = req.params;

      const result = await uberRiderService.syncProfile(userId, accountId);
      return res.status(200).json({
        success: true,
        message: 'Perfil sincronizado com sucesso.',
        data: {
          profile: result.profile,
          account: {
            id: result.updatedAccount.id,
            firstName: result.updatedAccount.firstName,
            lastName: result.updatedAccount.lastName,
            lastSyncedAt: result.updatedAccount.lastSyncedAt,
          },
        },
      });
    } catch (error) {
      return this.handleError(res, error, 'Falha na sincronização do perfil.');
    }
  }

  /**
   * GET /products/:accountId?latitude=...&longitude=...
   * Lista produtos e categorias disponíveis para as coordenadas informadas
   */
  async listProducts(req: Request, res: Response): Promise<any> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { accountId } = req.params;
      const latitude = parseFloat(req.query.latitude as string);
      const longitude = parseFloat(req.query.longitude as string);

      if (isNaN(latitude) || isNaN(longitude)) {
        return res.status(400).json({
          success: false,
          error: 'Parâmetros "latitude" e "longitude" numéricos são obrigatórios.',
        });
      }

      const result = await uberRiderService.listProducts(userId, accountId, { latitude, longitude });
      return res.status(200).json({
        success: true,
        notice: result.notice,
        data: result.products,
      });
    } catch (error) {
      return this.handleError(res, error, 'Falha ao listar produtos da Uber.');
    }
  }

  /**
   * GET /products/:accountId/:productId
   * Detalhes de um produto específico
   */
  async getProduct(req: Request, res: Response): Promise<any> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { accountId, productId } = req.params;

      const product = await uberRiderService.getProduct(userId, accountId, productId);
      return res.status(200).json({
        success: true,
        data: product,
      });
    } catch (error) {
      return this.handleError(res, error, 'Falha ao consultar detalhes do produto.');
    }
  }

  /**
   * GET /estimates/time/:accountId?start_latitude=...&start_longitude=...&product_id=...
   * Estimativas de tempo de chegada (ETA)
   */
  async getTimeEstimates(req: Request, res: Response): Promise<any> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { accountId } = req.params;
      const start_latitude = parseFloat(req.query.start_latitude as string);
      const start_longitude = parseFloat(req.query.start_longitude as string);
      const product_id = req.query.product_id as string | undefined;

      if (isNaN(start_latitude) || isNaN(start_longitude)) {
        return res.status(400).json({
          success: false,
          error: 'Parâmetros "start_latitude" e "start_longitude" são obrigatórios.',
        });
      }

      const estimates = await uberRiderService.getTimeEstimates(userId, accountId, {
        start_latitude,
        start_longitude,
        product_id,
      });

      return res.status(200).json({
        success: true,
        data: estimates,
      });
    } catch (error) {
      return this.handleError(res, error, 'Falha ao consultar estimativas de tempo.');
    }
  }

  /**
   * GET /estimates/price/:accountId?start_latitude=...&start_longitude=...&end_latitude=...&end_longitude=...&seat_count=...
   * Faixas de preço e duração/distância
   */
  async getPriceEstimates(req: Request, res: Response): Promise<any> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { accountId } = req.params;
      const start_latitude = parseFloat(req.query.start_latitude as string);
      const start_longitude = parseFloat(req.query.start_longitude as string);
      const end_latitude = parseFloat(req.query.end_latitude as string);
      const end_longitude = parseFloat(req.query.end_longitude as string);
      const seat_count = req.query.seat_count ? parseInt(req.query.seat_count as string, 10) : undefined;

      if (isNaN(start_latitude) || isNaN(start_longitude) || isNaN(end_latitude) || isNaN(end_longitude)) {
        return res.status(400).json({
          success: false,
          error: 'Parâmetros "start_latitude", "start_longitude", "end_latitude" e "end_longitude" são obrigatórios.',
        });
      }

      const estimates = await uberRiderService.getPriceEstimates(userId, accountId, {
        start_latitude,
        start_longitude,
        end_latitude,
        end_longitude,
        seat_count,
      });

      return res.status(200).json({
        success: true,
        data: estimates,
      });
    } catch (error) {
      return this.handleError(res, error, 'Falha ao consultar estimativas de preço.');
    }
  }

  /**
   * POST /estimates/fare/:accountId
   * Cotação oficial vinculante Upfront Fare (emite fare_id temporário)
   */
  async estimateFare(req: Request, res: Response): Promise<any> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { accountId } = req.params;
      const body = req.body;

      if (!body || !body.product_id) {
        return res.status(400).json({
          success: false,
          error: 'Campo "product_id" é obrigatório no corpo da requisição.',
        });
      }

      const fareQuote = await uberRiderService.estimateFare(userId, accountId, body);
      return res.status(200).json({
        success: true,
        data: fareQuote,
      });
    } catch (error) {
      return this.handleError(res, error, 'Falha na cotação oficial da tarifa.');
    }
  }

  /**
   * GET /payment-methods/:accountId
   * Lista métodos de pagamento cadastrados pelo usuário na Uber
   */
  async listPaymentMethods(req: Request, res: Response): Promise<any> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { accountId } = req.params;

      const methods = await uberRiderService.listPaymentMethods(userId, accountId);
      return res.status(200).json({
        success: true,
        data: methods,
      });
    } catch (error) {
      return this.handleError(res, error, 'Falha ao listar métodos de pagamento.');
    }
  }
}

export const uberRiderController = new UberRiderController();
