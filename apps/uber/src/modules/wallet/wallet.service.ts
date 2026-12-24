import { prisma } from '../../config/database';
import { logger } from '../../core/logger';
import { tokenCryptoService } from '../../integrations/uber/oauth/token-crypto.service';
import { uberClient } from '../../integrations/uber/client/uber-client';
import { uberWalletClient, UberWalletError } from '../../integrations/uber/wallet/uber-wallet.client';
import { UberWalletSummary, AddCardResult } from '../../integrations/uber/wallet/uber-wallet.types';
import { UberPaymentService } from '../uber/paymentService';
import { PaymentCardInput } from '../../core/types';
import { PaymentMethod, Prisma, PaymentType } from '@prisma/client';
import { HttpClient } from '../../core/httpClient';
import { config } from '../../config/env';

import { AccountSessionService } from '../accounts/account-session.service';


export class WalletService {
  /**
   * Valida a posse da conta pelo operador logado (Anti-IDOR) e retorna a conta com credenciais.
   */
  private async validateAccountOwnership(userId: string, accountId: string) {
    if (!accountId) {
      throw new Error('ID da conta é obrigatório.');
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
      throw new Error('Conta não encontrada ou não pertence ao usuário autenticado.');
    }

    return account;
  }

  /**
   * Resgata e decifra os cookies exclusivos de carteira/pagamentos vinculados à conta.
   */
  private async getDecryptedCookies(account: Awaited<ReturnType<typeof this.validateAccountOwnership>>): Promise<string> {
    const cred = account.oauthCredential;
    if (!cred || cred.tokenType !== 'WebSession') {
      throw new Error('A conta não possui uma sessão Web ativa para operações de Wallet.');
    }

    if (!cred.encryptionIv) {
      throw new Error('Metadados criptográficos da sessão corrompidos.');
    }

    try {
      const rawDecrypted = tokenCryptoService.decrypt(cred.encryptedAccessToken, cred.encryptionIv);
      // Usa escopo 'payments' porque o fluxo de vincular cartão chama payments.uber.com/api/paymentProfileCreate
      // O getScopedCookies reconstrói cookies com escopo real de domínio a partir do serializedJar
      return AccountSessionService.getScopedCookies(rawDecrypted, 'payments');
    } catch (err: unknown) {
      logger.error({ accountId: account.id }, '[WalletService] Falha ao descriptografar cookies de sessão.');
      throw new Error('Falha ao decodificar sessão web da conta.');
    }
  }

  /**
   * Detecta a bandeira do cartão com base no BIN/prefixo numérico.
   */
  private detectBrand(cardNumber: string): string {
    const num = cardNumber.replace(/\D/g, '');
    if (/^4/.test(num)) return 'VISA';
    if (/^(5[1-5]|2[2-7])/.test(num)) return 'MASTERCARD';
    if (/^3[47]/.test(num)) return 'AMEX';
    if (/^(6011|65|64[4-9]|622)/.test(num)) return 'DISCOVER';
    if (/^(30[0-5]|36|38)/.test(num)) return 'DINERS';
    if (/^(35)/.test(num)) return 'JCB';
    if (/^(50|5[6-9]|6[0-9])/.test(num)) return 'ELO';
    return 'UNKNOWN';
  }

