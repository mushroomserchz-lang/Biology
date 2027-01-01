import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context';
import { requireUser } from '../lib/auth';
import { saveCloudSnapshot } from '../lib/cloud-save';
import { byteLengthUtf8 } from '../lib/http';
import { toCloudWorldSummary } from '../lib/serializers';

const cloudSaveSchema = z.object({
  localWorldId: z.string().trim().min(1).max(200),
  name: z.string().trim().min(1).max(200),
  kind: z.enum(['auto', 'manual']),
  pinned: z.boolean().optional().default(false),
  tick: z.number().int().min(0).max(2_000_000_000),
  simTimeSeconds: z.number().finite().min(0),
  generationIndex: z.number().int().min(0).max(100_000_000),
  organismCount: z.number().int().min(0).max(1_000_000_000),
  speciesCount: z.number().int().min(0).max(1_000_000_000),
  encodedSnapshot: z.string().min(1),
  declaredOrigin: z.enum(['native', 'imported', 'sandbox']),
  sandboxModified: z.boolean(),
  importedFromExternalCode: z.boolean(),
  zone: z.enum(['normal', 'special']).optional().default('normal'),
  mergeMode: z.enum(['replace-zone', 'append']).optional(),
});

const guestItemSchema = z.object({
  localWorldId: z.string().trim().min(1).max(200),
  name: z.string().trim().min(1).max(200),
  encodedSnapshot: z.string().min(1),
  tick: z.number().int().min(0).max(2_000_000_000),
  organismCount: z.number().int().min(0).optional().default(0),
  speciesCount: z.number().int().min(0).optional().default(0),
  declaredOrigin: z.enum(['native', 'imported', 'sandbox']),
  sandboxModified: z.boolean(),
  importedFromExternalCode: z.boolean(),
});

export function registerCloudRoutes(app: FastifyInstance, ctx: AppContext): void {
  const quotas = {
    autoLimit: ctx.autoSnapshotsLimit,
    manualSlots: ctx.manualSlotsLimit,
    maxSnapshotBytes: ctx.maxCloudSnapshotBytes,
    maxPinnedPerZone: ctx.maxPinnedPerZone,
  };

  app.get('/api/cloud/snapshots', async (req, reply) => {
    const user = await requireUser(req, reply, ctx.db);
    if (!user) return;

    const rows = await ctx.db.query(
      `select id, user_id, local_world_id, name, zone, provenance, is_manual, pinned,
              tick, sim_time_seconds, generation_index, organism_count, species_count,
              size_bytes, checksum, created_at, updated_at
       from cloud_snapshots
       where user_id = $1
       order by created_at desc, id asc`,
      [user.id],
    );
    const sumRows = await ctx.db.query<{ used: string | number }>(
      'select coalesce(sum(size_bytes), 0) as used from cloud_snapshots where user_id = $1',
      [user.id],
    );
    const usedBytes = Number(sumRows[0]?.used ?? 0);

    return reply.send({
      snapshots: rows.map(toCloudWorldSummary),
      quotas: {
        autoLimit: ctx.autoSnapshotsLimit,
        manualSlots: ctx.manualSlotsLimit,
        usedBytes,
      },
    });
  });

  app.post('/api/cloud/snapshots', async (req, reply) => {
    const user = await requireUser(req, reply, ctx.db);
    if (!user) return;

    const parsed = cloudSaveSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid_request' });
    }

    const outcome = await saveCloudSnapshot(
      ctx.db,
      {
        ...parsed.data,
        userId: user.id,
      },
      quotas,
    );

    return reply.send({
      saved: [outcome.summary],
      forcedZone: outcome.classification.zone,
      quarantined: outcome.classification.quarantined,
      reason: outcome.classification.reason,
    });
  });

  app.get('/api/cloud/snapshots/:id', async (req, reply) => {
    const user = await requireUser(req, reply, ctx.db);
    if (!user) return;

    const { id } = req.params as { id: string };
    const rows = await ctx.db.query(
      'select * from cloud_snapshots where id = $1 and user_id = $2 limit 1',
      [id, user.id],
    );
    const row = rows[0];
    if (!row) {
      return reply.code(404).send({ error: 'snapshot_not_found', message: '未找到该云存档或无权访问。' });
    }

    return reply.send({
      snapshot: toCloudWorldSummary(row),
      encodedSnapshot: String(row.payload_text),
    });
  });

  app.delete('/api/cloud/snapshots/:id', async (req, reply) => {
    const user = await requireUser(req, reply, ctx.db);
    if (!user) return;

    const { id } = req.params as { id: string };
    const deleted = await ctx.db.query(
      'delete from cloud_snapshots where id = $1 and user_id = $2 returning id',
      [id, user.id],
    );
    if (deleted.length === 0) {
      return reply.code(404).send({ error: 'snapshot_not_found', message: '未找到该云存档或无权删除。' });
    }
    return reply.send({ ok: true });
  });

  app.post('/api/auth/guest-upgrade', async (req, reply) => {
    const user = await requireUser(req, reply, ctx.db);
    if (!user) return;

    const body = (req.body ?? {}) as { items?: unknown; guestWorlds?: unknown };
    const rawItems = Array.isArray(body.items) ? body.items : body.guestWorlds;
    if (!Array.isArray(rawItems) || rawItems.length > 500) {
      return reply.code(400).send({ error: 'invalid_items', message: '游客升级数据格式不正确。' });
    }

    const parsedItems = z.array(guestItemSchema).safeParse(rawItems);
    if (!parsedItems.success) {
      return reply.code(400).send({
        error: parsedItems.error.issues[0]?.message ?? 'invalid_items',
      });
    }

    let imported = 0;
    let normalCount = 0;
    let specialCount = 0;

    for (const item of parsedItems.data) {
      if (byteLengthUtf8(item.encodedSnapshot) > ctx.maxCloudSnapshotBytes) continue;
      const outcome = await saveCloudSnapshot(
        ctx.db,
        {
          userId: user.id,
          localWorldId: item.localWorldId,
          name: item.name,
          kind: 'manual',
          pinned: false,
          tick: item.tick,
          simTimeSeconds: 0,
          generationIndex: 0,
          organismCount: item.organismCount,
          speciesCount: item.speciesCount,
          encodedSnapshot: item.encodedSnapshot,
          declaredOrigin: item.declaredOrigin,
          sandboxModified: item.sandboxModified,
          importedFromExternalCode: item.importedFromExternalCode,
          zone: 'normal',
          mergeMode: 'append',
        },
        quotas,
      );
      imported += 1;
      if (outcome.summary.zone === 'special') specialCount += 1;
      else normalCount += 1;
    }

    return reply.send({ imported, normalCount, specialCount });
  });
}
