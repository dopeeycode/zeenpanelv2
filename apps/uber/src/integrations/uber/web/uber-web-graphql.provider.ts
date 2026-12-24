import crypto from 'crypto';
import { prisma } from '../../../config/database';
import { logger } from '../../../core/logger';
import { tokenCryptoService } from '../oauth/token-crypto.service';
import { fareQuoteStore } from '../../../modules/rides/fare-quote.store';
import { uberWebGraphQLClient, UberWebGraphQLClient, UberWebGraphQLError } from './uber-web-graphql.client';
import {
  WebProductItem,
  WebProductTier,
  TripRequestVariables,
  InputCoordinate,
  InputDestination,
  InputBounceGuest,
  NormalizedChatMessage,
  UberBounceGuestItem,
} from './graphql.types';
import {
  UberCreateRideRequestBody,
  UberRideResponse,
  UberRideDetailsResponse,
  UberFareEstimateResponse,
} from '../riders/types';
import { AccountSessionService } from '../../../modules/accounts/account-session.service';
import { uberWalletClient } from '../wallet/uber-wallet.client';

/**
 * VehicleViewId (vvid) por classificação de produto.
 * O cliente web da Uber NUNCA envia o `id` do produto como `vehicleView.id`:
 * o TripRequest oficial usa o `vehicleViewId` real (ex.: UberX = 10000498),
 * que o app obtém via `defaultVVID` da query Products / `upfrontFare.vehicleViewId`.
 */
const VEHICLE_VIEW_ID_BY_CLASSIFICATION: Record<string, number> = {
  UBERX: 10000498,
  COMFORT: 20022259,
  MOTO: 20037943,
  TAXI: 20037944,
};

const DEFAULT_VEHICLE_VIEW_ID = 10000498;

/**
 * Resolve o vehicleViewId real do produto.
 * Ordem de fidelidade:
 * 1. upfrontFare.vehicleViewId (meta oficial da cotação);
 * 2. prod.vehicleViewId (quando presente na resposta);
 * 3. mapa por productClassificationTypeName;
 * 4. defaultVVID da resposta de Products (mesma fonte usada pelo app web).
 */
function resolveVehicleViewId(
  prod: WebProductItem,
  fareMetaVehicleViewId: number | undefined,
  defaultVVID: number | undefined
): { vehicleViewId: number; source: string } {
  if (fareMetaVehicleViewId) {
    return { vehicleViewId: fareMetaVehicleViewId, source: 'fare.meta.upfrontFare.vehicleViewId' };
  }
  if (prod.vehicleViewId) {
    return { vehicleViewId: prod.vehicleViewId, source: 'prod.vehicleViewId' };
  }
  const classification = (prod.productClassificationTypeName || '').toUpperCase();
  const mapped = VEHICLE_VIEW_ID_BY_CLASSIFICATION[classification];
  if (mapped) {
    return { vehicleViewId: mapped, source: `classification:${classification}` };
  }
  if (defaultVVID) {
    return { vehicleViewId: defaultVVID, source: 'products.defaultVVID' };
  }
  return { vehicleViewId: DEFAULT_VEHICLE_VIEW_ID, source: 'fallback:default' };
}

/**
 * Erro de pré-condição de checkout (fail-fast).
 *
 * Ocorre quando o handshake de pré-checkout em payments.uber.com NÃO foi concluído
 * com sucesso (HTTP != 200 ou erro de rede). Nesse cenário o `checkoutSessionUUID`
 * NÃO foi registrado na infraestrutura de pagamentos da Uber: enviar um
 * `checkoutActionResult` montado localmente seria fabricar um resultado de checkout
 * — exatamente o que a Uber recusa com `rtapi.riders.pickup.checkout_actions_required`.
 *
 * NÃO é uma recusa de risco da Uber: é uma falha de pré-condição detectada localmente,
 * antes do TripRequest. Por isso não carrega `details` de recusa (para o painel não
 * classificar como `UBER_RISK_REFUSAL`).
 */
export class UberCheckoutPreconditionError extends Error {
  readonly statusCode: number = 502;
  readonly httpStatus?: number;
  readonly location?: string;
  readonly checkoutSessionUUID?: string;
  readonly paymentProfileUUID?: string;

  constructor(
    message: string,
    context: {
      httpStatus?: number;
      location?: string;
      checkoutSessionUUID?: string;
      paymentProfileUUID?: string;
    } = {}
  ) {
    super(message);
    this.name = 'UBER_CHECKOUT_PRECONDITION_FAILED';
    this.httpStatus = context.httpStatus;
    this.location = context.location;
    this.checkoutSessionUUID = context.checkoutSessionUUID;
    this.paymentProfileUUID = context.paymentProfileUUID;
  }
}

export class UberWebGraphQLProvider {
  private client: UberWebGraphQLClient;

  constructor(client: UberWebGraphQLClient = uberWebGraphQLClient) {
    this.client = client;
  }

  /**
   * Resgata a sessão autenticada de passageiro/corridas (riderCookies) vinculada à conta.
   */
  public async getCookiesForAccount(accountId: string): Promise<string> {
    const { riderCookies } = await this.getAccountSessionContext(accountId);
    return this.client.enrichCookiesWithTelemetry(riderCookies);
  }

  /**
   * Resgata os dois contextos autenticados (riderCookies para m.uber.com e walletCookies para payments.uber.com).
   * Prioriza a credencial com CookieJar persistida no PostgreSQL (oAuthCredential),
   * garantindo isolamento total na DB sem poluição de arquivos JSON locais.
   */
  public async getAccountSessionContext(
    accountId: string
  ): Promise<{ riderCookies: string; walletCookies: string; paymentsCookies: string }> {
    if (!accountId) {
      throw new Error('[UberWebGraphQLProvider] accountId é obrigatório.');
    }

    const credential = await prisma.oAuthCredential.findUnique({
      where: { accountId },
    });

    if (!credential) {
      throw new Error('Conta não possui credenciais ou sessão Uber vinculada.');
    }

    if (!credential.encryptionIv) {
      throw new Error('Metadados de criptografia da credencial corrompidos.');
    }

    try {
      const decrypted = tokenCryptoService.decrypt(
        credential.encryptedAccessToken,
        credential.encryptionIv
      );
      const riderCookies = AccountSessionService.getScopedCookies(decrypted, 'rider');
      const walletCookies = AccountSessionService.getScopedCookies(decrypted, 'wallet');
      const paymentsCookies = AccountSessionService.getScopedCookies(decrypted, 'payments');
      return { riderCookies, walletCookies, paymentsCookies };
    } catch (err: unknown) {
      logger.error({ accountId }, '[UberWebGraphQLProvider] Falha ao descriptografar cookies de sessão.');
      throw new Error('Falha ao decodificar sessão web da conta.');
    }
  }

