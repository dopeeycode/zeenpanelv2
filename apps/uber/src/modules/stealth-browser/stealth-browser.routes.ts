import { Router, Request, Response } from 'express';
import { stealthBrowserService } from '../../integrations/uber/browser/stealth-browser.service';
import { logger } from '../../core/logger';

const router = Router();

/**
 * GET /api/stealth-browser/status
 * Retorna status do Stealth Browser (Playwright nativo) — sempre "online" pois não depende de serviço externo.
 */
router.get('/status', async (_req: Request, res: Response): Promise<void> => {
  try {
    const status = stealthBrowserService.getStatus();
    res.json({ success: true, ...status });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: `Erro ao checar status: ${errorMsg}` });
  }
});

/**
 * GET /api/stealth-browser/profiles
 * Lista todos os perfis stealth disponíveis.
 */
router.get('/profiles', async (_req: Request, res: Response): Promise<void> => {
  try {
    const profiles = stealthBrowserService.listProfiles();
    res.json({ success: true, profiles, count: profiles.length });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

/**
 * POST /api/stealth-browser/profiles/create
 * Cria um novo perfil de navegador stealth.
 */
router.post('/profiles/create', async (req: Request, res: Response): Promise<void> => {
  try {
    const { name } = req.body || {};
    const profile = stealthBrowserService.createProfile(name);
    res.json({ success: true, profile });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

/**
 * DELETE /api/stealth-browser/profiles/:id
 * Deleta um perfil stealth.
 */
router.delete('/profiles/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    stealthBrowserService.deleteProfile(id);
    res.json({ success: true, message: `Perfil ${id} deletado.` });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

/**
 * POST /api/stealth-browser/profiles/:id/clear
 * Limpa dados (cookies, cache) de um perfil sem deletá-lo.
 */
router.post('/profiles/:id/clear', async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    stealthBrowserService.clearProfileData(id);
    res.json({ success: true, message: `Dados do perfil ${id} limpos.` });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

/**
 * POST /api/stealth-browser/start
 * Inicia um navegador stealth com um perfil (cria automaticamente se necessário).
 */
router.post('/start', async (req: Request, res: Response): Promise<void> => {
  try {
    const { profileId, proxyUrl } = req.body || {};
    const id = profileId || await stealthBrowserService.acquireProfile();
    const session = await stealthBrowserService.startBrowser(id, proxyUrl);
    res.json({
      success: true,
      profileId: session.profileId,
      message: `Navegador stealth iniciado com perfil ${session.profileId}.`,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    logger.error({ error: errorMsg }, '[StealthBrowserRoutes] Erro ao iniciar navegador.');
    res.status(500).json({ success: false, error: errorMsg });
  }
});

/**
 * POST /api/stealth-browser/stop
 * Para o navegador stealth de um perfil.
 */
router.post('/stop', async (req: Request, res: Response): Promise<void> => {
  try {
    const { profileId } = req.body || {};
    if (!profileId) {
      res.status(400).json({ success: false, error: 'profileId é obrigatório.' });
      return;
    }
    await stealthBrowserService.stopBrowser(profileId);
    res.json({ success: true, message: `Navegador do perfil ${profileId} parado.` });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg });
  }
});

/**
 * POST /api/stealth-browser/test
 * Testa abertura e fechamento de um navegador stealth (sem custo operacional).
 */
router.post('/test', async (req: Request, res: Response): Promise<void> => {
  const startTime = Date.now();
  let profileId: string | undefined;
  try {
    const { proxyUrl } = req.body || {};
    profileId = await stealthBrowserService.acquireProfile();
    const session = await stealthBrowserService.startBrowser(profileId, proxyUrl);

    const page = session.page;
    await page.goto('https://m.uber.com', { waitUntil: 'domcontentloaded', timeout: 30000 });
    const title = await page.title();

    await stealthBrowserService.stopBrowser(profileId);
    const elapsed = Date.now() - startTime;

    res.json({
      success: true,
      profileId,
      pageTitle: title,
      elapsedMs: elapsed,
      message: `Teste concluído em ${elapsed}ms. Página carregada: "${title}"`,
    });
  } catch (err: unknown) {
    if (profileId) {
      await stealthBrowserService.stopBrowser(profileId).catch(() => {});
    }
    const errorMsg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: errorMsg, elapsedMs: Date.now() - startTime });
  }
});

export default router;
