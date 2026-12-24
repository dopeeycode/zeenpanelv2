import { TelegramClientService } from './client.service';
import { SmsBotNumberResult, SmsBotOtpResult, TelegramBotMessage } from './types';
import { logger } from '../core/logger';
import { config } from '../config/env';
import { Api } from 'telegram';

/**
 * Serviço especializado na interação com bots de SMS descartável no Telegram (@sms24h_bot / @store24h_bot).
 */
export class SmsBotService {
  private clientService: TelegramClientService;
  private botUsername: string;
  private lastNumberMsgId?: number;
  private static globalLastMsgId: number = 0;
  private static globalLastPhone: string = '';

  constructor(clientService?: TelegramClientService, botUsername?: string) {
    const botUser = botUsername || config.tgBotUsername || 'sms24h_bot';
    this.botUsername = botUser.startsWith('@') ? botUser : `@${botUser}`;
    this.lastNumberMsgId = undefined;

    this.clientService =
      clientService ||
      new TelegramClientService({
        apiId: config.tgApiId,
        apiHash: config.tgApiHash,
        phoneNumber: config.tgPhoneNumber,
        sessionFile: config.tgSessionFile,
        botUsername: this.botUsername,
      });
  }

  /**
   * Procura e clica em um botão específico que corresponda a um dos termos de busca.
   */
  private async findAndClickButton(msg: TelegramBotMessage, searchTerms: string[]): Promise<boolean> {
    if (!msg.buttons || msg.buttons.length === 0) return false;

    for (const row of msg.buttons) {
      for (const btn of row) {
        const textLower = btn.text.toLowerCase();
        for (const term of searchTerms) {
          if (textLower.includes(term.toLowerCase())) {
            logger.info({ btnText: btn.text, msgId: msg.id }, '[SmsBotService] Clicando no botão inline correspondente...');
            await this.clientService.clickButton(this.botUsername, msg.id, btn.data);
            return true;
          }
        }
      }
    }
    return false;
  }

