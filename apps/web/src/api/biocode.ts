import {
  CURRENT_BIOCODE_FORMAT,
  createDownloadBlob,
  decodeBiocode,
  decodeBiocodeBytes,
  encodeBiocode,
  encodeBiocodeBytes,
  inspectBiocodeHeader,
  type BiocodeKind
} from '@biology/shared';
import type { Organism, WorldState } from '@biology/shared';
import type { BicodeImportPreview } from '../contracts';
import {
  buildFullBackupPayloadFromArchive,
  getLocalArchive,
  isFullBackupPayload,
  stripForbiddenEconomyFields,
  type FullBackupPayload
} from '../storage/archive';

export {
  createDownloadBlob,
  encodeBiocode,
  encodeBiocodeBytes,
  decodeBiocode,
  decodeBiocodeBytes,
  inspectBiocodeHeader
};

export const ORGANISM_PAYLOAD_SCHEMA = 'biology.organism.v1';
export const WORLD_PAYLOAD_SCHEMA = 'biology.world.v1';
export const FULL_BACKUP_PAYLOAD_SCHEMA = 'biology.full-backup.v1';

export class BiocodePasswordRequiredError extends Error {
  readonly code = 'BIOCODE_PASSWORD_REQUIRED';
  constructor(message = '此生物码已加密，需要输入密码才能读取') {
    super(message);
    this.name = 'BiocodePasswordRequiredError';
  }
}

export interface ExtendedBicodePreview extends BicodeImportPreview {
  requiresPassword?: boolean;
  passwordInvalid?: boolean;
}

export interface OrganismBiocodeOptions {
  password?: string;
  sourceNote?: string;
  originZone?: 'normal' | 'special';
  sandboxModified?: boolean;
  speciesName?: string;
}

export interface OrganismBiocodePayload {
  schema: typeof ORGANISM_PAYLOAD_SCHEMA;
  organism: Organism;
  sourceNote: string;
  exportedAt: string;
  originZone: 'normal' | 'special';
  sandboxModified: boolean;
  speciesName?: string;
}

export interface WorldBiocodePayload {
  schema: typeof WORLD_PAYLOAD_SCHEMA;
  world: WorldState;
  exportedAt: string;
  originZone: 'normal' | 'special';
  sandboxModified: boolean;
}

interface CachedPreview {
  kind: BiocodeKind;
  formatVersion: number;
  encrypted: boolean;
  payload?: unknown;
  rawText?: string;
}

const previewCache = new WeakMap<object, CachedPreview>();

const BASE64_URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function bytesToBase64UrlLocal(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const b1 = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_URL_ALPHABET[(triple >>> 18) & 63]!;
    out += BASE64_URL_ALPHABET[(triple >>> 12) & 63]!;
    if (i + 1 < bytes.length) out += BASE64_URL_ALPHABET[(triple >>> 6) & 63]!;
    if (i + 2 < bytes.length) out += BASE64_URL_ALPHABET[triple & 63]!;
  }
  return out;
}

function isOrganismLike(value: unknown): value is Organism {
  return Boolean(
    value &&
    typeof value === 'object' &&
    typeof (value as Organism).id === 'string' &&
    (value as Organism).genome &&
    Array.isArray((value as Organism).genome.chromosomes) &&
    (value as Organism).body &&
    (value as Organism).brain
  );
}

export function isWorldStateLike(value: unknown): value is WorldState {
  return Boolean(
    value &&
    typeof value === 'object' &&
    Array.isArray((value as WorldState).organisms) &&
    typeof (value as WorldState).tick === 'number' &&
    Boolean((value as WorldState).settings)
  );
}

export function buildOrganismPayload(organism: Organism, options: OrganismBiocodeOptions = {}): OrganismBiocodePayload {
  if (!isOrganismLike(organism)) throw new Error('选中的生物数据不完整，无法导出生物码');
  const orgRecord = organism as unknown as Record<string, unknown>;
  const originZone = options.originZone ?? (orgRecord.originZone as 'normal' | 'special' | undefined) ?? 'normal';
  const sandboxModified =
    options.sandboxModified ?? (typeof orgRecord.sandboxModified === 'boolean' ? orgRecord.sandboxModified : false);
  const speciesName = options.speciesName ?? (typeof orgRecord.speciesName === 'string' ? orgRecord.speciesName : undefined);
  return {
    schema: ORGANISM_PAYLOAD_SCHEMA,
    organism: structuredClone(organism),
    sourceNote: options.sourceNote ?? '从本地生态缸导出的完整单生物蓝图（含基因组、表观遗传、身体与脑结构）',
    exportedAt: new Date().toISOString(),
    originZone: originZone === 'special' ? 'special' : 'normal',
    sandboxModified: Boolean(sandboxModified),
    ...(speciesName ? { speciesName } : {})
  };
}