  /**
   * Resolve o perfil pessoal do usuário (profileUUID/profileType) via wallet.uber.com/api/getProfiles.
   * O app web oficial envia profileUUID/profileType em Products e no TripRequest.
   */
  private async resolveUserProfiles(
    accountId: string,
    walletCookieString: string
  ): Promise<{ profileType?: string; profileUUID?: string }> {
    try {
      const userProfiles = await uberWalletClient.getProfiles(walletCookieString);
      if (!Array.isArray(userProfiles) || userProfiles.length === 0) {
        logger.warn(
          { accountId },
          '[UberWebGraphQLProvider] getProfiles não retornou perfis: profileUUID/profileType serão omitidos.'
        );
        return {};
      }
      const personal =
        userProfiles.find((p: any) => p.type === 'Personal' || p.isDefault) || userProfiles[0];
      if (!personal?.uuid) {
        logger.warn(
          { accountId },
          '[UberWebGraphQLProvider] Perfil sem uuid: profileUUID/profileType serão omitidos.'
        );
        return {};
      }
      return {
        profileUUID: personal.uuid,
        profileType: personal.type || 'Personal',
      };
    } catch (profileErr: unknown) {
      logger.warn(
        {
          error: profileErr instanceof Error ? profileErr.message : String(profileErr),
          accountId,
        },
        '[UberWebGraphQLProvider] Falha ao obter perfis do usuário (getProfiles).'
      );
      return {};
    }
  }

  /**
   * Persiste cookies renovados via auto-cura SSO no PostgreSQL preservando 100% intactos os walletCookies.
   */
  private async persistRefreshedCookies(accountId: string, refreshedCookies: string): Promise<void> {
    try {
      const cred = await prisma.oAuthCredential.findUnique({
        where: { accountId },
      });
      const currentDecrypted = (cred?.encryptedAccessToken && cred?.encryptionIv)
        ? tokenCryptoService.decrypt(cred.encryptedAccessToken, cred.encryptionIv)
        : '';
      const updatedPayload = AccountSessionService.mergeRefreshedCookies(
        currentDecrypted,
        'rider',
        refreshedCookies
      );
      const encrypted = tokenCryptoService.encrypt(updatedPayload);
      await prisma.oAuthCredential.update({
        where: { accountId },
        data: {
          encryptedAccessToken: encrypted.encrypted,
          encryptionIv: encrypted.iv,
          encryptionKeyId: encrypted.keyId,
          updatedAt: new Date(),
        },
      });
      logger.info({ accountId }, '[UberWebGraphQLProvider] Sessão de Rider atualizada via auto-cura SSO (Wallet preservado 100%).');
    } catch (err: unknown) {
      logger.warn(
        { error: err instanceof Error ? err.message : String(err), accountId },
        '[UberWebGraphQLProvider] Falha ao persistir cookies de Rider renovados no banco.'
      );
    }
  }

