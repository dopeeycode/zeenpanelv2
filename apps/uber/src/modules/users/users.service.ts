import { prisma } from '../../config/database';
import { logger } from '../../core/logger';
import { User } from '@prisma/client';

export class UsersService {
  private static defaultUserCache: User | null = null;

  /**
   * ⚠️ COMPATIBILIDADE TEMPORÁRIA (PRÉ-ETAPA 3):
   * Obtém ou inicializa o usuário padrão transitório do sistema para permitir a execução
   * de testes da infraestrutura e compatibilidade de chamadas legadas antes da implementação
   * do sistema completo de autenticação e cadastro de usuários da INDEX (Etapa 3).
   *
   * Na Etapa 3, o usuário será criado via POST /api/v1/auth/register e autenticado via JWT/sessão.
   */
  async getOrCreateDefaultUser(): Promise<User> {
    if (UsersService.defaultUserCache) {
      return UsersService.defaultUserCache;
    }

    const defaultEmail = 'admin@index.internal';

    let user = await prisma.user.findUnique({
      where: { email: defaultEmail },
    });

    if (!user) {
      logger.info('[UsersService] [TEMPORÁRIO] Criando usuário padrão transitório para ambiente pré-login...');
      user = await prisma.user.create({
        data: {
          email: defaultEmail,
          name: 'Operador Padrão (Transitório)',
          role: 'admin',
        },
      });
      logger.info({ userId: user.id, email: user.email }, '[UsersService] Usuário padrão transitório inicializado.');
    }

    UsersService.defaultUserCache = user;
    return user;
  }

  /**
   * Busca um usuário pelo identificador único.
   */
  async findUserById(id: string): Promise<User | null> {
    return prisma.user.findUnique({
      where: { id },
    });
  }

  /**
   * ⚠️ MÉTODO TRANSITÓRIO DE COMPATIBILIDADE (ETAPA 2):
   * Resolve o ID do usuário apenas quando req.user não estiver disponível.
   * Não aceita injeção arbitrária no body.
   * Será descontinuado na Etapa 3 com a introdução do middleware obrigatório req.user.id.
   */
  async resolveTemporaryUserId(candidateUserId?: string): Promise<string> {
    if (candidateUserId && candidateUserId.trim().length > 0) {
      const user = await this.findUserById(candidateUserId.trim());
      if (user) {
        return user.id;
      }
    }

    const defaultUser = await this.getOrCreateDefaultUser();
    return defaultUser.id;
  }
}

export const usersService = new UsersService();
