import crypto from 'node:crypto';
import { createMarketListingSchema, type GeneCardBlueprint } from '@biology/shared';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context';
import type { DbHandle } from '../db';
import { requireUser } from '../lib/auth';
import { HttpError } from '../lib/http';
import { toLedgerEntry, toMarketListing } from '../lib/serializers';

const INITIAL_WALLET_BALANCE = 1000;
const STIPEND_AMOUNT = 50;
const STIPEND_BUCKET_MS = 30 * 60 * 1000;
const MAX_ACTIVE_LISTINGS_PER_USER = 50;
const MAX_DNA_LENGTH = 20000;
const MAX_PRICE_ENERGY = 1_000_000;

const buyBodySchema = z.object({
  idempotencyKey: z.string().min(1).max(180).optional(),
});

function parseBlueprint(value: unknown): GeneCardBlueprint {
  if (typeof value === 'string') return JSON.parse(value) as GeneCardBlueprint;
  return value as GeneCardBlueprint;
}

async function ensureWallet(handle: DbHandle, userId: string): Promise<void> {
  await handle.query('insert into wallets (user_id, balance) values ($1, $2) on conflict (user_id) do nothing', [
    userId,
    INITIAL_WALLET_BALANCE,
  ]);
}

async function getWalletBalance(handle: DbHandle, userId: string): Promise<number> {
  await ensureWallet(handle, userId);
  const rows = await handle.query<{ balance: number | string }>('select balance from wallets where user_id = $1', [
    userId,
  ]);
  return Number(rows[0]?.balance ?? INITIAL_WALLET_BALANCE);
}

function isRetryableTxError(error: unknown): boolean {
  const err = error as { code?: unknown; message?: unknown } | null;
  const code = typeof err?.code === 'string' ? err.code : '';
  const message = typeof err?.message === 'string' ? err.message : '';
  return (
    code === '40001' ||
    code === '40P01' ||
    message.includes('could not serialize') ||
    message.includes('deadlock detected')
  );
}

async function insertLedgerEntry(
  tx: DbHandle,
  input: {
    userId: string;
    delta: number;
    balanceAfter: number;
    reason: string;
    referenceId: string | null;
    idempotencyKey: string;
  },
): Promise<void> {
  await tx.query(
    `insert into currency_ledger (id, user_id, delta, balance_after, reason, reference_id, idempotency_key, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, clock_timestamp())`,
    [
      crypto.randomUUID(),
      input.userId,
      input.delta,
      input.balanceAfter,
      input.reason,
      input.referenceId,
      input.idempotencyKey,
    ],
  );
}

