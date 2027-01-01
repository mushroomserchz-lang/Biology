import { describe, expect, it } from 'vitest';
import { genomeFingerprint } from '@biology/genetics';
import {
  BiocodePasswordRequiredError,
  decodeBiocodeToWorld,
  decodeOrganismBiocode,
  decodeWorldBiocode,
  encodeBiocodeBytes,
  encodeFullBackupBiocode,
  encodeFullBackupBiocodeBytes,
  decodeFullBackupBiocode,
  encodeOrganismBiocode,
  encodeOrganismBiocodeBytes,
  encodeWorldBiocode,
  previewBicodeImport,
  resolveBiocodePayload
} from '../../api/biocode';
import { makeBlueprint, makeTestOrganism, makeTestWorld } from './fixtures';

describe('生物码编解码 (biocode 离线 CBOR + deflate + AES-GCM)', () => {
  it('单生物生物码往返保持 genome 指纹、名称、身体与脑网络完全一致，预览保持轻量可序列化', async () => {
    const org = makeTestOrganism(2);
    org.name = '测试泛化真核生物 Alpha';
    const code = await encodeOrganismBiocode(org, { sourceNote: '单元测试导出' });
    expect(code.startsWith('BIO')).toBe(true);

    const decoded = await decodeOrganismBiocode(code);
    expect(decoded.schema).toBe('biology.organism.v1');
    expect(genomeFingerprint(decoded.organism.genome)).toBe(genomeFingerprint(org.genome));
    expect(decoded.organism.name).toBe(org.name);
    expect(decoded.organism.id).toBe(org.id);
    expect(decoded.organism.brain.network.w1).toEqual(org.brain.network.w1);
    expect(decoded.organism.brain.network.w2).toEqual(org.brain.network.w2);
    expect(decoded.organism.brain.config).toEqual(org.brain.config);
    expect(decoded.organism.body.cells.length).toBe(org.body.cells.length);
    expect(decoded.sourceNote).toBe('单元测试导出');

    const preview = await previewBicodeImport(code);
    expect(preview.kind).toBe('organism');
    expect(preview.isSingleOrganism).toBe(true);
    expect(preview.requiresModeChoice).toBe(true);
    expect(preview.organismName).toBe(org.name);
    expect(preview.encrypted).toBe(false);
    expect(preview.requiresPassword).toBeFalsy();
    // Heavy payload is stored non-enumerably so UI can JSON-serialize preview safely.
    expect(JSON.stringify(preview).length).toBeLessThan(5000);
    expect(preview.defaultPayload).toBeDefined();

    const fromPreview = await resolveBiocodePayload(preview);
    const resolvedOrg = (fromPreview.payload as { organism: typeof org }).organism;
    expect(genomeFingerprint(resolvedOrg.genome)).toBe(genomeFingerprint(org.genome));
  });

  it('加密生物码：preview 返回 requiresPassword，解码拒绝缺失或错误密码并在正确密码下成功', async () => {
    const org = makeTestOrganism(0);
    const password = 'reef-safe-2027';
    const encrypted = await encodeOrganismBiocode(org, { password });

    await expect(decodeOrganismBiocode(encrypted)).rejects.toBeInstanceOf(BiocodePasswordRequiredError);
    await expect(decodeOrganismBiocode(encrypted, { password: 'wrong-password' })).rejects.toThrow(/密码|password/i);

    const unlocked = await decodeOrganismBiocode(encrypted, { password });
    expect(genomeFingerprint(unlocked.organism.genome)).toBe(genomeFingerprint(org.genome));

    const lockedPreview = await previewBicodeImport(encrypted);
    expect(lockedPreview.encrypted).toBe(true);
    expect(lockedPreview.requiresPassword).toBe(true);

    // Direct confirm-style decode using locked preview's rawText + supplied password works.
    const viaLockedPreview = await resolveBiocodePayload(lockedPreview, password);
    const viaOrg = (viaLockedPreview.payload as { organism: typeof org }).organism;
    expect(genomeFingerprint(viaOrg.genome)).toBe(genomeFingerprint(org.genome));

    await expect(resolveBiocodePayload(lockedPreview, 'bad-password-99')).rejects.toThrow(/密码|password/i);

    const wrongPwdPreview = await previewBicodeImport(encrypted, 'bad-password-99');
    expect(wrongPwdPreview.requiresPassword).toBe(true);
    expect(wrongPwdPreview.passwordInvalid).toBe(true);

    const rightPwdPreview = await previewBicodeImport(encrypted, password);
    expect(rightPwdPreview.requiresPassword).toBeFalsy();
    expect(rightPwdPreview.organismName).toBe(org.name);
  });

  it('二进制 .bio 字节编码与解码往返一致（含 Uint8Array 预览与 decodeBiocodeToWorld）', async () => {
    const org = makeTestOrganism(3);
    const bytes = await encodeOrganismBiocodeBytes(org);
    expect(bytes[0]).toBe(0x42); // 'B'
    expect(bytes[1]).toBe(0x49); // 'I'
    expect(bytes[2]).toBe(0x4f); // 'O'

    const decoded = await decodeOrganismBiocode(bytes);
    expect(genomeFingerprint(decoded.organism.genome)).toBe(genomeFingerprint(org.genome));

    const binPreview = await previewBicodeImport(bytes);
    expect(binPreview.kind).toBe('organism');
    expect(binPreview.organismName).toBe(org.name);

    // Full File-like object from binary bytes works with previewBicodeImport.
    const fakeFile = new Blob([bytes as Uint8Array<ArrayBuffer>]);
    const filePreview = await previewBicodeImport(fakeFile);
    expect(filePreview.kind).toBe('organism');
    expect(filePreview.organismName).toBe(org.name);

    const world = makeTestWorld('云端二进制世界', 77);
    const worldBytes = await encodeBiocodeBytes(world, 'world-snapshot');
    const worldPreview = await previewBicodeImport(worldBytes);
    expect(worldPreview.kind).toBe('world-snapshot');
    expect(worldPreview.worldIds).toContain(world.id);
  });

  it('特殊区 originZone、origin 与 sandboxModified 在世界与单生物生物码中均完整保留', async () => {
    const world = makeTestWorld('特殊区实验世界', 55, 'special');
    world.settings.zoneMeta.sandboxModified = true;
    world.settings.zoneMeta.origin = 'sandbox';
    world.settings.zoneMeta.externalImportCount = 3;
    world.customGeneCards['special_card'] = makeBlueprint('special_card', 'special');

    const code = await encodeWorldBiocode(world);
    const decoded = await decodeWorldBiocode(code);
    expect(decoded.originZone).toBe('special');
    expect(decoded.sandboxModified).toBe(true);
    expect(decoded.world.settings.zoneMeta.zone).toBe('special');
    expect(decoded.world.settings.zoneMeta.origin).toBe('sandbox');
    expect(decoded.world.settings.zoneMeta.sandboxModified).toBe(true);
    expect(decoded.world.settings.zoneMeta.externalImportCount).toBe(3);
    expect(decoded.world.customGeneCards['special_card']?.originZone).toBe('special');

    // Cloud upload style payload decode also works (wrapped biocode, raw WorldState biocode, and JSON string).
    const viaCloudDecoder = await decodeBiocodeToWorld(code);
    expect(viaCloudDecoder.settings.zoneMeta.sandboxModified).toBe(true);
    expect(viaCloudDecoder.id).toBe(world.id);

    const rawJsonDecoded = await decodeBiocodeToWorld(JSON.stringify(world));
    expect(rawJsonDecoded.id).toBe(world.id);

    const org = makeTestOrganism(1);
    const orgSpecial = await decodeOrganismBiocode(
      await encodeOrganismBiocode(org, { originZone: 'special', sandboxModified: true })
    );
    expect(orgSpecial.originZone).toBe('special');
    expect(orgSpecial.sandboxModified).toBe(true);
  });

  it('被篡改的 base64 字符、非法字符或校验和不匹配均抛出错误', async () => {
    const org = makeTestOrganism(4);
    const code = await encodeOrganismBiocode(org);

    // Tamper one payload character in the middle of base64 body.
    const dotIdx = code.indexOf('.');
    const midIdx = dotIdx + 1 + Math.floor((code.length - dotIdx) / 2);
    const originalChar = code[midIdx]!;
    const replacement = originalChar === 'A' ? 'B' : 'A';
    const tamperedBody = code.slice(0, midIdx) + replacement + code.slice(midIdx + 1);
    await expect(decodeOrganismBiocode(tamperedBody)).rejects.toThrow();

    await expect(decodeOrganismBiocode('BIO1.@@@@invalid_chars####')).rejects.toThrow();
    await expect(decodeOrganismBiocode('not-a-biocode-at-all')).rejects.toThrow();

    // Tampering with header length bytes fails length check.
    const bytes = await encodeBiocodeBytes(org, 'organism');
    bytes[6] = 0xff;
    bytes[7] = 0xff;
    await expect(decodeOrganismBiocode(bytes)).rejects.toThrow();
  });

  it('完整备份生物码包含多个世界且永不包含云端货币、市场挂单或令牌字段', async () => {
    const wA = makeTestWorld('世界A', 10);
    const wB = makeTestWorld('世界B', 30);
    const dirty = {
      worlds: [
        { world: wA, branchLabel: '分支A' },
        { world: wB, branchLabel: '分支B' }
      ],
      customGeneCards: [makeBlueprint('fp_bp1', 'normal')],
      savedPresets: [],
      milestones: wA.milestones.slice(0, 2),
      // Attempt to smuggle economy fields:
      containsEconomyCurrency: true,
      marketCurrency: 888888,
      githubToken: 'secret-token-xyz',
      walletBalance: 12345
    };

    const text = await encodeFullBackupBiocode(dirty);
    const decoded = await decodeFullBackupBiocode(text);
    expect(decoded.schema).toBe('biology.full-backup.v1');
    expect(decoded.containsEconomyCurrency).toBe(false);
    expect(decoded.worlds).toHaveLength(2);
    expect(decoded.worlds.map((w) => w.branchLabel)).toEqual(['分支A', '分支B']);

    const rawText = JSON.stringify(decoded);
    expect(rawText).not.toContain('marketCurrency');
    expect(rawText).not.toContain('walletBalance');
    expect(rawText).not.toContain('secret-token-xyz');
    expect(rawText).not.toContain('githubToken');

    const bytes = await encodeFullBackupBiocodeBytes(dirty, { password: 'backup-pw-123' });
    const unlockedBackup = await decodeFullBackupBiocode(bytes, { password: 'backup-pw-123' });
    expect(unlockedBackup.containsEconomyCurrency).toBe(false);
    expect(unlockedBackup.worlds).toHaveLength(2);
  });
});
