import type { ReportRecord } from './reportLogic';
import { deleteIdbValue, loadIdbValue, saveIdbValue } from './appStorage';

export const STORAGE_DATA_LOCK_META_KEY = 'balaghat_security_lock_v1';
export const STORAGE_ENCRYPTED_REPORTS_KEY = 'balaghat_reports_encrypted_v1';
export const IDB_ENCRYPTED_REPORTS_KEY = 'balaghat_idb_reports_encrypted_v1';
export const STORAGE_PLAIN_REPORTS_KEY = 'balaghat_reports_v1';
export const IDB_PLAIN_REPORTS_KEY = 'balaghat_idb_reports_v1';

export const MIN_PASSCODE_LENGTH = 4;
export const DEFAULT_PBKDF2_ITERATIONS = 120_000;

export interface DataLockMetadata {
  version: 1;
  iterations: number;
  saltB64: string;
  encSaltB64: string;
  hashB64: string;
  createdAt: string;
}

export interface EncryptedPayloadEnvelope {
  version: 1;
  ivB64: string;
  ciphertextB64: string;
  updatedAt: string;
}

export function isWebCryptoAvailable(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.subtle !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function importPasscodeKeyMaterial(passcode: string): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  return globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(passcode),
    { name: 'PBKDF2' },
    false,
    ['deriveBits', 'deriveKey']
  );
}

async function deriveAuthHashBytes(
  passcode: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const material = await importPasscodeKeyMaterial(passcode);
  const bits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    material,
    256
  );
  return new Uint8Array(bits);
}

async function deriveAesGcmKey(
  passcode: string,
  encSalt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const material = await importPasscodeKeyMaterial(passcode);
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(encSalt),
      iterations,
      hash: 'SHA-256',
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function loadDataLockMetadata(): DataLockMetadata | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(STORAGE_DATA_LOCK_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DataLockMetadata>;
    if (
      parsed &&
      parsed.version === 1 &&
      typeof parsed.saltB64 === 'string' &&
      typeof parsed.encSaltB64 === 'string' &&
      typeof parsed.hashB64 === 'string' &&
      typeof parsed.iterations === 'number' &&
      parsed.iterations >= 10_000
    ) {
      return parsed as DataLockMetadata;
    }
  } catch {
    // ignore corrupted metadata
  }
  return null;
}

export function isDataLockEnabled(): boolean {
  return loadDataLockMetadata() !== null;
}

export async function encryptReportsWithKey(
  reports: ReportRecord[],
  cryptoKey: CryptoKey
): Promise<EncryptedPayloadEnvelope> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(reports));
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    cryptoKey,
    plaintext
  );
  return {
    version: 1,
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(encrypted)),
    updatedAt: new Date().toISOString(),
  };
}

export async function decryptReportsWithKey(
  envelope: EncryptedPayloadEnvelope,
  cryptoKey: CryptoKey
): Promise<ReportRecord[]> {
  const iv = base64ToBytes(envelope.ivB64);
  const ciphertext = base64ToBytes(envelope.ciphertextB64);
  const decrypted = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    cryptoKey,
    toArrayBuffer(ciphertext)
  );
  const decoded = new TextDecoder().decode(decrypted);
  const parsed = JSON.parse(decoded, (k, v) =>
    k === '__proto__' || k === 'constructor' || k === 'prototype' ? undefined : v
  );
  return Array.isArray(parsed) ? (parsed as ReportRecord[]) : [];
}

function parseEnvelope(raw: unknown): EncryptedPayloadEnvelope | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<EncryptedPayloadEnvelope>;
  if (
    obj.version === 1 &&
    typeof obj.ivB64 === 'string' &&
    typeof obj.ciphertextB64 === 'string'
  ) {
    return obj as EncryptedPayloadEnvelope;
  }
  return null;
}

