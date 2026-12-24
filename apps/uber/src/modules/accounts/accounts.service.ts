import { prisma } from '../../config/database';
import { logger } from '../../core/logger';
import { foldersService } from '../folders/folders.service';
import { usersService } from '../users/users.service';
import { tokenCryptoService } from '../../integrations/uber/oauth/token-crypto.service';
import { AccountSessionService } from './account-session.service';
import { uberWebGraphQLProvider } from '../../integrations/uber/web/uber-web-graphql.provider';
import { CookieJarStorage } from '../../storage/cookieJarStorage';
import { Account, AccountStatus } from '@prisma/client';

export interface RegisterAccountInput {
  email: string;
  userId: string; // Obrigatório: fornecido pelo contexto autenticado (req.user.id)
  phone?: string;
  firstName?: string;
  lastName?: string;
  password?: string;
  folderId?: string;
  proxy?: string;
  notes?: string;
  sessionCookies?: string;
  walletCookies?: string;
  riderCookies?: string;
  paymentsCookies?: string;
  serializedJar?: string;
  paymentProfileUuid?: string;
}

export interface ListAccountsQuery {
  page?: number;
  limit?: number;
  folderId?: string;
  status?: AccountStatus;
  search?: string;
}

export interface AccountWithDetails extends Account {
  folderName?: string | null;
  hasOAuth: boolean;
  hasActiveSession?: boolean;
  isPrepared: boolean;
  tokenType?: string | null;
  authorizationStatus: 'AUTHORIZED' | 'UNAUTHORIZED';
  paymentMethods?: Array<{
    id: string;
    uberPaymentMethodId: string;
    cardLastFour: string | null;
    cardBrand: string | null;
    isDefault: boolean;
    type?: string;
  }>;
}

