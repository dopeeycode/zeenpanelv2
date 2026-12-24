import crypto from 'crypto';
import { prisma } from '../../config/database';
import { config } from '../../config/env';
import { logger } from '../../core/logger';
import { rideService } from '../rides/ride.service';
import { realtimeService } from '../realtime/realtime.service';
import { UberWebhookPayload, WebhookProcessResult } from './uber-webhook.types';
import { RideStatus, Prisma } from '@prisma/client';

/**
 * Matriz de precedência para evitar que eventos fora de ordem regridam o status da corrida.
 * Nível 50 representa estados terminais da corrida.
 */
const STATUS_PRECEDENCE: Record<string, number> = {
  processing: 10,
  accepted: 20,
  arriving: 30,
  in_progress: 40,
  completed: 50,
  driver_canceled: 50,
  rider_canceled: 50,
  no_drivers_available: 50,
};

export class UberWebhookService {
  // Controle de requisições simultâneas em voo para o mesmo event_id (anti-race condition)
  private inFlightEvents: Set<string> = new Set();

  /**
   * Valida a assinatura oficial enviada pela Uber via header X-Uber-Signature.
   * Utiliza HMAC SHA-256 sobre o raw body buffer e comparação timing-safe.
   * 
   * ⚠️ NUNCA loga client_secret, webhook_secret ou assinatura em texto puro.
   */
  verifySignature(rawBody: Buffer | string, signature: string | undefined): boolean {
    if (!signature || !rawBody) {
      return false;
    }

    const secret = process.env.UBER_WEBHOOK_SECRET || config.uber.clientSecret;
    if (!secret) {
      logger.error('[UberWebhookService] Secret para validação de webhook não configurado no ambiente.');
      return false;
    }

    try {
      const hmac = crypto.createHmac('sha256', secret);
      hmac.update(rawBody);
      const computedHex = hmac.digest('hex');

      const expectedBuf = Buffer.from(computedHex, 'utf8');
      const signatureBuf = Buffer.from(signature.trim(), 'utf8');

      if (expectedBuf.length !== signatureBuf.length) {
        return false;
      }

      return crypto.timingSafeEqual(expectedBuf, signatureBuf);
    } catch (err: any) {
      logger.warn({ error: err.message }, '[UberWebhookService] Erro ao validar assinatura HMAC da Uber.');
      return false;
    }
  }

