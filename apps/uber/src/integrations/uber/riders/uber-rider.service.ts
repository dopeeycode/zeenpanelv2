import { prisma } from '../../../config/database';
import { uberClient, UberApiError } from '../client/uber-client';
import { logger } from '../../../core/logger';
import {
  UberUserProfile,
  UberProduct,
  UberProductsQuery,
  UberTimeEstimate,
  UberTimeEstimatesQuery,
  UberPriceEstimate,
  UberPriceEstimatesQuery,
  UberFareEstimateRequestBody,
  UberFareEstimateResponse,
  UberPaymentMethodsResponse,
} from './types';
import { fareQuoteStore } from '../../../modules/rides/fare-quote.store';

export class UberRiderService {
  /**
   * Valida se a conta existe, pertence ao usuário autenticado (Anti-IDOR/BOLA)
   * e possui credencial OAuth válida associada.
   */
  async validateAccountOwnershipAndAuth(userId: string, accountId: string) {
    if (!userId) {
      throw new Error('Usuário autenticado não fornecido.');
    }
    if (!accountId) {
      throw new Error('ID da conta Uber não fornecido.');
    }

    const account = await prisma.account.findFirst({
      where: {
        id: accountId,
        userId,
      },
      include: {
        oauthCredential: true,
      },
    });

    if (!account) {
      logger.warn(
        { userId, accountId },
        '[UberRiderService] Tentativa de acesso a conta inexistente ou de outro operador.'
      );
      throw new Error('Conta não encontrada ou não pertence ao usuário autenticado.');
    }

    if (!account.oauthCredential) {
      throw new Error('Conta Uber não possui autorização OAuth ativa. Conecte a conta primeiro.');
    }

    return account;
  }

  /**
   * Valida latitude e longitude.
   */
  private validateCoordinates(lat: number, lng: number, label = 'Coordenadas') {
    if (typeof lat !== 'number' || isNaN(lat) || lat < -90 || lat > 90) {
      throw new Error(`${label}: Latitude inválida (${lat}). Deve estar entre -90 e 90.`);
    }
    if (typeof lng !== 'number' || isNaN(lng) || lng < -180 || lng > 180) {
      throw new Error(`${label}: Longitude inválida (${lng}). Deve estar entre -180 e 180.`);
    }
  }

  /**
   * 1. GET /v1.2/me — Perfil do passageiro na Uber.
   * ⚠️ REGRA ESPECÍFICA: /me não altera dados locais automaticamente sem uma operação explícita.
   */
  async getProfile(userId: string, accountId: string): Promise<UberUserProfile> {
    await this.validateAccountOwnershipAndAuth(userId, accountId);
    return uberClient.getProfile(accountId);
  }

  /**
   * Sincronização explícita do perfil do passageiro na conta local.
   */
  async syncProfile(userId: string, accountId: string): Promise<{ profile: UberUserProfile; updatedAccount: any }> {
    const account = await this.validateAccountOwnershipAndAuth(userId, accountId);
    const profile = await uberClient.getProfile(accountId);

    const updatedAccount = await prisma.account.update({
      where: { id: account.id },
      data: {
        firstName: profile.first_name || account.firstName,
        lastName: profile.last_name || account.lastName,
        lastSyncedAt: new Date(),
      },
    });

    // Registra log de auditoria
    await prisma.auditLog.create({
      data: {
        userId,
        accountId: account.id,
        action: 'UBER_PROFILE_SYNCED',
        details: {
          rider_id: profile.rider_id,
          email: profile.email,
        },
      },
    });

    logger.info(
      { userId, accountId, rider_id: profile.rider_id },
      '[UberRiderService] Perfil do passageiro sincronizado com sucesso.'
    );

    return { profile, updatedAccount };
  }

  /**
   * 2. GET /v1.2/products — Lista produtos para a coordenada informada.
   * ⚠️ REGRA ESPECÍFICA: Retorna produtos da região, não garantia de disponibilidade em tempo real.
   */
  async listProducts(userId: string, accountId: string, query: UberProductsQuery): Promise<{ products: UberProduct[]; notice: string }> {
    await this.validateAccountOwnershipAndAuth(userId, accountId);
    this.validateCoordinates(query.latitude, query.longitude, 'Origem');

    const products = await uberClient.listProducts(accountId, query);
    return {
      products,
      notice: 'Catálogo de produtos da região informada. Não representa garantia de disponibilidade em tempo real.',
    };
  }

