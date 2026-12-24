import axios, { AxiosInstance } from 'axios';
import retry from 'async-retry';
import { logger } from '../../core/logger';
import { MailTmDomain, MailTmAccount, MailTmMessage } from '../../core/types';

/**
 * Módulo de integração com o Mail.tm para criação de e-mails temporários e captura de OTP.
 */
export class MailTmService {
  private api: AxiosInstance;
  private baseUrl = 'https://api.mail.tm';

  constructor() {
    this.api = axios.create({
      baseURL: this.baseUrl,
      timeout: 15000,
      headers: {
        'content-type': 'application/json',
        'accept': 'application/json',
      },
    });
  }

  /**
   * Obtém lista de domínios disponíveis na plataforma Mail.tm.
   */
  public async getAvailableDomains(): Promise<string[]> {
    try {
      const res = await this.api.get<{ 'hydra:member'?: MailTmDomain[]; member?: MailTmDomain[] }>('/domains');
      const domains: MailTmDomain[] = Array.isArray(res.data)
        ? res.data
        : res.data['hydra:member'] || res.data.member || [];

      if (!domains || domains.length === 0) {
        throw new Error('Nenhum domínio retornado pela API do Mail.tm');
      }

      const activeDomains = domains
        .filter((d) => d.isActive && !d.isPrivate && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(d.domain))
        .map((d) => (d.domain.includes('@') ? d.domain.split('@').pop()! : d.domain));

      return activeDomains.length > 0 ? activeDomains : [domains[0].domain];
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      logger.error({ error: errorMsg }, '[MailTm] Erro ao listar domínios.');
      throw err;
    }
  }

  /**
   * Obtém o primeiro domínio ativo, público e válido na plataforma Mail.tm.
   */
  public async getAvailableDomain(): Promise<string> {
    const domains = await this.getAvailableDomains();
    const cleanDomain = domains[0];
    logger.info({ domain: cleanDomain }, '[MailTm] Domínio obtido com sucesso.');
    return cleanDomain;
  }

  /**
   * Registra uma nova conta de e-mail temporária.
   */
  public async createAccount(address: string, password: string): Promise<MailTmAccount> {
    try {
      const res = await this.api.post<MailTmAccount>('/accounts', { address, password });
      logger.info({ address }, '[MailTm] Conta de e-mail temporária criada com sucesso.');
      return res.data;
    } catch (err: unknown) {
      let errorMsg = err instanceof Error ? err.message : String(err);
      if (axios.isAxiosError(err) && err.response?.data) {
        const details = typeof err.response.data === 'object' ? JSON.stringify(err.response.data) : String(err.response.data);
        errorMsg += ` - Resposta MailTm (${err.response.status}): ${details}`;
      }
      logger.error({ address, error: errorMsg }, '[MailTm] Erro ao criar conta.');
      throw err;
    }
  }

  /**
   * Obtém o token JWT de autenticação para leitura de mensagens.
   */
  public async getToken(address: string, password: string): Promise<string> {
    try {
      const res = await this.api.post<{ token: string }>('/token', { address, password });
      logger.info({ address }, '[MailTm] Token JWT obtido.');
      return res.data.token;
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      logger.error({ address, error: errorMsg }, '[MailTm] Erro ao obter token JWT.');
      throw err;
    }
  }

