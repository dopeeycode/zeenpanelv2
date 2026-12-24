import { Router } from 'express';
import { accountsController } from './accounts.controller';
import { requireApiKey, extractUserFromToken, requireAuth } from '../../middlewares/auth.middleware';
import { uberOAuthController } from '../../integrations/uber/oauth/uber-oauth.controller';

const router = Router();

// Proteção por API Key corporativa (perímetro)
router.use(requireApiKey);

// Extrai o usuário autenticado da INDEX a partir do token Bearer JWT
router.use(extractUserFromToken);

router.get('/', (req, res) => accountsController.listAccounts(req, res));
router.post('/', (req, res) => accountsController.createAccount(req, res));
router.post('/seed', (req, res) => accountsController.seedAccounts(req, res));
router.post('/bulk-move', (req, res) => accountsController.bulkMove(req, res));
router.post('/bulk-delete', (req, res) => accountsController.bulkDelete(req, res));
router.post('/bulk-clear-errors', (req, res) => accountsController.bulkClearErrors(req, res));
router.get('/:id/authorization', requireAuth, (req, res) => {
  req.params.accountId = req.params.id;
  return uberOAuthController.getAuthorizationStatus(req, res);
});
router.get('/:id', (req, res) => accountsController.getAccountById(req, res));
router.patch('/:id', (req, res) => accountsController.updateAccount(req, res));
router.post('/:id/browser', (req, res) => accountsController.openBrowser(req, res));
router.post('/:id/browser/sync', (req, res) => accountsController.syncBrowserCookies(req, res));
router.post('/:id/cookies', (req, res) => accountsController.updateCookies(req, res));

// Gestão de Contatos vinculados à Conta Uber
router.get('/:id/contacts', (req, res) => accountsController.listContacts(req, res));
router.post('/:id/contacts', (req, res) => accountsController.createContact(req, res));
router.delete('/:id/contacts/:contactId', (req, res) => accountsController.deleteContact(req, res));

export default router;