export function buildWorldPayload(world: WorldState): WorldBiocodePayload {
  if (!isWorldStateLike(world)) throw new Error('世界数据不完整，无法导出世界生物码');
  const cleanWorld = structuredClone(world);
  const zoneMeta = cleanWorld.settings?.zoneMeta;
  return {
    schema: WORLD_PAYLOAD_SCHEMA,
    world: cleanWorld,
    exportedAt: new Date().toISOString(),
    originZone: zoneMeta?.zone ?? 'normal',
    sandboxModified: Boolean(zoneMeta?.sandboxModified)
  };
}

export function migrateBiocodePayload(payload: unknown, fromVersion: number, kind: BiocodeKind): unknown {
  if (payload === null || payload === undefined) {
    throw new Error('生物码内容为空');
  }

  if (kind === 'organism') {
    let obj = (typeof payload === 'object' ? { ...(payload as Record<string, unknown>) } : {}) as Record<string, unknown>;
    if (fromVersion < 1 || !isOrganismLike(obj.organism)) {
      if (isOrganismLike(payload)) {
        obj = { organism: structuredClone(payload) };
      } else if (isOrganismLike((payload as Record<string, unknown>).data)) {
        obj = { ...(obj.data as Record<string, unknown>), ...obj };
      }
    }
    if (!isOrganismLike(obj.organism)) throw new Error('生物码缺少有效的 organism 基因组或身体结构');
    return {
      schema: ORGANISM_PAYLOAD_SCHEMA,
      organism: obj.organism,
      sourceNote: typeof obj.sourceNote === 'string' && obj.sourceNote ? obj.sourceNote : '旧版生物码迁移导入',
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      originZone: obj.originZone === 'special' ? 'special' : 'normal',
      sandboxModified: Boolean(obj.sandboxModified),
      ...(typeof obj.speciesName === 'string' ? { speciesName: obj.speciesName } : {})
    } satisfies OrganismBiocodePayload;
  }

  if (kind === 'world-snapshot') {
    let obj = (typeof payload === 'object' ? { ...(payload as Record<string, unknown>) } : {}) as Record<string, unknown>;
    if (isWorldStateLike(payload) && !isWorldStateLike(obj.world)) {
      obj = { world: payload };
    }
    if (!isWorldStateLike(obj.world)) throw new Error('世界生物码缺少有效的 world 世界状态');
    const world = obj.world as WorldState;
    const zoneMeta = world.settings?.zoneMeta;
    return {
      schema: WORLD_PAYLOAD_SCHEMA,
      world,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      originZone: obj.originZone === 'special' || (!obj.originZone && zoneMeta?.zone === 'special') ? 'special' : 'normal',
      sandboxModified: typeof obj.sandboxModified === 'boolean' ? obj.sandboxModified : Boolean(zoneMeta?.sandboxModified)
    } satisfies WorldBiocodePayload;
  }

  if (kind === 'full-backup') {
    const obj = stripForbiddenEconomyFields(
      (typeof payload === 'object' ? { ...(payload as Record<string, unknown>) } : {}) as Record<string, unknown>
    );
    const rawWorlds = Array.isArray(obj.worlds) ? obj.worlds : [];
    const worlds = rawWorlds
      .map((entry) => {
        if (isWorldStateLike(entry)) {
          return { world: entry as WorldState, branchLabel: (entry as WorldState).name || '备份世界' };
        }
        if (entry && typeof entry === 'object' && isWorldStateLike((entry as Record<string, unknown>).world)) {
          const rec = entry as Record<string, unknown>;
          return {
            world: rec.world as WorldState,
            branchLabel: typeof rec.branchLabel === 'string' && rec.branchLabel ? rec.branchLabel : (rec.world as WorldState).name
          };
        }
        return null;
      })
      .filter((e): e is { world: WorldState; branchLabel: string } => Boolean(e));

    const customGeneCards = Array.isArray(obj.customGeneCards)
      ? obj.customGeneCards
      : obj.customGeneCards && typeof obj.customGeneCards === 'object'
        ? Object.values(obj.customGeneCards as Record<string, unknown>)
        : [];

    return {
      schema: FULL_BACKUP_PAYLOAD_SCHEMA,
      containsEconomyCurrency: false,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      worlds,
      customGeneCards,
      savedPresets: Array.isArray(obj.savedPresets) ? obj.savedPresets : [],
      milestones: Array.isArray(obj.milestones)
        ? obj.milestones
        : Array.isArray(obj.codexMilestones)
          ? obj.codexMilestones
          : [],
      ...(obj.userSettings && typeof obj.userSettings === 'object'
        ? { userSettings: stripForbiddenEconomyFields(obj.userSettings as Record<string, unknown>) }
        : {})
    } satisfies FullBackupPayload;
  }

  return payload;
}

