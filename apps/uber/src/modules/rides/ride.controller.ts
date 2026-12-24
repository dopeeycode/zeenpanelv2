import crypto from 'crypto';
import { Request, Response } from 'express';
import { rideService } from './ride.service';
import { UberApiError } from '../../integrations/uber/client/uber-client';
import { getAuthenticatedUserId } from '../../middlewares/auth.middleware';
import { logger } from '../../core/logger';
import { RideStatus } from '@prisma/client';

export class RideController {
  private handleError(res: Response, err: any, action: string) {
    if (err instanceof UberApiError) {
      const status = err.statusCode || 500;
      logger.warn(
        {
          action,
          statusCode: status,
          code: err.code,
        },
        `[RideController] Erro na API oficial da Uber durante: ${action}`
      );

      if (status === 429) {
        return res.status(429).json({
          error: 'RATE_LIMITED',
          message: 'Limite de requisições excedido junto à Uber. Tente novamente mais tarde.',
        });
      }

      return res.status(status).json({
        error: err.code || 'UBER_API_ERROR',
        message: err.message,
        details: err.details,
      });
    }

    const customStatus = err.statusCode || 400;
    const refusalDetails = err?.details;
    logger.warn(
      {
        action,
        error: err.message,
        refusalKind: refusalDetails?.kind,
        actionCode: refusalDetails?.actionCode,
        errorKey: refusalDetails?.errorKey,
        errorCode: refusalDetails?.errorCode,
        triggeredRuleIds: refusalDetails?.triggeredRuleIds,
      },
      `[RideController] Falha operacional: ${action}`
    );

    // Código estável para o painel distinguir recusa-de-risco vs. erro técnico de payload.
    const errorCode =
      refusalDetails?.kind === 'risk'
        ? 'UBER_RISK_REFUSAL'
        : refusalDetails?.kind === 'payment_action'
          ? 'UBER_PAYMENT_ACTION_REQUIRED'
          : err.name || 'BAD_REQUEST';

    return res.status(customStatus).json({
      error: errorCode,
      message: err.message || 'Erro ao processar solicitação de corrida.',
      ...(refusalDetails ? { uberRefusal: refusalDetails } : {}),
    });
  }

  /**
   * Resolve o token oficial de compartilhamento retornado pela Uber.
   * Não utiliza NENHUM fallback sintético.
   */
  private resolveShareToken(ride: any): string | null {
    if (ride.shareToken && typeof ride.shareToken === 'string' && ride.shareToken.length >= 6) {
      return ride.shareToken;
    }
    if (ride.share_token && typeof ride.share_token === 'string' && ride.share_token.length >= 6) {
      return ride.share_token;
    }
    if (Array.isArray(ride.events)) {
      for (const ev of ride.events) {
        if (ev?.payload && typeof ev.payload === 'object') {
          const t = (ev.payload as any).shareToken || (ev.payload as any).share_token;
          if (t && typeof t === 'string' && t.length >= 6) {
            return t;
          }
        }
      }
    }
    return null;
  }

  /**
   * Sanitiza o objeto Ride retornado para garantir zero vazamento de segredos
   * e inclui os dados reais de motorista, veículo e links oficiais da Uber.
   */
  private sanitizeRide(ride: any) {
    if (!ride) return null;
    const { account, ...sanitized } = ride;
    const shareToken = this.resolveShareToken(ride);
    const shareUrl = ride.shareUrl || (shareToken ? `https://trip.uber.com/${shareToken}` : null);
    const shareDirectUrl = shareToken ? `https://m.uber.com/go/share?share_token=${shareToken}` : null;

    const driver = ride.driverName
      ? {
          name: ride.driverName,
          rating: ride.driverRating || null,
          picture_url: ride.driverPictureUrl || null,
          securityPin: ride.securityPin || null,
        }
      : (ride.driver || null);

    const vehicle = ride.vehiclePlate
      ? {
          model: ride.vehicleModel || null,
          plate: ride.vehiclePlate,
          color: ride.vehicleColor || null,
        }
      : (ride.vehicle || null);

    const accountData = account
      ? {
          id: account.id,
          nome: [account.firstName, account.lastName].filter(Boolean).join(' ').trim() || (account.email ? account.email.split('@')[0] : 'Conta Uber'),
          email: account.email,
          phone: account.phone,
        }
      : undefined;

    return {
      ...sanitized,
      shareToken,
      shareUrl,
      shareDirectUrl,
      driver,
      vehicle,
      account: accountData,
    };
  }

