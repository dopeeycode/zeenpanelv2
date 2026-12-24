import { Request, Response } from 'express';
import { accountsService } from './accounts.service';
import { getAuthenticatedUserId } from '../../middlewares/auth.middleware';
import { logger } from '../../core/logger';
import { AccountStatus } from '@prisma/client';
import { prisma } from '../../config/database';
import { tokenCryptoService } from '../../integrations/uber/oauth/token-crypto.service';
import { accountBrowserService } from './account-browser.service';
import { AccountSessionService } from './account-session.service';

export class AccountsController {
  async listAccounts(req: Request, res: Response): Promise<void> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { page, limit, folderId, status, search } = req.query;

      const result = await accountsService.listAccounts(userId, {
        page: page ? Number(page) : undefined,
        limit: limit ? Number(limit) : undefined,
        folderId: folderId ? String(folderId) : undefined,
        status: status ? (String(status) as AccountStatus) : undefined,
        search: search ? String(search) : undefined,
      });

      res.json({ success: true, data: result });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg }, '[AccountsController] Erro ao listar contas');
      res.status(500).json({ success: false, error: msg });
    }
  }

  async getAccountById(req: Request, res: Response): Promise<void> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const accountId = req.params.id;

      const account = await accountsService.getAccountById(userId, accountId);
      if (!account) {
        res.status(404).json({ success: false, error: 'Conta não encontrada.' });
        return;
      }

      res.json({ success: true, data: account });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg }, '[AccountsController] Erro ao buscar conta por ID');
      res.status(500).json({ success: false, error: msg });
    }
  }

  async updateAccount(req: Request, res: Response): Promise<void> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const accountId = req.params.id;
      const { status, notes, folderId, proxy } = req.body;

      const account = await accountsService.updateAccount(userId, accountId, {
        status,
        notes,
        folderId,
        proxy,
      });

      res.json({ success: true, data: account });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg }, '[AccountsController] Erro ao atualizar conta');
      res.status(400).json({ success: false, error: msg });
    }
  }

  async bulkMove(req: Request, res: Response): Promise<void> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { accountIds, targetFolderId } = req.body;

      if (!Array.isArray(accountIds) || accountIds.length === 0) {
        res.status(400).json({ success: false, error: 'O array "accountIds" é obrigatório e não pode estar vazio.' });
        return;
      }

      const result = await accountsService.bulkMoveAccounts(
        userId,
        accountIds,
        targetFolderId !== undefined ? targetFolderId : null
      );

      res.json({
        success: true,
        message: `${result.movedCount} conta(s) movida(s) com sucesso.`,
        ...result,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg }, '[AccountsController] Erro ao mover contas em lote');
      res.status(400).json({ success: false, error: msg });
    }
  }

  async bulkDelete(req: Request, res: Response): Promise<void> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { accountIds } = req.body;

      if (!Array.isArray(accountIds) || accountIds.length === 0) {
        res.status(400).json({ success: false, error: 'O array "accountIds" é obrigatório e não pode estar vazio.' });
        return;
      }

      const result = await accountsService.bulkDeleteAccounts(userId, accountIds);

      res.json({
        success: true,
        message: `${result.deletedCount} conta(s) excluída(s) com sucesso.`,
        ...result,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg }, '[AccountsController] Erro ao excluir contas em lote');
      res.status(400).json({ success: false, error: msg });
    }
  }

  async bulkClearErrors(req: Request, res: Response): Promise<void> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { accountIds } = req.body || {};

      const result = await accountsService.bulkClearErrors(
        userId,
        Array.isArray(accountIds) && accountIds.length > 0 ? accountIds : undefined
      );

      res.json({
        success: true,
        message: `${result.clearedCount} conta(s) tiveram seus erros apagados com sucesso.`,
        ...result,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg }, '[AccountsController] Erro ao limpar erros das contas');
      res.status(400).json({ success: false, error: msg });
    }
  }

  async seedAccounts(req: Request, res: Response): Promise<void> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const result = await accountsService.seedAccounts(userId);

      res.json({
        success: true,
        message: `${result.createdCount} conta(s) inicializada(s) no PostgreSQL.`,
        data: result,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg }, '[AccountsController] Erro ao inicializar contas');
      res.status(500).json({ success: false, error: msg });
    }
  }

  async createAccount(req: Request, res: Response): Promise<void> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { email, phone, firstName, lastName, proxy, notes, folderId, sessionCookies } = req.body;

      if (!email) {
        res.status(400).json({ success: false, error: 'O campo "email" é obrigatório.' });
        return;
      }

      const account = await accountsService.registerCreatedAccount({
        userId,
        email,
        phone,
        firstName,
        lastName,
        proxy,
        notes,
        folderId,
        sessionCookies,
      });

      res.status(201).json({ success: true, data: account });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg }, '[AccountsController] Erro ao criar conta');
      res.status(400).json({ success: false, error: msg });
    }
  }

  async openBrowser(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { targetUrl } = req.body || {};

      const account = await prisma.account.findUnique({
        where: { id },
        include: { oauthCredential: true },
      });

      if (!account) {
        res.status(404).json({ success: false, error: 'Conta não encontrada no sistema.' });
        return;
      }

      let cookies: string | undefined;
      if (account.oauthCredential?.encryptedAccessToken && account.oauthCredential?.encryptionIv) {
        try {
          const decrypted = tokenCryptoService.decrypt(
            account.oauthCredential.encryptedAccessToken,
            account.oauthCredential.encryptionIv
          );
          const isWallet = (targetUrl || '').includes('wallet') || (targetUrl || '').includes('payments');
          const parsed = AccountSessionService.parse(decrypted);
          // Prioriza o contexto alvo, mas utiliza qualquer sessão ativa existente para viabilizar SSO suave
          cookies = isWallet
            ? (parsed.walletCookies || parsed.riderCookies)
            : (parsed.riderCookies || parsed.walletCookies);
        } catch {
          logger.warn({ accountId: id }, '[AccountsController] Aviso: Não foi possível decriptar cookies da conta.');
        }
      }

      const effectiveTargetUrl = targetUrl || 'https://m.uber.com/go/';
      const result = await accountBrowserService.openAccountBrowser(
        account.id,
        account.email,
        cookies,
        effectiveTargetUrl
      );

      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg, accountId: req.params?.id }, '[AccountsController] Erro ao abrir navegador da conta');
      res.status(500).json({ success: false, error: msg });
    }
  }

  async updateCookies(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { cookies } = req.body;

      if (!cookies) {
        res.status(400).json({ success: false, error: 'O campo "cookies" (string ou JSON array) é obrigatório.' });
        return;
      }

      const account = await prisma.account.findUnique({
        where: { id },
      });

      if (!account) {
        res.status(404).json({ success: false, error: 'Conta não encontrada no sistema.' });
        return;
      }

      let cookieStringToSave = '';
      if (Array.isArray(cookies)) {
        cookieStringToSave = cookies
          .filter((c: any) => c && c.name && c.value !== undefined)
          .map((c: any) => `${c.name}=${c.value}`)
          .join('; ');
      } else if (typeof cookies === 'string') {
        const trimmed = cookies.trim();
        if (trimmed.startsWith('[')) {
          try {
            const parsed = JSON.parse(trimmed);
            if (Array.isArray(parsed)) {
              cookieStringToSave = parsed
                .filter((c: any) => c && c.name && c.value !== undefined)
                .map((c: any) => `${c.name}=${c.value}`)
                .join('; ');
            } else {
              cookieStringToSave = trimmed;
            }
          } catch {
            cookieStringToSave = trimmed;
          }
        } else {
          cookieStringToSave = trimmed;
        }
      }

      const dualPayload = AccountSessionService.serialize({
        walletCookies: cookieStringToSave,
        riderCookies: cookieStringToSave,
        paymentsCookies: cookieStringToSave,
      });
      const encrypted = tokenCryptoService.encrypt(dualPayload);
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      await prisma.oAuthCredential.upsert({
        where: { accountId: id },
        update: {
          encryptedAccessToken: encrypted.encrypted,
          encryptionIv: encrypted.iv,
          encryptionKeyId: encrypted.keyId,
          expiresAt,
          tokenType: 'WebSession',
          scope: 'web:graphql',
          updatedAt: new Date(),
        },
        create: {
          accountId: id,
          encryptedAccessToken: encrypted.encrypted,
          encryptionIv: encrypted.iv,
          encryptionKeyId: encrypted.keyId,
          expiresAt,
          tokenType: 'WebSession',
          scope: 'web:graphql',
        },
      });

      logger.info({ accountId: id }, '[AccountsController] Cookies atualizados e criptografados com sucesso.');

      res.json({
        success: true,
        message: 'Cookies da conta atualizados e sincronizados com sucesso!',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg, accountId: req.params?.id }, '[AccountsController] Erro ao atualizar cookies da conta');
      res.status(500).json({ success: false, error: msg });
    }
  }

  async syncBrowserCookies(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const result = await accountBrowserService.syncAccountCookies(id);
      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg, accountId: req.params?.id }, '[AccountsController] Erro ao sincronizar cookies do navegador');
      res.status(500).json({ success: false, error: msg });
    }
  }

  async listContacts(req: Request, res: Response): Promise<void> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const accountId = req.params.id;
      const contacts = await accountsService.listContacts(userId, accountId);
      res.json({ success: true, data: contacts });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg, accountId: req.params?.id }, '[AccountsController] Erro ao listar contatos da conta');
      res.status(500).json({ success: false, error: msg });
    }
  }

  async createContact(req: Request, res: Response): Promise<void> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const accountId = req.params.id;
      const contact = await accountsService.createContact(userId, accountId, req.body);
      res.status(201).json({ success: true, data: contact });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg, accountId: req.params?.id }, '[AccountsController] Erro ao criar contato para a conta');
      res.status(400).json({ success: false, error: msg });
    }
  }

  async deleteContact(req: Request, res: Response): Promise<void> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { id: accountId, contactId } = req.params;
      await accountsService.deleteContact(userId, accountId, contactId);
      res.json({ success: true, message: 'Contato removido com sucesso.' });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg, accountId: req.params?.id }, '[AccountsController] Erro ao excluir contato da conta');
      res.status(500).json({ success: false, error: msg });
    }
  }
}

export const accountsController = new AccountsController();