export function registerMarketRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/market/listings', async (req, reply) => {
    const query = (req.query ?? {}) as { status?: unknown };
    const status = typeof query.status === 'string' && query.status ? query.status : 'active';
    if (!['active', 'sold', 'cancelled', 'all'].includes(status)) {
      return reply.code(400).send({ error: 'invalid_status', message: '商品状态参数无效。' });
    }

    const rows =
      status === 'all'
        ? await ctx.db.query('select * from market_listings order by created_at desc, id desc limit 100')
        : await ctx.db.query(
            'select * from market_listings where status = $1 order by created_at desc, id desc limit 100',
            [status],
          );
    return reply.send({ listings: rows.map(toMarketListing) });
  });

  app.post('/api/market/listings', async (req, reply) => {
    const user = await requireUser(req, reply, ctx.db);
    if (!user) return;

    const parsed = createMarketListingSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message ?? 'invalid_listing',
      });
    }

    const { blueprint, priceEnergy } = parsed.data;
    if (!Number.isInteger(priceEnergy) || priceEnergy < 1 || priceEnergy > MAX_PRICE_ENERGY) {
      return reply.code(400).send({
        error: 'invalid_price',
        message: `价格必须为 1 到 ${MAX_PRICE_ENERGY} 之间的整数研究点。`,
      });
    }

    if (blueprint.originZone === 'special') {
      return reply.code(400).send({
        error: 'special_zone_forbidden',
        message: '特殊分区（special）产出的基因蓝图禁止进入常规市场交易。',
      });
    }
    if (blueprint.originZone !== undefined && blueprint.originZone !== 'normal') {
      return reply.code(400).send({ error: 'invalid_origin_zone', message: '蓝图分区来源无效。' });
    }

    const dna = blueprint.dnaSegment;
    if (typeof dna !== 'string' || dna.length === 0 || dna.length > MAX_DNA_LENGTH || !/^[ATCG]+$/.test(dna)) {
      return reply.code(400).send({
        error: 'invalid_dna',
        message: `DNA 序列必须仅包含大写 A/T/C/G 且长度不超过 ${MAX_DNA_LENGTH} bp。`,
      });
    }

    const allowedOrigins = ['natural', 'gacha', 'custom', 'market'];
    if (blueprint.origin !== undefined && !allowedOrigins.includes(blueprint.origin)) {
      return reply.code(400).send({ error: 'forbidden_origin', message: '蓝图来源不受支持。' });
    }
    const extraFlags = blueprint as unknown as Record<string, unknown>;
    if (extraFlags.sandboxModified === true || extraFlags.importedFromExternalCode === true) {
      return reply.code(400).send({
        error: 'forbidden_origin',
        message: '携带沙盒修改或外部导入标记的基因蓝图不能进入常规市场。',
      });
    }

    const cleanBlueprint: GeneCardBlueprint = {
      ...blueprint,
      origin: 'market',
      originZone: 'normal',
      creatorId: blueprint.creatorId ?? user.id,
      creatorName: blueprint.creatorName ?? user.username,
      createdAt: blueprint.createdAt || new Date().toISOString(),
    };

    const countRows = await ctx.db.query<{ count: string | number }>(
      "select count(*) as count from market_listings where seller_id = $1 and status = 'active'",
      [user.id],
    );
    if (Number(countRows[0]?.count ?? 0) >= MAX_ACTIVE_LISTINGS_PER_USER) {
      return reply.code(409).send({ error: 'listing_limit', message: '同时上架的活跃商品最多 50 个。' });
    }

    const inserted = await ctx.db.query(
      `insert into market_listings (id, seller_id, seller_name, blueprint_json, price_energy, status, buyer_id, created_at)
       values ($1, $2, $3, $4, $5, 'active', null, clock_timestamp())
       returning *`,
      [
        crypto.randomUUID(),
        user.id,
        user.username,
        JSON.stringify(cleanBlueprint),
        priceEnergy,
      ],
    );

    const insertedRow = inserted[0];
    if (!insertedRow) throw new HttpError(500, '创建商品失败。');
    return reply.send({ listing: toMarketListing(insertedRow) });
  });

  app.post('/api/market/listings/:id/buy', async (req, reply) => {
    const user = await requireUser(req, reply, ctx.db);
    if (!user) return;

    const bodyRaw = req.body && typeof req.body === 'object' ? req.body : {};
    const parsedBody = buyBodySchema.safeParse(bodyRaw);
    if (!parsedBody.success) {
      return reply.code(400).send({ error: 'invalid_idempotency_key', message: 'idempotencyKey 格式无效。' });
    }
    const { id } = req.params as { id: string };
    const idempotencyBase = parsedBody.data.idempotencyKey || crypto.randomUUID();
    const buyerLedgerKey = `${idempotencyBase}:buyer`;
    const sellerLedgerKey = `${idempotencyBase}:seller`;

    const executeBuy = () =>
      ctx.db.transaction(
        async (tx) => {
          const existingLedger = await tx.query(
            'select * from currency_ledger where idempotency_key = $1 limit 1',
            [buyerLedgerKey],
          );
          if (existingLedger.length > 0) {
            const prior = existingLedger[0]!;
            if (String(prior.user_id) !== user.id || String(prior.reference_id) !== id) {
              throw new HttpError(409, '幂等键已被用于其他交易（idempotency_key_conflict）。');
            }
            const listingRows = await tx.query('select * from market_listings where id = $1 limit 1', [id]);
            if (listingRows.length === 0) throw new HttpError(404, '商品不存在（listing_not_found）。');
            const listingRow = listingRows[0]!;
            const currentBalance = await getWalletBalance(tx, user.id);
            return {
              listing: toMarketListing(listingRow),
              balance: currentBalance,
              acquiredBlueprint: parseBlueprint(listingRow.blueprint_json),
            };
          }

          const lockedListings = await tx.query(
            'select * from market_listings where id = $1 for update',
            [id],
          );
          const listing = lockedListings[0];
          if (!listing) throw new HttpError(404, '商品不存在（listing_not_found）。');
          if (listing.status !== 'active') {
            throw new HttpError(409, '该商品已售出或已取消，无法重复购买（listing_not_active）。');
          }
          const sellerId = String(listing.seller_id);
          if (sellerId === user.id) {
            throw new HttpError(400, '买家不能购买自己上架的商品（cannot_buy_own_listing）。');
          }

          const price = Number(listing.price_energy);
          await ensureWallet(tx, user.id);
          await ensureWallet(tx, sellerId);

          const lockedWallets = await tx.query(
            'select user_id, balance from wallets where user_id in ($1, $2) order by user_id asc for update',
            [user.id, sellerId],
          );
          const balanceMap = new Map<string, number>();
          for (const w of lockedWallets) balanceMap.set(String(w.user_id), Number(w.balance));

          const buyerBefore = balanceMap.get(user.id) ?? INITIAL_WALLET_BALANCE;
          const sellerBefore = balanceMap.get(sellerId) ?? INITIAL_WALLET_BALANCE;
          if (buyerBefore < price) {
            throw new HttpError(400, `钱包余额不足，无法完成购买（insufficient_balance）。`);
          }

          const buyerAfter = buyerBefore - price;
          const sellerAfter = sellerBefore + price;

          const debited = await tx.query(
            'update wallets set balance = balance - $2 where user_id = $1 and balance >= $2 returning balance',
            [user.id, price],
          );
          if (debited.length === 0) {
            throw new HttpError(400, '钱包余额不足（insufficient_balance）。');
          }
          await tx.query('update wallets set balance = balance + $2 where user_id = $1', [sellerId, price]);

          const updatedListing = await tx.query(
            "update market_listings set status = 'sold', buyer_id = $2 where id = $1 and status = 'active' returning *",
            [id, user.id],
          );
          const updatedRow = updatedListing[0];
          if (!updatedRow) {
            throw new HttpError(409, '商品状态已变更（listing_not_active）。');
          }

          const blueprint = parseBlueprint(updatedRow.blueprint_json);
          await tx.query(
            `insert into market_ownerships (id, listing_id, buyer_id, blueprint_json, created_at)
             values ($1, $2, $3, $4, clock_timestamp())
             on conflict (buyer_id, listing_id) do nothing`,
            [crypto.randomUUID(), id, user.id, JSON.stringify(blueprint)],
          );

          await insertLedgerEntry(tx, {
            userId: user.id,
            delta: -price,
            balanceAfter: buyerAfter,
            reason: 'market_buy',
            referenceId: id,
            idempotencyKey: buyerLedgerKey,
          });
          await insertLedgerEntry(tx, {
            userId: sellerId,
            delta: price,
            balanceAfter: sellerAfter,
            reason: 'market_sell',
            referenceId: id,
            idempotencyKey: sellerLedgerKey,
          });

          return {
            listing: toMarketListing(updatedRow),
            balance: buyerAfter,
            acquiredBlueprint: blueprint,
          };
        },
        ctx.db.kind === 'pg' ? { isolationLevel: 'serializable' } : undefined,
      );

    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const result = await executeBuy();
        return reply.send(result);
      } catch (error) {
        const err = error as { code?: unknown } | null;
        if (err?.code === '23505' && attempt < 4) {
          continue;
        }
        if (isRetryableTxError(error) && attempt < 4) {
          continue;
        }
        if (error instanceof HttpError) {
          return reply.code(error.statusCode).send({ error: error.message });
        }
        throw error;
      }
    }

    return reply.code(409).send({ error: '交易冲突，请重试（transaction_conflict）。' });
  });

  app.post('/api/market/listings/:id/cancel', async (req, reply) => {
    const user = await requireUser(req, reply, ctx.db);
    if (!user) return;

    const { id } = req.params as { id: string };
    const rows = await ctx.db.query('select * from market_listings where id = $1 limit 1', [id]);
    const row = rows[0];
    if (!row) return reply.code(404).send({ error: '商品不存在（listing_not_found）。' });
    if (String(row.seller_id) !== user.id) {
      return reply.code(403).send({ error: '仅卖家本人可以取消该商品（not_seller）。' });
    }
    if (row.status !== 'active') {
      return reply.code(409).send({ error: '仅上架中的商品可以取消（listing_not_active）。' });
    }

    const updated = await ctx.db.query(
      "update market_listings set status = 'cancelled' where id = $1 and seller_id = $2 and status = 'active' returning *",
      [id, user.id],
    );
    if (!updated[0]) {
      return reply.code(409).send({ error: '商品状态已变更（listing_not_active）。' });
    }
    return reply.send({ listing: toMarketListing(updated[0]) });
  });

  app.get('/api/market/ledger', async (req, reply) => {
    const user = await requireUser(req, reply, ctx.db);
    if (!user) return;

    const balance = await getWalletBalance(ctx.db, user.id);
    const entries = await ctx.db.query(
      'select * from currency_ledger where user_id = $1 order by created_at desc, id desc limit 50',
      [user.id],
    );
    return reply.send({ balance, entries: entries.map(toLedgerEntry) });
  });

  app.post('/api/market/stipend', async (req, reply) => {
    const user = await requireUser(req, reply, ctx.db);
    if (!user) return;

    const bucket = String(Math.floor(Date.now() / STIPEND_BUCKET_MS));
    const result = await ctx.db.transaction(async (tx) => {
      await ensureWallet(tx, user.id);
      const claimed = await tx.query(
        `insert into research_stipends (user_id, bucket)
         values ($1, $2)
         on conflict (user_id, bucket) do nothing
         returning user_id`,
        [user.id, bucket],
      );

      if (claimed.length === 0) {
        const rows = await tx.query<{ balance: number | string }>(
          'select balance from wallets where user_id = $1',
          [user.id],
        );
        return {
          granted: false,
          amount: 0,
          balance: Number(rows[0]?.balance ?? INITIAL_WALLET_BALANCE),
        };
      }

      const updated = await tx.query<{ balance: number | string }>(
        'update wallets set balance = balance + $2 where user_id = $1 returning balance',
        [user.id, STIPEND_AMOUNT],
      );
      const balance = Number(updated[0]?.balance ?? 0);
      await insertLedgerEntry(tx, {
        userId: user.id,
        delta: STIPEND_AMOUNT,
        balanceAfter: balance,
        reason: 'research_stipend',
        referenceId: bucket,
        idempotencyKey: `stipend:${user.id}:${bucket}`,
      });

      return { granted: true, amount: STIPEND_AMOUNT, balance };
    });

    return reply.send(result);
  });
}
