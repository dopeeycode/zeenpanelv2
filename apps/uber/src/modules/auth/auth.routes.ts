import { Router } from 'express';
import { authController } from './auth.controller';
import { requireAuth, requireApiKey } from '../../middlewares/auth.middleware';

const router = Router();

// As rotas de auth respeitam o perímetro corporativo de API Key se configurado
router.use(requireApiKey);

// Cadastro público/operacional de novo usuário da INDEX
router.post('/register', (req, res) => authController.register(req, res));

// Login com email e senha (retorna Bearer JWT)
router.post('/login', (req, res) => authController.login(req, res));

// Consulta perfil do usuário autenticado (requer Bearer JWT válido)
router.get('/me', requireAuth, (req, res) => authController.me(req, res));

// Logout do usuário autenticado
router.post('/logout', requireAuth, (req, res) => authController.logout(req, res));

export default router;