  /**
   * POST /api/v1/rides — Solicita uma nova corrida.
   */
  async requestRide(req: Request, res: Response) {
    try {
      const userId = await getAuthenticatedUserId(req);
      const {
        accountId,
        productId,
        productTier,
        fareId,
        originAddress,
        originLat,
        originLng,
        destinationAddress,
        destinationLat,
        destinationLng,
        paymentMethodId,
        seatCount,
        startNickname,
        endNickname,
        engineType,
        stops,
        riderName,
        riderPhone,
        isForGuest,
      } = req.body;

      if (!accountId) {
        return res.status(400).json({
          error: 'MISSING_FIELDS',
          message: 'Parâmetro obrigatório ausente: accountId.',
        });
      }

      // Resolve coordenadas automaticamente se forem enviadas apenas strings de endereço
      let resolvedOriginLat = originLat !== undefined ? Number(originLat) : undefined;
      let resolvedOriginLng = originLng !== undefined ? Number(originLng) : undefined;
      let resolvedDestLat = destinationLat !== undefined ? Number(destinationLat) : undefined;
      let resolvedDestLng = destinationLng !== undefined ? Number(destinationLng) : undefined;

      if (resolvedOriginLat === undefined || resolvedOriginLng === undefined) {
        const coords = await rideService.resolveCoordinates(userId, accountId, originAddress || 'Aeroporto de Congonhas (CGH)', true);
        resolvedOriginLat = coords.latitude;
        resolvedOriginLng = coords.longitude;
      }

      if (resolvedDestLat === undefined || resolvedDestLng === undefined) {
        const coords = await rideService.resolveCoordinates(userId, accountId, destinationAddress || 'Av. Paulista, 1000 - Bela Vista, SP', false);
        resolvedDestLat = coords.latitude;
        resolvedDestLng = coords.longitude;
      }

      // Resolve coordenadas das paradas intermediárias se enviadas
      let resolvedStops: Array<{ address: string; lat?: number; lng?: number }> | undefined = undefined;
      let stopsCoords: Array<{ latitude: number; longitude: number }> | undefined = undefined;
      if (Array.isArray(stops) && stops.length > 0) {
        resolvedStops = [];
        stopsCoords = [];
        for (const s of stops) {
          let lat = s.lat !== undefined ? Number(s.lat) : (s.latitude !== undefined ? Number(s.latitude) : undefined);
          let lng = s.lng !== undefined ? Number(s.lng) : (s.longitude !== undefined ? Number(s.longitude) : undefined);
          if ((lat === undefined || lng === undefined) && s.address) {
            const coords = await rideService.resolveCoordinates(userId, accountId, s.address, false);
            lat = coords.latitude;
            lng = coords.longitude;
          }
          resolvedStops.push({ address: s.address || 'Parada', lat, lng });
          if (lat !== undefined && lng !== undefined) {
            stopsCoords.push({ latitude: lat, longitude: lng });
          }
        }
      }

      // Resolução de Upfront Fare
      let resolvedFareId = fareId;
      let resolvedProductId = productId || 'prod_uberx';

      if (!resolvedFareId) {
        const estimates = await rideService.getFareEstimates(
          userId,
          accountId,
          { latitude: resolvedOriginLat, longitude: resolvedOriginLng },
          { latitude: resolvedDestLat, longitude: resolvedDestLng },
          stopsCoords,
          Boolean(isForGuest)
        );

        if (estimates.length > 0) {
          const chosen = estimates.find((e) => e.product_id === productId) || estimates[0];
          resolvedFareId = chosen.fare_id;
          resolvedProductId = chosen.product_id;
        }
      }

      const ride = await rideService.requestRide(userId, {
        accountId,
        productId: resolvedProductId,
        fareId: resolvedFareId,
        originAddress: originAddress || 'Aeroporto de Congonhas (CGH)',
        originLat: resolvedOriginLat,
        originLng: resolvedOriginLng,
        destinationAddress: destinationAddress || 'Av. Paulista, 1000 - Bela Vista, SP',
        destinationLat: resolvedDestLat,
        destinationLng: resolvedDestLng,
        paymentMethodId,
        seatCount: seatCount ? Number(seatCount) : undefined,
        startNickname,
        endNickname,
        engineType: engineType || 'V2',
        stops: resolvedStops,
        riderName,
        riderPhone,
        isForGuest: Boolean(isForGuest),
      });

      const sanitizedRide = this.sanitizeRide(ride);

      return res.status(202).json({
        message: 'Corrida solicitada com sucesso.',
        ride: sanitizedRide,
        debug: {
          engineType: engineType || 'V2',
          uberRequestId: ride.uberRequestId,
          status: ride.status,
          providerStatus: ride.providerStatus,
          shareToken: sanitizedRide?.shareToken,
          shareUrl: sanitizedRide?.shareUrl,
          shareDirectUrl: sanitizedRide?.shareDirectUrl,
          dispatchedAt: new Date().toISOString(),
          requestPayload: {
            accountId,
            productId: resolvedProductId,
            fareId: resolvedFareId,
            origin: { address: originAddress, lat: resolvedOriginLat, lng: resolvedOriginLng },
            destination: { address: destinationAddress, lat: resolvedDestLat, lng: resolvedDestLng },
            paymentMethodId,
          },
          uberResponse: {
            request_id: ride.uberRequestId,
            status: ride.providerStatus,
            driverName: ride.driverName,
            vehicleModel: ride.vehicleModel,
            vehiclePlate: ride.vehiclePlate,
            etaMinutes: ride.etaMinutes,
          },
        },
      });
    } catch (err: any) {
      return this.handleError(res, err, 'requestRide');
    }
  }