  /**
   * 3. GET /v1.2/products/{product_id} — Detalhes de um produto específico.
   */
  async getProduct(userId: string, accountId: string, productId: string): Promise<UberProduct> {
    await this.validateAccountOwnershipAndAuth(userId, accountId);
    if (!productId || typeof productId !== 'string') {
      throw new Error('ID do produto não fornecido.');
    }
    return uberClient.getProduct(accountId, productId);
  }

  /**
   * 4. GET /v1.2/estimates/time — Estimativas de tempo (ETA) em segundos.
   */
  async getTimeEstimates(userId: string, accountId: string, query: UberTimeEstimatesQuery): Promise<UberTimeEstimate[]> {
    await this.validateAccountOwnershipAndAuth(userId, accountId);
    this.validateCoordinates(query.start_latitude, query.start_longitude, 'Origem');

    return uberClient.getTimeEstimates(accountId, query);
  }

  /**
   * 5. GET /v1.2/estimates/price — Faixas de preço e duração/distância.
   */
  async getPriceEstimates(userId: string, accountId: string, query: UberPriceEstimatesQuery): Promise<UberPriceEstimate[]> {
    await this.validateAccountOwnershipAndAuth(userId, accountId);
    this.validateCoordinates(query.start_latitude, query.start_longitude, 'Origem');
    this.validateCoordinates(query.end_latitude, query.end_longitude, 'Destino');

    return uberClient.getPriceEstimates(accountId, query);
  }

  /**
   * 6. POST /v1.2/requests/estimate — Cotação oficial vinculante Upfront Fare.
   * ⚠️ REGRA ESPECÍFICA: fare_id deve ser tratado como temporário e sua expiração validada.
   */
  async estimateFare(userId: string, accountId: string, body: UberFareEstimateRequestBody): Promise<UberFareEstimateResponse & { isExpired: boolean; validForSeconds: number }> {
    await this.validateAccountOwnershipAndAuth(userId, accountId);

    if (!body.product_id) {
      throw new Error('product_id é obrigatório para cotação de tarifa.');
    }

    if (body.start_latitude !== undefined && body.start_longitude !== undefined) {
      this.validateCoordinates(body.start_latitude, body.start_longitude, 'Origem');
    }
    if (body.end_latitude !== undefined && body.end_longitude !== undefined) {
      this.validateCoordinates(body.end_latitude, body.end_longitude, 'Destino');
    }

    const response = await uberClient.estimateRide(accountId, body);

    // Valida e calcula expiração temporária do fare_id
    const fareId = response.fare?.fare_id || response.fare_id;
    const expiresAt = response.expires_at || response.fare?.expires_at || 0;
    const nowInSeconds = Math.floor(Date.now() / 1000);
    const validForSeconds = expiresAt > nowInSeconds ? expiresAt - nowInSeconds : 0;
    const isExpired = validForSeconds <= 0;

    // Registra a cotação no FareQuoteStore temporário para futura validação rígida no RideService
    if (fareId && expiresAt > 0) {
      fareQuoteStore.saveQuote({
        fareId,
        accountId,
        userId,
        productId: body.product_id,
        expiresAt,
        fareEstimate: response.fare?.value,
        currency: response.fare?.currency_code || 'BRL',
        startLatitude: body.start_latitude ?? 0,
        startLongitude: body.start_longitude ?? 0,
        endLatitude: body.end_latitude ?? 0,
        endLongitude: body.end_longitude ?? 0,
        createdAt: Date.now(),
      });
    }

    return {
      ...response,
      isExpired,
      validForSeconds,
    };
  }

  /**
   * 7. GET /v1.2/payment-methods — Lista métodos de pagamento oficiais.
   * ⚠️ REGRA ESPECÍFICA: NUNCA armazenar PAN/CVV. Apenas metadados oficiais retornados.
   */
  async listPaymentMethods(userId: string, accountId: string): Promise<UberPaymentMethodsResponse> {
    await this.validateAccountOwnershipAndAuth(userId, accountId);

    const cred = await prisma.oAuthCredential.findUnique({ where: { accountId } });
    if (cred?.tokenType === 'WebSession') {
      const dbMethods = await prisma.paymentMethod.findMany({
        where: { accountId },
        orderBy: { isDefault: 'desc' },
      });
      return {
        payment_methods: dbMethods.map((m) => ({
          payment_method_id: m.uberPaymentMethodId,
          type: m.type || 'credit_card',
          description: `${m.cardBrand || 'Card'} **** ${m.cardLastFour || ''}`.trim(),
        })),
        last_used: dbMethods[0]?.uberPaymentMethodId,
      };
    }

    return uberClient.listPaymentMethods(accountId);
  }
}

export const uberRiderService = new UberRiderService();
