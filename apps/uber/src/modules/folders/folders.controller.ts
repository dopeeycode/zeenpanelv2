import { Request, Response } from 'express';
import { foldersService } from './folders.service';
import { getAuthenticatedUserId } from '../../middlewares/auth.middleware';
import { logger } from '../../core/logger';

export class FoldersController {
  async listFolders(req: Request, res: Response): Promise<void> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const folders = await foldersService.listFolders(userId);
      res.json({ success: true, data: folders });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg }, '[FoldersController] Erro ao listar pastas');
      res.status(500).json({ success: false, error: msg });
    }
  }

  async createFolder(req: Request, res: Response): Promise<void> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const { name, color, description } = req.body;

      if (!name || typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ success: false, error: 'O campo "name" é obrigatório.' });
        return;
      }

      const folder = await foldersService.createFolder(userId, { name, color, description });
      res.status(201).json({ success: true, data: folder });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg }, '[FoldersController] Erro ao criar pasta');
      res.status(400).json({ success: false, error: msg });
    }
  }

  async updateFolder(req: Request, res: Response): Promise<void> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const folderId = req.params.id;
      const { name, color, description } = req.body;

      const folder = await foldersService.updateFolder(userId, folderId, { name, color, description });
      res.json({ success: true, data: folder });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg }, '[FoldersController] Erro ao atualizar pasta');
      res.status(400).json({ success: false, error: msg });
    }
  }

  async deleteFolder(req: Request, res: Response): Promise<void> {
    try {
      const userId = await getAuthenticatedUserId(req);
      const folderId = req.params.id;

      const result = await foldersService.deleteFolder(userId, folderId);
      res.json({
        success: true,
        message: 'Pasta excluída com sucesso.',
        movedAccountsCount: result.movedAccountsCount,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ error: msg }, '[FoldersController] Erro ao excluir pasta');
      res.status(400).json({ success: false, error: msg });
    }
  }
}

export const foldersController = new FoldersController();
