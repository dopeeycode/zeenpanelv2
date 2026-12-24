import { Request, Response, NextFunction } from 'express';
import { config } from '../config/env';
import { usersService } from '../modules/users/users.service';
import { authService } from '../modules/auth/auth.service';

/**
 * Interface do usuário autenticado no ecossistema INDEX (Auth Core).
 */
export interface AuthUser {
  id: string;
  email: string;
  role: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/**
 * Middleware de proteção por API Key corporativa.
 * Garante a integridade da infraestrutura e requisições máquina-para-máquina.
 *
 * DIFERENÇA ARQUITETURAL:
 * - API Key (X-API-Key): Protege o perímetro do servidor/infraestrutura contra chamadas não autorizadas.
 * - Login (Authorization: Bearer <jwt>): Identifica o operador/usuário da INDEX e isola seus dados (tenancy).
 */
export function requireApiKey(req: Request, res: Response, next: NextFunction): void {
  // Se API_KEY não está configurada no .env, desabilita a proteção (dev mode)
  if (!config.apiKey) {
    return next();
  }

  const headerKey = req.headers['x-api-key'] as string | undefined;

  // 1. Header padrão X-API-Key
  if (headerKey) {
    if (headerKey === config.apiKey) {
      return next();
    }
    res.status(403).json({ error: 'API Key inválida.' });
    return;
  }

  // 2. Header Authorization alternativo para API Key (ex: ApiKey <key>)
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('ApiKey ')) {
    const key = authHeader.replace(/^ApiKey\s+/i, '').trim();
    if (key === config.apiKey) {
      return next();
    }
    res.status(403).json({ error: 'API Key inválida.' });
    return;
  }

  res.status(401).json({ error: 'API Key ausente. Envie o header X-API-Key.' });
}

/**
 * Middleware de autenticação obrigatória do usuário INDEX.
 * Exige um Bearer token JWT válido emitido pelo login da INDEX.
 * Injeta req.user = { id, email, role }.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Autenticação necessária. Envie o token Bearer no header Authorization.' });
    return;
  }

  const token = authHeader.substring(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Token de autenticação não fornecido.' });
    return;
  }

  try {
    const payload = authService.verifyToken(token);
    req.user = {
      id: payload.userId,
      email: payload.email,
      role: payload.role,
    };
    next();
  } catch (error: any) {
    res.status(401).json({ error: error.message || 'Token de autenticação inválido ou expirado.' });
  }
}

/**
 * Middleware de extração opcional do usuário autenticado.
 * Se o token Bearer estiver presente e for válido, preenche req.user.
 * Caso contrário, segue adiante sem bloquear (ideal para rotas híbridas ou com fallback).
 */
export function extractUserFromToken(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7).trim();
    if (token) {
      try {
        const payload = authService.verifyToken(token);
        req.user = {
          id: payload.userId,
          email: payload.email,
          role: payload.role,
        };
      } catch {
        // Ignora silenciosamente para não interromper rotas onde o token é opcional
      }
    }
  }
  next();
}

/**
 * Obtém o identificador do proprietário da requisição com segurança.
 *
 * ARQUITETURA DEFINITIVA (ETAPA 3):
 * O usuário autenticado (req.user.id) é a fonte de verdade primária e obrigatória.
 * NUNCA confia em userId fornecido no body da requisição.
 *
 * TRANSIÇÃO / FALLBACK:
 * Caso req.user ainda não tenha sido definido pelo middleware de rota, tenta
 * decodificar o token Bearer presente no header Authorization.
 * Apenas em última instância e em contexto controlado recorre a usersService.resolveTemporaryUserId().
 */
export async function getAuthenticatedUserId(req: Request): Promise<string> {
  // 1. Usuário já autenticado pelo middleware requireAuth ou extractUserFromToken
  if (req.user && req.user.id) {
    return req.user.id;
  }

  // 2. Extração dinâmica caso o middleware não tenha sido executado antes
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7).trim();
    if (token) {
      try {
        const payload = authService.verifyToken(token);
        req.user = {
          id: payload.userId,
          email: payload.email,
          role: payload.role,
        };
        return req.user.id;
      } catch {
        // Token inválido - não aceita
      }
    }
  }

  // 3. Header transitório estritamente para testes/ambiente pré-login
  const testUserId = req.headers['x-user-id'] as string | undefined;
  return usersService.resolveTemporaryUserId(testUserId);
}
