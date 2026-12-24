import { validateConfig } from './config/env';
import { logger } from './core/logger';
import { SignupOrchestrator } from './orchestrator/signupOrchestrator';

/**
 * Ponto de entrada principal para execução do pipeline de automação de cadastro da Uber.
 */
async function main(): Promise<void> {
  logger.info('[Main] Inicializando sistema de automação de cadastro...');

  try {
    validateConfig(false);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    logger.error(errorMsg);
    process.exit(1);
  }

  const orchestrator = new SignupOrchestrator();

  try {
    const session = await orchestrator.run({
      firstName: 'Roberto',
      lastName: 'Mendes',
      countryCode: 'BR',
    });

    logger.info({ sessionData: session.data }, '[Main] Processo finalizado com sucesso.');
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    logger.error({ error: errorMsg }, '[Main] Ocorreu um erro fatal na execução.');
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}
