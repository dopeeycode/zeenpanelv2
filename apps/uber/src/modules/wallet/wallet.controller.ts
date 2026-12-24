import axios from 'axios';
import { Request, Response } from 'express';
import { walletService } from './wallet.service';
import { UberWalletError } from '../../integrations/uber/wallet/uber-wallet.client';
import { logger } from '../../core/logger';

export class WalletController {
  /**
   * GET /api/v1/wallet/:accountId
   * Consulta os dados da carteira, saldo Uber Cash e cartões vinculados.
   */
  async getWallet(req: Request, res: Response): Promise<void> {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Usuário não autenticado.' });
      return;
    }

    const { accountId } = req.params;

    try {
      const wallet = await walletService.getWallet(userId, accountId);
      res.json({ success: true, data: wallet });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erro ao consultar carteira.';
      const statusCode = message.includes('não encontrada') ? 404 : 400;
      res.status(statusCode).json({ success: false, error: message });
    }
  }

  /**
   * POST /api/v1/wallet/:accountId/cards
   * Vincula um novo cartão de crédito/débito na conta Uber.
   * Suporta string no formato pipe (numero|mes|ano|cvv) ou objeto { number, expMonth, expYear, cvv }.
   */
  async addCard(req: Request, res: Response): Promise<void> {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Usuário não autenticado.' });
      return;
    }

    const { accountId } = req.params;
    const body = req.body || {};

    // Extrai o input do cartão de forma flexível e a função desejada (debito vs credito)
    const cardInput = body.card !== undefined ? body.card : body;
    const rawCardType = body.cardType || body.type;
    const cardType: 'debito' | 'credito' =
      rawCardType === 'credito' || rawCardType === 'CREDIT_CARD' ? 'credito' : 'debito';

    if (!cardInput) {
      res.status(400).json({
        success: false,
        error: 'Dados do cartão não informados. Envie { card: "numero|mes|ano|cvv" } ou objeto com number, expMonth, expYear e cvv.',
      });
      return;
    }

    try {
      const result = await walletService.addCard(userId, accountId, cardInput, cardType);
      const effectiveFunctionStr = (result.cardType || cardType).toUpperCase();
      const message = result.wasOverridden
        ? `Cartão vinculado como ${effectiveFunctionStr} (função ${cardType.toUpperCase()} indisponível para este cartão pela Uber).`
        : `Cartão (${effectiveFunctionStr}) vinculado com sucesso na carteira Uber!`;

      res.status(201).json({
        success: true,
        data: result,
        message,
      });
    } catch (err: unknown) {
      if (err instanceof UberWalletError) {
        res.status(err.statusCode).json({
          success: false,
          error: err.message,
          details: err.details,
        });
        return;
      }

      if (axios.isAxiosError(err)) {
        const respData = err.response?.data;
        const status = err.response?.status || 500;
        const detailMsg =
          typeof respData === 'string'
            ? respData
            : (respData as any)?.error?.message || (respData as any)?.message || JSON.stringify(respData);
        res.status(status).json({
          success: false,
          error: `Erro HTTP ${status} na Uber: ${detailMsg}`,
          details: respData,
        });
        return;
      }

      const message = err instanceof Error ? err.message : 'Falha ao vincular cartão.';
      const statusCode =
        message.includes('inválido') || message.includes('Formato')
          ? 400
          : message.includes('não encontrada')
          ? 404
          : 500;

      res.status(statusCode).json({ success: false, error: message });
    }
  }

  /**
   * PUT /api/v1/wallet/:accountId/cards/:paymentMethodId/default
   * Define um método de pagamento como padrão da conta.
   */
  async setDefaultMethod(req: Request, res: Response): Promise<void> {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Usuário não autenticado.' });
      return;
    }

    const { accountId, paymentMethodId } = req.params;
    const targetId = paymentMethodId || req.body?.paymentMethodId;

    if (!targetId) {
      res.status(400).json({ success: false, error: 'ID do método de pagamento é obrigatório.' });
      return;
    }

    try {
      await walletService.setDefaultPaymentMethod(userId, accountId, targetId);
      res.json({
        success: true,
        message: 'Método de pagamento padrão atualizado com sucesso.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erro ao atualizar método padrão.';
      const statusCode = message.includes('não encontrado') ? 404 : 400;
      res.status(statusCode).json({ success: false, error: message });
    }
  }
}

export const walletController = new WalletController();
