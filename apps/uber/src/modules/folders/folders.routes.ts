import { Router } from 'express';
import { foldersController } from './folders.controller';
import { requireApiKey, extractUserFromToken } from '../../middlewares/auth.middleware';

const router = Router();

// Proteção por API Key corporativa (perímetro)
router.use(requireApiKey);

// Extrai o usuário autenticado da INDEX a partir do token Bearer JWT
router.use(extractUserFromToken);

router.get('/', (req, res) => foldersController.listFolders(req, res));
router.post('/', (req, res) => foldersController.createFolder(req, res));
router.patch('/:id', (req, res) => foldersController.updateFolder(req, res));
router.delete('/:id', (req, res) => foldersController.deleteFolder(req, res));

export default router;