  /**
   * Executa a cotação vinculante de produtos (query Products) e registra no FareQuoteStore.
   */
  async getFareEstimates(
    accountId: string,
    userId: string,
    pickup: InputCoordinate,
    destination: InputCoordinate,
    stops?: Array<{ latitude: number; longitude: number }>,
    isForGuest?: boolean
  ): Promise<UberFareEstimateResponse[]> {
    const { riderCookies: rawRiderCookies, walletCookies } = await this.getAccountSessionContext(accountId);
    const cookies = this.client.enrichCookiesWithTelemetry(rawRiderCookies);

    // Perfil do usuário (profileUUID/profileType) — o app web envia esses campos
    // tanto na query Products quanto no TripRequest.
    const { profileType, profileUUID } = await this.resolveUserProfiles(
      accountId,
      walletCookies || rawRiderCookies
    );

    const paymentMethod = await prisma.paymentMethod.findFirst({
      where: { accountId },
      orderBy: { isDefault: 'desc' },
    });

    const paymentProfileUUID = paymentMethod?.uberPaymentMethodId || undefined;

    const destinationsList: InputCoordinate[] = [];
    if (stops && stops.length > 0) {
      for (const s of stops) {
        if (s.latitude !== undefined && s.longitude !== undefined) {
          destinationsList.push({ latitude: Number(s.latitude), longitude: Number(s.longitude) });
        }
      }
    }
    destinationsList.push(destination);

    let tiers: WebProductTier[];
    let defaultVVID: number | undefined;
    try {
      const productsResponse = await this.client.getProducts(
        cookies,
        {
          pickup,
          destinations: destinationsList,
          includeRecommended: false,
          isRiderCurrentUser: isForGuest ? false : true,
          payment: paymentProfileUUID
            ? {
                paymentProfileUUID,
                uberCashToggleOn: true,
                ...(profileType ? { profileType } : {}),
                ...(profileUUID ? { profileUUID } : {}),
              }
            : undefined,
          ...(paymentProfileUUID ? { paymentProfileUUID } : {}),
          ...(profileType ? { profileType } : {}),
          ...(profileUUID ? { profileUUID } : {}),
        },
        (refreshed) => this.persistRefreshedCookies(accountId, refreshed)
      );
      tiers = productsResponse.tiers;
      defaultVVID = productsResponse.defaultVVID;
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      if (
        paymentProfileUUID &&
        (errMsg.includes('IDENTITY_VERIFICATION') ||
          errMsg.includes('UVERIFY_RISK_GENERAL') ||
          errMsg.includes('PAYMENT_ERROR_FRAMEWORK') ||
          errMsg.includes('not found'))
      ) {
        logger.warn(
          { accountId, paymentProfileUUID, error: errMsg },
          '[UberWebGraphQLProvider] Cartão acionou checkpoint de risco/identidade (UVERIFY_RISK_GENERAL). Recorrendo a cotação geral sem método de pagamento...'
        );
        const fallbackResponse = await this.client.getProducts(
          cookies,
          {
            pickup,
            destinations: destinationsList,
            includeRecommended: false,
            isRiderCurrentUser: isForGuest ? false : true,
          },
          (refreshed) => this.persistRefreshedCookies(accountId, refreshed)
        );
        tiers = fallbackResponse.tiers;
        defaultVVID = fallbackResponse.defaultVVID;
      } else {
        throw err;
      }
    }

    const estimates: UberFareEstimateResponse[] = [];

    for (const tier of tiers) {
      for (const prod of tier.products) {
        const fareObj = prod.fares?.[0] || prod.fare;
        if (!fareObj || !fareObj.fare) continue;

        const cleanFareStr = fareObj.fare.replace(/[^\d.,]/g, '').replace(',', '.');
        const fareValue = parseFloat(cleanFareStr) || 0;
        if (fareValue <= 0) continue;

        let fareSessionUUID = fareObj.fareSessionUUID || undefined;
        let packageVariantUUID = fareObj.packageVariantUUID || undefined;
        let fareFlowUUID = fareObj.fareFlowUUID || undefined;
        let signature = fareObj.signature?.signature || undefined;
        let fareMetaVehicleViewId: number | undefined;

        if (fareObj.meta) {
          try {
            const parsedMeta = JSON.parse(fareObj.meta);
            fareSessionUUID = parsedMeta.fareSessionUUID || fareSessionUUID;
            packageVariantUUID = parsedMeta.fareRequestUUID || parsedMeta.pricingParams?.packageVariantUUID || packageVariantUUID;
            fareFlowUUID = parsedMeta.fareFlowUUID || fareFlowUUID;
            if (parsedMeta.upfrontFare?.signature?.signature) {
              signature = parsedMeta.upfrontFare.signature.signature;
            }
            const metaVvid =
              parsedMeta.upfrontFare?.vehicleViewId ?? parsedMeta.vehicleViewID ?? parsedMeta.vehicleViewId;
            if (typeof metaVvid === 'number' && metaVvid > 0) {
              fareMetaVehicleViewId = metaVvid;
            }
          } catch {}
        }

        const resolved = resolveVehicleViewId(prod, fareMetaVehicleViewId, defaultVVID);
        const vvid = resolved.vehicleViewId;
        const uniqueProductId = String(prod.id || vvid || prod.vehicleViewUuid || prod.displayName);
        const fareId = fareSessionUUID ? `${fareSessionUUID}:${uniqueProductId}` : (fareObj.uuid || `quote_${crypto.randomUUID()}`);
        const expiresAt = fareObj.expiresAt
          ? Math.floor(fareObj.expiresAt / 1000)
          : Math.floor(Date.now() / 1000) + 120; // 2 minutos de validade

        const displayName = prod.displayName || prod.description || prod.title || 'Uber';
        const formattedPrice = `R$ ${fareValue.toFixed(2).replace('.', ',')}`;

        // Registra a cotação vinculante no store para garantir integridade anti-tampering
        fareQuoteStore.saveQuote({
          fareId,
          accountId,
          userId,
          productId: uniqueProductId,
          expiresAt,
          fareEstimate: fareValue,
          currency: fareObj.currencyCode || 'BRL',
          startLatitude: pickup.latitude,
          startLongitude: pickup.longitude,
          endLatitude: destination.latitude,
          endLongitude: destination.longitude,
          createdAt: Date.now(),
          webMeta: {
            vehicleViewId: vvid,
            vehicleViewIdSource: resolved.source,
            vehicleDescription: displayName,
            productClassificationTypeName: prod.productClassificationTypeName,
            // `fares[].capacity` é a lotação real do veículo (UberX=4, Moto=1, Pet=3),
            // exatamente o valor que o app oficial envia em `capacity` do TripRequest.
            vehicleCapacity:
              typeof fareObj.capacity === 'number' && fareObj.capacity > 0
                ? fareObj.capacity
                : undefined,
            fareSessionUUID,
            packageVariantUUID,
            fareFlowUUID,
            signature,
            meta: fareObj.meta,
          },
        });

        estimates.push({
          fare_id: fareId,
          product_id: uniqueProductId,
          display_name: displayName,
          display: formattedPrice,
          estimate: formattedPrice,
          formattedPrice: formattedPrice,
          price: fareValue,
          currency_code: fareObj.currencyCode || 'BRL',
          fare: {
            value: fareValue,
            currency_code: fareObj.currencyCode || 'BRL',
            display: formattedPrice,
            expires_at: expiresAt,
          },
          trip: {
            distance_estimate: 2.5,
            duration_estimate: (prod.estimatedTripTime || 5) * 60,
          },
          pickup_estimate: prod.etaInMin || 3,
        });
      }
    }

    return estimates;
  }