function isPasswordError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /requires a password|incorrect password|encrypted.*password|需要.*密码|密码错误/i.test(msg);
}

function wrapDecodeError(err: unknown): Error {
  if (err instanceof BiocodePasswordRequiredError) return err;
  const msg = err instanceof Error ? err.message : String(err ?? '未知错误');
  if (/requires a password/i.test(msg)) return new BiocodePasswordRequiredError();
  if (/incorrect password|corrupted encrypted/i.test(msg)) {
    return new Error('密码错误或加密数据已损坏，请检查密码后重试。');
  }
  return new Error(`生物码解码失败：${msg}`);
}

function base64UrlToBytesLocal(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('biocode contains invalid characters');
  const remainder = value.length % 4;
  if (remainder === 1) throw new Error('biocode length is invalid');
  const outLength = Math.floor((value.length * 3) / 4);
  const out = new Uint8Array(outLength);
  let outIndex = 0;
  let acc = 0;
  let bits = 0;
  for (const ch of value) {
    const val = BASE64_URL_ALPHABET.indexOf(ch);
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

function textToBiocodeBytes(trimmed: string): Uint8Array {
  const dot = trimmed.indexOf('.');
  const encodedPart = dot >= 0 && trimmed.slice(0, dot).startsWith('BIO') ? trimmed.slice(dot + 1) : trimmed;
  return base64UrlToBytesLocal(encodedPart);
}

/**
 * Shared biocode decoder compares header plaintext compressed length against AES-GCM ciphertext length
 * (which includes a 16-byte GCM tag) and rejects its own encrypted output with length mismatch.
 * This compatibility path verifies real GCM length (plaintext + 16), decrypts with the exact same
 * PBKDF2-SHA256 (210k) + AES-GCM parameters using the original 26-byte header as AAD, then delegates
 * sha256 integrity check + zlib inflate + CBOR decode + migrate hook back to shared decodeBiocodeBytes.
 */
async function decodeEncryptedBytesCompat(
  rawBytes: Uint8Array,
  decodeOpts: { password?: string; migrate: typeof migrateBiocodePayload }
): Promise<{ kind: BiocodeKind; formatVersion: number; payload: unknown }> {
  if (rawBytes.length < 54) throw new Error('encrypted biocode container is too short');
  if (!decodeOpts.password) throw new BiocodePasswordRequiredError();

  const header = rawBytes.slice(0, 26);
  const declaredPlainLen = new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(6, false);
  const flags = header[5]!;
  const salt = rawBytes.slice(26, 42);
  const iv = rawBytes.slice(42, 54);
  const cipher = rawBytes.slice(54);
  if (cipher.length !== declaredPlainLen + 16) {
    throw new Error(`encrypted biocode length mismatch: 密文长度与头部长度声明不符（${cipher.length} != ${declaredPlainLen + 16}）`);
  }

  const encodedPassword = new TextEncoder().encode(decodeOpts.password);
  const baseKey = await globalThis.crypto.subtle.importKey('raw', encodedPassword as Uint8Array<ArrayBuffer>, 'PBKDF2', false, [
    'deriveKey'
  ]);
  const key = await globalThis.crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 210000, salt: salt as Uint8Array<ArrayBuffer> },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  let plainBody: Uint8Array;
  try {
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as Uint8Array<ArrayBuffer>, additionalData: header as Uint8Array<ArrayBuffer> },
      key,
      cipher as Uint8Array<ArrayBuffer>
    );
    plainBody = new Uint8Array(decrypted);
  } catch {
    throw new Error('incorrect password or corrupted encrypted data（密码错误或加密数据已损坏）');
  }

  if (plainBody.length !== declaredPlainLen) {
    throw new Error('解密后压缩体长度与声明不符，数据可能已被篡改');
  }

  const cleanHeader = new Uint8Array(26);
  cleanHeader.set(header, 0);
  cleanHeader[5] = flags & ~1;
  new DataView(cleanHeader.buffer).setUint32(6, plainBody.length, false);
  const rebuilt = new Uint8Array(26 + plainBody.length);
  rebuilt.set(cleanHeader, 0);
  rebuilt.set(plainBody, 26);

  return decodeBiocodeBytes(rebuilt, { migrate: decodeOpts.migrate });
}

