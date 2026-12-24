import * as crypto from 'crypto';
import { PaymentCardInput } from '../../core/types';
import { PaymentProfileCreatePayload } from '../../integrations/uber/wallet/uber-wallet.types';

/**
 * Módulo de Criptografia Oficial da Uber e Braintree para Hosted Fields e pagamentos.
 * Extraído diretamente do asset oficial da Uber:
 * https://d2rncz2hcm43rl.cloudfront.net/0.0.13/html/hosted-fields-frame.min.html
 */

// 1. Chave pública RSA-2048 do Braintree (PKCS#1 DER base64) para Client-Side Encryption ($bt4|javascript_1_3_9)
export const BRAINTREE_CSE_PUBLIC_KEY_B64 =
  'MIIBCgKCAQEA2YRfM1bcfLB786t2sV7W4jeeWJDmGtK3MGfmIwzjdgKM8hZa9bR28iZKwgxy9aErnkuhdXLLnmUz+kJ1dIF6uebyKrFWwpJmkeE3QP74ImUVaR3w0qC4MJyNdKJjrL42uYkURjfx6ymDs8DD61EiytETYunq3HfUCpw+JtLQBAEvPc2Zhz52E9hBPWbeh0k7lylLkOC1KcTxJgYQ5LAp3zvy+xPCwwAv1GWCkjHgbV5YF10zasERU4mBTozsI99lbxizkrzR7AnwQzHx3/7iTQ16i0EQf+LxrMTVsVSdqzpnnrZRSHnH29KKbB080k2I/v2tbS1CjHC9DkyufKxLfwIDAQAB';