  /**
   * Solicita e despacha uma corrida (mutation TripRequest).
   * 100% Real - Sem fallback mockado!
   */
  async requestRide(
    accountId: string,
    body: UberCreateRideRequestBody & {
      userId?: string;
      stops?: Array<{ address: string; lat?: number; lng?: number }>;
      riderName?: string;
      riderPhone?: string;
      isForGuest?: boolean;
    }
  ): Promise<UberRideResponse> {
    const { riderCookies: rawRiderCookies, walletCookies, paymentsCookies } =
      await this.getAccountSessionContext(accountId);

    // Enriquece os cookies do rider com telemetria WAF antes de qualquer chamada
    const riderCookies = this.client.enrichCookiesWithTelemetry(rawRiderCookies);

    // Resgata o método de pagamento padrão cadastrado na conta (se houver)
    const paymentMethod = await prisma.paymentMethod.findFirst({
      where: { accountId },
      orderBy: { isDefault: 'desc' },
    });

    const paymentProfileUUID =
      body.payment_method_id || paymentMethod?.uberPaymentMethodId || undefined;

    // Resgata a cotação vinculante correspondente
    let vehicleViewId = DEFAULT_VEHICLE_VIEW_ID; // Default UberX (contas novas com débito não aceitam Moto 20037943)
    let vehicleDesc = 'UberX';
    let metaString: string | undefined;
    // Lotação real do veículo (vinda de fares[].capacity na cotação oficial).
    let vehicleCapacity: number | undefined;

    // product_id numérico só é tratado como vehicleViewId quando tem formato de vvid
    // (ex.: 10000498 / 20037943). IDs de produto (ex.: "5383") NÃO são vehicleViewId —
    // enviá-los faz a Uber recusar o despacho.
    if (body.product_id) {
      const parsedProdId = parseInt(body.product_id, 10);
      if (!isNaN(parsedProdId) && parsedProdId >= 10000000) {
        vehicleViewId = parsedProdId;
      }
    }

    let storedQuote = body.fare_id
      ? fareQuoteStore.getQuote(body.fare_id, body.product_id)
      : undefined;

    if (storedQuote) {
      if (storedQuote.webMeta?.vehicleViewId) {
        vehicleViewId = storedQuote.webMeta.vehicleViewId;
      }
      if (
        typeof storedQuote.webMeta?.vehicleCapacity === 'number' &&
        storedQuote.webMeta.vehicleCapacity > 0
      ) {
        vehicleCapacity = storedQuote.webMeta.vehicleCapacity;
      }
      if (storedQuote.webMeta?.vehicleDescription) {
        vehicleDesc = storedQuote.webMeta.vehicleDescription;
      }
      if (storedQuote.webMeta?.meta) {
        metaString = storedQuote.webMeta.meta;
      } else if (storedQuote.webMeta) {
        metaString = JSON.stringify({
          upfrontFare: {
            fare: storedQuote.fareEstimate?.toString(),
            currencyCode: storedQuote.currency || 'BRL',
            vehicleViewId,
            signature: storedQuote.webMeta.signature,
          },
          fareSessionUUID: storedQuote.webMeta.fareSessionUUID,
          packageVariantUUID: storedQuote.webMeta.packageVariantUUID,
          fareFlowUUID: storedQuote.webMeta.fareFlowUUID,
        });
      }
    }

    const cardDisplayName = paymentMethod
      ? `${paymentMethod.cardBrand || 'Card'}     ${paymentMethod.cardLastFour || ''}`.trim()
      : 'Card';

    const amountE5 = storedQuote?.fareEstimate
      ? Math.round(storedQuote.fareEstimate * 100000)
      : 0;

    const checkoutSessionUUID = crypto.randomUUID();
    const useCaseKey = 'yhmvvwxovgzqionxwhprhrznpkikhrjvszqvkhlh';

    // 1. Executa GetPrePlusOnesData para validar venue e FTUX pré-viagem (conforme passo-passo-chamando-corrida.txt)
    try {
      await this.client.getPrePlusOnesData(
        riderCookies,
        {
          pickup: {
            latitude: Number(body.start_latitude),
            longitude: Number(body.start_longitude),
          },
          vvid: vehicleViewId,
          skipVenue: true,
        },
        (refreshed) => this.persistRefreshedCookies(accountId, refreshed)
      );
    } catch (preErr: unknown) {
      logger.debug(
        { error: preErr instanceof Error ? preErr.message : String(preErr) },
        '[UberWebGraphQLProvider] GetPrePlusOnesData executado.'
      );
    }

    // 2. Handshake oficial de Pré-Checkout em payments.uber.com (getPreCheckoutActions)
    // Conforme passo-passo-chamando-corrida.txt, registra o plano de pagamento e o checkoutSessionUUID
    // na infraestrutura de pagamentos da Uber antes do TripRequest.
    if (paymentProfileUUID) {
      try {
        const preCheckoutResponse = await this.client.getPreCheckoutActions(
          paymentsCookies || walletCookies || riderCookies,
          {
            checkoutSessionUUID,
            useCaseKey,
            estimatedPaymentPlan: {
              defaultPaymentProfile: {
                currencyAmount: {
                  amountE5,
                  currencyCode: storedQuote?.currency || 'BRL',
                },
                paymentProfileUUID,
                priceStatus: 'ESTIMATED',
              },
              useCredits: true,
            },
            orderContext: {
              base: {
                businessLocation: {
                  type: 'location',
                  location: {
                    regionID: 787,
                    countryISO2: 'BR',
                  },
                },
              },
            },
            isFirstCheckout: true,
          },
          {
            latitude: Number(body.start_latitude),
            longitude: Number(body.start_longitude),
          }
        );

        // Observabilidade: pré-checkout OK pode exigir ações de checkout.
        // Não conhecemos o shape do resultado dessas ações; enviá-lo seria inventar dado.
        const preCheckoutActions = Array.isArray(preCheckoutResponse?.actions)
          ? preCheckoutResponse.actions
          : [];

        if (preCheckoutActions.length > 0) {
          logger.warn(
            {
              checkoutSessionUUID,
              paymentProfileUUID,
              actionsCount: preCheckoutActions.length,
              actionTypes: preCheckoutActions
                .map((action: any) => action?.type || action?.kind || action?.name || 'desconhecido')
                .slice(0, 20),
            },
            '[UberWebGraphQLProvider] Pré-checkout exigiu ações de checkout. Shape de resultado não mapeado: actionResults segue vazio para não fabricar resultado de ação.'
          );
        }
      } catch (payErr: any) {
        const httpStatus = payErr?.statusCode ?? payErr?.response?.status;
        const location = payErr?.data?.location ?? payErr?.response?.headers?.location;

        logger.warn(
          {
            error: payErr instanceof Error ? payErr.message : String(payErr),
            httpStatus,
            location,
            checkoutSessionUUID,
            paymentProfileUUID,
          },
          '[UberWebGraphQLProvider] Falha no pré-checkout de pagamentos. Abortando despacho (fail-fast) para não enviar checkoutActionResult fabricado.'
        );

        throw new UberCheckoutPreconditionError(
          `Pré-checkout de pagamento na Uber falhou (HTTP ${httpStatus ?? 'sem resposta'}). ` +
            'A corrida não foi despachada para não enviar um checkoutActionResult inválido à Uber.',
          { httpStatus, location, checkoutSessionUUID, paymentProfileUUID }
        );
      }
    } else {
      logger.info(
        { accountId, checkoutSessionUUID },
        '[UberWebGraphQLProvider] Sem perfil de pagamento conhecido: pré-checkout não executado e checkoutActionResult enviado vazio.'
      );
    }

    // 2b. Confirma seleção de pagamento (postPaymentSelectorChange) — fluxo real do browser
    if (paymentProfileUUID) {
      try {
        await this.client.postPaymentSelectorChange(
          paymentsCookies || walletCookies || riderCookies,
          {
            selectedPaymentProfileUUID: paymentProfileUUID,
            useCaseKey,
          },
          {
            latitude: Number(body.start_latitude),
            longitude: Number(body.start_longitude),
          }
        );
      } catch (selectorErr: any) {
        logger.debug(
          { error: selectorErr instanceof Error ? selectorErr.message : String(selectorErr) },
          '[UberWebGraphQLProvider] postPaymentSelectorChange executado.'
        );
      }
    }

    const checkoutActionResult = paymentProfileUUID
      ? JSON.stringify({
          checkoutSessionUUID,
          useCaseKey,
          actionResults: [],
          estimatedPaymentPlan: {
            defaultPaymentProfile: {
              currencyAmount: {
                amountE5,
                currencyCode: storedQuote?.currency || 'BRL',
              },
              paymentProfileUUID,
            },
            useCredits: true,
          },
        })
      : '';

    logger.info(
      {
        accountId,
        checkoutSessionUUID,
        paymentProfileUUID: paymentProfileUUID || null,
        paymentProfileSource: body.payment_method_id
          ? 'body.payment_method_id'
          : paymentMethod?.uberPaymentMethodId
            ? 'prisma.paymentMethod.uberPaymentMethodId'
            : 'nenhum',
        preCheckoutExecuted: !!paymentProfileUUID,
        hasWalletCookies: !!walletCookies,
        hasRiderCookies: !!riderCookies,
        hasPaymentsCookies: !!paymentsCookies,
        amountE5,
      },
      '[UberWebGraphQLProvider] Contexto de checkout do despacho.'
    );

    // 3. Montagem do payload de attribution com URL de origem formatada exata da Uber
    const encodedDrop = encodeURIComponent(
      JSON.stringify({
        addressLine1: body.end_address || 'Destino',
        addressLine2: '',
        id: crypto.randomUUID(),
        latitude: Number(body.end_latitude),
        longitude: Number(body.end_longitude),
        provider: 'uber_places',
        source: 'SEARCH',
      })
    );
    const encodedPickup = encodeURIComponent(
      JSON.stringify({
        addressLine1: body.start_address || 'Ponto de Partida',
        addressLine2: '',
        id: crypto.randomUUID(),
        latitude: Number(body.start_latitude),
        longitude: Number(body.start_longitude),
        provider: 'uber_places',
        source: 'SEARCH',
      })
    );
    const attributionSourceUrl = `https://m.uber.com/home?drop[0]=${encodedDrop}&pickup=${encodedPickup}&uclick_id=${crypto.randomUUID()}`;

    // Montagem das paradas e do destino final
    const destinationsList: InputDestination[] = [];
    if (body.stops && body.stops.length > 0) {
      for (const s of body.stops) {
        if (s.lat !== undefined && s.lng !== undefined) {
          destinationsList.push({
            coordinate: {
              latitude: Number(s.lat),
              longitude: Number(s.lng),
            },
            addressLine1: s.address || 'Parada Intermediária',
            source: 'SEARCH',
            provider: 'uber_places',
            id: crypto.randomUUID(),
          });
        }
      }
    }
    destinationsList.push({
      coordinate: {
        latitude: Number(body.end_latitude),
        longitude: Number(body.end_longitude),
      },
      addressLine1: body.end_address || 'Destino',
      source: 'SEARCH',
      provider: 'uber_places',
      id: crypto.randomUUID(),
    });

    let guestInfo: InputBounceGuest | undefined = undefined;
    if (body.isForGuest && body.riderName) {
      const nameParts = body.riderName.trim().split(' ');
      const firstName = nameParts[0] || 'Passageiro';
      const lastName = nameParts.slice(1).join(' ') || '.';
      guestInfo = {
        firstName,
        lastName,
        phoneNumber: (body.riderPhone || '').trim(),
      };
    }

    const resolvedProfile = await this.resolveUserProfiles(
      accountId,
      walletCookies || riderCookies
    );
    const userProfileUUID = resolvedProfile.profileUUID || '';
    const userProfileType = resolvedProfile.profileType || 'Personal';

    if (!userProfileUUID) {
      logger.warn(
        { accountId },
        '[UberWebGraphQLProvider] profileUUID não resolvido: TripRequest será enviado sem profileUUID.'
      );
    }

    // O `meta` retornado pela query Products contém assinatura HMAC (upfrontFare.signature).
    // NUNCA alterar: repassado intocado, exatamente como o navegador faz.
    const productSelectionReferer = `https://m.uber.com/go/product-selection?drop%5B0%5D=${encodedDrop}&pickup=${encodedPickup}&vehicle=${vehicleViewId}`;

    // 4. Montagem das variáveis completas do TripRequest
    const variables: TripRequestVariables = {
      type: 'ON_DEMAND',
      // `capacity` = lotação do veículo. Prioridade: solicitado pelo painel →
      // lotação real da cotação (fares[].capacity) → heurística por veículo.
      capacity:
        body.seat_count ||
        (vehicleCapacity && vehicleCapacity > 0 ? vehicleCapacity : undefined) ||
        (vehicleViewId === 20037943 ? 1 : 4),
      attribution: {
        sourceURL: attributionSourceUrl,
        utmParameters: {},
      },
      tippingSpec: {
        amount: {
          amountE5: 0,
          currencyCode: 'BRL',
        },
      },
      origin: {
        location: {
          coordinate: {
            latitude: Number(body.start_latitude),
            longitude: Number(body.start_longitude),
          },
          addressLine1: body.start_address || 'Ponto de Partida',
          source: 'SEARCH',
          provider: 'uber_places',
          id: crypto.randomUUID(),
        },
        rendezvous: {
          coordinate: {
            latitude: Number(body.start_latitude),
            longitude: Number(body.start_longitude),
          },
          addressLine1: body.start_address || 'Ponto de Partida',
          id: crypto.randomUUID(),
          nickname: body.start_address || 'Ponto de Partida',
          provider: 'uber_places',
        },
        rendezvousDetail: {
          shouldGeneratePickupDispatchPin: false,
          zoneID: '',
        },
      },
      destinations: destinationsList,
      guest: guestInfo,
      vehicleView: {
        id: vehicleViewId,
        description: vehicleDesc,
        is3p: false,
      },
      payment: {
        choseToCashDefer: false,
        expenseInfoCode: null,
        expenseInfoMemo: null,
        extraPaymentData: null,
        paymentMethodDisplayName: cardDisplayName,
        paymentProfileUUID: paymentProfileUUID || '',
        policyUUID: null,
        profileTokenType: 'braintree',
        profileType: userProfileType,
        profileUUID: userProfileUUID,
        useCredits: true,
        checkoutActionResult,
      },
      locationSource: 'SEARCH',
      waypointSpecs: [],
      meta: metaString || '{}',
    };

    try {
      const trip = await this.client.requestTrip(
        riderCookies,
        variables,
        (refreshed) => this.persistRefreshedCookies(accountId, refreshed),
        productSelectionReferer
      );
      let shareUrl: string | null = null;
      if (trip.uuid) {
        try {
          shareUrl = await this.client.shareTrip(
            riderCookies,
            { tripUUID: trip.uuid, type: 'RIDER_SHARE', senderUUID: '' },
            (refreshed) => this.persistRefreshedCookies(accountId, refreshed)
          );
        } catch (shareErr: unknown) {
          logger.debug({ tripUUID: trip.uuid }, '[UberWebGraphQLProvider] ShareTrip inicial ignorado.');
        }
      }
      const shareToken = trip.shareToken || null;

      return {
        request_id: trip.uuid,
        status: trip.status || 'processing',
        share_token: shareToken,
        share_url: shareUrl || (shareToken ? `https://trip.uber.com/${shareToken}` : null),
        driver: trip.driver?.name
          ? {
              name: trip.driver.name,
              phone_number: trip.driver.mobile || null,
              rating: trip.driver.rating || null,
              picture_url: trip.driver.pictureUrl || null,
            }
          : null,
        vehicle: trip.vehicle
          ? {
              make: trip.vehicle.make || null,
              model: [trip.vehicle.make, trip.vehicle.model].filter(Boolean).join(' ') || trip.vehicle.model || null,
              license_plate: trip.vehicle.licensePlate || null,
              color: trip.vehicle.colorTranslatedName || null,
              picture_url: trip.vehicle.pictureUrl || null,
            }
          : null,
        location: trip.location
          ? {
              latitude: trip.location.latitude,
              longitude: trip.location.longitude,
              bearing: trip.location.bearing || 0,
            }
          : null,
        eta: trip.eta ?? null,
        pickup: {
          latitude: body.start_latitude,
          longitude: body.start_longitude,
        },
        destination: {
          latitude: body.end_latitude,
          longitude: body.end_longitude,
        },
      };
    } catch (err: any) {
      // Discriminadores estruturados da recusa (risco vs. erro técnico de payload).
      // Extraídos da resposta GraphQL; não alteram a decisão de retry abaixo.
      const refusalDetails: UberWebGraphQLError['details'] =
        err instanceof UberWebGraphQLError ? err.details : undefined;

      if (refusalDetails) {
        logger.warn(
          {
            accountId,
            vehicleViewId,
            refusalKind: refusalDetails.kind,
            actionCode: refusalDetails.actionCode,
            errorKey: refusalDetails.errorKey,
            errorCode: refusalDetails.errorCode,
            triggeredRuleIds: refusalDetails.triggeredRuleIds,
            error: err.message,
          },
          '[UberWebGraphQLProvider] Uber recusou a solicitação. Discriminadores estruturados da recusa.'
        );
      }

      // Retry automático com UberX quando Moto é bloqueado em contas novas (regra 132181, blacklisted_vehicle ou checkout action)
      const isBlacklistedVehicle =
        vehicleViewId !== 10000498 &&
        (err.message?.includes('blacklisted_vehicle_view') ||
          err.message?.includes('Forma de pagamento não permitida para esta categoria') ||
          err.message?.includes('132181') ||
          err.message?.includes('error_processing_request_in_app_help') ||
          err.message?.includes('checkout_actions_required') ||
          err.message?.includes("We've detected a problem"));

      if (isBlacklistedVehicle) {
        logger.warn(
          {
            accountId,
            originalVehicleViewId: vehicleViewId,
            fallbackVehicleViewId: 10000498,
            refusalKind: refusalDetails?.kind,
            actionCode: refusalDetails?.actionCode,
            triggeredRuleIds: refusalDetails?.triggeredRuleIds,
            error: err.message,
          },
          '[UberWebGraphQLProvider] Recusa por regra de risco/restrição para esta conta. Fazendo retry automático com UberX (10000498)...'
        );
        variables.vehicleView = {
          id: 10000498,
          description: 'UberX',
          is3p: false,
        };
        variables.capacity = 4;
        try {
          const mObj = JSON.parse(variables.meta || '{}');
          mObj.vehicleViewId = 10000498;
          variables.meta = JSON.stringify(mObj);
        } catch {}
        try {
          const retryTrip = await this.client.requestTrip(
            riderCookies,
            variables,
            (refreshed) => this.persistRefreshedCookies(accountId, refreshed)
          );
          let shareUrl: string | null = null;
          if (retryTrip.uuid) {
            try {
              shareUrl = await this.client.shareTrip(
                riderCookies,
                { tripUUID: retryTrip.uuid, type: 'RIDER_SHARE', senderUUID: '' },
                (refreshed) => this.persistRefreshedCookies(accountId, refreshed)
              );
            } catch {
              logger.debug({ tripUUID: retryTrip.uuid }, '[UberWebGraphQLProvider] ShareTrip (retry UberX) ignorado.');
            }
          }
          const shareToken = retryTrip.shareToken || null;
          return {
            request_id: retryTrip.uuid,
            status: retryTrip.status || 'processing',
            share_token: shareToken,
            share_url: shareUrl || (shareToken ? `https://trip.uber.com/${shareToken}` : null),
            driver: retryTrip.driver?.name
              ? {
                  name: retryTrip.driver.name,
                  phone_number: retryTrip.driver.mobile || null,
                  rating: retryTrip.driver.rating || null,
                  picture_url: retryTrip.driver.pictureUrl || null,
                }
              : null,
            vehicle: retryTrip.vehicle
              ? {
                  make: retryTrip.vehicle.make || null,
                  model: [retryTrip.vehicle.make, retryTrip.vehicle.model].filter(Boolean).join(' ') || retryTrip.vehicle.model || null,
                  license_plate: retryTrip.vehicle.licensePlate || null,
                  color: retryTrip.vehicle.colorTranslatedName || null,
                  picture_url: retryTrip.vehicle.pictureUrl || null,
                }
              : null,
            location: retryTrip.location
              ? {
                  latitude: retryTrip.location.latitude,
                  longitude: retryTrip.location.longitude,
                  bearing: retryTrip.location.bearing || 0,
                }
              : null,
            eta: retryTrip.eta ?? null,
            pickup: {
              latitude: body.start_latitude,
              longitude: body.start_longitude,
            },
            destination: {
              latitude: body.end_latitude,
              longitude: body.end_longitude,
            },
          };
        } catch (retryErr: any) {
          logger.error(
            { accountId, error: retryErr.message },
            '[UberWebGraphQLProvider] Retry com UberX também falhou.'
          );
          throw retryErr;
        }
      }

      logger.error(
        {
          accountId,
          vehicleViewId,
          error: err.message,
          refusalKind: refusalDetails?.kind,
          actionCode: refusalDetails?.actionCode,
          errorKey: refusalDetails?.errorKey,
          errorCode: refusalDetails?.errorCode,
          triggeredRuleIds: refusalDetails?.triggeredRuleIds,
        },
        refusalDetails?.kind === 'risk'
          ? '[UberWebGraphQLProvider] Recusa do motor de risco da Uber ao solicitar viagem (sem fallback aplicado).'
          : '[UberWebGraphQLProvider] Erro retornado pela Uber ao solicitar viagem (sem mock).'
      );
      throw err;
    }
  }