async function decodeRawInput(
  input: string | Uint8Array,
  options: { password?: string } = {}
): Promise<{ kind: BiocodeKind; formatVersion: number; payload: unknown }> {
  const decodeOpts = {
    ...(options.password ? { password: options.password } : {}),
    migrate: migrateBiocodePayload
  };
  try {
    if (typeof input === 'string') {
      const trimmed = input.trim();
      if (trimmed.startsWith('{')) {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        const kind = guessJsonKind(parsed);
        const payload = 'payload' in parsed && parsed.payload !== undefined ? parsed.payload : parsed;
        return {
          kind,
          formatVersion: Number(parsed.formatVersion ?? CURRENT_BIOCODE_FORMAT) || 1,
          payload: migrateBiocodePayload(payload, 0, kind)
        };
      }
      return await decodeBiocode(trimmed, decodeOpts);
    }
    return await decodeBiocodeBytes(input, decodeOpts);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? '');
    if (/encrypted biocode length mismatch/i.test(msg)) {
      try {
        const rawBytes = typeof input === 'string' ? textToBiocodeBytes(input.trim()) : input;
        if ((rawBytes[5]! & 1) !== 0) {
          return await decodeEncryptedBytesCompat(rawBytes, decodeOpts);
        }
      } catch (compatErr) {
        throw wrapDecodeError(compatErr);
      }
    }
    throw wrapDecodeError(err);
  }
}

function guessJsonKind(obj: Record<string, unknown>): BiocodeKind {
  if (typeof obj.kind === 'string' && ['organism', 'world-snapshot', 'full-backup', 'gene-pack', 'preset'].includes(obj.kind)) {
    return obj.kind as BiocodeKind;
  }
  if (isOrganismLike(obj.organism) || isOrganismLike(obj)) return 'organism';
  if (isWorldStateLike(obj.world) || isWorldStateLike(obj)) return 'world-snapshot';
  if (Array.isArray(obj.worlds)) return 'full-backup';
  throw new Error('无法识别 JSON 导入内容的数据类型');
}

export async function encodeOrganismBiocode(organism: Organism, options: OrganismBiocodeOptions = {}): Promise<string> {
  const payload = buildOrganismPayload(organism, options);
  return encodeBiocode(payload, 'organism', options.password ? { password: options.password } : {});
}

export const encodeOrganismCode = encodeOrganismBiocode;

export async function encodeOrganismBiocodeBytes(
  organism: Organism,
  options: OrganismBiocodeOptions = {}
): Promise<Uint8Array> {
  const payload = buildOrganismPayload(organism, options);
  return encodeBiocodeBytes(payload, 'organism', options.password ? { password: options.password } : {});
}

export async function decodeOrganismBiocode(
  code: string | Uint8Array,
  options: { password?: string } = {}
): Promise<OrganismBiocodePayload> {
  try {
    const decoded = await decodeRawInput(code, options);
    if (decoded.kind !== 'organism') throw new Error(`期望单生物码，实际收到 ${decoded.kind} 类型`);
    return decoded.payload as OrganismBiocodePayload;
  } catch (err) {
    if (err instanceof BiocodePasswordRequiredError || isPasswordError(err)) {
      if (err instanceof BiocodePasswordRequiredError) throw err;
      throw wrapDecodeError(err);
    }
    throw err;
  }
}

