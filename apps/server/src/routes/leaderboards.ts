import crypto from 'node:crypto';
import { leaderBoardSubmitSchema } from '@biology/shared';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context';
import { requireUser } from '../lib/auth';
import { toLeaderboardEntry } from '../lib/serializers';

const CATEGORIES = ['diversity', 'generations', 'neural-complexity', 'longevity', 'morphology'] as const;

function reviewAnomalies(input: {
  score: number;
  speciesCount: number;
  generationIndex: number;
  maxCellsPerOrganism: number;
  worldYears: number;
}): string[] {
  const reasons: string[] = [];
  if (input.score > 1e6 && input.generationIndex < 10) {
    reasons.push('演化代数极低但总分异常高（score_gt_1e6_low_generation）');
  }
  if (input.maxCellsPerOrganism > 5000) {
    reasons.push('单个生物最大细胞数超过合理上限 5000（max_cells_anomaly）');
  }
  if (input.worldYears < 200 && input.speciesCount > input.generationIndex * 50 + 100) {
    reasons.push('物种数量相对演化代数与世界年龄增长过快（species_count_anomaly）');
  }
  const plausibleCeiling =
    500 * (1 + input.speciesCount) * Math.log10(10 + input.worldYears + input.generationIndex);
  if (input.score > plausibleCeiling) {
    reasons.push('总分超出当前物种规模与演化时长对应的合理区间（score_ceiling_anomaly）');
  }
  return reasons;
}

export function registerLeaderboardRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/leaderboards', async (req, reply) => {
    const query = (req.query ?? {}) as { category?: unknown };
    const category =
      typeof query.category === 'string' && query.category ? query.category : 'diversity';
    if (!(CATEGORIES as readonly string[]).includes(category)) {
      return reply.code(400).send({ error: 'invalid_category', message: '榜单类别无效。' });
    }

    const rows = await ctx.db.query(
      `select * from leaderboard_entries
       where category = $1
       order by case when review_status = 'clean' then 0 else 1 end asc, score desc, created_at asc, id asc
       limit 50`,
      [category],
    );
    return reply.send({ entries: rows.map(toLeaderboardEntry) });
  });

  app.post('/api/leaderboards', async (req, reply) => {
    const user = await requireUser(req, reply, ctx.db);
    if (!user) return;

    const parsed = leaderBoardSubmitSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid_submission' });
    }

    const data = parsed.data;
    if (data.zone === 'special') {
      return reply.code(403).send({
        error: 'special_zone_forbidden',
        message: '特殊分区（special）的世界数据永不进入常规荣誉榜（normal leaderboard）。',
      });
    }

    const reviewReasons = reviewAnomalies(data);
    const reviewStatus = reviewReasons.length > 0 ? 'flagged' : 'clean';

    const upserted = await ctx.db.query(
      `insert into leaderboard_entries (
        id, user_id, username, category, score, species_count, generation_index,
        max_cells_per_organism, world_years, review_status, review_reasons, created_at
      ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, clock_timestamp())
      on conflict (user_id, category) do update set
        username = excluded.username,
        score = excluded.score,
        species_count = excluded.species_count,
        generation_index = excluded.generation_index,
        max_cells_per_organism = excluded.max_cells_per_organism,
        world_years = excluded.world_years,
        review_status = excluded.review_status,
        review_reasons = excluded.review_reasons,
        created_at = clock_timestamp()
      where excluded.score > leaderboard_entries.score
      returning *`,
      [
        crypto.randomUUID(),
        user.id,
        user.username,
        data.category,
        data.score,
        data.speciesCount,
        data.generationIndex,
        data.maxCellsPerOrganism,
        data.worldYears,
        reviewStatus,
        JSON.stringify(reviewReasons),
      ],
    );

    let row = upserted[0];
    if (!row) {
      const existing = await ctx.db.query(
        'select * from leaderboard_entries where user_id = $1 and category = $2 limit 1',
        [user.id, data.category],
      );
      row = existing[0];
    }
    if (!row) {
      return reply.code(500).send({ error: 'leaderboard_write_failed' });
    }

    return reply.send({ entry: toLeaderboardEntry(row) });
  });
}