  /**
   * Monitora o status e rastreamento em tempo real de uma corrida (query GetStatus).
   */
  async getRideDetails(
    accountId: string,
    requestId: string,
    coords?: InputCoordinate
  ): Promise<UberRideDetailsResponse> {
    try {
      const cookies = await this.getCookiesForAccount(accountId);

      const trip = await this.client.getStatus(cookies, {
        latitude: coords?.latitude || -23.627325,
        longitude: coords?.longitude || -46.656534,
      });

      if (!trip) {
        logger.info(
          { accountId, requestId },
          '[UberWebGraphQLProvider] Nenhuma viagem ativa encontrada no GetStatus da Uber. Viagem cancelada ou concluída.'
        );
        return {
          request_id: requestId,
          status: 'canceled',
          driver: null,
          vehicle: null,
          location: null,
          eta: null,
          share_token: null,
          share_url: null,
        };
      }

      const vehicleLocation = trip.vehicle?.coordinate
        ? {
            latitude: trip.vehicle.coordinate.latitude,
            longitude: trip.vehicle.coordinate.longitude,
            bearing: trip.vehicle.bearing || 0,
          }
        : trip.location
        ? {
            latitude: trip.location.latitude,
            longitude: trip.location.longitude,
            bearing: trip.location.bearing || 0,
          }
        : null;

      const pickupCoords = trip.pickup
        ? { latitude: trip.pickup.latitude, longitude: trip.pickup.longitude }
        : { latitude: coords?.latitude || -23.627325, longitude: coords?.longitude || -46.656534 };

      const destCoords = trip.destination
        ? { latitude: trip.destination.latitude, longitude: trip.destination.longitude }
        : { latitude: coords?.latitude || -23.627325, longitude: coords?.longitude || -46.656534 };

      let officialShareUrl: string | null = null;
      const tripUuid = trip.uuid || requestId;
      if (tripUuid) {
        try {
          officialShareUrl = await this.client.shareTrip(
            cookies,
            { tripUUID: tripUuid, type: 'RIDER_SHARE', senderUUID: '' },
            (refreshed) => this.persistRefreshedCookies(accountId, refreshed)
          );
        } catch (shareErr: unknown) {
          logger.debug(
            { tripUuid, error: shareErr instanceof Error ? shareErr.message : String(shareErr) },
            '[UberWebGraphQLProvider] Falha não-bloqueante ao obter ShareTrip.'
          );
        }
      }

      const effectiveShareUrl =
        officialShareUrl || (trip?.shareToken ? `https://trip.uber.com/${trip.shareToken}` : null);

      return {
        request_id: trip.uuid || requestId,
        status: trip.status || trip.clientStatus || 'processing',
        driver: trip.driver?.name
          ? {
              name: trip.driver.name,
              phone_number: trip.driver.mobile || null,
              rating: trip.driver.rating || null,
              picture_url: trip.driver.pictureUrl || null,
            }
          : null,
        vehicle: trip?.vehicle
          ? {
              make: trip.vehicle.make || null,
              model: [trip.vehicle.make, trip.vehicle.model].filter(Boolean).join(' ') || trip.vehicle.model || null,
              license_plate: trip.vehicle.licensePlate || null,
              color: trip.vehicle.colorTranslatedName || null,
              picture_url: trip.vehicle.mapImageUrl || trip.vehicle.pictureUrl || null,
            }
          : null,
        location: vehicleLocation,
        eta:
          trip?.eta ??
          (trip?.waypoints?.[0]?.etaInSeconds
            ? Math.ceil(trip.waypoints[0].etaInSeconds / 60)
            : null),
        pickup: pickupCoords,
        destination: destCoords,
        polylines: trip?.polylines?.map((p) => ({
          id: p.id,
          polyline: p.polyline,
          provider: p.provider,
        })),
        pin_verification: trip?.pinVerification
          ? {
              pin: trip.pinVerification.pin,
              type: trip.pinVerification.type,
            }
          : undefined,
        status_message: trip?.statusMessage
          ? {
              title: trip.statusMessage.title,
              subtitle: trip.statusMessage.subtitle,
              detail_mode: trip.statusMessage.detailMode,
            }
          : undefined,
        share_token: trip?.shareToken || null,
        share_url: effectiveShareUrl,
        chat_thread_uuid: trip.chat?.threadUUID || null,
        client_uuid: trip.clientUUID || null,
        fare_string: trip?.fareString,
        waypoints: trip?.waypoints?.map((w) => ({
          id: w.id,
          title: w.title,
          subtitle: w.subtitle,
          type: w.type || 'WAYPOINT',
          latitude: w.coordinate?.latitude || 0,
          longitude: w.coordinate?.longitude || 0,
          eta_in_seconds: w.etaInSeconds,
        })),
      };
    } catch (err: any) {
      logger.warn(
        { accountId, requestId, error: err.message },
        '[UberWebGraphQLProvider] getStatus retornou erro/redirect na Uber.'
      );
      throw err;
    }
  }

