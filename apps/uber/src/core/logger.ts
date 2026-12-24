import pino from 'pino';
import { config } from '../config/env';

/**
 * Instância global do logger Pino com formatação estruturada e colorida para desenvolvimento.
 */
export const logger = pino({
  level: config.logLevel,
  transport: config.nodeEnv !== 'production' ? {
    target: 'pino-pretty',
    options: {
      colorize: true,
      translateTime: 'SYS:yyyy-mm-dd HH:MM:ss',
      ignore: 'pid,hostname',
    },
  } : undefined,
});
