import { decode as cborDecode, encode as cborEncode } from 'cbor-x';
import { unzlibSync, zlibSync } from 'fflate';

export const CURRENT_BIOCODE_FORMAT = 1;
export type BiocodeKind = 'organism' | 'full-backup' | 'gene-pack' | 'world-snapshot' | 'preset';

const KIND_CODES: Record<BiocodeKind, number> = {
  organism: 1,
  'full-backup': 2,
  'gene-pack': 3,
  'world-snapshot': 4,
  preset: 5
};

const CODE_KINDS: Record<number, BiocodeKind> = {
  1: 'organism',
  2: 'full-backup',
  3: 'gene-pack',
  4: 'world-snapshot',
  5: 'preset'
};

export interface BiocodeEnvelope {
  formatVersion: number;
  kind: BiocodeKind;
  createdAt: string;
  payload: unknown;
  metadata?: Record<string, string | number | boolean>;
}

export interface BiocodeEncodeOptions {
  password?: string;
  compressed?: boolean;
}

export interface BiocodeDecodeOptions {
  password?: string;
  expectedKind?: BiocodeKind;
  maxCompressedBytes?: number;
  migrate?: (payload: unknown, fromVersion: number, kind: BiocodeKind) => unknown;
}

const HEADER_BYTES = 26;
const PBKDF2_ITERATIONS = 210000;
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function bytesToBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const b1 = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_ALPHABET[(triple >>> 18) & 63];
    out += BASE64_ALPHABET[(triple >>> 12) & 63];
    if (i + 1 < bytes.length) out += BASE64_ALPHABET[(triple >>> 6) & 63];
    if (i + 2 < bytes.length) out += BASE64_ALPHABET[triple & 63];
  }
  return out;
}

function base64UrlToBytes(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('biocode contains invalid characters');
  const remainder = value.length % 4;
  if (remainder === 1) throw new Error('biocode length is invalid');
  const outLength = Math.floor((value.length * 3) / 4);
  const out = new Uint8Array(outLength);
  let outIndex = 0;
  let acc = 0;
  let bits = 0;
  for (const ch of value) {
    const val = BASE64_ALPHABET.indexOf(ch);
    if (val < 0) throw new Error('invalid base64url character');
    acc = (acc << 6) | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      if (outIndex < out.length) out[outIndex++] = (acc >>> bits) & 0xff;
    }
  }
  return out;
}

async function sha256(data: Uint8Array): Promise<Uint8Array> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>);
  return new Uint8Array(digest);
}

async function deriveKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const encoded = new TextEncoder().encode(password);
  const baseKey = await globalThis.crypto.subtle.importKey('raw', encoded as Uint8Array<ArrayBuffer>, 'PBKDF2', false, ['deriveKey']);
  return globalThis.crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: PBKDF2_ITERATIONS, salt: salt as Uint8Array<ArrayBuffer> },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  globalThis.crypto.getRandomValues(out);
  return out;
}

export function inspectBiocodeHeader(text: string): { kind: BiocodeKind; formatVersion: number; encrypted: boolean } {
  const trimmed = text.trim();
  const dot = trimmed.indexOf('.');
  if (!trimmed.startsWith('BIO') || dot < 0) throw new Error('not a Biology bio code');
  const raw = base64UrlToBytes(trimmed.slice(dot + 1));
  if (raw.length < HEADER_BYTES || raw[0] !== 0x42 || raw[1] !== 0x49 || raw[2] !== 0x4f) {
    throw new Error('invalid biocode magic header');
  }
  const kind = CODE_KINDS[raw[4]!];
  if (!kind) throw new Error('unsupported biocode kind');
  return { kind, formatVersion: raw[3]!, encrypted: (raw[5]! & 1) === 1 };
}

export async function encodeBiocodeBytes(
  payload: unknown,
  kind: BiocodeKind,
  options: BiocodeEncodeOptions = {}
): Promise<Uint8Array> {
  const plain = cborEncode(payload);
  if (plain.length > 256 * 1024 * 1024) throw new Error('payload exceeds maximum biocode size');
  const compressed = options.compressed !== false;
  let body = compressed ? zlibSync(plain, { level: 6 }) : plain;
  const flags = (compressed ? 2 : 0) | (options.password ? 1 : 0);
  const header = new Uint8Array(HEADER_BYTES);
  header[0] = 0x42;
  header[1] = 0x49;
  header[2] = 0x4f;
  header[3] = CURRENT_BIOCODE_FORMAT;
  header[4] = KIND_CODES[kind];
  header[5] = flags;
  const lengthView = new DataView(header.buffer);
  lengthView.setUint32(6, body.length, false);
  header.set(await sha256(plain).then((d) => d.slice(0, 16)), 10);

  if (options.password) {
    if (options.password.length < 4) throw new Error('encryption password must be at least 4 characters');
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = await deriveKey(options.password, salt);
    const cipherBuf = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv as Uint8Array<ArrayBuffer>, additionalData: header as Uint8Array<ArrayBuffer> },
      key,
      body as Uint8Array<ArrayBuffer>
    );
    const encryptedBody = new Uint8Array(cipherBuf);
    const container = new Uint8Array(salt.length + iv.length + encryptedBody.length);
    container.set(salt, 0);
    container.set(iv, 16);
    container.set(encryptedBody, 28);
    body = container;
  }

  const result = new Uint8Array(header.length + body.length);
  result.set(header, 0);
  result.set(body, header.length);
  return result;
}