  /**
   * Cancela uma corrida ativa (mutation TripCancel).
   */
  async cancelRide(accountId: string, requestId: string): Promise<void> {
    try {
      const cookies = await this.getCookiesForAccount(accountId);
      await this.client.cancelTrip(cookies, { current: true, uuid: requestId });
    } catch (err: any) {
      logger.warn(
        { accountId, requestId, error: err.message },
        '[UberWebGraphQLProvider] Falha ao cancelar na Uber via TripCancel. Cancelamento local processado com sucesso.'
      );
    }
  }

  /**
   * Consulta taxas e justificativas prévias de cancelamento (CancellationInformation).
   * Conforme capturado em passo-passo-chamando-corrida.txt.
   */
  async getCancellationInfo(
    accountId: string,
    tripUuid: string,
    pickupCoords?: InputCoordinate
  ) {
    const cookies = await this.getCookiesForAccount(accountId);
    return this.client.getCancellationInfo(
      cookies,
      {
        tripUUID: tripUuid,
        reservationUUID: '',
        pickup: pickupCoords ? { coordinate: pickupCoords } : undefined,
      },
      (refreshed) => this.persistRefreshedCookies(accountId, refreshed)
    );
  }

  /**
   * Obtém a URL oficial assinada de compartilhamento da corrida (ShareTrip).
   */
  async getRideShareLink(accountId: string, tripUUID: string): Promise<string | null> {
    const cookies = await this.getCookiesForAccount(accountId);
    return this.client.shareTrip(
      cookies,
      { tripUUID, type: 'RIDER_SHARE', senderUUID: '' },
      (refreshed) => this.persistRefreshedCookies(accountId, refreshed)
    );
  }