  /**
   * Consulta a carteira completa da conta (saldo Uber Cash, perfis de pagamento e preferências).
   */
  async getWallet(userId: string, accountId: string): Promise<UberWalletSummary> {
    const account = await this.validateAccountOwnership(userId, accountId);

    // Motor 1: Conta com sessão web autenticada
    if (account.oauthCredential?.tokenType === 'WebSession') {
      const cookies = await this.getDecryptedCookies(account);

      try {
        const [profiles, cash, prefs] = await Promise.all([
          uberWalletClient.getPaymentProfiles(cookies),
          uberWalletClient.getUberCashBalance(cookies).catch(() => ({
            balance: 0,
            currencyCode: 'BRL',
            displayBalance: 'R$ 0,00',
          })),
          uberWalletClient.getPaymentPreferences(cookies).catch(() => ({})),
        ]);

        const defaultUuid = prefs && 'defaultPaymentProfileUuid' in prefs ? (prefs as any).defaultPaymentProfileUuid : undefined;

        // Sincroniza perfis recebidos com a tabela PaymentMethod local
        for (const p of profiles) {
          if (p.paymentProfileUuid) {
            await prisma.paymentMethod.upsert({
              where: {
                accountId_uberPaymentMethodId: {
                  accountId: account.id,
                  uberPaymentMethodId: p.paymentProfileUuid,
                },
              },
              update: {
                cardLastFour: p.cardLast4 || undefined,
                cardBrand: p.cardBrand || undefined,
                updatedAt: new Date(),
              },
              create: {
                accountId: account.id,
                uberPaymentMethodId: p.paymentProfileUuid,
                type: 'CREDIT_CARD',
                cardLastFour: p.cardLast4 || '0000',
                cardBrand: p.cardBrand || 'UNKNOWN',
                isDefault: p.paymentProfileUuid === defaultUuid,
              },
            });
          }
        }

        return {
          accountId: account.id,
          uberCash: cash,
          paymentProfiles: profiles,
          defaultPaymentProfileUuid: defaultUuid,
        };
      } catch (err: unknown) {
        logger.warn({ accountId, err }, '[WalletService] Falha ao consultar wallet ao vivo na Uber, retornando cache local.');
      }
    }

    // Fallback ou Motor 2 (OAuth Oficial / Cache local no banco)
    const storedMethods = await prisma.paymentMethod.findMany({
      where: { accountId: account.id },
      orderBy: { isDefault: 'desc' },
    });

    return {
      accountId: account.id,
      uberCash: {
        balance: 0,
        currencyCode: 'BRL',
        displayBalance: 'R$ 0,00',
      },
      paymentProfiles: storedMethods.map((m: PaymentMethod) => ({
        paymentProfileUuid: m.uberPaymentMethodId,
        tokenType: 'bank_card',
        cardLast4: m.cardLastFour || undefined,
        cardBrand: m.cardBrand || undefined,
        isDefault: m.isDefault,
      })),
      defaultPaymentProfileUuid: storedMethods.find((m: PaymentMethod) => m.isDefault)?.uberPaymentMethodId,
    };
  }