  /**
   * Realiza polling na caixa de entrada e extrai o código OTP do e-mail recebido.
   * Suporta lista de códigos rejeitados para evitar reenvio de OTP inválido.
   */
  public async pollForOtp(jwtToken: string, maxWaitMs = 60000, rejectedCodes: string[] = []): Promise<string> {
    logger.info({ maxWaitMs, rejectedCount: rejectedCodes.length }, '[MailTm] Iniciando polling para recebimento do OTP de e-mail...');

    const isYear = (str: string) => /^(19|20)\d\d$/.test(str);

    const otp = await retry(
      async (bail) => {
        try {
          const listRes = await this.api.get<{ 'hydra:member'?: MailTmMessage[]; member?: MailTmMessage[] }>('/messages', {
            headers: { Authorization: `Bearer ${jwtToken}` },
          });

          let messages = Array.isArray(listRes.data)
            ? listRes.data
            : listRes.data['hydra:member'] || listRes.data.member || [];

          if (!messages || messages.length === 0) {
            throw new Error('Caixa de entrada vazia. Aguardando e-mail da Uber...');
          }

          // Ordena pela data mais recente (createdAt desc)
          messages = messages.sort((a, b) => {
            const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return dateB - dateA;
          });

          for (const messageHeader of messages) {
            const msgRes = await this.api.get<MailTmMessage>(`/messages/${messageHeader.id}`, {
              headers: { Authorization: `Bearer ${jwtToken}` },
            });

            logger.debug(
              { subject: msgRes.data.subject, intro: msgRes.data.intro },
              '[MailTm] Inspecionando e-mail da Uber...'
            );

            // 1. Prioridade Máxima: Código numérico no Assunto da mensagem (Uber envia "6780" diretamente)
            const subject = (msgRes.data.subject || '').trim();
            const subjectOtpMatch = subject.match(/\b\d{4}\b/);
            if (subjectOtpMatch) {
              const code = subjectOtpMatch[0];
              if (!rejectedCodes.includes(code) && !isYear(code)) {
                logger.info({ otp: code, source: 'subject' }, '[MailTm] OTP capturado diretamente do assunto!');
                return code;
              }
            }

            // 2. Extração do corpo em Texto Plano (evita CSS, tags e URLs de imagem)
            const textContent = msgRes.data.text || '';
            const keywordMatches = Array.from(
              textContent.matchAll(/(?:código(?: de confirmação)?|code|verificação|confirmar|pin|otp)[^\d]{1,30}(\d{4})\b/gi)
            );
            for (const match of keywordMatches) {
              const candidate = match[1];
              if (!rejectedCodes.includes(candidate) && !isYear(candidate)) {
                logger.info({ otp: candidate, source: 'text_keyword' }, '[MailTm] OTP capturado por palavra-chave no texto plano!');
                return candidate;
              }
            }

            // 3. Intro do e-mail
            const introContent = msgRes.data.intro || '';
            const introMatches = Array.from(
              introContent.matchAll(/(?:código|code|pin|otp)[^\d]{1,30}(\d{4})\b/gi)
            );
            for (const match of introMatches) {
              const candidate = match[1];
              if (!rejectedCodes.includes(candidate) && !isYear(candidate)) {
                logger.info({ otp: candidate, source: 'intro' }, '[MailTm] OTP capturado na introdução!');
                return candidate;
              }
            }

            // 4. HTML limpo (se texto plano não tiver sido fornecido)
            const rawHtml = msgRes.data.html ? msgRes.data.html.join(' ') : '';
            if (rawHtml) {
              const cleanHtml = rawHtml
                .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
                .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
                .replace(/<a\s+[^>]*href="[^"]*"[^>]*>[\s\S]*?<\/a>/gi, '')
                .replace(/<[^>]+>/g, ' ');

              const htmlMatches = Array.from(
                cleanHtml.matchAll(/(?:código(?: de confirmação)?|code|verificação|confirmar|pin|otp)[^\d]{1,30}(\d{4})\b/gi)
              );
              for (const match of htmlMatches) {
                const candidate = match[1];
                if (!rejectedCodes.includes(candidate) && !isYear(candidate)) {
                  logger.info({ otp: candidate, source: 'clean_html' }, '[MailTm] OTP capturado em HTML limpo!');
                  return candidate;
                }
              }
            }

            // 5. Fallback: Qualquer número de 4 dígitos isolado no texto plano que não seja ano
            const plainNumbers = textContent.match(/\b\d{4}\b/g);
            if (plainNumbers && plainNumbers.length > 0) {
              const validNumbers = plainNumbers.filter((num) => !isYear(num) && !rejectedCodes.includes(num));
              if (validNumbers.length > 0) {
                const selectedCode = validNumbers[0];
                logger.info({ otp: selectedCode, source: 'plain_numbers_fallback' }, '[MailTm] OTP capturado por fallback numérico seguro!');
                return selectedCode;
              }
            }
          }

          throw new Error('E-mail recebido mas nenhum código OTP novo/válido foi encontrado.');
        } catch (err: unknown) {
          if (axios.isAxiosError(err) && err.response?.status === 401) {
            bail(new Error('Token Mail.tm expirado ou inválido.'));
            return '';
          }
          throw err;
        }
      },
      {
        retries: 15,
        minTimeout: 3000,
        maxTimeout: 7000,
        factor: 1.2,
        onRetry: (error: Error, attempt: number) => {
          logger.warn({ attempt, error: error.message }, '[MailTm Polling] Aguardando mensagem...');
        },
      }
    );

    return otp;
  }
}
