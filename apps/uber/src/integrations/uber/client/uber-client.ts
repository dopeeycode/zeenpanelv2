import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { config } from '../../../config/env';
import { tokenService } from '../oauth/token.service';
import { logger } from '../../../core/logger';
import { createHttpsProxyAgent } from '../../../core/httpClient';
import {
  UberUserProfile,
  UberProduct,
  UberProductsResponse,
  UberProductsQuery,
  UberTimeEstimate,
  UberTimeEstimatesResponse,
  UberTimeEstimatesQuery,
  UberPriceEstimate,
  UberPriceEstimatesResponse,
  UberPriceEstimatesQuery,
  UberFareEstimateRequestBody,
  UberFareEstimateResponse,
  UberPaymentMethodsResponse,
  UberCreateRideRequestBody,
  UberRideResponse,
  UberRideDetailsResponse,
} from '../riders/types';

export interface UberApiErrorDetails {
  statusCode: number;
  message: string;
  code?: string;
  data?: any;
}

export class UberApiError extends Error {
  readonly statusCode: number;
  readonly code?: string;
  readonly details?: any;

  constructor(details: UberApiErrorDetails) {
    super(details.message);
    this.name = 'UberApiError';
    this.statusCode = details.statusCode;
    this.code = details.code;
    this.details = details.data;
  }
}

/**
 * Cliente HTTP base oficial para comunicação com a Uber Riders API (v1.2).
 *
 * ⚠️ FRONTEIRAS ARQUITETURAIS:
 * - Não reutiliza cookie jar, sessions de navegador ou truques privados do SignupOrchestrator.
 * - Desacoplado de bibliotecas de terceiros; utiliza exclusivamente OAuth 2.0 Bearer tokens.
 * - Resolve access tokens dinamicamente via TokenService com auto-refresh seguro.
 * - Sanitização estrita: NUNCA loga headers de autorização ou dados sensíveis de pagamento.
 */
export class UberClient {
  private readonly baseUrl: string;
  private readonly http: AxiosInstance;

  constructor(isSandbox = false) {
    this.baseUrl = isSandbox
      ? 'https://sandbox-api.uber.com/v1.2'
      : 'https://api.uber.com/v1.2';

    const httpsAgent = createHttpsProxyAgent(config.proxyUrl);

    this.http = axios.create({
      baseURL: this.baseUrl,
      timeout: 15000,
      proxy: false,
      httpsAgent,
      httpAgent: httpsAgent,
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
      },
    });

