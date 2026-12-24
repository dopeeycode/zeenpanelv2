import axios, { AxiosInstance } from 'axios';
import retry from 'async-retry';
import { logger } from '../../core/logger';
import { CapSolverResponse, CapSolverTaskPayload } from '../../core/types';

/**
 * Módulo de integração com a API do CapSolver para resolução do desafio Arkose / FunCaptcha.
 */
export class CapSolverService {
  private api: AxiosInstance;
  private apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
    this.api = axios.create({
      baseURL: 'https://api.capsolver.com',
      timeout: 20000,
      headers: {
        'content-type': 'application/json',
      },
    });
  }

  /**
   * Envia a tarefa de resolução do Arkose / FunCaptcha e aguarda pelo token resolvido.
   * @param websiteURL URL da página alvo (ex: https://account.uber.com)
   * @param websitePublicKey Chave pública do Arkose (ex: 1BE2475D-0F5A-4188-B20A-A9943639840C)
   * @param blob Blob de dados opcional passado no desafio
   */
  public async solveArkose(
    websiteURL = 'https://account.uber.com',
    websitePublicKey = '1BE2475D-0F5A-4188-B20A-A9943639840C',
    blob?: string
  ): Promise<string> {
    logger.info({ websiteURL, websitePublicKey }, '[CapSolver] Criando tarefa de resolução de Arkose FunCaptcha...');

    if (!this.apiKey || this.apiKey === 'mock_capsolver_key') {
      logger.warn('[CapSolver] Modo MOCK detectado. Retornando token Arkose fictício.');
      return 'mock_arkose_token_56918ca59fa3b85c1.4248792501|r=us-east-1|meta=3';
    }

    try {
      const taskPayload: CapSolverTaskPayload = {
        clientKey: this.apiKey,
        task: {
          type: 'FunCaptchaTaskProxyLess',
          websiteURL,
          websitePublicKey,
          data: blob,
        },
      };

      const taskRes = await this.api.post<CapSolverResponse>('/createTask', taskPayload);

      if (taskRes.data.errorId !== 0) {
        throw new Error(`CapSolver createTask erro: ${taskRes.data.errorDescription}`);
      }

      const taskId = taskRes.data.taskId;
      logger.info({ taskId }, '[CapSolver] Tarefa criada. Aguardando solução...');

      const token = await retry(
        async (bail) => {
          const res = await this.api.post<CapSolverResponse>('/getTaskResult', {
            clientKey: this.apiKey,
            taskId,
          });

          if (res.data.errorId !== 0) {
            bail(new Error(`CapSolver getTaskResult erro: ${res.data.errorDescription}`));
            return '';
          }

          if (res.data.status === 'ready' && res.data.solution?.token) {
            logger.info('[CapSolver] Token Arkose obtido com sucesso!');
            return res.data.solution.token;
          }

          throw new Error('CapSolver ainda processando CAPTCHA...');
        },
        {
          retries: 25,
          minTimeout: 3000,
          maxTimeout: 6000,
          factor: 1.1,
          onRetry: (error: Error, attempt: number) => {
            logger.warn({ attempt, error: error.message }, '[CapSolver Polling] Resolvendo CAPTCHA...');
          },
        }
      );

      return token;
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      logger.error({ error: errorMsg }, '[CapSolver] Falha na resolução do CAPTCHA.');
      throw err;
    }
  }
}
