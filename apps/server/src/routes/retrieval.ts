import crypto from 'node:crypto';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context';
import { getRequestUser, requireUser, sha256Hex } from '../lib/auth';
import { byteLengthUtf8 } from '../lib/http';
import { toRetrievalCodeRecord } from '../lib/serializers';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_RETRIEVAL_BYTES = 32 * 1024 * 1024;
const GITHUB_USERNAME_REGEX = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

const metaSchema = z.object({
  kind: z.enum(['organism', 'full-backup', 'world-snapshot', 'gene-pack']),
  visibility: z.enum(['public', 'private']),
});

export function generateRetrievalCode(): string {
  let suffix = '';
  for (let i = 0; i < 28; i += 1) {
    suffix += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return `RC1${suffix}`;
}

export function registerRetrievalRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post(
    '/api/retrieval-codes',
    { bodyLimit: 34 * 1024 * 1024 },
    async (req, reply) => {
      const user = await requireUser(req, reply, ctx.db);
      if (!user) return;

      const raw = (req.body ?? {}) as Record<string, unknown>;
      const meta = metaSchema.safeParse({ kind: raw.kind, visibility: raw.visibility });
      if (!meta.success) {
        return reply.code(400).send({ error: 'invalid_kind_or_visibility', message: 'kind 或 visibility 参数无效。' });
      }

      const encodedData =
        typeof raw.encodedData === 'string'
          ? raw.encodedData
          : typeof raw.encodedSnapshot === 'string'
            ? raw.encodedSnapshot
            : undefined;
      if (typeof encodedData !== 'string' || encodedData.length === 0) {
        return reply.code(400).send({ error: 'invalid_encoded_data', message: 'encodedData 必须为非空字符串。' });
      }

      const sizeBytes = byteLengthUtf8(encodedData);
      if (sizeBytes > MAX_RETRIEVAL_BYTES) {
        return reply.code(413).send({ error: 'payload_too_large', message: '取件数据大小超过 32MB 上限。' });
      }

      let recipientGithubUsername: string | null = null;
      if (meta.data.visibility === 'private') {
        const recipient =
          typeof raw.recipientGithubUsername === 'string' ? raw.recipientGithubUsername.trim() : '';
        if (!recipient || !GITHUB_USERNAME_REGEX.test(recipient)) {
          return reply.code(400).send({
            error: 'invalid_recipient',
            message: '私密取件码必须提供有效的接收者 GitHub 用户名。',
          });
        }
        recipientGithubUsername = recipient.toLowerCase();
      }

      const code = generateRetrievalCode();
      const codeHash = sha256Hex(code);
      const inserted = await ctx.db.query(
        `insert into retrieval_codes (
          id, code_hash, creator_user_id, kind, visibility, recipient_github_username,
          size_bytes, download_count, payload_text, created_at
        ) values ($1, $2, $3, $4, $5, $6, $7, 0, $8, clock_timestamp())
        returning *`,
        [
          crypto.randomUUID(),
          codeHash,
          user.id,
          meta.data.kind,
          meta.data.visibility,
          recipientGithubUsername,
          sizeBytes,
          encodedData,
        ],
      );

      const insertedRow = inserted[0];
      if (!insertedRow) {
        return reply.code(500).send({ error: '创建取件码失败。' });
      }
      return reply.send({
        code,
        record: toRetrievalCodeRecord(insertedRow),
      });
    },
  );

  app.get('/api/retrieval-codes', async (req, reply) => {
    const user = await requireUser(req, reply, ctx.db);
    if (!user) return;

    const rows = await ctx.db.query(
      'select * from retrieval_codes where creator_user_id = $1 order by created_at desc, id desc',
      [user.id],
    );
    return reply.send({ codes: rows.map(toRetrievalCodeRecord) });
  });

  app.delete('/api/retrieval-codes/:id', async (req, reply) => {
    const user = await requireUser(req, reply, ctx.db);
    if (!user) return;

    const { id } = req.params as { id: string };
    const updated = await ctx.db.query(
      `update retrieval_codes
       set revoked_at = coalesce(revoked_at, clock_timestamp())
       where id = $1 and creator_user_id = $2
       returning id`,
      [id, user.id],
    );
    if (updated.length === 0) {
      return reply.code(404).send({ error: 'code_not_found', message: '未找到该取件码或无权操作。' });
    }
    return reply.send({ ok: true });
  });

  app.post('/api/retrieval-codes/resolve', async (req, reply) => {
    const body = (req.body ?? {}) as { code?: unknown };
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!code) {
      return reply.code(400).send({ error: 'invalid_code', message: '请提供有效的取件码。' });
    }

    const codeHash = sha256Hex(code);
    const rows = await ctx.db.query('select * from retrieval_codes where code_hash = $1 limit 1', [codeHash]);
    const row = rows[0];
    if (!row) {
      return reply.code(404).send({ error: 'code_not_found', message: '取件码不存在。' });
    }
    if (row.revoked_at != null) {
      return reply.code(410).send({ error: 'code_revoked', message: '该取件码已被创建者撤销。' });
    }

    if (row.visibility === 'private') {
      const currentUser = await getRequestUser(req, ctx.db);
      if (!currentUser) {
        return reply.code(401).send({ error: 'unauthorized', message: '该取件码为私密分享，请先登录。' });
      }
      const creatorRows = await ctx.db.query<{ username: string }>(
        'select username from users where id = $1 limit 1',
        [row.creator_user_id],
      );
      const creatorUsername = String(creatorRows[0]?.username ?? '').toLowerCase();
      const requester = currentUser.username.toLowerCase();
      const recipient = String(row.recipient_github_username ?? '').toLowerCase();
      const allowed =
        (recipient && requester === recipient) ||
        (creatorUsername && requester === creatorUsername) ||
        currentUser.id === row.creator_user_id;
      if (!allowed) {
        return reply.code(403).send({ error: 'forbidden', message: '该取件码仅限指定接收者或创建者本人取件。' });
      }
    }

    const updated = await ctx.db.query(
      'update retrieval_codes set download_count = download_count + 1 where id = $1 returning *',
      [row.id],
    );
    const updatedRow = updated[0] ?? row;
    return reply.send({
      record: toRetrievalCodeRecord(updatedRow),
      encodedData: String(updatedRow.payload_text),
    });
  });
}
