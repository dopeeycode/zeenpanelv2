import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../../config/database';
import { config } from '../../config/env';
import { logger } from '../../core/logger';
import { foldersService } from '../folders/folders.service';

export interface RegisterInput {
  email: string;
  password: string;
  name?: string;
  role?: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface SanitizedUser {
  id: string;
  email: string;
  name: string | null;
  role: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthResponse {
  user: SanitizedUser;
  token: string;
}

export interface JwtPayload {
  userId: string;
  email: string;
  role: string;
  iat?: number;
  exp?: number;
}

export class AuthService {
  private readonly saltRounds = 10;

  /**
   * Registra um novo usuário no ecossistema INDEX com senha criptografada via bcrypt.
   * Inicializa automaticamente as pastas de sistema padrão para o novo tenant.
   * ⚠️ SEGURANÇA: NUNCA retorna o passwordHash na resposta.
   */
  async register(input: RegisterInput): Promise<AuthResponse> {
    const email = input.email.trim().toLowerCase();
    const password = input.password.trim();

    if (!email || !email.includes('@')) {
      throw new Error('E-mail inválido.');
    }

    if (!password || password.length < 6) {
      throw new Error('A senha deve conter no mínimo 6 caracteres.');
    }

    const existingUser = await prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      throw new Error('Este e-mail já está cadastrado na plataforma.');
    }

    const passwordHash = await bcrypt.hash(password, this.saltRounds);

    const user = await prisma.user.create({
      data: {
        email,
        name: input.name?.trim() || null,
        passwordHash,
        role: input.role?.trim() || 'operator',
      },
    });

    // Inicializa imediatamente as pastas de sistema para este usuário
    await foldersService.ensureSystemFolders(user.id);

    // Registra log de auditoria
    await prisma.auditLog.create({
      data: {
        userId: user.id,
        action: 'USER_REGISTERED',
        details: { email: user.email, role: user.role },
      },
    });

    const token = this.generateToken({
      userId: user.id,
      email: user.email,
      role: user.role,
    });

    logger.info({ userId: user.id, email: user.email }, '[AuthService] Novo usuário registrado com sucesso.');

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      token,
    };
  }

  /**
   * Autentica usuário com email e senha.
   * Retorna token JWT e perfil público sanitizado.
   */
  async login(input: LoginInput): Promise<AuthResponse> {
    const email = input.email.trim().toLowerCase();
    const password = input.password.trim();

    if (!email || !password) {
      throw new Error('E-mail e senha são obrigatórios.');
    }

    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user || !user.passwordHash) {
      throw new Error('Credenciais inválidas.');
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      throw new Error('Credenciais inválidas.');
    }

    // Garante que as pastas de sistema estejam ativas
    await foldersService.ensureSystemFolders(user.id);

    // Registra auditoria de login
    await prisma.auditLog.create({
      data: {
        userId: user.id,
        action: 'USER_LOGIN',
        details: { email: user.email },
      },
    });

    const token = this.generateToken({
      userId: user.id,
      email: user.email,
      role: user.role,
    });

    logger.info({ userId: user.id, email: user.email }, '[AuthService] Usuário autenticado com sucesso.');

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      token,
    };
  }

  /**
   * Retorna os dados do usuário corrente por ID.
   */
  async getCurrentUser(userId: string): Promise<SanitizedUser | null> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) return null;

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  /**
   * Gera token JWT assinado para a sessão.
   */
  generateToken(payload: { userId: string; email: string; role: string }): string {
    return jwt.sign(payload, config.jwtSecret, {
      expiresIn: '7d',
    });
  }

  /**
   * Valida e decodifica o token JWT.
   */
  verifyToken(token: string): JwtPayload {
    try {
      return jwt.verify(token, config.jwtSecret) as JwtPayload;
    } catch {
      throw new Error('Token de autenticação inválido ou expirado.');
    }
  }
}

export const authService = new AuthService();