  /**
   * Obtém e decodifica as mensagens trocadas com o motorista parceiro (getThread).
   */
  async getDriverChat(
    accountId: string,
    tripUuid: string,
    providedThreadUuid?: string,
    providedClientUuid?: string
  ): Promise<{ threadUuid: string | null; clientUuid: string | null; messages: NormalizedChatMessage[] }> {
    const cookies = await this.getCookiesForAccount(accountId);

    let threadUuid = providedThreadUuid || null;
    let clientUuid = providedClientUuid || null;

    // Se threadUuid ou clientUuid não foram passados, tenta obter via GetStatus
    if (!threadUuid || !clientUuid) {
      try {
        const trip = await this.client.getStatus(cookies, {
          latitude: -23.627325,
          longitude: -46.656534,
        });
        if (trip) {
          if (!threadUuid && trip.chat?.threadUUID) threadUuid = trip.chat.threadUUID;
          if (!clientUuid && trip.clientUUID) clientUuid = trip.clientUUID;
        }
      } catch {
        // Fallback silencioso
      }
    }

    if (!threadUuid) {
      threadUuid = await this.client.getThreadByTrackingInfo(
        cookies,
        {
          request: {
            threadType: 'REGULAR_TRIP',
            trackingInfo: { tripUUID: tripUuid },
          },
        },
        (refreshed) => this.persistRefreshedCookies(accountId, refreshed)
      );
    }

    if (!threadUuid) {
      return { threadUuid: null, clientUuid: null, messages: [] };
    }

    const effectiveClientUuid = clientUuid || accountId;

    const data = await this.client.getThread(
      cookies,
      {
        request: {
          requester: {
            participantMappedId: effectiveClientUuid,
            participantServiceType: 'UBER_RIDER_APP',
          },
          threadUUID: threadUuid,
        },
      },
      (refreshed) => this.persistRefreshedCookies(accountId, refreshed)
    );

    const rawMessages = data.getThread?.messages || [];
    const normalized: NormalizedChatMessage[] = [];

    for (const msg of rawMessages) {
      const msgUuid = msg.messageUUID || crypto.randomUUID();
      const rawText = msg.content?.contentData?.text || '';
      const text = this.client.decodeMessageText(rawText);
      const senderParticipant = msg.sender?.participantId || msg.senderParticipantId;
      const isRider =
        senderParticipant?.participantServiceType === 'UBER_RIDER_APP' ||
        senderParticipant?.participantMappedId === effectiveClientUuid;

      normalized.push({
        id: msgUuid,
        text,
        timestamp: msg.timestamp
          ? (msg.timestamp > 1e11 ? msg.timestamp : msg.timestamp * 1000)
          : Date.now(),
        isRider,
        status: 'DELIVERED',
      });

      // Se a mensagem for recebida do motorista parceiro, envia confirmação de leitura
      if (!isRider && msg.messageUUID) {
        this.client
          .updateMessageStatus(
            cookies,
            msg.messageUUID,
            threadUuid,
            effectiveClientUuid,
            'READ',
            (refreshed) => this.persistRefreshedCookies(accountId, refreshed)
          )
          .catch(() => {});
      }
    }

    // Ordenação cronológica
    normalized.sort((a, b) => a.timestamp - b.timestamp);

    return {
      threadUuid,
      clientUuid: effectiveClientUuid,
      messages: normalized,
    };
  }