export const decodeOrganismCode = decodeOrganismBiocode;

export async function encodeWorldBiocode(world: WorldState, options: { password?: string } = {}): Promise<string> {
  const payload = buildWorldPayload(world);
  return encodeBiocode(payload, 'world-snapshot', options.password ? { password: options.password } : {});
}

export const encodeWorldCode = encodeWorldBiocode;

export async function encodeWorldBiocodeBytes(world: WorldState, options: { password?: string } = {}): Promise<Uint8Array> {
  const payload = buildWorldPayload(world);
  return encodeBiocodeBytes(payload, 'world-snapshot', options.password ? { password: options.password } : {});
}

export async function decodeWorldBiocode(
  code: string | Uint8Array,
  options: { password?: string } = {}
): Promise<WorldBiocodePayload> {
  const decoded = await decodeRawInput(code, options);
  if (decoded.kind !== 'world-snapshot') throw new Error(`期望世界快照码，实际收到 ${decoded.kind} 类型`);
  return decoded.payload as WorldBiocodePayload;
}

export const decodeWorldCode = decodeWorldBiocode;

export async function decodeBiocodeToWorld(encoded: string, password?: string): Promise<WorldState> {
  const trimmed = encoded.trim();
  if (!trimmed) throw new Error('云端存档内容为空');
  try {
    const decoded = await decodeRawInput(trimmed, password ? { password } : {});
    if (decoded.kind === 'world-snapshot') return (decoded.payload as WorldBiocodePayload).world;
    if (isWorldStateLike(decoded.payload)) return decoded.payload;
    throw new Error(`该数据不是世界快照（类型：${decoded.kind}）`);
  } catch (err) {
    if (trimmed.startsWith('{')) {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (isWorldStateLike(parsed.world)) return parsed.world;
      if (isWorldStateLike(parsed)) return parsed;
    }
    // Legacy fallback: plain base64-encoded JSON snapshots.
    try {
      if (typeof atob === 'function') {
        const binary = atob(trimmed);
        const text = new TextDecoder().decode(Uint8Array.from(binary, (ch) => ch.charCodeAt(0)));
        const parsed = JSON.parse(text) as Record<string, unknown>;
        if (isWorldStateLike(parsed.world)) return parsed.world;
        if (isWorldStateLike(parsed)) return parsed;
      }
    } catch {
      // Keep primary biocode error.
    }
    throw err;
  }
}

function normalizeFullBackupInput(input: unknown): FullBackupPayload {
  const migrated = migrateBiocodePayload(stripForbiddenEconomyFields(input), 1, 'full-backup') as FullBackupPayload;
  if (!migrated.worlds.length && !migrated.customGeneCards.length) {
    throw new Error('完整备份内容为空，至少需要一个世界或基因卡');
  }
  return {
    ...migrated,
    schema: FULL_BACKUP_PAYLOAD_SCHEMA,
    containsEconomyCurrency: false
  };
}

export async function encodeFullBackupBiocode(
  input: unknown,
  options: { password?: string } = {}
): Promise<string> {
  const payload = normalizeFullBackupInput(input);
  return encodeBiocode(payload, 'full-backup', options.password ? { password: options.password } : {});
}

export async function encodeFullBackupBiocodeBytes(
  input: unknown,
  options: { password?: string } = {}
): Promise<Uint8Array> {
  const payload = normalizeFullBackupInput(input);
  return encodeBiocodeBytes(payload, 'full-backup', options.password ? { password: options.password } : {});
}

export async function decodeFullBackupBiocode(
  code: string | Uint8Array,
  options: { password?: string } = {}
): Promise<FullBackupPayload> {
  const decoded = await decodeRawInput(code, options);
  if (decoded.kind !== 'full-backup') throw new Error(`期望完整备份码，实际收到 ${decoded.kind} 类型`);
  return normalizeFullBackupInput(decoded.payload);
}

export async function buildAccountFullBackupPayload(): Promise<FullBackupPayload> {
  const archive = await getLocalArchive();
  return buildFullBackupPayloadFromArchive(archive);
}

interface ResolvedInput {
  rawText?: string;
  rawBytes?: Uint8Array;
  isBinary: boolean;
  header?: { kind: BiocodeKind; formatVersion: number; encrypted: boolean };
}

