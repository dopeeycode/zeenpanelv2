import { prisma } from '../../config/database';
import { logger } from '../../core/logger';
import { Folder } from '@prisma/client';

export interface FolderWithCount extends Folder {
  accountCount: number;
}

export const SYSTEM_FOLDER_READY = 'pronto_pra_uso';
export const SYSTEM_FOLDER_UNORGANIZED = 'sem_pasta';

export class FoldersService {
  /**
   * Garante a existência das pastas de sistema lógicas para o usuário no PostgreSQL:
   * - "Pronto pra Uso" (sistema: pronto_pra_uso)
   * - "Sem Pasta" (sistema: sem_pasta)
   */
  async ensureSystemFolders(userId: string): Promise<{ readyFolder: Folder; unorganizedFolder: Folder }> {
    let readyFolder = await prisma.folder.findFirst({
      where: {
        userId,
        name: 'Pronto pra Uso',
      },
    });

    if (!readyFolder) {
      readyFolder = await prisma.folder.create({
        data: {
          name: 'Pronto pra Uso',
          color: '#00E5FF',
          description: 'Contas recém-criadas e prontas para operação',
          userId,
        },
      });
      logger.info({ userId, folderId: readyFolder.id }, '[FoldersService] Pasta de sistema "Pronto pra Uso" criada.');
    }

    let unorganizedFolder = await prisma.folder.findFirst({
      where: {
        userId,
        name: 'Sem Pasta',
      },
    });

    if (!unorganizedFolder) {
      unorganizedFolder = await prisma.folder.create({
        data: {
          name: 'Sem Pasta',
          color: '#64748B',
          description: 'Contas sem agrupamento específico',
          userId,
        },
      });
      logger.info({ userId, folderId: unorganizedFolder.id }, '[FoldersService] Pasta de sistema "Sem Pasta" criada.');
    }

    return { readyFolder, unorganizedFolder };
  }

  /**
   * Lista todas as pastas pertencentes ao usuário, incluindo a contagem de contas em cada uma.
   */
  async listFolders(userId: string): Promise<FolderWithCount[]> {
    await this.ensureSystemFolders(userId);

    const folders = await prisma.folder.findMany({
      where: { userId },
      include: {
        _count: {
          select: { accounts: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return folders.map((f) => ({
      id: f.id,
      name: f.name,
      color: f.color,
      description: f.description,
      userId: f.userId,
      createdAt: f.createdAt,
      updatedAt: f.updatedAt,
      accountCount: f._count.accounts,
    }));
  }

  /**
   * Busca uma pasta por ID assegurando o isolamento de tenant pelo userId.
   */
  async getFolderById(userId: string, folderId: string): Promise<FolderWithCount | null> {
    const folder = await prisma.folder.findFirst({
      where: { id: folderId, userId },
      include: {
        _count: {
          select: { accounts: true },
        },
      },
    });

    if (!folder) return null;

    return {
      id: folder.id,
      name: folder.name,
      color: folder.color,
      description: folder.description,
      userId: folder.userId,
      createdAt: folder.createdAt,
      updatedAt: folder.updatedAt,
      accountCount: folder._count.accounts,
    };
  }

  /**
   * Cria uma nova pasta personalizada para o usuário.
   */
  async createFolder(
    userId: string,
    data: { name: string; color?: string; description?: string }
  ): Promise<Folder> {
    const trimmedName = data.name.trim();
    if (!trimmedName) {
      throw new Error('O nome da pasta é obrigatório.');
    }

    if (trimmedName.toLowerCase() === 'pronto pra uso' || trimmedName.toLowerCase() === 'sem pasta') {
      throw new Error('Nomes de pastas do sistema são reservados.');
    }

    const existing = await prisma.folder.findFirst({
      where: { userId, name: { equals: trimmedName, mode: 'insensitive' } },
    });

    if (existing) {
      throw new Error(`Já existe uma pasta chamada "${trimmedName}".`);
    }

    return prisma.folder.create({
      data: {
        name: trimmedName,
        color: data.color?.trim() || '#3B82F6',
        description: data.description?.trim(),
        userId,
      },
    });
  }

  /**
   * Atualiza dados de uma pasta existente.
   */
  async updateFolder(
    userId: string,
    folderId: string,
    data: { name?: string; color?: string; description?: string }
  ): Promise<Folder> {
    const folder = await prisma.folder.findFirst({
      where: { id: folderId, userId },
    });

    if (!folder) {
      throw new Error('Pasta não encontrada.');
    }

    // Não permite renomear pastas de sistema
    const isSystemFolder = folder.name === 'Pronto pra Uso' || folder.name === 'Sem Pasta';
    if (isSystemFolder && data.name && data.name.trim() !== folder.name) {
      throw new Error('Pastas do sistema não podem ser renomeadas.');
    }

    return prisma.folder.update({
      where: { id: folderId },
      data: {
        name: data.name ? data.name.trim() : undefined,
        color: data.color ? data.color.trim() : undefined,
        description: data.description !== undefined ? data.description?.trim() : undefined,
      },
    });
  }

  /**
   * Exclui uma pasta personalizada. Se contiver contas vinculadas,
   * move atomicamente todas as contas para a pasta de sistema "Sem Pasta".
   */
  async deleteFolder(userId: string, folderId: string): Promise<{ success: boolean; movedAccountsCount: number }> {
    const folder = await prisma.folder.findFirst({
      where: { id: folderId, userId },
    });

    if (!folder) {
      throw new Error('Pasta não encontrada.');
    }

    if (folder.name === 'Pronto pra Uso' || folder.name === 'Sem Pasta') {
      throw new Error('Pastas de sistema não podem ser excluídas.');
    }

    const { unorganizedFolder } = await this.ensureSystemFolders(userId);

    return prisma.$transaction(async (tx) => {
      // Move todas as contas desta pasta para "Sem Pasta"
      const updateResult = await tx.account.updateMany({
        where: { folderId, userId },
        data: { folderId: unorganizedFolder.id },
      });

      // Exclui a pasta
      await tx.folder.delete({
        where: { id: folderId },
      });

      logger.info(
        { userId, folderId, movedAccountsCount: updateResult.count },
        '[FoldersService] Pasta excluída e contas movidas para "Sem Pasta".'
      );

      return { success: true, movedAccountsCount: updateResult.count };
    });
  }
}

export const foldersService = new FoldersService();
