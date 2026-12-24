import axios, { AxiosInstance } from 'axios';
import retry from 'async-retry';
import { logger } from '../../core/logger';
import { ISmsProvider, SmsActivateNumber } from '../../core/types';

/**
 * Módulo de integração com a API do SMS-Activate para obtenção de telefones virtuais e recepção de SMS OTP.
 */
export class SmsActivateService implements ISmsProvider {
  private api: AxiosInstance;
  private apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
    this.api = axios.create({
      baseURL: 'https://api.sms-activate.org/stubs/handler_api.php',
      timeout: 20000,
    });
  }

  /**
   * Solicita a alocação de um novo número de telefone descartável para a Uber.
   * @param service Código do serviço (padrão 'ub' para Uber)
   * @param country Código do país (padrão '73' para Brasil)
   */
  public async getNumber(service = 'ub', country = '73'): Promise<SmsActivateNumber> {
    logger.info({ service, country }, '[SMS-Activate] Solicitando número virtual...');

    if (!this.apiKey || this.apiKey === 'mock_sms_activate_key') {
      logger.warn('[SMS-Activate] Modo MOCK detectado. Retornando número fictício.');
      return { id: 'mock_activation_123', phone: '5511999998888' };
    }

    try {
      const res = await this.api.get<string>('', {
        params: {
          api_key: this.apiKey,
          action: 'getNumber',
          service,
          country,
        },
      });

      const responseText = res.data;
      if (responseText.startsWith('ACCESS_NUMBER')) {
        const parts = responseText.split(':');
        const id = parts[1];
        const phone = parts[2];
        logger.info({ id, phone }, '[SMS-Activate] Número obtido com sucesso!');
        return { id, phone };
      }

      throw new Error(`[SMS-Activate] Resposta de erro da API: ${responseText}`);
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      logger.error({ error: errorMsg }, '[SMS-Activate] Falha ao obter número.');
      throw err;
    }
  }

  /**
   * Realiza polling para aguardar o SMS com o código OTP enviado pela Uber.
   * @param activationId ID da ativação retornado por getNumber
   */
  public async pollForSms(activationId: string, timeoutMs = 60000, _expectedOtpIndex?: number, _abortSignal?: AbortSignal): Promise<string> {
    logger.info({ activationId, timeoutMs }, '[SMS-Activate] Iniciando polling para recebimento de SMS OTP...');

    if (activationId === 'mock_activation_123') {
      logger.warn('[SMS-Activate] Modo MOCK. Retornando OTP fictício 123456.');
      return '123456';
    }

    const code = await retry(
      async (bail) => {
        try {
          const res = await this.api.get<string>('', {
            params: {
              api_key: this.apiKey,
              action: 'getStatus',
              id: activationId,
            },
          });

          const status = res.data;
          logger.debug({ status }, '[SMS-Activate Status Check]');

          if (status.startsWith('STATUS_OK')) {
            const smsCode = status.split(':')[1];
            logger.info({ smsCode }, '[SMS-Activate] SMS OTP capturado com sucesso!');
            return smsCode;
          }

          if (status === 'STATUS_WAIT_CODE') {
            throw new Error('Aguardando envio do SMS...');
          }

          if (status === 'STATUS_CANCEL') {
            bail(new Error('Ativação cancelada pelo provedor SMS.'));
            return '';
          }

          throw new Error(`Status de SMS não concluído: ${status}`);
        } catch (err: unknown) {
          throw err;
        }
      },
      {
        retries: 20,
        minTimeout: 4000,
        maxTimeout: 8000,
        factor: 1.1,
        onRetry: (error: Error, attempt: number) => {
          logger.warn({ attempt, error: error.message }, '[SMS-Activate Polling] Aguardando SMS...');
        },
      }
    );

    return code;
  }

  /**
   * Finaliza ou cancela a ativação no SMS-Activate.
   * @param status 6 = Concluído, 8 = Cancelado
   */
  public async setStatus(activationId: string, status: 6 | 8): Promise<void> {
    if (activationId === 'mock_activation_123') return;
    try {
      await this.api.get<string>('', {
        params: {
          api_key: this.apiKey,
          action: 'setStatus',
          id: activationId,
          status,
        },
      });
      logger.info({ activationId, status }, '[SMS-Activate] Status atualizado no servidor.');
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      logger.warn({ activationId, error: errorMsg }, '[SMS-Activate] Erro ao atualizar status.');
    }
  }
}
