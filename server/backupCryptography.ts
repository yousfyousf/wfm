import crypto from 'node:crypto';

export const BACKUP_ENCRYPTION_FORMAT = 'wfm-backup-aes-256-gcm-v1';
const CIPHERTEXT_PREFIX = 'wfm-bak1';

export class BackupEncryptionConfigurationError extends Error {
  readonly code = 'backup_encryption_key_missing_or_invalid';

  constructor() {
    super('WFM_BACKUP_ENCRYPTION_KEY must be a stable 64-character hexadecimal key (32 bytes).');
    this.name = 'BackupEncryptionConfigurationError';
  }
}

export function isValidBackupEncryptionKey(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[0-9a-fA-F]{64}$/.test(raw);
}

function keyBytes(raw: unknown): Buffer {
  if (!isValidBackupEncryptionKey(raw)) throw new BackupEncryptionConfigurationError();
  return Buffer.from(raw, 'hex');
}

export function encryptBackupSecret(plaintext: string, rawKey: unknown, context: string): string {
  if (typeof plaintext !== 'string' || !plaintext) throw new Error('Backup secret must not be empty.');
  const key = keyBytes(rawKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(context, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    CIPHERTEXT_PREFIX,
    iv.toString('base64url'),
    tag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}

/** Returns null for malformed, tampered, wrong-key, or wrong-context ciphertext. */
export function decryptBackupSecret(
  encoded: unknown,
  rawKey: unknown,
  context: string,
): string | null {
  const key = keyBytes(rawKey);
  if (typeof encoded !== 'string' || encoded.length > 16_384) return null;
  const parts = encoded.split('.');
  if (parts.length !== 4 || parts[0] !== CIPHERTEXT_PREFIX) return null;
  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(context, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