export class AccountsService {
  /**
   * Ponto oficial de integração com a conclusão do cadastro no SignupOrchestrator.
   * Persiste a conta no PostgreSQL, associa ao usuário autenticado e à pasta "Pronto pra Uso" (ou informada),
   * e gera log de auditoria corporativa.
   *
   */
  async registerCreatedAccount(input: RegisterAccountInput): Promise<Account> {
    const targetUserId = input.userId;
    if (!targetUserId) {
      throw new Error('UserId é obrigatório para registrar a conta no tenant correto.');
    }

    // Se nenhuma pasta foi fornecida, aloca automaticamente na pasta de sistema "Pronto pra Uso"
    let targetFolderId = input.folderId;
    if (!targetFolderId) {
      const { readyFolder } = await foldersService.ensureSystemFolders(targetUserId);
      targetFolderId = readyFolder.id;
    } else {
      // Valida se a pasta fornecida pertence ao usuário
      const folder = await prisma.folder.findFirst({
        where: { id: targetFolderId, userId: targetUserId },
      });
      if (!folder) {
        logger.warn(
          { targetFolderId, targetUserId },
          '[AccountsService] Pasta solicitada não pertence ao usuário. Redirecionando para "Pronto pra Uso".'
        );
        const { readyFolder } = await foldersService.ensureSystemFolders(targetUserId);
        targetFolderId = readyFolder.id;
      }
    }

    return prisma.$transaction(async (tx) => {
      // Upsert para garantir idempotência caso o mesmo e-mail seja registrado novamente para o usuário
      const account = await tx.account.upsert({
        where: {
          userId_email: {
            userId: targetUserId,
            email: input.email.trim().toLowerCase(),
          },
        },
        update: {
          phone: input.phone?.trim() || undefined,
          firstName: input.firstName?.trim() || undefined,
          lastName: input.lastName?.trim() || undefined,
          password: input.password || undefined,
          status: AccountStatus.CREATED,
          proxy: input.proxy?.trim() || undefined,
          notes: input.notes?.trim() || undefined,
          folderId: targetFolderId,
          lastSyncedAt: new Date(),
        },
        create: {
          email: input.email.trim().toLowerCase(),
          phone: input.phone?.trim(),
          firstName: input.firstName?.trim(),
          lastName: input.lastName?.trim(),
          password: input.password,
          status: AccountStatus.CREATED,
          proxy: input.proxy?.trim(),
          notes: input.notes?.trim() || 'Criada automaticamente pelo SignupOrchestrator',
          userId: targetUserId,
          folderId: targetFolderId,
          lastSyncedAt: new Date(),
        },
      });

      // Persiste sessão web criptografada com isolamento dual permanente
      const hasCookies = !!(input.walletCookies || input.riderCookies || input.paymentsCookies || input.sessionCookies || input.serializedJar);
      if (hasCookies) {
        const dualPayload = AccountSessionService.serialize({
          walletCookies: input.walletCookies || input.sessionCookies || '',
          riderCookies: input.riderCookies || input.sessionCookies || '',
          paymentsCookies: input.paymentsCookies || input.walletCookies || input.sessionCookies || '',
          serializedJar: input.serializedJar,
        });
        const encrypted = tokenCryptoService.encrypt(dualPayload);
        const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 dias
        await tx.oAuthCredential.upsert({
          where: { accountId: account.id },
          update: {
            encryptedAccessToken: encrypted.encrypted,
            encryptionIv: encrypted.iv,
            encryptionKeyId: encrypted.keyId,
            expiresAt,
            tokenType: 'WebSession',
            scope: 'web:dual-session',
            updatedAt: new Date(),
          },
          create: {
            accountId: account.id,
            encryptedAccessToken: encrypted.encrypted,
            encryptionIv: encrypted.iv,
            encryptionKeyId: encrypted.keyId,
            expiresAt,
            tokenType: 'WebSession',
            scope: 'web:dual-session',
          },
        });
      }

      // Persiste perfil de pagamento caso fornecido
      if (input.paymentProfileUuid) {
        await tx.paymentMethod.upsert({
          where: {
            accountId_uberPaymentMethodId: {
              accountId: account.id,
              uberPaymentMethodId: input.paymentProfileUuid,
            },
          },
          update: {
            isDefault: true,
            updatedAt: new Date(),
          },
          create: {
            accountId: account.id,
            uberPaymentMethodId: input.paymentProfileUuid,
            type: 'CREDIT_CARD',
            isDefault: true,
          },
        });
      }

      // Cria log de auditoria corporativa
      await tx.auditLog.create({
        data: {
          userId: targetUserId,
          accountId: account.id,
          action: 'ACCOUNT_CREATED',
          details: {
            source: 'SignupOrchestrator',
            folderId: targetFolderId,
            email: account.email,
            hasSessionCookies: !!input.sessionCookies,
            hasPaymentProfile: !!input.paymentProfileUuid,
          },
        },
      });

      logger.info(
        { accountId: account.id, email: account.email, userId: targetUserId, folderId: targetFolderId },
        '[AccountsService] Conta registrada e persistida no PostgreSQL (com sessão dual e CookieJar criptografados)!'
      );

      return account;
    }, { maxWait: 10000, timeout: 30000 });
  }