  /**
   * Vincula um novo cartão de crédito/débito na conta Uber via payments.uber.com.
   */
  async addCard(
    userId: string,
    accountId: string,
    cardInput: string | PaymentCardInput,
    cardType: 'debito' | 'credito' = 'debito'
  ): Promise<AddCardResult> {
    const account = await this.validateAccountOwnership(userId, accountId);
    const cookies = await this.getDecryptedCookies(account);

    const card = UberPaymentService.parseCard(cardInput);
    const cardLastFour = card.number.slice(-4);
    const cardBin = card.number.substring(0, 6);
    const cardBrand = this.detectBrand(card.number);

    logger.info(
      { accountId, cardBin, cardLastFour, cardBrand, cardType },
      '[WalletService] Vinculando cartão na carteira da conta Uber...'
    );

    // 1. Vincula o cartão na API de pagamentos da Uber com Braintree + Uber CSE
    let result: Awaited<ReturnType<typeof uberWalletClient.createPaymentProfile>>;
    const desiredFunction: 'DEBIT' | 'CREDIT' = cardType === 'credito' ? 'CREDIT' : 'DEBIT';
    try {
      const walletProxy = config.walletUseDirect ? 'direct' : config.proxyUrl;
      const proxyClient = new HttpClient(walletProxy);
      result = await uberWalletClient.createPaymentProfile(cookies, card, 'pt-BR', proxyClient, desiredFunction);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Falha ao vincular cartão na Uber';
      try {
        await prisma.account.update({
          where: { id: account.id },
          data: {
            notes: `Tentativa de vincular cartão ${cardBrand} final ${cardLastFour} falhou: ${errMsg}`,
            updatedAt: new Date(),
          },
        });
        await prisma.auditLog.create({
          data: {
            userId,
            accountId: account.id,
            action: 'WALLET_CARD_FAILED',
            details: {
              cardBin,
              cardLastFour,
              cardBrand,
              cardType,
              error: errMsg,
              details: err instanceof UberWalletError ? (err.details as any) : undefined,
            },
          },
        });
      } catch {}
      throw err;
    }
    const profileUuid = result.paymentProfileUuid;

    const resolvedBrand = result.cardBrand || cardBrand;
    const resolvedLastFour = result.cardLastFour || cardLastFour;
    // 2. Determina se a Uber aplicou Débito ou Crédito a partir da adquirente/banco emissor
    const displayName = result.displayName || '';
    const lowerDisplayName = displayName.toLowerCase();

    let effectiveFunction: 'debito' | 'credito' =
      result.effectiveFunction === 'DEBIT'
        ? 'debito'
        : result.effectiveFunction === 'CREDIT'
        ? 'credito'
        : cardType;
    let wasOverridden = Boolean(result.wasOverridden);

    if (!result.effectiveFunction) {
      if (lowerDisplayName.includes('débito') || lowerDisplayName.includes('debito') || lowerDisplayName.includes('debit')) {
        effectiveFunction = 'debito';
        if (cardType === 'credito') {
          wasOverridden = true;
        }
      } else if (lowerDisplayName.includes('crédito') || lowerDisplayName.includes('credito') || lowerDisplayName.includes('credit')) {
        effectiveFunction = 'credito';
        if (cardType === 'debito') {
          wasOverridden = true;
        }
      }
    }

    const paymentType = effectiveFunction === 'debito' ? PaymentType.DEBIT_CARD : PaymentType.CREDIT_CARD;
    const overrideNotice = wasOverridden
      ? effectiveFunction === 'debito'
        ? 'Vinculado como Débito (função Crédito indisponível para este cartão)'
        : 'Vinculado como Crédito (função Débito indisponível para este cartão)'
      : undefined;

    if (wasOverridden) {
      logger.warn(
        { accountId, requested: cardType, effective: effectiveFunction, displayName, overrideNotice },
        `[WalletService] Função do cartão ajustada pela Uber: ${overrideNotice}`
      );
    }

    // 2. Persiste atomicamente no banco de dados local
    // Como a diretriz é que a conta normalmente tem 1 cartão ativo, marcamos o novo como default
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // Desmarca defaults anteriores da conta
      await tx.paymentMethod.updateMany({
        where: { accountId: account.id },
        data: { isDefault: false },
      });

      // Cria ou atualiza o novo método de pagamento
      await tx.paymentMethod.upsert({
        where: {
          accountId_uberPaymentMethodId: {
            accountId: account.id,
            uberPaymentMethodId: profileUuid,
          },
        },
        update: {
          cardLastFour: resolvedLastFour,
          cardBrand: resolvedBrand,
          type: paymentType,
          isDefault: true,
          updatedAt: new Date(),
        },
        create: {
          accountId: account.id,
          uberPaymentMethodId: profileUuid,
          type: paymentType,
          cardLastFour: resolvedLastFour,
          cardBrand: resolvedBrand,
          isDefault: true,
        },
      });

      // Atualiza notas da conta removendo menções a recusa anterior
      const noteText = wasOverridden
        ? `Cartão ${resolvedBrand} final ${resolvedLastFour} vinculado como ${effectiveFunction.toUpperCase()} (${overrideNotice} - LIVE).`
        : `Cartão ${resolvedBrand} final ${resolvedLastFour} (${effectiveFunction.toUpperCase()}) vinculado com sucesso (LIVE).`;

      await tx.account.update({
        where: { id: account.id },
        data: {
          notes: noteText,
          updatedAt: new Date(),
        },
      });

      // Registra log de auditoria
      await tx.auditLog.create({
        data: {
          userId,
          accountId: account.id,
          action: 'WALLET_CARD_ADDED',
          details: {
            paymentProfileUuid: profileUuid,
            cardBrand: resolvedBrand,
            cardLastFour: resolvedLastFour,
            displayName: result.displayName,
            requestedFunction: cardType,
            effectiveFunction,
            wasOverridden,
            overrideNotice,
          },
        },
      });
    }, { maxWait: 10000, timeout: 30000 });

    // 3. Se a sincronização de SSO gerou cookies enriquecidos com _csid de carteira, atualiza o storage preservando riderCookies
    if (result.updatedCookies && result.updatedCookies !== cookies && account.oauthCredential?.id) {
      try {
        let cleanUpdated = result.updatedCookies;
        if (cleanUpdated.includes('user_city_ids=[]')) {
          cleanUpdated = cleanUpdated.replace(/user_city_ids=\[\]/g, 'user_city_ids=787');
        }
        if (!cleanUpdated.includes('city_id_cookie_key')) {
          cleanUpdated = `${cleanUpdated}; city_id_cookie_key=787`;
        }
        const currentDecrypted = account.oauthCredential.encryptionIv
          ? tokenCryptoService.decrypt(account.oauthCredential.encryptedAccessToken, account.oauthCredential.encryptionIv)
          : '';
        const updatedPayload = AccountSessionService.updateContext(
          currentDecrypted,
          'wallet',
          cleanUpdated
        );
        const encrypted = tokenCryptoService.encrypt(updatedPayload);
        await prisma.oAuthCredential.update({
          where: { id: account.oauthCredential.id },
          data: {
            encryptedAccessToken: encrypted.encrypted,
            encryptionIv: encrypted.iv,
            updatedAt: new Date(),
          },
        });
        logger.info({ accountId }, '[WalletService] Cookies de Wallet atualizados com sucesso (Rider preservado 100%).');
      } catch (saveErr) {
        logger.warn({ error: saveErr instanceof Error ? saveErr.message : String(saveErr) }, '[WalletService] Aviso ao persistir cookies atualizados.');
      }
    }

    logger.info(
      { accountId, profileUuid, cardBrand: resolvedBrand, cardLastFour: resolvedLastFour },
      '[WalletService] Cartão cadastrado e persistido com sucesso como método padrão!'
    );

    return {
      paymentProfileUuid: profileUuid,
      cardLastFour: resolvedLastFour,
      cardBrand: resolvedBrand,
      cardBin,
      type: paymentType,
      cardType: effectiveFunction,
      wasOverridden,
      overrideNotice,
      displayName: result.displayName,
      isDefault: true,
    };
  }

  /**
   * Define um método de pagamento específico como padrão da conta.
   */
  async setDefaultPaymentMethod(userId: string, accountId: string, paymentMethodId: string): Promise<void> {
    const account = await this.validateAccountOwnership(userId, accountId);

    const target = await prisma.paymentMethod.findFirst({
      where: {
        accountId: account.id,
        OR: [{ id: paymentMethodId }, { uberPaymentMethodId: paymentMethodId }],
      },
    });

    if (!target) {
      throw new Error('Método de pagamento não encontrado nesta conta.');
    }

    await prisma.$transaction([
      prisma.paymentMethod.updateMany({
        where: { accountId: account.id },
        data: { isDefault: false },
      }),
      prisma.paymentMethod.update({
        where: { id: target.id },
        data: { isDefault: true },
      }),
      prisma.auditLog.create({
        data: {
          userId,
          accountId: account.id,
          action: 'WALLET_DEFAULT_METHOD_CHANGED',
          details: {
            paymentMethodId: target.id,
            uberPaymentMethodId: target.uberPaymentMethodId,
          },
        },
      }),
    ]);

    logger.info(
      { accountId, targetMethodId: target.id },
      '[WalletService] Método de pagamento padrão atualizado com sucesso.'
    );
  }
}

export const walletService = new WalletService();
