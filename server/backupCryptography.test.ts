import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BackupEncryptionConfigurationError,
  decryptBackupSecret,
  encryptBackupSecret,
  isValidBackupEncryptionKey,
} from './backupCryptography.js';

const KEY = 'ab'.repeat(32);

test('backup secret encryption round-trips with AES-256-GCM and bound context', () => {
  const ciphertext = encryptBackupSecret('private-api-key-value', KEY, 'userAiKeys:abc/key-1');
  assert.match(ciphertext, /^wfm-bak1\./);
  assert.notEqual(ciphertext, 'private-api-key-value');
  assert.equal(decryptBackupSecret(ciphertext, KEY, 'userAiKeys:abc/key-1'), 'private-api-key-value');
  assert.equal(decryptBackupSecret(ciphertext, KEY, 'userAiKeys:abc/key-2'), null);
  assert.equal(decryptBackupSecret(ciphertext, 'cd'.repeat(32), 'userAiKeys:abc/key-1'), null);
});

test('backup encryption key must be supplied as exactly 32 bytes of hex; no fallback is generated', () => {
  assert.equal(isValidBackupEncryptionKey(KEY), true);
  assert.equal(isValidBackupEncryptionKey('too-short'), false);
  assert.equal(isValidBackupEncryptionKey('zz'.repeat(32)), false);
  assert.throws(() => encryptBackupSecret('secret', '', 'ctx'), BackupEncryptionConfigurationError);
  assert.throws(() => decryptBackupSecret('wfm-bak1.bad.bad.bad', undefined, 'ctx'), BackupEncryptionConfigurationError);
});

test('tampered or malformed backup ciphertext is rejected', () => {
  const ciphertext = encryptBackupSecret('secret', KEY, 'ctx');
  const parts = ciphertext.split('.');
  parts[3] = Buffer.from('tampered').toString('base64url');
  assert.equal(decryptBackupSecret(parts.join('.'), KEY, 'ctx'), null);
  assert.equal(decryptBackupSecret('plaintext-secret', KEY, 'ctx'), null);
});