// 2. Certificados X.509 de Produção da Uber (RSA-2048) para o esquema v1.1.0 (ue-1_1_0$4$)
export const UBER_PRODUCTION_CERTS = {
  'credit-card-without-postal-code':
    'MIIEDzCCAfegAwIBAgIIXBvpg5lr2EswDQYJKoZIhvcNAQELBQAwFjEUMBIGA1UEAxMLdG9rZW5pemVyOjEwHhcNMjMwNTExMTUwMzI3WhcNMjcwNTExMTUwMzI3WjAsMSowKAYDVQQDEyFjcmVkaXQtY2FyZC13aXRob3V0LXBvc3RhbC1jb2RlOjQwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCJi1zAQz3LYJLk1klhozuCfZ4eiCuyWMNHl/9ErjRDdI5EocgHbSwpx/BaOoYoE4VzdL5NKjpfYDQBSDXQjlhRjWGCFZlSH1Jmna+EioF4Y5N6ubVjIvx7ZQAa1WOvHf1r3PZwxCoK0oT1HJjrETdLX0FMECtg3L3wTO8YGoa4OQVTeiAE1FKVRIjexLdlb9qsjZp1P4oksn60xgWPLE87Ta65sgDQrIw2X2+euDsqfhHgZXWY/zdnAALbJEQXE6O1rD24RnljeIOEe69ohIEpgc5B7EzyBdqoXhsWqg6oq4jodqSGB+S20mQAxuc49AnsSJLdjzpsqLY6CV/VDKDZAgMBAAGjSzBJMAwGA1UdEwEB/wQCMAAwOQYDVR0RBDIwMKQuMCwxKjAoBgNVBAMTIWNyZWRpdC1jYXJkLXdpdGhvdXQtcG9zdGFsLWNvZGU6NDANBgkqhkiG9w0BAQsFAAOCAgEALjPE4cKAeKgywBoVbMfN+AOO3CRWY8aFWNM1yokGx9kPlNQ1Z7wXEs38AZR3kCyhqVhw3U/hnzPm7LWOGkrxA86GhRuLOwVCY/nqgLm5gbtLbuR7BVPAhEzbEeSz5+Ou+RVVRRNQBqED08J2Qe+eDTplqJt9zYk0ZwcmR2eb17g6jpecKHUV6xvRDJr5NVCQYU/kiRVbmw3GqE2dGorFGU6yhuEorDNh0y0nQj+3eiASrbKIxGsh7g/TVjDep+xGxI1pDY4PlvAT1Lj3FFGlwWMebgKUnPyflDNMyv44fXYKx4GGYACUAHFNF57+D+wfEugSGLXmBr9c9lTZJMCxCnoiF6molSrCdHo3Vrgzvek14F++k1CgNtQs1h+zc0IDRjrpu5oHiNPewJ/XmhGcZLzbTHc2BxUT+3eHhiIPSKlvD+ZRp0IqJheT8j0+9wNmSNDtxyWMmZoCaMSft8vZlOu7bSn56YKB65BnkeJm0ISOH7ZyFp7VIOPs1KFRW98x7NlfA2SQMgJEW5lcljrYHGXbh7HDKflS5p/hUBEI1Ibx9XqmXhQB/l1A10SV9iWIrgyyWE7qx7/GmWv6Iz+Y9fFKluPGkECpXP2zCR9aNnjnvzFJ/GC8xl55iGmaavvHzP3NcdtnLKr0Si5zJTYCznl0Kv/qwsYdLtq7K3xIfDM=',
  'cvv':
    'MIID8DCCAdigAwIBAgIJAMlEHPMvSgVpMA0GCSqGSIb3DQEBCwUAMBYxFDASBgNVBAMTC3Rva2VuaXplcjoxMB4XDTIzMDUxMTE1MDMxMloXDTI3MDUxMTE1MDMxMlowHDEaMBgGA1UEAxMRY3JlZGl0LWNhcmQtY3Z2OjQwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCUhmClAKC+wNJPlpV7VQdtDlrJLtJ5GQRDtYjOiq4diFF2WBUloqzziU++cjkGBSOwxq8q52xKFu/raL3rOJLMJDoXqb9fUx/hoBNZkz+zY1iDTq6T4/yb/tBYqGdvgLg/dWpHkW5vrWENhEXKooZ8hmpAI6Mv4kJYfyQVKrK9C7RVFwXuWVMGtPzpCUEgVE8C4CUxW9XfEzS+wrmTZw3N+aXVB7X39T6HXlWjTOnvp3h5F7ebQ1ZczGctKpvmvvRzz4xD0fM8aJqb2/2NRQyJ9l0xhRz7TigqoK9e2pqT9Edouoeg2eDSqe2NnvyrvL1Dxw/sm+dgEQwVqBS4lLnrAgMBAAGjOzA5MAwGA1UdEwEB/wQCMAAwKQYDVR0RBCIwIKQeMBwxGjAYBgNVBAMTEWNyZWRpdC1jYXJkLWN2djo0MA0GCSqGSIb3DQEBCwUAA4ICAQCKZgVlsvyoOFGNNHbq3vC41gYZFFYWJ3YkzlBeg7LwyKsSD2ue9/8qDzFpKe8FO+joCy3fQEL/1YZJj7pNiOzIUVPSHpm9uhMJeenguMACFh1+qy+U7YDrlnTU1ZCiBDJ3zQk/Sh4laPhkREqncx7HAj0wQdxVydgCYeFn8NtULhbTmRx8JH1U15gr0tDNZY4Pj6VUkDUIiR33VHAJ05FcpuhE8ZnOvXEvHywls3280KtqBVT1oSydv4BS4HlyuJeE82i3EqcMSbx49OI1HGa4+VaVzQY15VtarxbGThkZXozm+fAQoMsmorNFBKGyfVW5JJF03u4RmTJBXlf9S79SRP0gFZaw/+8JA9vBY3FzVvJcOt4hudB7+PFM+gHOuTXxls6tA9kMs8iho/9haMnCzNYUok/O/fvyY0Z2td0av2m8cp+1edz758GDpSj+BbpgzeVjryzqqh/Se60ykRPi24OLuasOEM8GDBAlwv/H/bZYJusrce77/9jDwyRSGInIfrirwkJ7mbZWrlaKlB4K0tmIbXfL98pntgH99uPVsu9bSDmMAYHoqoGTvGjg1h0rRXwxP9HCNCGx6CsxLy7Fai8+DVwKl4FTFPIH6XGY66/miUg8gUNIr53mMLIXrHYWDtEwiLMJbP8/BY+QCbzbfpQaAvOqwf0cjwoCF0Z8IA==',
};

