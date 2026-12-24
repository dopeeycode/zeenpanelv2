import { PrismaClient } from '@prisma/client';
import { logger } from '../core/logger';
import { config } from './env';

declare global {
  // eslint-disable-next-line no-var
  var prismaClientGlobal: PrismaClient | undefined;
}

/**
 * Singleton do PrismaClient para evitar múltiplas instâncias em ambiente de desenvolvimento / hot-reload.
 */
export const prisma =
  global.prismaClientGlobal ||
  new PrismaClient({
    log:
      config.nodeEnv === 'development'
        ? [
            { emit: 'stdout', level: 'error' },
            { emit: 'stdout', level: 'warn' },
          ]
        : ['error'],
  });

if (config.nodeEnv !== 'production') {
  global.prismaClientGlobal = prisma;
}

/**
 * Validação de integridade e conectividade com o banco de dados PostgreSQL (Supabase).
 * Executa uma query leve (SELECT 1) sem expor credenciais sensíveis.
 */
export async function testDatabaseConnection(): Promise<{ success: boolean; error?: string }> {
  try {
    if (!config.databaseUrl) {
      return {
        success: false,
        error: 'DATABASE_URL não configurada no ambiente.',
      };
    }

    await prisma.$queryRaw`SELECT 1 as connected;`;
    logger.info('[Database] Conexão com o PostgreSQL (Supabase) validada com sucesso.');
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error({ error: message }, '[Database] Erro ao conectar ao PostgreSQL.');
    return { success: false, error: message };
  }
}