export async function encodeBiocode(
  payload: unknown,
  kind: BiocodeKind,
  options: BiocodeEncodeOptions = {}
): Promise<string> {
  const raw = await encodeBiocodeBytes(payload, kind, options);
  return `BIO${options.password ? 'E' : 'R'}1.${bytesToBase64Url(raw)}`;
}

export async function decodeBiocodeBytes(
  rawInput: Uint8Array,
  options: BiocodeDecodeOptions = {}
): Promise<{ kind: BiocodeKind; formatVersion: number; payload: unknown }> {
  if (rawInput.length < HEADER_BYTES) throw new Error('biocode is truncated');
  if (rawInput[0] !== 0x42 || rawInput[1] !== 0x49 || rawInput[2] !== 0x4f) {
    throw new Error('invalid biocode magic header');
  }
  const formatVersion = rawInput[3]!;
  if (formatVersion < 1 || formatVersion > CURRENT_BIOCODE_FORMAT) {
    throw new Error(`unsupported biocode format version ${formatVersion}`);
  }
  const kind = CODE_KINDS[rawInput[4]!];
  if (!kind) throw new Error('unknown biocode kind');
  if (options.expectedKind && options.expectedKind !== kind) {
    throw new Error(`expected ${options.expectedKind} code but received ${kind}`);
  }
  const flags = rawInput[5]!;
  const header = new Uint8Array(HEADER_BYTES);
  header.set(rawInput.subarray(0, HEADER_BYTES));
  const expectedBodyLength = new DataView(header.buffer).getUint32(6, false);
  let body = rawInput.slice(HEADER_BYTES);
  const maxBytes = options.maxCompressedBytes ?? 128 * 1024 * 1024;
  if (body.length > maxBytes) throw new Error('biocode body exceeds configured size limit');

  if ((flags & 1) !== 0) {
    if (!options.password) throw new Error('this biocode is encrypted and requires a password');
    if (body.length < 44) throw new Error('encrypted biocode container is too short');
    const salt = body.slice(0, 16);
    const iv = body.slice(16, 28);
    const cipher = body.slice(28);
    if (expectedBodyLength + 16 !== cipher.length) throw new Error('encrypted biocode length mismatch');
    try {
      const key = await deriveKey(options.password, salt);
      const decrypted = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv as Uint8Array<ArrayBuffer>, additionalData: header as Uint8Array<ArrayBuffer> },
        key,
        cipher as Uint8Array<ArrayBuffer>
      );
      body = new Uint8Array(decrypted);
    } catch {
      throw new Error('incorrect password or corrupted encrypted data');
    }
  } else if (body.length !== expectedBodyLength) {
    throw new Error('biocode length mismatch');
  }

  const plain = (flags & 2) !== 0 ? unzlibSync(body) : body;
  if (plain.length > 256 * 1024 * 1024) throw new Error('decompressed payload exceeds safety limit');
  const digest = (await sha256(plain)).slice(0, 16);
  const expectedDigest = header.slice(10, 26);
  let mismatch = 0;
  for (let i = 0; i < 16; i += 1) mismatch |= digest[i]! ^ expectedDigest[i]!;
  if (mismatch !== 0) throw new Error('biocode integrity check failed');
  const decoded = cborDecode(plain) as unknown;
  const migrated = options.migrate ? options.migrate(decoded, formatVersion, kind) : decoded;
  return { kind, formatVersion, payload: migrated };
}

export async function decodeBiocode(
  text: string,
  options: BiocodeDecodeOptions = {}
): Promise<{ kind: BiocodeKind; formatVersion: number; payload: unknown }> {
  const trimmed = text.trim();
  const dot = trimmed.indexOf('.');
  const encodedPart = dot >= 0 && trimmed.slice(0, dot).startsWith('BIO') ? trimmed.slice(dot + 1) : trimmed;
  const bytes = base64UrlToBytes(encodedPart);
  return decodeBiocodeBytes(bytes, options);
}

export function createDownloadBlob(bytes: Uint8Array, mimeType = 'application/octet-stream'): Blob {
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mimeType });
}