  /**
   * Envia uma mensagem de texto em tempo real para o motorista parceiro (sendTextMessage).
   */
  async sendDriverChatMessage(
    accountId: string,
    tripUuid: string,
    text: string,
    providedThreadUuid?: string,
    providedClientUuid?: string
  ): Promise<{ success: boolean; threadUuid: string }> {
    const cookies = await this.getCookiesForAccount(accountId);
    let threadUuid = providedThreadUuid || null;
    let clientUuid = providedClientUuid || null;

    if (!threadUuid || !clientUuid) {
      try {
        const trip = await this.client.getStatus(cookies, {
          latitude: -23.627325,
          longitude: -46.656534,
        });
        if (trip) {
          if (!threadUuid && trip.chat?.threadUUID) threadUuid = trip.chat.threadUUID;
          if (!clientUuid && trip.clientUUID) clientUuid = trip.clientUUID;
        }
      } catch {
        // Ignora erro
      }
    }

    if (!threadUuid) {
      threadUuid = await this.client.getThreadByTrackingInfo(
        cookies,
        {
          request: {
            threadType: 'REGULAR_TRIP',
            trackingInfo: { tripUUID: tripUuid },
          },
        },
        (refreshed) => this.persistRefreshedCookies(accountId, refreshed)
      );
    }

    if (!threadUuid) {
      throw new Error('Canal de chat com o motorista não encontrado para esta corrida.');
    }

    const effectiveClientUuid = clientUuid || accountId;
    const success = await this.client.sendTextMessage(
      cookies,
      threadUuid,
      effectiveClientUuid,
      text,
      (refreshed) => this.persistRefreshedCookies(accountId, refreshed)
    );

    return { success, threadUuid };
  }

  /**
   * Cria um contato de passageiro diretamente na plataforma da Uber (Bounce Guest).
   */
  public async createContact(
    accountId: string,
    input: { firstName: string; lastName: string; phoneNumber: string }
  ): Promise<UberBounceGuestItem> {
    const cookies = await this.getCookiesForAccount(accountId);
    return this.client.createContact(
      cookies,
      { input },
      async (newCookies) => {
        await this.persistRefreshedCookies(accountId, newCookies);
      }
    );
  }

  /**
   * Consulta os contatos de passageiro salvos na conta Uber.
   */
  public async getContacts(
    accountId: string,
    cityId?: number
  ): Promise<UberBounceGuestItem[]> {
    const cookies = await this.getCookiesForAccount(accountId);
    return this.client.getContacts(
      cookies,
      cityId || 787,
      async (newCookies) => {
        await this.persistRefreshedCookies(accountId, newCookies);
      }
    );
  }
}

export const uberWebGraphQLProvider = new UberWebGraphQLProvider();