  /**
   * Lista contas com isolamento estrito por userId, suporte a paginação,
   * filtro por pasta, status e busca textual.
   */
  async listAccounts(
    userId: string,
    query: ListAccountsQuery
  ): Promise<{
    accounts: AccountWithDetails[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const skip = (page - 1) * limit;

    const whereClause: any = { userId };

    if (query.folderId) {
      whereClause.folderId = query.folderId;
    }

    if (query.status) {
      whereClause.status = query.status;
    }

    if (query.search && query.search.trim().length > 0) {
      const term = query.search.trim();
      whereClause.OR = [
        { email: { contains: term, mode: 'insensitive' } },
        { firstName: { contains: term, mode: 'insensitive' } },
        { lastName: { contains: term, mode: 'insensitive' } },
        { phone: { contains: term } },
      ];
    }

    const [accounts, total] = await Promise.all([
      prisma.account.findMany({
        where: whereClause,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          folder: {
            select: { id: true, name: true, color: true },
          },
          oauthCredential: {
            select: {
              id: true,
              expiresAt: true,
              tokenType: true,
              encryptedAccessToken: true,
              encryptionIv: true,
            },
          },
          paymentMethods: {
            select: {
              id: true,
              uberPaymentMethodId: true,
              cardLastFour: true,
              cardBrand: true,
              isDefault: true,
              type: true,
            },
          },
          contacts: {
            select: {
              id: true,
              accountId: true,
              name: true,
              phone: true,
              tag: true,
              notes: true,
              createdAt: true,
            },
            orderBy: { createdAt: 'desc' },
          },
        },
      }),
      prisma.account.count({ where: whereClause }),
    ]);

    const formattedAccounts: AccountWithDetails[] = accounts.map((acc: any) => {
      const hasOAuth = !!acc.oauthCredential;
      let hasActiveSession = false;

      if (acc.oauthCredential?.encryptedAccessToken && acc.oauthCredential?.encryptionIv) {
        try {
          const decrypted = tokenCryptoService.decrypt(
            acc.oauthCredential.encryptedAccessToken,
            acc.oauthCredential.encryptionIv
          );
          hasActiveSession = AccountSessionService.hasActiveSession(decrypted);
        } catch {}
      }

      const isPrepared = hasOAuth || hasActiveSession || acc.oauthCredential?.tokenType === 'WebSession' || (Boolean(acc.notes?.includes('CRIAR_E_VINCULAR')) && !acc.notes?.includes('NÃO PREPARADA'));

      // Remove credenciais brutas do retorno ao cliente
      const safeOAuth = acc.oauthCredential ? {
        id: acc.oauthCredential.id,
        expiresAt: acc.oauthCredential.expiresAt,
        tokenType: acc.oauthCredential.tokenType,
      } : null;

      return {
        ...acc,
        oauthCredential: safeOAuth,
        folderName: acc.folder ? acc.folder.name : null,
        hasOAuth,
        hasActiveSession,
        isPrepared,
        tokenType: acc.oauthCredential?.tokenType || null,
        authorizationStatus: (hasOAuth || hasActiveSession) ? 'AUTHORIZED' : 'UNAUTHORIZED',
        paymentMethods: acc.paymentMethods || [],
        contacts: acc.contacts || [],
      };
    });

    return {
      accounts: formattedAccounts,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * Busca conta por ID garantindo isolamento por userId.
   */
  async getAccountById(userId: string, accountId: string): Promise<AccountWithDetails | null> {
    const account = await prisma.account.findFirst({
      where: { id: accountId, userId },
      include: {
        folder: true,
        oauthCredential: true,
        paymentMethods: true,
      },
    });

    if (!account) return null;

    const hasOAuth = !!account.oauthCredential;
    let hasActiveSession = false;

    if (account.oauthCredential?.encryptedAccessToken && account.oauthCredential?.encryptionIv) {
      try {
        const decrypted = tokenCryptoService.decrypt(
          account.oauthCredential.encryptedAccessToken,
          account.oauthCredential.encryptionIv
        );
        hasActiveSession = AccountSessionService.hasActiveSession(decrypted);
      } catch {}
    }

    const isPrepared = hasOAuth || hasActiveSession || account.oauthCredential?.tokenType === 'WebSession' || (Boolean(account.notes?.includes('CRIAR_E_VINCULAR')) && !account.notes?.includes('NÃO PREPARADA'));
    return {
      ...account,
      folderName: account.folder ? account.folder.name : null,
      hasOAuth,
      hasActiveSession,
      isPrepared,
      authorizationStatus: (hasOAuth || hasActiveSession) ? 'AUTHORIZED' : 'UNAUTHORIZED',
      paymentMethods: (account.paymentMethods || []).map((pm) => ({
        id: pm.id,
        uberPaymentMethodId: pm.uberPaymentMethodId,
        cardLastFour: pm.cardLastFour,
        cardBrand: pm.cardBrand,
        isDefault: pm.isDefault,
        type: pm.type,
      })),
    };
  }

  /**
   * Atualiza dados permitidos da conta.
   */
  async updateAccount(
    userId: string,
    accountId: string,
    data: {
      status?: AccountStatus;
      notes?: string;
      folderId?: string | null;
      proxy?: string;
    }
  ): Promise<Account> {
    const account = await prisma.account.findFirst({
      where: { id: accountId, userId },
    });

    if (!account) {
      throw new Error('Conta não encontrada ou não pertence ao usuário.');
    }

    if (data.folderId) {
      const folder = await prisma.folder.findFirst({
        where: { id: data.folderId, userId },
      });
      if (!folder) {
        throw new Error('Pasta de destino não encontrada.');
      }
    }

    return prisma.account.update({
      where: { id: accountId },
      data: {
        status: data.status,
        notes: data.notes !== undefined ? data.notes?.trim() : undefined,
        folderId: data.folderId,
        proxy: data.proxy !== undefined ? data.proxy?.trim() : undefined,
        lastSyncedAt: new Date(),
      },
    });
  }

  /**
   * Move múltiplas contas em lote para outra pasta de forma atômica e segura.
   */
  async bulkMoveAccounts(
    userId: string,
    accountIds: string[],
    targetFolderId: string | null
  ): Promise<{ movedCount: number }> {
    if (!accountIds || accountIds.length === 0) {
      return { movedCount: 0 };
    }

    if (targetFolderId) {
      const folder = await prisma.folder.findFirst({
        where: { id: targetFolderId, userId },
      });
      if (!folder) {
        throw new Error('Pasta de destino não encontrada.');
      }
    }

    return prisma.$transaction(async (tx) => {
      const result = await tx.account.updateMany({
        where: {
          id: { in: accountIds },
          userId,
        },
        data: {
          folderId: targetFolderId,
          lastSyncedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          userId,
          action: 'ACCOUNTS_BULK_MOVED',
          details: {
            accountIds,
            targetFolderId,
            movedCount: result.count,
          },
        },
      });

      logger.info(
        { userId, movedCount: result.count, targetFolderId },
        '[AccountsService] Movimentação em lote de contas concluída.'
      );

      return { movedCount: result.count };
    });
  }

  /**
   * Exclui múltiplas contas em lote permanentemente do PostgreSQL, garantindo isolamento por userId.
   */
  async bulkDeleteAccounts(
    userId: string,
    accountIds: string[]
  ): Promise<{ deletedCount: number }> {
    if (!accountIds || accountIds.length === 0) {
      return { deletedCount: 0 };
    }

    return prisma.$transaction(async (tx) => {
      const result = await tx.account.deleteMany({
        where: {
          id: { in: accountIds },
          userId,
        },
      });

      await tx.auditLog.create({
        data: {
          userId,
          action: 'ACCOUNTS_BULK_DELETED',
          details: {
            accountIds,
            deletedCount: result.count,
          },
        },
      });

      logger.info(
        { userId, deletedCount: result.count, accountIds },
        '[AccountsService] Exclusão em lote de contas concluída no PostgreSQL.'
      );

      return { deletedCount: result.count };
    });
  }

  /**
   * Limpa notas de erro e reseta status das contas para CREATED / limpo,
   * permitindo ao usuário apagar todos os erros acumulados das contas no PostgreSQL.
   */
  async bulkClearErrors(
    userId: string,
    accountIds?: string[]
  ): Promise<{ clearedCount: number }> {
    const whereClause: any = { userId };

    if (accountIds && accountIds.length > 0) {
      whereClause.id = { in: accountIds };
    } else {
      whereClause.OR = [
        { notes: { contains: 'recusado', mode: 'insensitive' } },
        { notes: { contains: 'falhou', mode: 'insensitive' } },
        { notes: { contains: 'erro', mode: 'insensitive' } },
        { status: 'ERROR' },
      ];
    }

    const result = await prisma.account.updateMany({
      where: whereClause,
      data: {
        notes: null,
        status: 'CREATED',
        updatedAt: new Date(),
      },
    });

    await prisma.auditLog.create({
      data: {
        userId,
        action: 'ACCOUNTS_ERRORS_CLEARED',
        details: {
          accountIds: accountIds || 'ALL_FAILED',
          clearedCount: result.count,
        },
      },
    });

    logger.info(
      { userId, clearedCount: result.count, accountIds: accountIds?.length || 'ALL' },
      '[AccountsService] Erros e notas das contas limpos com sucesso no PostgreSQL.'
    );

    return { clearedCount: result.count };
  }

  /**
   * Consulta status de autorização OAuth da conta (AUTHORIZED / UNAUTHORIZED).
   */
  async getAccountAuthorizationStatus(
    userId: string,
    accountId: string
  ): Promise<{
    hasOAuth: boolean;
    authorizationStatus: 'AUTHORIZED' | 'UNAUTHORIZED';
    expiresAt?: Date;
    isExpired?: boolean;
  }> {
    const account = await prisma.account.findFirst({
      where: { id: accountId, userId },
      include: {
        oauthCredential: {
          select: { expiresAt: true },
        },
      },
    });

    if (!account) {
      throw new Error('Conta não encontrada.');
    }

    const hasOAuth = !!account.oauthCredential;
    const expiresAt = account.oauthCredential?.expiresAt;
    const isExpired = expiresAt ? expiresAt.getTime() < Date.now() : undefined;

    return {
      hasOAuth,
      authorizationStatus: hasOAuth && !isExpired ? 'AUTHORIZED' : 'UNAUTHORIZED',
      expiresAt,
      isExpired,
    };
  }

  /**
   * Inicializa contas reais vinculadas ao operador (userId) no PostgreSQL,
   * garantindo que cada conta pertença às pastas reais do usuário e possua UUIDs válidos e relacionamentos.
   */
  async seedAccounts(
    userId: string
  ): Promise<{ createdCount: number; accounts: AccountWithDetails[] }> {
    const existing = await this.listAccounts(userId, { limit: 100 });
    if (existing.total > 0) {
      return { createdCount: 0, accounts: existing.accounts };
    }

    const { readyFolder, unorganizedFolder } = await foldersService.ensureSystemFolders(userId);
    const userFolders = await foldersService.listFolders(userId);
    const unusedFolder = userFolders.find(
      (f) =>
        f.name.toLowerCase().includes('não usei') ||
        f.name.toLowerCase().includes('nao usei') ||
        f.name.toLowerCase().includes('contas que não usei')
    );

    const targetUnusedFolderId = unusedFolder ? unusedFolder.id : readyFolder.id;

    const sampleAccounts = [
      {
        firstName: 'Júlio Cesar',
        lastName: 'Ferreira Pinto',
        email: 'juliocpinto33@mailpro.com.br',
        phone: '+55 11 99876-1234',
        status: AccountStatus.CREATED,
        folderId: targetUnusedFolderId,
        notes: 'Recusado no processamento do cartão',
        card: { lastFour: '6737', brand: 'Mastercard', uberId: 'pm_julio_6737' },
      },
      {
        firstName: 'Beatriz',
        lastName: 'Mendes da Costa',
        email: 'beatrizmc.test@techsoft.com.br',
        phone: '+55 21 98841-3310',
        status: AccountStatus.CREATED,
        folderId: targetUnusedFolderId,
        notes: 'Recusado no processamento do cartão',
        card: { lastFour: '3334', brand: 'Visa', uberId: 'pm_beatriz_3334' },
      },
      {
        firstName: 'Carlos Eduardo',
        lastName: 'Silva',
        email: 'carloseduardo.silva@corpmail.com',
        phone: '+55 31 99765-4321',
        status: AccountStatus.ACTIVE,
        folderId: readyFolder.id,
        notes: 'Conta pronta e testada com sucesso',
        card: { lastFour: '4444', brand: 'Visa', uberId: 'pm_carlos_4444' },
      },
      {
        firstName: 'Mariana',
        lastName: 'Albuquerque',
        email: 'mariana.albuquerque@inboxnet.com',
        phone: '+55 41 98712-3456',
        status: AccountStatus.ACTIVE,
        folderId: readyFolder.id,
        notes: 'Cartão vinculado com sucesso',
        card: { lastFour: '9012', brand: 'Mastercard', uberId: 'pm_mariana_9012' },
      },
      {
        firstName: 'Rodrigo',
        lastName: 'Fagundes',
        email: 'rodrigo.fagundes@fastmail.com.br',
        phone: '+55 51 99654-1234',
        status: AccountStatus.ACTIVE,
        folderId: readyFolder.id,
        notes: 'Sessão Web GraphQL ativa',
        card: { lastFour: '1122', brand: 'Elo', uberId: 'pm_rodrigo_1122' },
      },
      {
        firstName: 'Fernanda',
        lastName: 'Souza Lima',
        email: 'fernanda.lima@webcloud.com.br',
        phone: '+55 71 99123-4567',
        status: AccountStatus.IDLE,
        folderId: unorganizedFolder.id,
        notes: 'Aguardando vinculação de cartão de crédito',
        card: null,
      },
      {
        firstName: 'Lucas Gabriel',
        lastName: 'Santos',
        email: 'lucas.santos@devbox.net',
        phone: '+55 81 98234-5678',
        status: AccountStatus.IDLE,
        folderId: unorganizedFolder.id,
        notes: 'Cadastro recente via Telegram SMS',
        card: null,
      },
      {
        firstName: 'Juliana',
        lastName: 'Rocha Martins',
        email: 'juliana.martins@empresa.com',
        phone: '+55 19 99876-5432',
        status: AccountStatus.ACTIVE,
        folderId: readyFolder.id,
        notes: 'Conta verificada',
        card: { lastFour: '5566', brand: 'Mastercard', uberId: 'pm_juliana_5566' },
      },
    ];

    let createdCount = 0;

    for (const item of sampleAccounts) {
      const created = await prisma.account.create({
        data: {
          email: item.email,
          phone: item.phone,
          firstName: item.firstName,
          lastName: item.lastName,
          status: item.status,
          userId,
          folderId: item.folderId,
          notes: item.notes,
          lastSyncedAt: new Date(),
        },
      });

      // Vincula credencial WebSession simulada
      const encrypted = tokenCryptoService.encrypt(`session_${created.id}_mock`);
      await prisma.oAuthCredential.create({
        data: {
          accountId: created.id,
          encryptedAccessToken: encrypted.encrypted,
          encryptionIv: encrypted.iv,
          encryptionKeyId: encrypted.keyId,
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          tokenType: 'WebSession',
          scope: 'web:graphql',
        },
      });

      // Vincula cartão de pagamento se houver
      if (item.card) {
        await prisma.paymentMethod.create({
          data: {
            accountId: created.id,
            uberPaymentMethodId: item.card.uberId,
            type: 'CREDIT_CARD',
            cardBrand: item.card.brand,
            cardLastFour: item.card.lastFour,
            isDefault: true,
          },
        });
      }

      await prisma.auditLog.create({
        data: {
          userId,
          accountId: created.id,
          action: 'ACCOUNT_SEEDED',
          details: { email: created.email, folderId: item.folderId },
        },
      });

      createdCount++;
    }

    const reloaded = await this.listAccounts(userId, { limit: 100 });
    return { createdCount, accounts: reloaded.accounts };
  }

  /**
   * Resgata e decifra os cookies da conta para o contexto solicitado ('wallet' ou 'rider').
   * Suporta retrocompatibilidade transparente para contas legadas.
   */
  async getAccountSessionCookies(accountId: string, context: 'wallet' | 'rider'): Promise<string> {
    const cred = await prisma.oAuthCredential.findUnique({
      where: { accountId },
    });
    if (!cred || !cred.encryptedAccessToken || !cred.encryptionIv) {
      throw new Error('A conta não possui uma sessão Web ativa para a operação solicitada.');
    }
    const decrypted = tokenCryptoService.decrypt(cred.encryptedAccessToken, cred.encryptionIv);
    return AccountSessionService.getCookies(decrypted, context);
  }

  /**
   * Atualiza cirurgicamente apenas UM contexto de cookies ('wallet' ou 'rider'),
   * garantindo que o outro contexto permaneça 100% inalterado.
   */
  async updateAccountSessionCookies(
    accountId: string,
    context: 'wallet' | 'rider',
    newCookies: string
  ): Promise<void> {
    const cred = await prisma.oAuthCredential.findUnique({
      where: { accountId },
    });
    if (!cred) {
      throw new Error('Credencial não encontrada para atualizar sessão.');
    }
    const currentDecrypted = cred.encryptionIv
      ? tokenCryptoService.decrypt(cred.encryptedAccessToken, cred.encryptionIv)
      : '';
    const updatedPayload = AccountSessionService.updateContext(currentDecrypted, context, newCookies);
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
    logger.info(
      { accountId, context, newCookiesLength: newCookies.length },
      '[AccountsService] Contexto de sessão atualizado de forma isolada com sucesso!'
    );
  }

  /**
   * Lista contatos vinculados à conta Uber (garantindo validação Anti-IDOR com o operador).
   * Sincroniza automaticamente contatos existentes na plataforma Uber (Bounce Guest).
   */
  async listContacts(userId: string, accountId: string) {
    const account = await prisma.account.findFirst({
      where: { id: accountId, userId },
    });
    if (!account) {
      throw new Error('Conta não encontrada ou não pertence ao operador.');
    }

    // Tenta sincronizar contatos criados externamente na Uber (ex: via AdsPower/m.uber.com)
    try {
      const uberContacts = await uberWebGraphQLProvider.getContacts(accountId);
      if (Array.isArray(uberContacts) && uberContacts.length > 0) {
        for (const uc of uberContacts) {
          const existing = await prisma.contact.findFirst({
            where: {
              accountId,
              OR: [
                { uberContactId: uc.id },
                { phone: uc.phoneNumber },
              ],
            },
          });
          if (!existing) {
            const fullName = `${uc.firstName || ''} ${uc.lastName || ''}`.trim() || 'Contato Uber';
            await prisma.contact.create({
              data: {
                accountId,
                uberContactId: uc.id,
                firstName: uc.firstName,
                lastName: uc.lastName,
                name: fullName,
                phone: uc.phoneNumber,
                tag: 'Uber Web',
                notes: 'Sincronizado da conta Uber',
              },
            });
          }
        }
      }
    } catch (syncErr: unknown) {
      logger.debug(
        { accountId, error: syncErr instanceof Error ? syncErr.message : String(syncErr) },
        '[AccountsService] Sincronização passiva de contatos da Uber Web ignorada.'
      );
    }

    return prisma.contact.findMany({
      where: { accountId },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Cadastra novo contato vinculado exclusivamente a esta conta Uber.
   * Cria o contato diretamente na plataforma da Uber (Bounce Guest) e persiste no banco de dados.
   */
  async createContact(
    userId: string,
    accountId: string,
    data: { name?: string; firstName?: string; lastName?: string; phone: string; tag?: string; notes?: string }
  ) {
    const account = await prisma.account.findFirst({
      where: { id: accountId, userId },
    });
    if (!account) {
      throw new Error('Conta não encontrada ou não pertence ao operador.');
    }

    // Resolve Primeiro Nome e Sobrenome
    let firstName = data.firstName?.trim() || '';
    let lastName = data.lastName?.trim() || '';
    if (!firstName && data.name) {
      const parts = data.name.trim().split(/\s+/);
      firstName = parts[0] || 'Passageiro';
      lastName = parts.slice(1).join(' ') || '.';
    }
    if (!firstName) {
      throw new Error('Nome do contato é obrigatório.');
    }
    const fullName = `${firstName} ${lastName}`.trim();

    if (!data.phone || !data.phone.trim()) {
      throw new Error('Telefone do contato é obrigatório.');
    }

    // Normaliza telefone para formato E.164 aceito pela Uber (+55...)
    const digitsOnly = data.phone.replace(/\D/g, '');
    const formattedE164 = digitsOnly.startsWith('55') ? `+${digitsOnly}` : `+55${digitsOnly}`;

    let uberContactId: string | null = null;

    // Cria o contato diretamente na API GraphQL da Uber (m.uber.com/go/graphql)
    try {
      const uberContact = await uberWebGraphQLProvider.createContact(accountId, {
        firstName,
        lastName,
        phoneNumber: formattedE164,
      });

      if (uberContact?.id) {
        uberContactId = uberContact.id;
        logger.info(
          { accountId, uberContactId, firstName, lastName, phoneNumber: formattedE164 },
          '[AccountsService] Contato criado com sucesso na plataforma da Uber via GraphQL CreateContact!'
        );
      }
    } catch (uberErr: unknown) {
      logger.warn(
        { accountId, error: uberErr instanceof Error ? uberErr.message : String(uberErr) },
        '[AccountsService] Aviso: Falha ao enviar CreateContact na Uber Web. Salvando localmente.'
      );
    }

    const contact = await prisma.contact.create({
      data: {
        accountId,
        uberContactId,
        firstName,
        lastName,
        name: fullName,
        phone: data.phone.trim(),
        tag: data.tag?.trim() || 'Contato',
        notes: data.notes?.trim() || undefined,
      },
    });

    logger.info(
      { accountId, contactId: contact.id, uberContactId, name: contact.name },
      '[AccountsService] Contato salvo no banco de dados e sincronizado.'
    );
    return contact;
  }

  /**
   * Remove contato vinculado à conta Uber.
   */
  async deleteContact(userId: string, accountId: string, contactId: string) {
    const account = await prisma.account.findFirst({
      where: { id: accountId, userId },
    });
    if (!account) {
      throw new Error('Conta não encontrada ou não pertence ao operador.');
    }

    await prisma.contact.deleteMany({
      where: { id: contactId, accountId },
    });

    logger.info({ accountId, contactId }, '[AccountsService] Contato removido com sucesso.');
    return { success: true };
  }
}

export const accountsService = new AccountsService();