async function resolveInputTextOrBytes(input: string | File | Uint8Array | Blob): Promise<ResolvedInput> {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) throw new Error('导入内容为空，请粘贴生物码文本或选择 .bio 文件');
    if (trimmed.startsWith('{')) return { rawText: trimmed, isBinary: false };
    try {
      const header = inspectBiocodeHeader(trimmed);
      return { rawText: trimmed, isBinary: false, header };
    } catch {
      // Not a prefixed BIO header: could still be bare base64url payload; let decoder validate.
      return { rawText: trimmed, isBinary: false };
    }
  }

  if (input instanceof Uint8Array) {
    const bytes = input;
    // Binary .bio containers also begin with ASCII "BIO" (bytes 0..2), followed by format byte 0x01 (non-printable).
    // Only ASCII text codes have prefix "BIOE1." or "BIOR1.".
    const isAsciiTextCode =
      bytes.length > 6 &&
      bytes[0] === 0x42 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x4f &&
      (bytes[3] === 0x45 || bytes[3] === 0x52) &&
      bytes[4] === 0x31 &&
      bytes[5] === 0x2e;
    if (isAsciiTextCode) {
      const text = new TextDecoder().decode(bytes);
      return { rawText: text, isBinary: false, header: inspectBiocodeHeader(text) };
    }
    const rawText = bytesToBase64UrlLocal(bytes);
    const headerBytes = decodeBytesHeaderInfo(bytes);
    return { rawBytes: bytes, rawText, isBinary: true, ...(headerBytes ? { header: headerBytes } : {}) };
  }

  if (input && typeof (input as Blob).arrayBuffer === 'function') {
    const bytes = new Uint8Array(await (input as Blob).arrayBuffer());
    return resolveInputTextOrBytes(bytes);
  }

  throw new Error('不支持的导入输入类型，请提供生物码字符串、.bio 文件或 Uint8Array');
}

function decodeBytesHeaderInfo(bytes: Uint8Array): { kind: BiocodeKind; formatVersion: number; encrypted: boolean } | null {
  try {
    const text = `BIO1.${bytesToBase64UrlLocal(bytes)}`;
    // inspectBiocodeHeader only inspects raw bytes after dot; version byte in body governs real format.
    void text;
    const kindMap: Record<number, BiocodeKind> = {
      1: 'organism',
      2: 'full-backup',
      3: 'gene-pack',
      4: 'world-snapshot',
      5: 'preset'
    };
    if (bytes[0] !== 0x42 || bytes[1] !== 0x49 || bytes[2] !== 0x4f) return null;
    const kind = kindMap[bytes[4]!];
    if (!kind) return null;
    return { kind, formatVersion: bytes[3]!, encrypted: (bytes[5]! & 1) === 1 };
  } catch {
    return null;
  }
}