  /**
   * Processa o evento oficial recebido da Uber com garantias de:
   * 1. Idempotência atômica via event_id no PostgreSQL.
   * 2. Proteção contra eventos fora de ordem (anti-stale).
   * 3. Atualização atômica do Ride Core + timeline (RideEvent).
   * 4. Emissão realtime via SSE estritamente para o operador proprietário da conta (Anti-IDOR).
   */
  async processWebhook(payload: UberWebhookPayload): Promise<WebhookProcessResult> {
    if (!payload || !payload.event_id || !payload.event_type || !payload.meta) {
      throw new Error('Payload do webhook inválido ou campos obrigatórios ausentes.');
    }

    const { event_id, event_time, event_type, meta } = payload;
    const resourceId = meta.resource_id;
    const newProviderStatus = (meta.status || '').toLowerCase().trim();
    const eventTimeDate = event_time ? new Date(event_time * 1000) : new Date();

    // 1. Proteção de Concorrência em Voo (in-memory mutex para o mesmo event_id)
    if (this.inFlightEvents.has(event_id)) {
      logger.info({ eventId: event_id }, '[UberWebhookService] Evento idêntico já em processamento concorrente. Retornando duplicate: true.');
      return {
        success: true,
        duplicate: true,
        stale: false,
        message: 'Evento duplicado em processamento concorrente.',
      };
    }
    this.inFlightEvents.add(event_id);

    try {
      logger.info(
        {
          eventId: event_id,
          eventType: event_type,
          resourceId,
          providerStatus: newProviderStatus,
        },
        '[UberWebhookService] Processando webhook oficial da Uber...'
      );

      // 2. Verificação de Idempotência: Checa se o event_id já foi registrado no banco
      const existingEvent = await prisma.webhookEvent.findUnique({
        where: { eventId: event_id },
      });

      if (existingEvent) {
        logger.info({ eventId: event_id }, '[UberWebhookService] Evento duplicado detectado e ignorado com sucesso (idempotência).');
        return {
          success: true,
          duplicate: true,
          stale: false,
          message: 'Evento duplicado já processado.',
        };
      }

    // 2. Localiza a Ride pelo uberRequestId
    const ride = await prisma.ride.findUnique({
      where: { uberRequestId: resourceId },
      include: { account: true },
    });

    if (!ride) {
      logger.warn(
        { resourceId, eventId: event_id },
        '[UberWebhookService] Nenhuma corrida encontrada no sistema para este resource_id.'
      );

      // Registra o evento de webhook para auditoria mesmo sem Ride associada
      await prisma.webhookEvent.upsert({
        where: { eventId: event_id },
        create: {
          eventId: event_id,
          eventType: event_type,
          resourceId,
          eventTime: eventTimeDate,
          processed: true,
          processedAt: new Date(),
          errorMessage: 'Ride não encontrada no banco local.',
          payload: payload as any,
        },
        update: {
          processed: true,
          processedAt: new Date(),
          errorMessage: 'Ride não encontrada no banco local.',
        },
      });

      return {
        success: true,
        duplicate: false,
        stale: false,
        message: 'Webhook registrado, porém nenhuma corrida correspondente foi localizada.',
      };
    }

    const currentProviderStatus = (ride.providerStatus || '').toLowerCase().trim();
    const currentPrecedence = STATUS_PRECEDENCE[currentProviderStatus] || 0;
    const newPrecedence = STATUS_PRECEDENCE[newProviderStatus] || 0;

    // 3. Verificação Anti-Stale / Out-of-Order
    // Se a corrida já está em estado terminal ou o novo status tem precedência inferior, não regride
    const isCurrentTerminal =
      ride.status === RideStatus.COMPLETED ||
      ride.status === RideStatus.CANCELLED ||
      ride.status === RideStatus.FAILED;

    const isStale = isCurrentTerminal || (currentPrecedence > newPrecedence && newPrecedence > 0);

    if (isStale) {
      logger.warn(
        {
          rideId: ride.id,
          currentStatus: ride.status,
          currentProviderStatus,
          rejectedProviderStatus: newProviderStatus,
          eventId: event_id,
        },
        '[UberWebhookService] Evento stale/fora de ordem detectado. Atualização de status da Ride bloqueada para evitar regressão.'
      );

      // Registra o evento como stale no banco sem alterar a Ride
      await prisma.webhookEvent.upsert({
        where: { eventId: event_id },
        create: {
          eventId: event_id,
          eventType: event_type,
          resourceId,
          eventTime: eventTimeDate,
          processed: true,
          processedAt: new Date(),
          stale: true,
          payload: payload as any,
        },
        update: {
          processed: true,
          processedAt: new Date(),
          stale: true,
        },
      });

      return {
        success: true,
        duplicate: false,
        stale: true,
        rideId: ride.id,
        previousStatus: ride.providerStatus,
        newStatus: newProviderStatus,
        message: 'Evento fora de ordem (stale). Status atual da corrida mantido intacto.',
      };
    }

    // 4. Mapeamento para status interno INDEX
    const newInternalStatus = rideService.mapUberStatusToInternal(newProviderStatus, ride.status);
    const isNowTerminal =
      newInternalStatus === RideStatus.COMPLETED ||
      newInternalStatus === RideStatus.CANCELLED ||
      newInternalStatus === RideStatus.FAILED;

    // 5. Transação Atômica no PostgreSQL (Ride + RideEvent + WebhookEvent)
    const updatedRide = await prisma.$transaction(async (tx) => {
      // Atualiza o registro da Ride
      const r = await tx.ride.update({
        where: { id: ride.id },
        data: {
          providerStatus: newProviderStatus,
          status: newInternalStatus,
          completedAt: isNowTerminal ? new Date() : ride.completedAt,
        },
      });

      // Registra novo evento na timeline da corrida (RideEvent) sanitizado
      await tx.rideEvent.create({
        data: {
          rideId: ride.id,
          status: newInternalStatus,
          payload: {
            eventType: event_type,
            providerStatus: newProviderStatus,
            eventId: event_id,
            source: 'UBER_WEBHOOK',
          },
        },
      });

      // Registra o WebhookEvent para garantia de idempotência futura
      await tx.webhookEvent.upsert({
        where: { eventId: event_id },
        create: {
          eventId: event_id,
          eventType: event_type,
          resourceId,
          eventTime: eventTimeDate,
          processed: true,
          processedAt: new Date(),
          stale: false,
          payload: {
            event_id,
            event_type,
            meta,
          } as any,
        },
        update: {
          processed: true,
          processedAt: new Date(),
          stale: false,
        },
      });

      return r;
    });

    logger.info(
      {
        rideId: updatedRide.id,
        oldStatus: ride.status,
        newStatus: updatedRide.status,
        providerStatus: updatedRide.providerStatus,
      },
      '[UberWebhookService] Ride atualizada com sucesso via Webhook oficial.'
    );

    // 6. Emissão Realtime via Event Bus para o SSE (estritamente para o operador proprietário)
    realtimeService.broadcastToUser(ride.account.userId, {
      type: 'ride.status_changed',
      data: {
        rideId: updatedRide.id,
        accountId: updatedRide.accountId,
        status: updatedRide.status,
        providerStatus: updatedRide.providerStatus,
        uberRequestId: updatedRide.uberRequestId,
        etaMinutes: updatedRide.etaMinutes,
        driver: updatedRide.driverName ? { name: updatedRide.driverName } : null,
        vehicle: updatedRide.vehiclePlate
          ? { model: updatedRide.vehicleModel, plate: updatedRide.vehiclePlate }
          : null,
        updatedAt: updatedRide.updatedAt.toISOString(),
      },
      timestamp: new Date().toISOString(),
    });

      return {
        success: true,
        duplicate: false,
        stale: false,
        rideId: updatedRide.id,
        previousStatus: ride.providerStatus,
        newStatus: newProviderStatus,
        message: 'Webhook processado e status da corrida atualizado com sucesso.',
      };
    } catch (err: any) {
      if (err.code === 'P2002' || err.message?.includes('Unique constraint failed')) {
        logger.info({ eventId: event_id }, '[UberWebhookService] Conflito único no banco (P2002): evento já registrado por transação paralela.');
        return {
          success: true,
          duplicate: true,
          stale: false,
          message: 'Evento duplicado já processado concorrentemente.',
        };
      }
      throw err;
    } finally {
      this.inFlightEvents.delete(event_id);
    }
  }
}

export const uberWebhookService = new UberWebhookService();