// Cache de chaves públicas em memória
let cachedBraintreeKey: crypto.KeyObject | null = null;
const cachedUberKeys = new Map<string, { publicKey: crypto.KeyObject; version: string; namespace: string }>();

function getBraintreePublicKey(): crypto.KeyObject {
  if (!cachedBraintreeKey) {
    const der = Buffer.from(BRAINTREE_CSE_PUBLIC_KEY_B64, 'base64');
    cachedBraintreeKey = crypto.createPublicKey({ key: der, format: 'der', type: 'pkcs1' });
  }
  return cachedBraintreeKey;
}

function getUberCertData(certName: 'credit-card-without-postal-code' | 'cvv'): {
  publicKey: crypto.KeyObject;
  version: string;
  namespace: string;
} {
  const existing = cachedUberKeys.get(certName);
  if (existing) return existing;

  const b64 = UBER_PRODUCTION_CERTS[certName];
  const certPem = `-----BEGIN CERTIFICATE-----\n${b64.match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----\n`;
  const x509 = new crypto.X509Certificate(certPem);
  const cnMatch = x509.subject.match(/CN=([^:]+):(\d+)/);

  const parsed = {
    publicKey: x509.publicKey,
    namespace: cnMatch ? cnMatch[1] : certName,
    version: cnMatch ? cnMatch[2] : '4',
  };
  cachedUberKeys.set(certName, parsed);
  return parsed;
}

/**
 * Encripta um campo no formato Braintree Client-Side Encryption ($bt4|javascript_1_3_9).
 * Algoritmo oficial:
 * 1. Gera chave AES de 32 bytes e IV de 16 bytes.
 * 2. AES-256-CBC(plaintext, iv, aesKey) -> ciphertext.
 * 3. HMAC-SHA256(hmacKey, concat(iv, ciphertext)) -> signature.
 * 4. Combina aesKey (32b) + hmacKey (32b) = 64 bytes.
 * 5. RSA PKCS#1 v1.5 encrypt da chave combinada em base64 com a chave pública Braintree.
 * 6. Formato: $bt4|javascript_1_3_9$<rsa_b64>$<iv_ciphertext_b64>$<hmac_b64>
 */