    // Interceptor de resposta para tratamento padronizado de status codes
    this.http.interceptors.response.use(
      (response: AxiosResponse) => response,
      (error: any) => {
        const status = error.response?.status || 500;
        const errorData = error.response?.data;
        const errorMsg = errorData?.message || errorData?.code || error.message || 'Erro desconhecido na API da Uber.';

        // Sanitização de logs: nunca exibe tokens ou headers de autorização
        logger.warn(
          {
            statusCode: status,
            path: error.config?.url,
            method: error.config?.method?.toUpperCase(),
            code: errorData?.code,
          },
          '[UberClient] Falha na chamada da API oficial da Uber.'
        );

        if (status === 401) {
          throw new UberApiError({
            statusCode: 401,
            code: 'UNAUTHORIZED',
            message: 'Credencial OAuth inválida ou revogada pela Uber.',
            data: errorData,
          });
        }

        if (status === 403) {
          throw new UberApiError({
            statusCode: 403,
            code: 'FORBIDDEN',
            message: 'Permissões insuficientes ou escopo privilegiado não aprovado pela Uber.',
            data: errorData,
          });
        }

        if (status === 422) {
          throw new UberApiError({
            statusCode: 422,
            code: 'UNPROCESSABLE_ENTITY',
            message: `Dados da requisição rejeitados pela Uber: ${errorMsg}`,
            data: errorData,
          });
        }

        if (status === 429) {
          throw new UberApiError({
            statusCode: 429,
            code: 'RATE_LIMITED',
            message: 'Limite de requisições excedido na API da Uber (Rate limit).',
            data: errorData,
          });
        }

        throw new UberApiError({
          statusCode: status,
          code: errorData?.code || 'UBER_API_ERROR',
          message: errorMsg,
          data: errorData,
        });
      }
    );
  }

  /**
   * Permite definir adapter HTTP customizado (usado em testes automatizados com mocks)
   */
  setCustomAdapter(adapter: any) {
    this.http.defaults.adapter = adapter;
  }

  /**
   * Executa requisição HTTP autorizada injetando o Bearer token válido da conta informada.
   */
  async request<T = any>(accountId: string, config: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    if (!accountId) {
      throw new Error('[UberClient] accountId é obrigatório para autenticar a requisição.');
    }

    // Obtém o access token válido (descriptografado internamente e com auto-refresh se expirado)
    const accessToken = await tokenService.getValidAccessToken(accountId);

    const mergedHeaders = {
      ...(config.headers || {}),
      Authorization: `Bearer ${accessToken}`,
    };

    const finalConfig: AxiosRequestConfig = {
      ...config,
      headers: mergedHeaders,
    };

    // Se houver adapter definido globalmente no axios (mock de testes), utiliza-o se a instância não tiver adapter próprio
    if (!this.http.defaults.adapter && axios.defaults.adapter) {
      finalConfig.adapter = axios.defaults.adapter;
    }

    return this.http.request<T>(finalConfig);
  }

  /**
   * Atalho para requisições GET
   */
  async get<T = any>(accountId: string, url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    return this.request<T>(accountId, { ...config, method: 'GET', url });
  }

  /**
   * Atalho para requisições POST
   */
  async post<T = any>(accountId: string, url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    return this.request<T>(accountId, { ...config, method: 'POST', url, data });
  }

  /**
   * Atalho para requisições DELETE
   */
  async delete<T = any>(accountId: string, url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    return this.request<T>(accountId, { ...config, method: 'DELETE', url });
  }

  // ===========================================================================
  // MÉTODOS OFICIAIS DA UBER RIDERS API (v1.2)
  // ===========================================================================

  /**
   * GET /v1.2/me — Perfil do passageiro na Uber.
   * Requer escopo OAuth: profile
   */
  async getProfile(accountId: string): Promise<UberUserProfile> {
    const res = await this.get<UberUserProfile>(accountId, '/me');
    return res.data;
  }

  /**
   * GET /v1.2/products — Lista produtos e categorias disponíveis para a localização informada.
   * Requer escopo OAuth: profile ou request
   * ⚠️ Nota oficial: Retorna produtos suportados na região, mas não garante disponibilidade imediata.
   */
  async listProducts(accountId: string, params: UberProductsQuery): Promise<UberProduct[]> {
    const res = await this.get<UberProductsResponse>(accountId, '/products', {
      params: {
        latitude: params.latitude,
        longitude: params.longitude,
      },
    });
    return res.data.products || [];
  }

  /**
   * GET /v1.2/products/{product_id} — Detalhes de um produto específico.
   * Requer escopo OAuth: profile ou request
   */
  async getProduct(accountId: string, productId: string): Promise<UberProduct> {
    const res = await this.get<UberProduct>(accountId, `/products/${productId}`);
    return res.data;
  }

  /**
   * GET /v1.2/estimates/time — Estimativa de tempo de espera (ETA) por produto em segundos.
   * Requer escopo OAuth: profile ou request
   */
  async getTimeEstimates(accountId: string, params: UberTimeEstimatesQuery): Promise<UberTimeEstimate[]> {
    const res = await this.get<UberTimeEstimatesResponse>(accountId, '/estimates/time', {
      params: {
        start_latitude: params.start_latitude,
        start_longitude: params.start_longitude,
        ...(params.product_id ? { product_id: params.product_id } : {}),
      },
    });
    return res.data.times || [];
  }

  /**
   * GET /v1.2/estimates/price — Faixa de preço estimada e duração/distância entre origem e destino.
   * Requer escopo OAuth: profile ou request
   */
  async getPriceEstimates(accountId: string, params: UberPriceEstimatesQuery): Promise<UberPriceEstimate[]> {
    const res = await this.get<UberPriceEstimatesResponse>(accountId, '/estimates/price', {
      params: {
        start_latitude: params.start_latitude,
        start_longitude: params.start_longitude,
        end_latitude: params.end_latitude,
        end_longitude: params.end_longitude,
        ...(params.seat_count ? { seat_count: params.seat_count } : {}),
      },
    });
    return res.data.prices || [];
  }

  /**
   * POST /v1.2/requests/estimate — Cotação oficial vinculante Upfront Fare (emite fare_id temporário).
   * Requer escopo OAuth privilegiado: request
   * ⚠️ Nota oficial: fare_id expira em ~2 minutos.
   */
  async estimateRide(accountId: string, body: UberFareEstimateRequestBody): Promise<UberFareEstimateResponse> {
    const res = await this.post<UberFareEstimateResponse>(accountId, '/requests/estimate', body);
    return res.data;
  }

  /**
   * GET /v1.2/payment-methods — Lista métodos de pagamento autorizados do passageiro.
   * Requer escopo OAuth: request (ou ride_request.user_payment_methods)
   */
  async listPaymentMethods(accountId: string): Promise<UberPaymentMethodsResponse> {
    const res = await this.get<UberPaymentMethodsResponse>(accountId, '/payment-methods');
    return res.data;
  }

  /**
   * POST /v1.2/requests — Solicita uma corrida oficial junto à Uber.
   * Requer escopo OAuth privilegiado: request
   * Retorna HTTP 202 Accepted com detalhes iniciais (request_id, status: processing, etc.)
   */
  async createRide(accountId: string, body: UberCreateRideRequestBody): Promise<UberRideResponse> {
    const res = await this.post<UberRideResponse>(accountId, '/requests', body);
    return res.data;
  }

  /**
   * GET /v1.2/requests/{request_id} — Consulta o estado em tempo real da solicitação de corrida.
   * Requer escopo OAuth: request
   */
  async getRide(accountId: string, requestId: string): Promise<UberRideDetailsResponse> {
    const res = await this.get<UberRideDetailsResponse>(accountId, `/requests/${requestId}`);
    return res.data;
  }

  /**
   * DELETE /v1.2/requests/{request_id} — Cancela uma solicitação de corrida ativa.
   * Requer escopo OAuth: request
   * Retorna HTTP 204 No Content quando o cancelamento é aceito pela Uber.
   */
  async cancelRide(accountId: string, requestId: string): Promise<void> {
    await this.delete<void>(accountId, `/requests/${requestId}`);
  }
}

export const uberClient = new UberClient();
export const uberSandboxClient = new UberClient(true);

