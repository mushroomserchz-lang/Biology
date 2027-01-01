export type SimulationZone = 'normal' | 'special';
export type Provenance = 'native' | 'imported' | 'sandbox';

export interface ClassificationInput {
  zone?: SimulationZone;
  declaredOrigin: Provenance;
  sandboxModified: boolean;
  importedFromExternalCode: boolean;
}

export interface ClassificationResult {
  zone: SimulationZone;
  provenance: Provenance;
  quarantined: boolean;
  reason: string;
}

export function classifySnapshotZone(input: ClassificationInput): ClassificationResult {
  const reasons: string[] = [];
  if (input.importedFromExternalCode) reasons.push('外部代码导入');
  if (input.sandboxModified) reasons.push('沙盒模式修改');
  if (input.declaredOrigin === 'imported') reasons.push('声明来源为外部导入');
  if (input.declaredOrigin === 'sandbox') reasons.push('声明来源为沙盒世界');
  if (input.zone === 'special' && reasons.length === 0) reasons.push('客户端指定特殊分区');

  const zone: SimulationZone =
    input.zone === 'special' ||
    input.importedFromExternalCode ||
    input.sandboxModified ||
    input.declaredOrigin === 'imported' ||
    input.declaredOrigin === 'sandbox'
      ? 'special'
      : 'normal';

  const provenance: Provenance =
    input.sandboxModified || input.declaredOrigin === 'sandbox'
      ? 'sandbox'
      : input.importedFromExternalCode || input.declaredOrigin === 'imported'
        ? 'imported'
        : 'native';

  const quarantined = input.zone === 'normal' && zone === 'special';
  let reason: string;
  if (quarantined) {
    reason = `检测到${reasons.join('、')}，为防止污染原生世界，服务器已将快照从常规分区（normal）隔离至特殊分区（special），常规分区已有存档不受影响。`;
  } else if (zone === 'special') {
    reason = `该快照属于特殊分区（${reasons.join('、')}），已保存在特殊分区并与常规分区严格隔离。`;
  } else {
    reason = '原生常规快照，已保存在常规分区（normal）。';
  }

  return { zone, provenance, quarantined, reason };
}
