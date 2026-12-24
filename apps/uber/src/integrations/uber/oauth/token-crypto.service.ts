import crypto from 'crypto';
import { validateTokenEncryptionKey } from '../../../config/env';
import { logger } from '../../../core/logger';

export interface EncryptedPayload {
  encrypted: string;
  iv: string;
  keyId: string;
}

/**
 * Serviço responsável pela criptografia e descriptografia dos tokens OAuth da Uber.
 * Algoritmo: AES-256-GCM (Autenticado).
 *
 * ⚠️ SEGURANÇA:
 * - A chave deve ter estritamente 32 bytes (256 bits), validada via validateTokenEncryptionKey().
 * - Não utiliza fallback de chave.
 * - Cada encriptação gera um novo IV criptograficamente aleatório de 12 bytes.
 * - O payload encapsula `iv:ciphertext:authTag`, garantindo que access_token e refresh_token
 *   tenham IVs independentes e nunca colidam na descriptografia.
 * - NUNCA expõe o valor do token em mensagens de erro ou logs.
 */
export class TokenCryptoService {
  private readonly algorithm = 'aes-256-gcm';
  private readonly keyId = 'v1';
  private readonly key: Buffer;

  constructor(customKey?: string) {
    // Valida e obtém a chave de 32 bytes. Se não existir ou for inválida, falha no startup.
    this.key = validateTokenEncryptionKey(customKey);
  }

  /**
   * Criptografa uma string sensível (access_token ou refresh_token) com AES-256-GCM.
   */
  encrypt(plaintext: string): EncryptedPayload {
    if (!plaintext || typeof plaintext !== 'string') {
      throw new Error('[TokenCryptoService] Tentativa de criptografar token nulo ou vazio.');
    }

    try {
      // 12 bytes é o tamanho de IV padrão e recomendado pelo NIST para AES-GCM
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv(this.algorithm, this.key, iv);

      const encrypted = Buffer.concat([
        cipher.update(plaintext, 'utf-8'),
        cipher.final(),
      ]);

      const authTag = cipher.getAuthTag(); // 16 bytes

      // Armazena iv:ciphertext:authTag para auto-suficiência e independência de IV entre tokens
      const encryptedValue = `${iv.toString('hex')}:${encrypted.toString('hex')}:${authTag.toString('hex')}`;

      return {
        encrypted: encryptedValue,
        iv: iv.toString('hex'),
        keyId: this.keyId,
      };
    } catch (err: unknown) {
      logger.error('[TokenCryptoService] Falha ao criptografar token OAuth.');
      throw new Error('Falha interna ao proteger credencial OAuth.');
    }
  }

  /**
   * Descriptografa um token cifrado com AES-256-GCM.
   * Suporta o formato moderno `iv:ciphertext:authTag` e o formato com fallback de IV.
   * Lança erro se o token for adulterado ou a chave for incorreta.
   */
  decrypt(encryptedPayload: string, fallbackIvHex?: string | null): string {
    if (!encryptedPayload) {
      throw new Error('[TokenCryptoService] Dados de criptografia incompletos para descriptografia.');
    }

    try {
      const parts = encryptedPayload.split(':');
      let iv: Buffer;
      let ciphertext: Buffer;
      let authTag: Buffer;

      if (parts.length === 3) {
        // Formato auto-contido: iv:ciphertext:authTag
        iv = Buffer.from(parts[0], 'hex');
        ciphertext = Buffer.from(parts[1], 'hex');
        authTag = Buffer.from(parts[2], 'hex');
      } else if (parts.length === 2 && fallbackIvHex) {
        // Formato com IV externo
        iv = Buffer.from(fallbackIvHex, 'hex');
        ciphertext = Buffer.from(parts[0], 'hex');
        authTag = Buffer.from(parts[1], 'hex');
      } else {
        throw new Error('Formato de payload cifrado inválido.');
      }

      const decipher = crypto.createDecipheriv(this.algorithm, this.key, iv);
      decipher.setAuthTag(authTag);

      const decrypted = decipher.update(ciphertext, undefined, 'utf-8') + decipher.final('utf-8');
      return decrypted;
    } catch (err: unknown) {
      logger.error('[TokenCryptoService] Falha na integridade ou autenticidade do token durante descriptografia.');
      throw new Error('Falha ao autenticar ou descriptografar token OAuth.');
    }
  }
}

export const tokenCryptoService = new TokenCryptoService();