export async function saveEncryptedReportsPayload(
  reports: ReportRecord[],
  cryptoKey: CryptoKey
): Promise<boolean> {
  if (!isWebCryptoAvailable()) return false;
  const envelope = await encryptReportsWithKey(reports, cryptoKey);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_ENCRYPTED_REPORTS_KEY, JSON.stringify(envelope));
      localStorage.removeItem(STORAGE_PLAIN_REPORTS_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
  await saveIdbValue(IDB_ENCRYPTED_REPORTS_KEY, envelope);
  await deleteIdbValue(IDB_PLAIN_REPORTS_KEY);
  return true;
}

export async function loadEncryptedReportsPayload(
  cryptoKey: CryptoKey
): Promise<ReportRecord[] | null> {
  if (!isWebCryptoAvailable()) return null;

  let envelope: EncryptedPayloadEnvelope | null = null;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_ENCRYPTED_REPORTS_KEY);
      if (raw) envelope = parseEnvelope(JSON.parse(raw));
    }
  } catch {
    // ignore parse error
  }

  if (!envelope) {
    const idbRaw = await loadIdbValue<unknown>(IDB_ENCRYPTED_REPORTS_KEY);
    envelope = parseEnvelope(idbRaw);
  }

  if (!envelope) return null;
  return decryptReportsWithKey(envelope, cryptoKey);
}

const MAX_FAILED_UNLOCK_ATTEMPTS = 5;
const UNLOCK_LOCKOUT_MS = 30_000;
let consecutiveUnlockFailures = 0;
let unlockLockedUntilMs = 0;

export function resetDataLockThrottleForTests(): void {
  consecutiveUnlockFailures = 0;
  unlockLockedUntilMs = 0;
}

export async function enableDataLock(
  passcode: string,
  currentReports: ReportRecord[]
): Promise<{ ok: true; cryptoKey: CryptoKey } | { ok: false; error: string }> {
  if (!isWebCryptoAvailable()) {
    return { ok: false, error: 'متصفحك أو بيئة التشغيل لا تدعم التشفير المحلي (WebCrypto).' };
  }
  const cleanPass = passcode.trim();
  if (cleanPass.length < MIN_PASSCODE_LENGTH) {
    return {
      ok: false,
      error: `يجب أن يتكون رمز الحماية من ${MIN_PASSCODE_LENGTH} أحرف أو أرقام على الأقل.`,
    };
  }

  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const encSalt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iterations = DEFAULT_PBKDF2_ITERATIONS;

  const [authHash, cryptoKey] = await Promise.all([
    deriveAuthHashBytes(cleanPass, salt, iterations),
    deriveAesGcmKey(cleanPass, encSalt, iterations),
  ]);

  const meta: DataLockMetadata = {
    version: 1,
    iterations,
    saltB64: bytesToBase64(salt),
    encSaltB64: bytesToBase64(encSalt),
    hashB64: bytesToBase64(authHash),
    createdAt: new Date().toISOString(),
  };

  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_DATA_LOCK_META_KEY, JSON.stringify(meta));
  }
  await saveEncryptedReportsPayload(currentReports, cryptoKey);
  resetDataLockThrottleForTests();
  return { ok: true, cryptoKey };
}

export async function verifyAndUnlockDataLock(
  passcode: string,
  fallbackPlainReports?: ReportRecord[]
): Promise<
  | { ok: true; cryptoKey: CryptoKey; reports: ReportRecord[] }
  | { ok: false; error: string }
