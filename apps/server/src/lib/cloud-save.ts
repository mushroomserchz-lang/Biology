import crypto from 'node:crypto';
import type { CloudWorldSummary } from '@biology/shared';
import type { DbHandle } from '../db';
import { classifySnapshotZone, type ClassificationResult, type Provenance, type SimulationZone } from './classify';
import { byteLengthUtf8, HttpError } from './http';
import { toCloudWorldSummary } from './serializers';

export interface CloudQuotaConfig {
  autoLimit: number;
  manualSlots: number;
  maxSnapshotBytes: number;
  maxPinnedPerZone: number;
}

export interface SaveCloudInput {
  userId: string;
  localWorldId: string;
  name: string;
  kind: 'auto' | 'manual';
  pinned: boolean;
  tick: number;
  simTimeSeconds: number;
  generationIndex: number;
  organismCount: number;
  speciesCount: number;
  encodedSnapshot: string;
  declaredOrigin: Provenance;
  sandboxModified: boolean;
  importedFromExternalCode: boolean;
  zone?: SimulationZone;
  mergeMode?: 'replace-zone' | 'append';
}

export interface SaveCloudOutcome {
  summary: CloudWorldSummary;
  classification: ClassificationResult;
}

export async function saveCloudSnapshot(
  db: DbHandle,
  input: SaveCloudInput,
  quotas: CloudQuotaConfig,
): Promise<SaveCloudOutcome> {
  const sizeBytes = byteLengthUtf8(input.encodedSnapshot);
  if (sizeBytes > quotas.maxSnapshotBytes) {
    throw new HttpError(413, `云存档大小超过上限（最大 ${quotas.maxSnapshotBytes} 字节）。`);
  }

  const classification = classifySnapshotZone({
    zone: input.zone,
    declaredOrigin: input.declaredOrigin,
    sandboxModified: input.sandboxModified,
    importedFromExternalCode: input.importedFromExternalCode,
  });
  const { zone, provenance } = classification;
  const checksum = crypto.createHash('sha256').update(input.encodedSnapshot, 'utf8').digest('hex');
  const id = crypto.randomUUID();
  const isManual = input.kind === 'manual';

  return db.transaction(async (tx) => {
    if (input.mergeMode === 'replace-zone') {
      await tx.query(
        'delete from cloud_snapshots where user_id = $1 and local_world_id = $2 and zone = $3 and pinned = false',
        [input.userId, input.localWorldId, zone],
      );
    }

    if (isManual && input.pinned) {
      const countRows = await tx.query<{ count: string | number }>(
        'select count(*) as count from cloud_snapshots where user_id = $1 and zone = $2 and is_manual = true and pinned = true',
        [input.userId, zone],
      );
      const pinnedCount = Number(countRows[0]?.count ?? 0);
      if (pinnedCount >= quotas.maxPinnedPerZone) {
        throw new HttpError(
          409,
          `已置顶保护的快照数量已达上限（每个分区最多 ${quotas.maxPinnedPerZone} 个），请先取消部分置顶后再保存。`,
        );
      }
    }

    const inserted = await tx.query(
      `insert into cloud_snapshots (
        id, user_id, local_world_id, name, zone, provenance, is_manual, pinned,
        tick, sim_time_seconds, generation_index, organism_count, species_count,
        size_bytes, checksum, payload_text, created_at, updated_at
      ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, clock_timestamp(), clock_timestamp())
      returning *`,
      [
        id,
        input.userId,
        input.localWorldId,
        input.name,
        zone,
        provenance,
        isManual,
        Boolean(input.pinned),
        input.tick,
        input.simTimeSeconds,
        input.generationIndex,
        input.organismCount,
        input.speciesCount,
        sizeBytes,
        checksum,
        input.encodedSnapshot,
      ],
    );

    if (!isManual) {
      await tx.query(
        `delete from cloud_snapshots
         where id in (
           select id from cloud_snapshots
           where user_id = $1 and local_world_id = $2 and zone = $3 and is_manual = false and pinned = false
           order by created_at desc, id asc
           offset $4
         )`,
        [input.userId, input.localWorldId, zone, quotas.autoLimit],
      );
    } else {
      await tx.query(
        `delete from cloud_snapshots
         where id in (
           select id from cloud_snapshots
           where user_id = $1 and local_world_id = $2 and zone = $3 and is_manual = true and pinned = false
           order by created_at desc, id asc
           offset $4
         )`,
        [input.userId, input.localWorldId, zone, quotas.manualSlots],
      );
    }

    const row = inserted[0];
    if (!row) throw new HttpError(500, '云存档写入失败。');
    return {
      summary: toCloudWorldSummary(row),
      classification,
    };
  });
}