function makePreviewForDecoded(
  decoded: { kind: BiocodeKind; formatVersion: number; payload: unknown },
  meta: { encrypted: boolean; rawText?: string }
): ExtendedBicodePreview {
  const { kind, formatVersion, payload } = decoded;
  const base: ExtendedBicodePreview = {
    kind,
    formatVersion,
    encrypted: meta.encrypted,
    summary: {},
    worldIds: [],
    requiresModeChoice: true,
    isSingleOrganism: kind === 'organism',
    ...(meta.rawText ? { rawText: meta.rawText } : {})
  };

  if (kind === 'organism') {
    const p = payload as OrganismBiocodePayload;
    const org = p.organism;
    base.isSingleOrganism = true;
    base.organismName = org.name || '未命名生物';
    if (p.speciesName || org.speciesId) base.organismSpeciesName = p.speciesName ?? org.speciesId;
    base.summary = {
      名称: base.organismName,
      物种: base.organismSpeciesName ?? '未知',
      代数: org.generationIndex ?? 0,
      体细胞数: org.body?.cells?.length ?? 0,
      染色体数: org.genome?.chromosomes?.length ?? 0,
      来源分区: p.originZone === 'special' ? '特殊区' : '普通区',
      沙盒修改标记: p.sandboxModified ? '是（将记录隔离来源）' : '否',
      导出时间: p.exportedAt
    };
    base.summary['导入方式说明'] = 'merge=替换选中个体的基因/身体/脑；spawn-new=作为新个体加入当前世界；overwrite=备份当前世界后仅保留此生物';
  } else if (kind === 'world-snapshot') {
    const p = payload as WorldBiocodePayload;
    const w = p.world;
    const speciesCount = Object.keys(w.species ?? {}).length;
    base.isSingleOrganism = false;
    base.worldIds = [w.id];
    base.summary = {
      世界名称: w.name || '未命名世界',
      世界编号: w.id,
      生物个体数: w.organisms.length,
      物种数: speciesCount,
      演化代数: w.generationIndex ?? 0,
      世界刻度: w.tick ?? 0,
      分区: w.settings?.zoneMeta?.zone === 'special' ? '特殊区' : '普通区',
      外部导入计数: (w.settings?.zoneMeta?.externalImportCount ?? 0) + 1,
      沙盒修改: w.settings?.zoneMeta?.sandboxModified ? '是' : '否'
    };
    base.summary['导入方式说明'] = 'overwrite=自动备份后覆盖；merge=合并独特生物/物种/蓝图；spawn-new=载入为独立分支副本';
  } else if (kind === 'full-backup') {
    const p = payload as FullBackupPayload;
    const customCards = Array.isArray(p.customGeneCards) ? p.customGeneCards.length : Object.keys(p.customGeneCards ?? {}).length;
    base.isSingleOrganism = false;
    base.worldIds = (p.worlds ?? []).map((entry) => entry.world.id).filter(Boolean);
    base.summary = {
      包含世界数: (p.worlds ?? []).length,
      自定义基因卡: customCards,
      保存的预设: (p.savedPresets ?? []).length,
      里程碑记录: (p.milestones ?? []).length,
      包含云端货币或市场数据: '否（已安全排除）',
      导出时间: p.exportedAt
    };
    base.summary['安全提示'] = '仅处理本地世界、基因卡与预设；云端钱包余额、市场交易与账号信息绝不导入';
    base.summary['导入方式说明'] = 'merge=合并到本地分支库；overwrite=自动备份后覆盖本地世界库；spawn-new=载入主世界为新分支';
  } else {
    base.requiresModeChoice = false;
    base.summary = { 类型: kind, 提示: '该类型为资源包，确认后将合并基因卡或预设到当前本地世界' };
  }

  Object.defineProperty(base, 'defaultPayload', {
    value: payload,
    enumerable: false,
    configurable: true,
    writable: true
  });
  if (meta.rawText !== undefined) {
    Object.defineProperty(base, 'rawText', {
      value: meta.rawText,
      enumerable: false,
      configurable: true,
      writable: true
    });
  }
  return base;
}

function makeLockedPreview(
  header: { kind: BiocodeKind; formatVersion: number; encrypted: boolean },
  passwordInvalid: boolean,
  rawText: string
): ExtendedBicodePreview {
  const preview: ExtendedBicodePreview = {
    kind: header.kind,
    formatVersion: header.formatVersion,
    encrypted: true,
    requiresPassword: true,
    passwordInvalid,
    summary: {
      类型: header.kind,
      格式版本: header.formatVersion,
      状态: passwordInvalid ? '密码错误，请重新输入密码' : '此生物码已加密，请输入密码解锁预览'
    },
    worldIds: [],
    requiresModeChoice: false,
    isSingleOrganism: header.kind === 'organism'
  };
  Object.defineProperty(preview, 'rawText', {
    value: rawText,
    enumerable: false,
    configurable: true,
    writable: true
  });
  return preview;
}