  /**
   * Clica no primeiro botão inline disponível na mensagem. Se não houver botões no payload da mensagem,
   * busca a mensagem atualizada diretamente no Telegram via MTProto para garantir os botões.
   */
  private async clickFirstAvailableButton(msg: TelegramBotMessage): Promise<boolean> {
    if (msg.buttons && msg.buttons.length > 0 && msg.buttons[0].length > 0) {
      const btn = msg.buttons[0][0];
      logger.info({ btnText: btn.text, msgId: msg.id }, '[SmsBotService] Clicando no primeiro botão disponível...');
      await this.clientService.clickButton(this.botUsername, msg.id, btn.data);
      return true;
    }

    try {
      const client = await this.clientService.connect();
      const history = await client.getMessages(this.botUsername, { limit: 1 });
      if (history && history.length > 0) {
        const latest = history[0];
        if (latest.replyMarkup && latest.replyMarkup instanceof Api.ReplyInlineMarkup) {
          for (const row of latest.replyMarkup.rows) {
            for (const btn of row.buttons) {
              if (btn instanceof Api.KeyboardButtonCallback) {
                logger.info({ btnText: btn.text, msgId: latest.id }, '[SmsBotService] Clicando no botão extraído via MTProto history...');
                await this.clientService.clickButton(this.botUsername, latest.id, btn.data as Buffer);
                return true;
              }
            }
          }
        }
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      logger.warn({ error: errorMsg }, '[SmsBotService] Falha ao re-buscar botões via MTProto history.');
    }

    return false;
  }

  /**
   * Solicita um novo número de telefone descartável ao bot no Telegram (@sms24h_bot / @store24h_bot).
   * FLUXO COMPLETO DE 3 CLIQUES:
   * 1. /start ➔ Clique MsgId "Gerar Número"
   * 2. Catálogo ➔ Clique MsgId "Uber | R$ 0,40"
   * 3. Confirmação do Servidor ➔ Clique MsgId botão roxo "• 🇧🇷 sms24h | 510238 | R$ 0,40"
   * 4. Leitura do Número Comprado ➔ Extrai Sem DDI (ex: 86954289219)
   */
  public async getNewNumber(serviceName = 'Uber', countryName = 'Brasil'): Promise<SmsBotNumberResult> {
    logger.info({ bot: this.botUsername, serviceName, countryName, previousPhone: SmsBotService.globalLastPhone }, '[SmsBotService] Solicitando novo número descartável...');

    // 1. Garante conexão MTProto com o Telegram
    await this.clientService.connect();

    // 2. Envia o comando /start para abrir o menu principal
    const startSentMsg = await this.clientService.sendMessage(this.botUsername, '/start');
    const startMsgId = Math.max(startSentMsg?.id || 0, SmsBotService.globalLastMsgId);

    // NÍVEL 1: Aguarda mensagem principal com o botão "Gerar Número"
    const startMsg = await this.clientService.waitForMessage(
      this.botUsername,
      (msg) => msg.text.includes('Bem-vindo') || msg.text.includes('Gerar') || (msg.buttons !== undefined && msg.buttons.length > 0),
      20000,
      startMsgId
    );

    const clickedLevel1 = await this.findAndClickButton(startMsg, ['Gerar Número', 'Gerar', 'Número']);
    if (!clickedLevel1) {
      await this.findAndClickButton(startMsg, ['Uber']);
    }

    // NÍVEL 2: Aguarda a mensagem do catálogo de serviços ("Escolha abaixo o serviço desejado")
    const catalogMsg = await this.clientService.waitForMessage(
      this.botUsername,
      (msg) =>
        msg.text.includes('Escolha abaixo') ||
        msg.text.includes('serviço') ||
        (msg.buttons !== undefined && msg.buttons.some((r) => r.some((b) => b.text.toLowerCase().includes('uber')))),
      20000,
      startMsg.id
    );

    // Clica no botão do Uber ("Uber | R$ 0,40")
    const clickedLevel2 = await this.findAndClickButton(catalogMsg, ['Uber', 'uber']);
    if (!clickedLevel2) {
      await this.clickFirstAvailableButton(catalogMsg);
    }

    // NÍVEL 3: Aguarda a mensagem de confirmação da opção do servidor ("sms24h | 510238 | R$ 0,40")
    const confirmMsg = await this.clientService.waitForMessage(
      this.botUsername,
      (msg) =>
        msg.buttons !== undefined &&
        msg.buttons.length > 0 &&
        (msg.text.includes('sms24h') || msg.text.includes('510238') || msg.text.includes('0,40') || msg.text.includes('Perfil') || msg.text.includes('Saldo')),
      20000,
      catalogMsg.id
    );

    // Clica no botão roxo de emissão final ("• 🇧🇷 sms24h | 510238 | R$ 0,40")
    const clickedLevel3 = await this.findAndClickButton(confirmMsg, ['sms24h', '510238', '0,40', 'Brasil']);
    if (!clickedLevel3) {
      logger.info({ msgId: confirmMsg.id }, '[SmsBotService] Clicando no botão de confirmação roxo Nível 3...');
      await this.clickFirstAvailableButton(confirmMsg);
    }

    // Limite mínimo: a mensagem de compra DEVE ser estritamente posterior à confirmação e ao último número gerado
    const minNumberMsgId = Math.max(confirmMsg.id, SmsBotService.globalLastMsgId);

    // RESULTADO FINAL: Aguarda a mensagem com o NOVO número de telefone comprado enviado pelo bot ("Sem DDI:" ou "Número:")
    const numberMsg = await this.clientService.waitForMessage(
      this.botUsername,
      (msg) => {
        // Ignora mensagens anteriores ou a mesma mensagem de número anterior
        if (msg.id <= minNumberMsgId) return false;
        if (!msg.text.includes('Sem DDI:') && !msg.text.includes('Número:')) return false;
        if (msg.text.includes('Perfil') || msg.text.includes('Escolha abaixo')) return false;

        // Se houver registro do número anterior, valida que a mensagem contém um número NOVO
        if (SmsBotService.globalLastPhone) {
          const numMatch = msg.text.match(/Número:\s*(\+?\d+)/i) || msg.text.match(/Sem DDI:\s*(\d+)/i);
          if (numMatch) {
            const digits = numMatch[1].replace(/\D/g, '');
            if (digits === SmsBotService.globalLastPhone || digits.endsWith(SmsBotService.globalLastPhone)) {
              return false; // Mensagem com o mesmo número anterior! Aguarda mensagem nova do bot!
            }
          }
        }
        return true;
      },
      45000,
      minNumberMsgId + 1
    );

    // Extrai com prioridade máxima o campo "Número: 55..." (com DDI), ignorando "Sem DDI:"
    const fullMatch = numberMsg.text.match(/Número:\s*(\+?\d+)/i) || numberMsg.text.match(/\b(55\d{10,11})\b/);
    const cleanMatch = numberMsg.text.match(/Sem DDI:\s*(\d+)/i);

    let rawPhone = '';
    if (fullMatch) {
      rawPhone = fullMatch[1].replace(/\D/g, '');
    } else if (cleanMatch) {
      rawPhone = `55${cleanMatch[1].replace(/\D/g, '')}`;
    }

    // Garante que o telefone principal possua sempre o DDI 55 (ex: 5531933013458)
    if (rawPhone && !rawPhone.startsWith('55')) {
      rawPhone = `55${rawPhone}`;
    }

    const cleanPhone = cleanMatch ? cleanMatch[1].replace(/\D/g, '') : rawPhone.replace(/^55/, '');

    if (!rawPhone) {
      throw new Error(`[SmsBotService] Não foi possível extrair o número de telefone da mensagem final: "${numberMsg.text}"`);
    }

    const pinMatch = numberMsg.text.match(/PIN de cliente:\s*(\d+)/i) || numberMsg.text.match(/Id:\s*(\d+)/i);
    const orderId = pinMatch ? pinMatch[1] : undefined;

    this.lastNumberMsgId = numberMsg.id;
    SmsBotService.globalLastMsgId = numberMsg.id;
    SmsBotService.globalLastPhone = cleanPhone;

    logger.info(
      { orderId, phone: rawPhone, cleanPhone, source: fullMatch ? 'Número (com DDI)' : 'Sem DDI', msgId: numberMsg.id },
      '[SmsBotService] Novo número virgem obtido com sucesso do Telegram Bot!'
    );

    return {
      orderId,
      phone: rawPhone, // Sempre completo com DDI (ex: 5531933013458)
      cleanPhone,
      rawText: numberMsg.text,
    };
  }

  /**
   * Extrai de forma resiliente o código OTP numérico da Uber recebido pelo bot.
   * Suporta formatos:
   * - "SMS Recebido! Seu código de segurança Uber é: 4192." (formato oficial)
   * - "1° Código SMS: 7241"
   * - "Código SMS: 7241"
   * - "Seu código Uber é: 4192"
   */
  public extractOtpCodes(text: string): string[] {
    if (!text) return [];

    // Ignora mensagens de catálogo, promoções, saldo, etc.
    if (text.includes('LOGINS DISPONÍVEIS') || text.includes('HOTMAIL') || text.includes('Para recarregar envie /recarga')) {
      return [];
    }

    const codes: string[] = [];

    // 1. Padrão Uber Oficial: "código de segurança Uber é: 4192" ou "código Uber é: 4192"
    const uberSecurityMatches = Array.from(
      text.matchAll(/(?:código|code)[^:\d\n]{0,35}(?:é|is|:)\s*:?\s*(\d{4,6})/gi)
    );
    for (const m of uberSecurityMatches) {
      if (m[1]) codes.push(m[1]);
    }

    // 2. Padrão "1° Código SMS: 7241" ou "Código SMS: 7241"
    const smsCodeMatches = Array.from(
      text.matchAll(/(?:1°|2°|3°|4°)?\s*código\s*(?:sms)?\s*:\s*(\d{4,6})/gi)
    );
    for (const m of smsCodeMatches) {
      if (m[1] && !codes.includes(m[1])) codes.push(m[1]);
    }

    // 3. Padrão "SMS Recebido! ... : 4192"
    if (codes.length === 0 && /sms\s*recebido/i.test(text)) {
      const match = text.match(/:\s*(\d{4,6})\b/);
      if (match) {
        codes.push(match[1]);
      }
    }

    return codes;
  }

  /**
   * Aguarda pelo recebimento da mensagem contendo o código OTP do SMS enviado pela Uber.
   * Suporta múltiplos OTPs (1°, 2°, 3° SMS) extraindo sempre o código mais recente.
   * @param targetPhone Número de telefone ou ID da ativação
   * @param timeoutMs Tempo limite de espera (padrão 90s)
   * @param expectedOtpIndex Se especificado, aguarda até que existam pelo menos N códigos SMS na mensagem
   */
  public async waitForSms(
    targetPhone: string,
    timeoutMs = 90000,
    expectedOtpIndex?: number,
    abortSignal?: AbortSignal
  ): Promise<SmsBotOtpResult> {
    logger.info({ targetPhone, timeoutMs, expectedOtpIndex }, '[SmsBotService] Aguardando mensagem SMS OTP do bot...');

    const minId = this.lastNumberMsgId || SmsBotService.globalLastMsgId;
    const cleanTarget = targetPhone ? targetPhone.replace(/\D/g, '').replace(/^55/, '') : '';

    const otpMsg = await this.clientService.waitForMessage(
      this.botUsername,
      (msg) => {
        // Se houver ID mínimo da mensagem de compra, não aceita mensagens anteriores
        if (minId && msg.id < minId) {
          return false;
        }

        // Se targetPhone foi informado, garante que a mensagem menciona este número (ou é a mensagem do número atual)
        if (cleanTarget && this.lastNumberMsgId && msg.id !== this.lastNumberMsgId) {
          const textDigits = msg.text.replace(/\D/g, '');
          if (!textDigits.includes(cleanTarget)) {
            return false;
          }
        }

        const codes = this.extractOtpCodes(msg.text);
        if (codes.length === 0) return false;
        if (expectedOtpIndex && expectedOtpIndex > 1) {
          return codes.length >= expectedOtpIndex;
        }
        return true;
      },
      timeoutMs,
      minId,
      abortSignal
    );

    const codes = this.extractOtpCodes(otpMsg.text);

    if (!codes || codes.length === 0) {
      throw new Error(`[SmsBotService] Nenhum código OTP numérico foi encontrado na mensagem: "${otpMsg.text}"`);
    }

    // Pega o último código OTP (o mais novo recebido)
    const code = codes[codes.length - 1];

    logger.info(
      { code, totalOtps: codes.length, selectedIndex: codes.length, textSnippet: otpMsg.text.substring(0, 100) },
      '[SmsBotService] Código OTP mais recente extraído do bot Telegram com sucesso!'
    );

    return {
      code,
      rawText: otpMsg.text,
      receivedAt: new Date(),
    };
  }

  /**
   * Procura pela mensagem com o pedido ativo e clica no botão de cancelamento/reembolso.
   * Termos procurados: ['cancelar', 'cancelamento', 'reembolso', 'reembolsar', 'cancel', '❌']
   */
  public async cancelActiveNumber(phoneOrOrderId?: string): Promise<boolean> {
    logger.info({ phoneOrOrderId, bot: this.botUsername }, '[SmsBotService] Iniciando processo de cancelamento/reembolso no bot...');
    try {
      const client = await this.clientService.connect();
      const history = await client.getMessages(this.botUsername, { limit: 10 });
      if (!history || history.length === 0) {
        logger.warn('[SmsBotService] Nenhuma mensagem encontrada no histórico para cancelar.');
        return false;
      }

      const cancelTerms = ['cancelar', 'cancelamento', 'reembolsar', 'reembolso', 'cancel', '❌'];

      // Percorre as mensagens recentes em busca de botões de cancelamento
      for (const msg of history) {
        if (msg.replyMarkup && msg.replyMarkup instanceof Api.ReplyInlineMarkup) {
          for (const row of msg.replyMarkup.rows) {
            for (const btn of row.buttons) {
              if (btn instanceof Api.KeyboardButtonCallback) {
                const textLower = btn.text.toLowerCase();
                const isCancelButton = cancelTerms.some((term) => textLower.includes(term));
                if (isCancelButton) {
                  logger.info({ btnText: btn.text, msgId: msg.id }, '[SmsBotService] Botão de cancelamento encontrado! Clicando...');
                  await this.clientService.clickButton(this.botUsername, msg.id, btn.data as Buffer);

                  // Aguarda 1.5s para ver se o bot pede confirmação
                  await new Promise((r) => setTimeout(r, 1500));
                  const updatedHistory = await client.getMessages(this.botUsername, { limit: 2 });
                  if (updatedHistory && updatedHistory.length > 0) {
                    const latest = updatedHistory[0];
                    if (latest.replyMarkup && latest.replyMarkup instanceof Api.ReplyInlineMarkup) {
                      for (const confRow of latest.replyMarkup.rows) {
                        for (const confBtn of confRow.buttons) {
                          if (confBtn instanceof Api.KeyboardButtonCallback) {
                            const confLower = confBtn.text.toLowerCase();
                            if (confLower.includes('sim') || confLower.includes('confirmar') || confLower.includes('cancelar')) {
                              logger.info({ confBtnText: confBtn.text, msgId: latest.id }, '[SmsBotService] Clicando na confirmação de cancelamento...');
                              await this.clientService.clickButton(this.botUsername, latest.id, confBtn.data as Buffer);
                              break;
                            }
                          }
                        }
                      }
                    }
                  }

                  logger.info('[SmsBotService] Número cancelado e reembolso solicitado com sucesso no bot!');
                  return true;
                }
              }
            }
          }
        }
      }

      logger.warn('[SmsBotService] Nenhum botão de cancelamento encontrado nas mensagens recentes do bot.');
      return false;
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      logger.error({ error: errorMsg }, '[SmsBotService] Erro ao tentar cancelar número no Telegram Bot.');
      return false;
    }
  }

  /**
   * Consulta e extrai o saldo real em conta no bot do Telegram (@store24h_bot).
   * Fluxo real do bot:
   * 1. Envia /start
   * 2. Clica no botão inline "• Gerar Número"
   * 3. O bot responde com "🧾 Seu perfil: \n ├ 💸Saldo: R$ XX,XX"
   * 4. Extrai o valor real do campo Saldo via regex estrito.
   */
  public async getBotBalance(): Promise<string> {
    logger.info({ bot: this.botUsername }, '[SmsBotService] Consultando saldo atual no bot do Telegram via /balance...');
    try {
      await this.clientService.connect();

      // Função auxiliar estrita para extrair saldo do texto (ex: "💰 Seu saldo é: 13,16" ou "💸Saldo: R$ 13,16")
      const extractBalanceFromText = (text: string): string | null => {
        if (!text) return null;
        // Padrão estrito: busca "saldo é: 13,16", "Saldo: R$ 13,16", "balance: 13.16", etc.
        const match =
          text.match(/(?:saldo|💸saldo|carteira|balance|créditos?)\s*(?:é|is)?\s*:\s*(?:R\$\s*)?([\d.,]+)/i) ||
          text.match(/💰\s*Seu saldo\s*(?:é|is)?\s*:\s*(?:R\$\s*)?([\d.,]+)/i);

        if (match) {
          const val = match[1].replace(',', '.');
          const num = parseFloat(val);
          if (!isNaN(num)) {
            return `R$ ${num.toFixed(2).replace('.', ',')}`;
          }
          return `R$ ${match[1]}`;
        }
        return null;
      };

      // 1. Envia comando /balance diretamente para precisão máxima e resposta imediata
      await this.clientService.sendMessage(this.botUsername, '/balance');

      try {
        const balanceMsg = await this.clientService.waitForMessage(
          this.botUsername,
          (msg) =>
            msg.text.toLowerCase().includes('saldo') ||
            msg.text.toLowerCase().includes('balance') ||
            msg.text.includes('💰') ||
            msg.text.includes('💸'),
          8000
        );

        const balanceFromCmd = extractBalanceFromText(balanceMsg.text);
        if (balanceFromCmd) {
          logger.info({ balance: balanceFromCmd }, '[SmsBotService] Saldo obtido com sucesso via comando direto /balance!');
          return balanceFromCmd;
        }
      } catch (err: unknown) {
        logger.info('[SmsBotService] Resposta direta ao /balance não capturada ou em formato diferente. Tentando menu /start...');
      }

      // 2. Fallback: Envia comando /start para abrir o menu do bot caso o bot não suporte /balance
      await this.clientService.sendMessage(this.botUsername, '/start');

      const startMsg = await this.clientService.waitForMessage(
        this.botUsername,
        (msg) =>
          (msg.buttons !== undefined && msg.buttons.length > 0) ||
          msg.text.toLowerCase().includes('bem-vindo') ||
          msg.text.toLowerCase().includes('pin de cliente'),
        10000
      );

      let balance = extractBalanceFromText(startMsg.text);
      if (balance) {
        logger.info({ balance }, '[SmsBotService] Saldo extraído da mensagem /start!');
        return balance;
      }

      // 3. Clica no botão "• Gerar Número" para carregar o perfil e saldo
      const clickedGenerate = await this.findAndClickButton(startMsg, [
        'Gerar Número',
        'Gerar',
        'Número',
        'services',
      ]);

      if (clickedGenerate) {
        try {
          const profileMsg = await this.clientService.waitForMessage(
            this.botUsername,
            (msg) =>
              msg.text.toLowerCase().includes('saldo') ||
              msg.text.toLowerCase().includes('perfil') ||
              msg.text.includes('💸'),
            10000
          );
          balance = extractBalanceFromText(profileMsg.text);
          if (balance) {
            logger.info({ balance }, '[SmsBotService] Saldo extraído do perfil do cliente!');
            return balance;
          }
        } catch {}
      }

      // 4. Verificação no histórico recente do bot
      const client = await this.clientService.connect();
      const history = await client.getMessages(this.botUsername, { limit: 5 });
      for (const msg of history) {
        if (msg.message) {
          balance = extractBalanceFromText(msg.message);
          if (balance) {
            logger.info({ balance }, '[SmsBotService] Saldo extraído do histórico recente do bot!');
            return balance;
          }
        }
      }

      throw new Error(
        `[SmsBotService] O bot respondeu mas o padrão de texto de saldo não foi localizado.`
      );
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      logger.error({ error: errorMsg }, '[SmsBotService] Erro ao consultar saldo no bot do Telegram.');
      throw new Error(`Falha ao consultar saldo no bot do Telegram: ${errorMsg}`);
    }
  }
}