> {
  if (!isWebCryptoAvailable()) {
    return { ok: false, error: 'بيئة التشغيل لا تدعم التحقق من التشفير المحلي.' };
  }
  const meta = loadDataLockMetadata();
  if (!meta) {
    return { ok: false, error: 'قفل الحماية غير مفعّل.' };
  }

  const now = Date.now();
  if (unlockLockedUntilMs > now) {
    const remainingSec = Math.max(1, Math.ceil((unlockLockedUntilMs - now) / 1000));
    return {
      ok: false,
      error: `تم إدخال رمز غير صحيح عدة مرات. يرجى الانتظار ${remainingSec} ثانية قبل المحاولة مرة أخرى.`,
    };
  }

  const cleanPass = passcode.trim();
  if (!cleanPass) {
    return { ok: false, error: 'يرجى إدخال رمز الحماية.' };
  }

  const salt = base64ToBytes(meta.saltB64);
  const expectedHash = base64ToBytes(meta.hashB64);
  const actualHash = await deriveAuthHashBytes(cleanPass, salt, meta.iterations);

  if (!constantTimeEqual(actualHash, expectedHash)) {
    consecutiveUnlockFailures += 1;
    if (consecutiveUnlockFailures >= MAX_FAILED_UNLOCK_ATTEMPTS) {
      unlockLockedUntilMs = Date.now() + UNLOCK_LOCKOUT_MS;
      consecutiveUnlockFailures = 0;
      return {
        ok: false,
        error: 'تم إدخال رمز حماية غير صحيح 5 مرات متتالية. يرجى الانتظار 30 ثانية ثم إعادة المحاولة.',
      };
    }
    return { ok: false, error: 'رمز الحماية غير صحيح. يرجى المحاولة مرة أخرى.' };
  }

  resetDataLockThrottleForTests();

  const encSalt = base64ToBytes(meta.encSaltB64);
  const cryptoKey = await deriveAesGcmKey(cleanPass, encSalt, meta.iterations);

  let reports: ReportRecord[] = [];
  try {
    const decrypted = await loadEncryptedReportsPayload(cryptoKey);
    if (decrypted) {
      reports = decrypted;
    } else if (Array.isArray(fallbackPlainReports) && fallbackPlainReports.length > 0) {
      reports = fallbackPlainReports;
      await saveEncryptedReportsPayload(reports, cryptoKey);
    }
  } catch {
    return { ok: false, error: 'تعذر فك تشفير البيانات المحفوظة بهذا الرمز.' };
  }

  // Ensure no plaintext copies linger while locked protection is active
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(STORAGE_PLAIN_REPORTS_KEY);
  }
  await deleteIdbValue(IDB_PLAIN_REPORTS_KEY);

  return { ok: true, cryptoKey, reports };
}

export async function changeDataLockPasscode(
  currentPasscode: string,
  newPasscode: string,
  currentReports: ReportRecord[]
): Promise<{ ok: true; cryptoKey: CryptoKey } | { ok: false; error: string }> {
  const verified = await verifyAndUnlockDataLock(currentPasscode, currentReports);
  if (!verified.ok) return verified;

  const cleanNew = newPasscode.trim();
  if (cleanNew.length < MIN_PASSCODE_LENGTH) {
    return {
      ok: false,
      error: `يجب أن يتكون الرمز الجديد من ${MIN_PASSCODE_LENGTH} أحرف أو أرقام على الأقل.`,
    };
  }

  return enableDataLock(cleanNew, currentReports.length > 0 ? currentReports : verified.reports);
}

export async function disableDataLock(
  currentPasscode: string,
  currentReports: ReportRecord[]
): Promise<{ ok: true; reports: ReportRecord[] } | { ok: false; error: string }> {
  const verified = await verifyAndUnlockDataLock(currentPasscode, currentReports);
  if (!verified.ok) return verified;

  const restoredReports =
    currentReports.length > 0 ? currentReports : verified.reports;

  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(STORAGE_DATA_LOCK_META_KEY);
    localStorage.removeItem(STORAGE_ENCRYPTED_REPORTS_KEY);
    try {
      localStorage.setItem(STORAGE_PLAIN_REPORTS_KEY, JSON.stringify(restoredReports));
    } catch {
      // ignore quota error
    }
  }
  await deleteIdbValue(IDB_ENCRYPTED_REPORTS_KEY);
  await saveIdbValue(IDB_PLAIN_REPORTS_KEY, restoredReports);

  return { ok: true, reports: restoredReports };
}

export async function wipeLockedLocalData(): Promise<void> {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(STORAGE_DATA_LOCK_META_KEY);
    localStorage.removeItem(STORAGE_ENCRYPTED_REPORTS_KEY);
    localStorage.removeItem(STORAGE_PLAIN_REPORTS_KEY);
    localStorage.removeItem('balaghat_sync_queue_v1');
  }
  await Promise.all([
    deleteIdbValue(IDB_ENCRYPTED_REPORTS_KEY),
    deleteIdbValue(IDB_PLAIN_REPORTS_KEY),
  ]);
}