export async function previewBicodeImport(
  input: string | File | Uint8Array | Blob,
  password?: string
): Promise<ExtendedBicodePreview> {
  const resolved = await resolveInputTextOrBytes(input);
  const rawText = resolved.rawText;
  if (!rawText) throw new Error('无法读取导入文件内容');

  if (resolved.header?.encrypted && !password) {
    const preview = makeLockedPreview(resolved.header, false, rawText);
    previewCache.set(preview, {
      kind: resolved.header.kind,
      formatVersion: resolved.header.formatVersion,
      encrypted: true,
      rawText
    });
    return preview;
  }

  try {
    const source = resolved.isBinary && resolved.rawBytes ? resolved.rawBytes : rawText;
    const decoded = await decodeRawInput(source, password ? { password } : {});
    const preview = makePreviewForDecoded(decoded, { encrypted: resolved.header?.encrypted ?? Boolean(password), rawText });
    previewCache.set(preview, {
      kind: decoded.kind,
      formatVersion: decoded.formatVersion,
      encrypted: preview.encrypted,
      payload: decoded.payload,
      rawText
    });
    return preview;
  } catch (err) {
    if (resolved.header?.encrypted && (err instanceof BiocodePasswordRequiredError || isPasswordError(err))) {
      const header = resolved.header;
      const preview = makeLockedPreview(header, Boolean(password), rawText);
      previewCache.set(preview, {
        kind: header.kind,
        formatVersion: header.formatVersion,
        encrypted: true,
        rawText
      });
      return preview;
    }
    throw err;
  }
}

export const previewImport = previewBicodeImport;

export async function resolveBiocodePayload(
  preview: BicodeImportPreview,
  password?: string
): Promise<{ kind: BiocodeKind; formatVersion: number; payload: unknown }> {
  const ext = preview as ExtendedBicodePreview;
  const cached = previewCache.get(preview);
  if (cached?.payload !== undefined && !ext.requiresPassword) {
    return { kind: cached.kind, formatVersion: cached.formatVersion, payload: cached.payload };
  }

  const rawText = preview.rawText ?? cached?.rawText;
  if (!rawText) {
    const direct = (preview as { defaultPayload?: unknown }).defaultPayload;
    if (direct !== undefined) {
      const kind = (preview.kind || 'organism') as BiocodeKind;
      return { kind, formatVersion: preview.formatVersion || 1, payload: migrateBiocodePayload(direct, 1, kind) };
    }
    throw new Error('缺少可解码的生物码文本，请重新选择文件或粘贴完整生物码');
  }

  if (ext.requiresPassword && !password) {
    throw new BiocodePasswordRequiredError();
  }

  const decoded = await decodeRawInput(rawText, password ? { password } : {});
  previewCache.set(preview, {
    kind: decoded.kind,
    formatVersion: decoded.formatVersion,
    encrypted: Boolean(password) || preview.encrypted,
    payload: decoded.payload,
    rawText
  });
  return decoded;
}

export function safeTimestampForFile(date = new Date()): string {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\..+$/, '')
    .replace('T', '-');
}

export function buildBiocodeFileName(kind: BiocodeKind | string, extension: 'bio' | 'biocode' = 'bio'): string {
  const slug =
    kind === 'organism'
      ? 'organism'
      : kind === 'world-snapshot'
        ? 'world'
        : kind === 'full-backup'
          ? 'full-backup'
          : kind.replace(/[^a-z0-9-]/gi, '').toLowerCase() || 'export';
  return `biology-${slug}-${safeTimestampForFile()}.${extension}`;
}

export function downloadBlobToFile(blob: Blob, fileName: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new Error('当前环境不支持浏览器文件下载');
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName.replace(/[^A-Za-z0-9._-]/g, '-');
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore revocation failures.
      }
    }, 2000);
  }
}

export async function downloadBiocodeFile(
  kind: BiocodeKind,
  payload: unknown,
  options: { password?: string; binary?: boolean; fileName?: string } = {}
): Promise<string> {
  const passwordOpts = options.password ? { password: options.password } : {};
  const extension = options.binary === false ? 'biocode' : 'bio';
  const fileName = options.fileName ?? buildBiocodeFileName(kind, extension);
  if (options.binary === false) {
    const text = await encodeBiocode(payload, kind, passwordOpts);
    const bytes = new TextEncoder().encode(text);
    downloadBlobToFile(createDownloadBlob(bytes, 'text/plain;charset=utf-8'), fileName);
  } else {
    const bytes = await encodeBiocodeBytes(payload, kind, passwordOpts);
    downloadBlobToFile(createDownloadBlob(bytes, 'application/octet-stream'), fileName);
  }
  return fileName;
}

export async function readBiocodeFileBytes(file: File | Blob): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

export function isEncryptedBiocodeText(text: string): boolean {
  try {
    return inspectBiocodeHeader(text).encrypted;
  } catch {
    return false;
  }
}

export function isFullBackupLike(value: unknown): value is FullBackupPayload {
  return isFullBackupPayload(value);
}