export function encryptBraintreeField(plaintext: string): string {
  const rsaKey = getBraintreePublicKey();

  const aesKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(16);

  const cipher = crypto.createCipheriv('aes-256-cbc', aesKey, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const ciphertextAndIv = Buffer.concat([iv, ciphertext]);
  const ciphertextAndIvB64 = ciphertextAndIv.toString('base64');

  const hmacKey = crypto.randomBytes(32);
  const hmac = crypto.createHmac('sha256', hmacKey);
  hmac.update(ciphertextAndIv);
  const signatureB64 = hmac.digest('base64');

  const combinedKey = Buffer.concat([aesKey, hmacKey]);
  const encodedKeyB64 = combinedKey.toString('base64');

  const encryptedKey = crypto.publicEncrypt(
    { key: rsaKey, padding: crypto.constants.RSA_PKCS1_PADDING },
    Buffer.from(encodedKeyB64, 'utf8')
  );
  const encryptedKeyB64 = encryptedKey.toString('base64');

  return `$bt4|javascript_1_3_9$${encryptedKeyB64}$${ciphertextAndIvB64}$${signatureB64}`;
}

/**
 * Encripta um campo no formato Uber Tokenizer v1.1.0 (ue-1_1_0$4$).
 * Algoritmo oficial:
 * 1. Gera nonce de 8 bytes, chave AES de 32 bytes e chave HMAC de 32 bytes.
 * 2. IV completo de 16 bytes = nonce (8 bytes) + counter (0x0000000000000001 Big-Endian).
 * 3. AES-256-CTR(plaintext, fullIv, aesKey) -> ciphertext.
 * 4. RSA-OAEP com MGF1 SHA-1 encrypt de aesKey e hmacKey com a chave do certificado X.509 da Uber.
 * 5. HMAC-SHA512(hmacKey, `${nonceB64}$${ciphertextB64}`) truncado para os primeiros 32 bytes.
 * 6. Formato: ue-1_1_0$<version>$<rsa(hmacKey)>$<rsa(aesKey)>$<nonceB64>$<ciphertextB64>$<signatureB64>
 */
export function encryptUberField(
  plaintext: string,
  certName: 'credit-card-without-postal-code' | 'cvv'
): { namespace: string; payload: string } {
  const cert = getUberCertData(certName);

  const nonce = crypto.randomBytes(8);
  const aesKey = crypto.randomBytes(32);
  const hmacKey = crypto.randomBytes(32);

  const counter = Buffer.alloc(8);
  counter.writeInt32BE(0, 0);
  counter.writeInt32BE(1, 4);
  const fullIv = Buffer.concat([nonce, counter]);

  const cipher = crypto.createCipheriv('aes-256-ctr', aesKey, fullIv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const ciphertextB64 = ciphertext.toString('base64');
  const nonceB64 = nonce.toString('base64');

  const encryptedHmacKey = crypto.publicEncrypt(
    { key: cert.publicKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha1' },
    hmacKey
  );
  const encryptedAesKey = crypto.publicEncrypt(
    { key: cert.publicKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha1' },
    aesKey
  );

  const messageToSign = `${nonceB64}$${ciphertextB64}`;
  const hmac = crypto.createHmac('sha512', hmacKey);
  hmac.update(messageToSign, 'utf8');
  const signature = hmac.digest().subarray(0, 32);
  const signatureB64 = signature.toString('base64');

  const payload = [
    'ue-1_1_0',
    cert.version,
    encryptedHmacKey.toString('base64'),
    encryptedAesKey.toString('base64'),
    nonceB64,
    ciphertextB64,
    signatureB64,
  ].join('$');

  return { namespace: cert.namespace, payload };
}

/**
 * Constrói o payload completo e criptografado para o endpoint paymentProfileCreate da Uber.
 */
export function buildPaymentProfilePayload(
  card: PaymentCardInput,
  countryIso2 = 'BR'
): PaymentProfileCreatePayload {
  const cleanNumber = card.number.replace(/[-\s]/g, '');
  const cardBin = cleanNumber.substring(0, 6);
  const cardLast4 = cleanNumber.slice(-4);
  const expMonth = card.expMonth.padStart(2, '0');
  const expYear = card.expYear.length === 2 ? `20${card.expYear}` : card.expYear;

  // Payload bruto JSON para Uber v1.1.0 oficial do hosted-fields (função Ha e Wu)
  const rawCardData = JSON.stringify({
    card_number: cleanNumber,
    expiration_month: expMonth,
    expiration_year: expYear,
  });
  const uberCard = encryptUberField(rawCardData, 'credit-card-without-postal-code');

  // Payload bruto JSON para CVV oficial do hosted-fields
  const rawCvvData = JSON.stringify({
    cvv: card.cvv || '',
  });
  const uberCvv = encryptUberField(rawCvvData, 'cvv');

  return {
    body: {
      tokenType: 'bank_card',
      tokenData: {
        useCase: 'personal',
        cardBin,
        cardLast4,
        cardio: false,
        billingCountryIso2: countryIso2,
        userInputCountryIso2: countryIso2,
        uber: {
          card: uberCard.payload,
          cardNamespace: uberCard.namespace,
          verification: uberCvv.payload,
          verificationNamespace: uberCvv.namespace,
        },
        braintree: {
          cardNumber: encryptBraintreeField(cleanNumber),
          cardExpirationMonth: encryptBraintreeField(expMonth),
          cardExpirationYear: encryptBraintreeField(expYear),
          cardCode: encryptBraintreeField(card.cvv || ''),
        },
      },
    },
    headers: {},
    params: {},
  };
}