  /**
   * GET /api/v1/rides — Lista corridas com paginação e isolamento de tenant.
   */
  async listRides(req: Request, res: Response) {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { accountId, status, limit, offset } = req.query;

      const result = await rideService.listRides(userId, {
        accountId: accountId as string,
        status: status as RideStatus,
        limit: limit ? Number(limit) : undefined,
        offset: offset ? Number(offset) : undefined,
      });

      return res.json({
        total: result.total,
        limit: result.limit,
        offset: result.offset,
        rides: result.rides.map((r) => this.sanitizeRide(r)),
      });
    } catch (err: any) {
      return this.handleError(res, err, 'listRides');
    }
  }

  /**
   * GET /api/v1/rides/metrics — Métricas consolidadas reais de corridas (Faturado, Concluídas, Em Andamento).
   */
  async getRideMetrics(req: Request, res: Response) {
    try {
      const userId = await getAuthenticatedUserId(req);
      const metrics = await rideService.getRideMetrics(userId);
      return res.json(metrics);
    } catch (err: any) {
      return this.handleError(res, err, 'getRideMetrics');
    }
  }

  /**
   * GET /api/v1/rides/:id — Consulta detalhes de uma corrida específica.
   */
  async getRide(req: Request, res: Response) {
    try {
      const userId = await getAuthenticatedUserId(req);
      const ride = await rideService.getRide(userId, req.params.id);

      return res.json({
        ride: this.sanitizeRide(ride),
      });
    } catch (err: any) {
      return this.handleError(res, err, 'getRide');
    }
  }

  /**
   * POST /api/v1/rides/:id/refresh — Sincroniza estado em tempo real da Uber para o banco INDEX.
   */
  async refreshRide(req: Request, res: Response) {
    try {
      const userId = await getAuthenticatedUserId(req);
      const updatedRide = await rideService.refreshRide(userId, req.params.id);

      return res.json({
        message: 'Corrida sincronizada com sucesso.',
        ride: this.sanitizeRide(updatedRide),
      });
    } catch (err: any) {
      return this.handleError(res, err, 'refreshRide');
    }
  }

  /**
   * POST /api/v1/rides/:id/cancel — Cancela corrida ativa na Uber e atualiza estado local.
   */
  async cancelRide(req: Request, res: Response) {
    try {
      const userId = await getAuthenticatedUserId(req);
      const cancelledRide = await rideService.cancelRide(userId, req.params.id);

      return res.json({
        message: 'Corrida cancelada com sucesso.',
        ride: this.sanitizeRide(cancelledRide),
      });
    } catch (err: any) {
      return this.handleError(res, err, 'cancelRide');
    }
  }

  /**
   * POST /api/v1/rides/estimates — Obtém cotações em tempo real com identificadores vinculantes (Upfront Fare).
   */
  async getFareEstimates(req: Request, res: Response) {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { accountId, pickup, destination, originAddress, destinationAddress, stops, isForGuest } = req.body;

      if (!accountId) {
        return res.status(400).json({ error: 'BAD_REQUEST', message: 'accountId é obrigatório.' });
      }

      let pickupCoords = pickup;
      let destinationCoords = destination;

      if (!pickupCoords && originAddress) {
        pickupCoords = await rideService.resolveCoordinates(userId, accountId, originAddress, true);
      } else if (typeof pickup === 'string') {
        pickupCoords = await rideService.resolveCoordinates(userId, accountId, pickup, true);
      }

      if (!destinationCoords && destinationAddress) {
        destinationCoords = await rideService.resolveCoordinates(userId, accountId, destinationAddress, false);
      } else if (typeof destination === 'string') {
        destinationCoords = await rideService.resolveCoordinates(userId, accountId, destination, false);
      }

      if (!pickupCoords || !destinationCoords) {
        return res.status(400).json({ error: 'BAD_REQUEST', message: 'pickup e destination (ou originAddress e destinationAddress) são obrigatórios.' });
      }

      // Resolve coordenadas das paradas intermediárias se fornecidas
      let resolvedStops: Array<{ address: string; lat?: number; lng?: number }> | undefined = undefined;
      let stopsCoords: Array<{ latitude: number; longitude: number }> | undefined = undefined;
      if (Array.isArray(stops) && stops.length > 0) {
        resolvedStops = [];
        stopsCoords = [];
        for (const s of stops) {
          let lat = s.lat !== undefined ? Number(s.lat) : (s.latitude !== undefined ? Number(s.latitude) : undefined);
          let lng = s.lng !== undefined ? Number(s.lng) : (s.longitude !== undefined ? Number(s.longitude) : undefined);
          if ((lat === undefined || lng === undefined) && s.address) {
            const coords = await rideService.resolveCoordinates(userId, accountId, s.address, false);
            lat = coords.latitude;
            lng = coords.longitude;
          }
          resolvedStops.push({ address: s.address || 'Parada', lat, lng });
          if (lat !== undefined && lng !== undefined) {
            stopsCoords.push({ latitude: lat, longitude: lng });
          }
        }
      }

      const estimates = await rideService.getFareEstimates(
        userId,
        accountId,
        pickupCoords,
        destinationCoords,
        stopsCoords,
        Boolean(isForGuest)
      );

      return res.json({
        estimates,
        pickup: pickupCoords,
        destination: destinationCoords,
        stops: resolvedStops,
      });
    } catch (err: any) {
      return this.handleError(res, err, 'getFareEstimates');
    }
  }

  /**
   * POST /api/v1/rides/places — Busca e autocompleta locais através da Uber Places API.
   */
  async searchPlaces(req: Request, res: Response) {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { accountId, query, latitude, longitude } = req.body;

      if (!accountId || !query) {
        return res.status(400).json({ error: 'BAD_REQUEST', message: 'accountId e query são obrigatórios.' });
      }

      const locations = await rideService.searchPlaces(userId, accountId, query, latitude, longitude);
      return res.json({ locations });
    } catch (err: any) {
      return this.handleError(res, err, 'searchPlaces');
    }
  }

  /**
   * POST /api/v1/rides/places/resolve — Resolve local por placeId/provider para coordenadas exatas.
   */
  async resolvePlace(req: Request, res: Response) {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { accountId, addressText, placeId, provider, isPickup } = req.body;

      if (!accountId || !addressText) {
        return res.status(400).json({ error: 'BAD_REQUEST', message: 'accountId e addressText são obrigatórios.' });
      }

      const location = await rideService.resolveCoordinates(
        userId,
        accountId,
        addressText,
        isPickup !== false,
        placeId,
        provider
      );
      return res.json({ location });
    } catch (err: any) {
      return this.handleError(res, err, 'resolvePlace');
    }
  }

  /**
   * GET /api/v1/rides/:id/share-link — Obtém o link assinado de compartilhamento público da corrida.
   */
  async getShareLink(req: Request, res: Response) {
    try {
      const userId = await getAuthenticatedUserId(req);
      const rideId = req.params.id;
      const result = await rideService.getRideShareLink(userId, rideId);
      return res.json(result);
    } catch (err: any) {
      return this.handleError(res, err, 'getShareLink');
    }
  }

  /**
   * GET /api/v1/rides/:id/chat — Lê o histórico de mensagens com o motorista em tempo real.
   */
  async getDriverChat(req: Request, res: Response) {
    try {
      const userId = await getAuthenticatedUserId(req);
      const rideId = req.params.id;
      const chat = await rideService.getDriverChat(userId, rideId);
      return res.json(chat);
    } catch (err: any) {
      return this.handleError(res, err, 'getDriverChat');
    }
  }

  /**
   * POST /api/v1/rides/:id/chat — Envia mensagem de texto em tempo real para o motorista parceiro.
   */
  async sendDriverChatMessage(req: Request, res: Response) {
    try {
      const userId = await getAuthenticatedUserId(req);
      const rideId = req.params.id;
      const { text, message } = req.body;
      const content = text || message;

      if (!content || !content.trim()) {
        return res.status(400).json({ error: 'BAD_REQUEST', message: 'Conteúdo da mensagem é obrigatório.' });
      }

      const result = await rideService.sendDriverChatMessage(userId, rideId, content.trim());
      return res.json(result);
    } catch (err: any) {
      return this.handleError(res, err, 'sendDriverChatMessage');
    }
  }
}

export const rideController = new RideController();
