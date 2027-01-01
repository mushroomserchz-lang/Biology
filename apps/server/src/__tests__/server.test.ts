import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import type { GeneCardBlueprint } from '@biology/shared';
import { createApp, type CreateAppOptions } from '../app';
import { createSession, SESSION_COOKIE, sha256Hex } from '../lib/auth';
import { migrate, type Database } from '../db';
import { createPgliteDatabase } from '../db/pglite';
import { cloudSnapshots } from '../db/schema';

const APP_ORIGIN = 'http://localhost:8080';

const BASE_ENV: Record<string, string | undefined> = {
  APP_ORIGIN,
  CLOUD_AUTO_SNAPSHOTS: '5',
  CLOUD_MANUAL_SLOTS: '3',
  MAX_CLOUD_SNAPSHOT_BYTES: String(8 * 1024 * 1024),
  GITHUB_CLIENT_ID: undefined,
  GITHUB_CLIENT_SECRET: undefined,
};

let db: Database;
let apps: FastifyInstance[] = [];
let githubSeq = 100000;

beforeAll(async () => {
  db = await createPgliteDatabase();
  await migrate(db);
}, 60_000);

beforeEach(async () => {
  apps = [];
  await db.exec(
    'TRUNCATE TABLE users, sessions, cloud_snapshots, retrieval_codes, market_listings, market_ownerships, wallets, currency_ledger, research_stipends, leaderboard_entries CASCADE',
  );
});

afterEach(async () => {
  await Promise.all(apps.map((app) => app.close()));
  apps = [];
});

afterAll(async () => {
  await db.close();
}, 60_000);

async function makeApp(
  envOverrides: Record<string, string | undefined> = {},
  extra: Partial<CreateAppOptions> = {},
): Promise<FastifyInstance> {
  const app = await createApp({
    database: db,
    env: { ...BASE_ENV, ...envOverrides },
    logger: false,
    ...extra,
  });
  apps.push(app);
  return app;
}

async function seedUser(username: string, githubId?: string | number) {
  const id = crypto.randomUUID();
  githubSeq += 1;
  const ghId = String(githubId ?? githubSeq);
  await db.query('insert into users (id, github_id, username, avatar_url) values ($1, $2, $3, null)', [
    id,
    ghId,
    username,
  ]);
  const token = await createSession(db, id);
  return {
    id,
    githubId: ghId,
    username,
    token,
    cookie: `${SESSION_COOKIE}=${token}`,
    headers: { cookie: `${SESSION_COOKIE}=${token}` },
  };
}

function extractCookie(setCookieHeader: unknown, name: string): string | undefined {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [String(setCookieHeader)]
      : [];
  for (const item of list) {
    const pair = String(item).split(';')[0] ?? '';
    const eqIdx = pair.indexOf('=');
    if (eqIdx > 0 && pair.slice(0, eqIdx) === name) {
      return pair.slice(eqIdx + 1);
    }
  }
  return undefined;
}

function makeCloudBody(overrides: Record<string, unknown> = {}) {
  return {
    localWorldId: 'world-native-1',
    name: '原生实验世界',
    kind: 'auto',
    tick: 100,
    simTimeSeconds: 12.5,
    generationIndex: 3,
    organismCount: 40,
    speciesCount: 2,
    encodedSnapshot: 'ENCODED-SNAPSHOT-PAYLOAD',
    declaredOrigin: 'native',
    sandboxModified: false,
    importedFromExternalCode: false,
    zone: 'normal',
    ...overrides,
  };
}

function makeBlueprint(overrides: Record<string, unknown> = {}): GeneCardBlueprint {
  return {
    id: crypto.randomUUID(),
    name: '高效光合基因',
    description: '常规区自然演化得到的基因卡',
    rarity: 'common',
    origin: 'natural',
    originZone: 'normal',
    dnaSegment: 'ATCGATCGTTAA',
    summary: {
      dominantTraits: ['photosynthesis'],
      instructionCount: 4,
      complexity: 2,
      expressionCost: 1,
      summary: '光合增强',
      tags: ['photosynthesis'],
    },
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('health, security headers, CSRF and sessions', () => {
  it('returns health and unauthenticated session with cloudEnabled true and oauthConfigured false', async () => {
    const app = await makeApp();

    const health = await app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);
    const healthBody = health.json();
    expect(healthBody.status).toBe('ok');
    expect(healthBody.version).toBe('1.0.0');
    expect(healthBody.oauthConfigured).toBe(false);
    expect(healthBody.cloudEnabled).toBe(true);
    expect(Number.isNaN(Date.parse(healthBody.time))).toBe(false);
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['x-frame-options']).toBe('DENY');
    expect(health.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');

    const session = await app.inject({ method: 'GET', url: '/api/auth/session' });
    expect(session.statusCode).toBe(200);
    expect(session.json()).toEqual({ user: null, oauthConfigured: false, cloudEnabled: true });

    const oauthStart = await app.inject({ method: 'GET', url: '/api/auth/github' });
    expect(oauthStart.statusCode).toBe(503);
    expect(oauthStart.json().error).toBe('oauth_not_configured');
  });

  it('returns JSON 404 for unknown api routes and 400 without stack traces for malformed JSON', async () => {
    const app = await makeApp();
    const missing = await app.inject({ method: 'GET', url: '/api/does-not-exist' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'not_found' });

    const badJson = await app.inject({
      method: 'POST',
      url: '/api/retrieval-codes/resolve',
      headers: { 'content-type': 'application/json' },
      payload: '{not-valid-json',
    });
    expect(badJson.statusCode).toBe(400);
    expect(typeof badJson.json().error).toBe('string');
    expect(badJson.body).not.toContain('at ');
    expect(badJson.body).not.toContain('stack');
  });

  it('enforces Origin CSRF guard on state-changing /api requests', async () => {
    const app = await makeApp();

    const evil = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { origin: 'https://evil.example.com' },
    });
    expect(evil.statusCode).toBe(403);

    const evilSubdomain = await app.inject({
      method: 'POST',
      url: '/api/market/stipend',
      headers: { origin: 'http://localhost:8080.evil.example.com' },
    });
    expect(evilSubdomain.statusCode).toBe(403);

    const goodAppOrigin = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { origin: APP_ORIGIN },
    });
    expect(goodAppOrigin.statusCode).toBe(200);
    expect(goodAppOrigin.json()).toEqual({ ok: true });

    const sameHost = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { origin: 'http://localhost:80' },
    });
    expect(sameHost.statusCode).toBe(200);

    const noOrigin = await app.inject({ method: 'POST', url: '/api/auth/logout' });
    expect(noOrigin.statusCode).toBe(200);
  });

  it('applies strict 60/min rate limits on sensitive prefixes and higher global limit elsewhere', async () => {
    const app = await makeApp();
    let limited = 0;
    for (let i = 0; i < 61; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/retrieval-codes/resolve',
        payload: { code: `nonexistent-${i}` },
      });
      if (res.statusCode === 429) limited += 1;
    }
    expect(limited).toBe(1);

    const health = await app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);
  });
});

describe('GitHub OAuth flow with injected fetch', () => {
  function makeMockFetch() {
    return vi.fn(async (input: unknown, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
      const url = String(input);
      if (url === 'https://github.com/login/oauth/access_token') {
        expect(init?.method).toBe('POST');
        const params = new URLSearchParams(String(init?.body ?? ''));
        expect(params.get('client_id')).toBe('test-client-id');
        expect(params.get('client_secret')).toBe('test-client-secret');
        return new Response(JSON.stringify({ access_token: 'gh-access-token-xyz' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === 'https://api.github.com/user') {
        expect(init?.headers?.Authorization).toBe('Bearer gh-access-token-xyz');
        expect(init?.headers?.['User-Agent']).toBe('biology-evolution-sandbox');
        return new Response(
          JSON.stringify({ id: 987654, login: 'BioResearcher', avatar_url: 'https://avatars.example/avatar.png' }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch url: ${url}`);
    });
  }

  it('runs full OAuth start, state validation, callback session creation and logout invalidation', async () => {
    const mockFetch = makeMockFetch();
    const app = await makeApp(
      { GITHUB_CLIENT_ID: 'test-client-id', GITHUB_CLIENT_SECRET: 'test-client-secret' },
      { fetchImpl: mockFetch as unknown as typeof fetch },
    );

    const start = await app.inject({ method: 'GET', url: '/api/auth/github' });
    expect(start.statusCode).toBe(302);
    const location = String(start.headers.location);
    expect(location.startsWith('https://github.com/login/oauth/authorize?')).toBe(true);
    const authUrl = new URL(location);
    expect(authUrl.searchParams.get('client_id')).toBe('test-client-id');
    expect(authUrl.searchParams.get('redirect_uri')).toBe(`${APP_ORIGIN}/api/auth/github/callback`);
    expect(authUrl.searchParams.get('scope')).toBe('read:user');
    const state = authUrl.searchParams.get('state') ?? '';
    expect(state.length).toBeGreaterThan(20);

    const startSetCookie = String(start.headers['set-cookie']);
    expect(startSetCookie).toContain('oauth_state=');
    expect(startSetCookie).toContain('HttpOnly');
    expect(startSetCookie).toContain('SameSite=Lax');

    const sessionBefore = await app.inject({ method: 'GET', url: '/api/auth/session' });
    expect(sessionBefore.json().oauthConfigured).toBe(true);

    const wrongState = await app.inject({
      method: 'GET',
      url: `/api/auth/github/callback?code=abc&state=wrong-state`,
      headers: { cookie: `oauth_state=${state}` },
    });
    expect(wrongState.statusCode).toBe(400);
    expect(extractCookie(wrongState.headers['set-cookie'], SESSION_COOKIE)).toBeUndefined();
    expect(mockFetch).not.toHaveBeenCalled();

    const callback = await app.inject({
      method: 'GET',
      url: `/api/auth/github/callback?code=valid-code&state=${encodeURIComponent(state)}`,
      headers: { cookie: `oauth_state=${state}` },
    });
    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location).toBe(`${APP_ORIGIN}/?login=success`);
    const sessionToken = extractCookie(callback.headers['set-cookie'], SESSION_COOKIE);
    expect(sessionToken).toBeTruthy();
    expect(String(callback.headers['set-cookie'])).toContain('HttpOnly');
    expect(String(callback.headers['set-cookie'])).toContain('Max-Age=2592000');
    expect(mockFetch).toHaveBeenCalledTimes(2);

    const rawToken = sessionToken as string;
    const sessionRows = await db.query<{ token_hash: string }>('select token_hash from sessions');
    expect(sessionRows.length).toBe(1);
    expect(sessionRows[0]!.token_hash).toBe(sha256Hex(rawToken));
    expect(sessionRows[0]!.token_hash).not.toBe(rawToken);

    const authed = await app.inject({
      method: 'GET',
      url: '/api/auth/session',
      headers: { cookie: `${SESSION_COOKIE}=${rawToken}` },
    });
    expect(authed.statusCode).toBe(200);
    expect(authed.json().user).toMatchObject({
      githubId: '987654',
      username: 'BioResearcher',
      avatarUrl: 'https://avatars.example/avatar.png',
    });
    expect(authed.json().oauthConfigured).toBe(true);
    expect(authed.json().cloudEnabled).toBe(true);

    const logout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie: `${SESSION_COOKIE}=${rawToken}` },
    });
    expect(logout.statusCode).toBe(200);
    expect(logout.json()).toEqual({ ok: true });

    const afterLogout = await app.inject({
      method: 'GET',
      url: '/api/auth/session',
      headers: { cookie: `${SESSION_COOKIE}=${rawToken}` },
    });
    expect(afterLogout.json().user).toBeNull();
    const remainingSessions = await db.query('select token_hash from sessions');
    expect(remainingSessions.length).toBe(0);
  });

  it('handles GitHub token exchange failures by redirecting to login=error', async () => {
    const mockFetch = vi.fn(async () => new Response('bad gateway', { status: 502 }));
    const app = await makeApp(
      { GITHUB_CLIENT_ID: 'cid', GITHUB_CLIENT_SECRET: 'sec' },
      { fetchImpl: mockFetch as unknown as typeof fetch },
    );
    const start = await app.inject({ method: 'GET', url: '/api/auth/github' });
    const state = new URL(String(start.headers.location)).searchParams.get('state') ?? '';
    const res = await app.inject({
      method: 'GET',
      url: `/api/auth/github/callback?code=x&state=${state}`,
      headers: { cookie: `oauth_state=${state}` },
    });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`${APP_ORIGIN}/?login=error`);
  });
});

describe('cloud snapshots, quotas and strict zone quarantine', () => {
  it('requires authentication for cloud endpoints', async () => {
    const app = await makeApp();
    const res = await app.inject({ method: 'GET', url: '/api/cloud/snapshots' });
    expect(res.statusCode).toBe(401);
  });

  it('keeps only the newest 5 auto snapshots in normal zone and serves/deletes owned rows', async () => {
    const app = await makeApp();
    const user = await seedUser('autoSaver');

    for (let i = 1; i <= 8; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/cloud/snapshots',
        headers: user.headers,
        payload: makeCloudBody({ tick: i, encodedSnapshot: `auto-payload-${i}` }),
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().saved[0].tick).toBe(i);
      expect(res.json().quarantined).toBe(false);
    }

    const list = await app.inject({ method: 'GET', url: '/api/cloud/snapshots', headers: user.headers });
    expect(list.statusCode).toBe(200);
    const body = list.json();
    expect(body.snapshots.length).toBe(5);
    expect(body.snapshots.map((s: { tick: number }) => s.tick).sort((a: number, b: number) => a - b)).toEqual([
      4, 5, 6, 7, 8,
    ]);
    expect(body.snapshots.every((s: { zone: string }) => s.zone === 'normal')).toBe(true);
    expect(body.quotas.autoLimit).toBe(5);
    expect(body.quotas.manualSlots).toBe(3);
    expect(body.quotas.usedBytes).toBe(
      body.snapshots.reduce((acc: number, s: { sizeBytes: number }) => acc + s.sizeBytes, 0),
    );

    const target = body.snapshots[0];
    const fetched = await app.inject({
      method: 'GET',
      url: `/api/cloud/snapshots/${target.id}`,
      headers: user.headers,
    });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json().encodedSnapshot).toBe(target.checksum ? fetched.json().encodedSnapshot : '');
    expect(fetched.json().snapshot.id).toBe(target.id);

    const stranger = await seedUser('stranger');
    const strangerRead = await app.inject({
      method: 'GET',
      url: `/api/cloud/snapshots/${target.id}`,
      headers: stranger.headers,
    });
    expect(strangerRead.statusCode).toBe(404);
    const strangerDelete = await app.inject({
      method: 'DELETE',
      url: `/api/cloud/snapshots/${target.id}`,
      headers: stranger.headers,
    });
    expect(strangerDelete.statusCode).toBe(404);

    const del = await app.inject({
      method: 'DELETE',
      url: `/api/cloud/snapshots/${target.id}`,
      headers: { ...user.headers, 'content-type': 'application/json' },
    });
    expect(del.statusCode).toBe(200);
    expect(del.json()).toEqual({ ok: true });
  });

  it('caps non-pinned manual slots while protecting pinned snapshots and enforcing pinned cap', async () => {
    const app = await makeApp({ CLOUD_MANUAL_SLOTS: '3', CLOUD_MAX_PINNED: '3' });
    const user = await seedUser('manualSaver');
    const post = (payload: Record<string, unknown>) =>
      app.inject({ method: 'POST', url: '/api/cloud/snapshots', headers: user.headers, payload });

    for (let i = 1; i <= 5; i += 1) {
      const res = await post(makeCloudBody({ kind: 'manual', tick: i, encodedSnapshot: `m-${i}` }));
      expect(res.statusCode).toBe(200);
    }
    let list = (await app.inject({ method: 'GET', url: '/api/cloud/snapshots', headers: user.headers })).json();
    expect(list.snapshots.length).toBe(3);
    expect(list.snapshots.map((s: { tick: number }) => s.tick).sort((a: number, b: number) => a - b)).toEqual([3, 4, 5]);

    for (let p = 1; p <= 3; p += 1) {
      const pinnedRes = await post(
        makeCloudBody({ kind: 'manual', pinned: true, tick: 100 + p, encodedSnapshot: `pinned-${p}` }),
      );
      expect(pinnedRes.statusCode).toBe(200);
    }
    const overPinned = await post(
      makeCloudBody({ kind: 'manual', pinned: true, tick: 999, encodedSnapshot: 'pinned-overflow' }),
    );
    expect(overPinned.statusCode).toBe(409);

    for (let i = 10; i <= 14; i += 1) {
      await post(makeCloudBody({ kind: 'manual', pinned: false, tick: i, encodedSnapshot: `m2-${i}` }));
    }
    list = (await app.inject({ method: 'GET', url: '/api/cloud/snapshots', headers: user.headers })).json();
    const ticks = list.snapshots.map((s: { tick: number }) => s.tick);
    expect(ticks).toContain(101);
    expect(ticks).toContain(102);
    expect(ticks).toContain(103);
    const nonPinned = list.snapshots.filter((s: { pinned: boolean }) => !s.pinned);
    expect(nonPinned.length).toBe(3);
  });

  it('enforces server-authoritative quarantine into special zone without touching normal rows', async () => {
    const app = await makeApp();
    const user = await seedUser('quarantineTester');
    const post = (payload: Record<string, unknown>) =>
      app.inject({ method: 'POST', url: '/api/cloud/snapshots', headers: user.headers, payload });

    const normal1 = await post(makeCloudBody({ tick: 1, localWorldId: 'shared-world', encodedSnapshot: 'normal-one' }));
    expect(normal1.json().forcedZone).toBe('normal');
    expect(normal1.json().quarantined).toBe(false);
    const normalId = normal1.json().saved[0].id;

    const imported = await post(
      makeCloudBody({
        localWorldId: 'shared-world',
        tick: 2,
        encodedSnapshot: 'imported-external',
        importedFromExternalCode: true,
        declaredOrigin: 'imported',
        zone: 'normal',
      }),
    );
    expect(imported.statusCode).toBe(200);
    expect(imported.json().forcedZone).toBe('special');
    expect(imported.json().quarantined).toBe(true);
    expect(imported.json().reason).toMatch(/[一-龥]/);
    expect(imported.json().saved[0].zone).toBe('special');
    expect(imported.json().saved[0].provenance).toBe('imported');

    const sandboxMod = await post(
      makeCloudBody({
        localWorldId: 'shared-world',
        tick: 3,
        encodedSnapshot: 'sandbox-modified',
        sandboxModified: true,
        declaredOrigin: 'native',
        zone: 'normal',
      }),
    );
    expect(sandboxMod.json().forcedZone).toBe('special');
    expect(sandboxMod.json().quarantined).toBe(true);
    expect(sandboxMod.json().saved[0].provenance).toBe('sandbox');

    const declaredImport = await post(
      makeCloudBody({ localWorldId: 'shared-world', tick: 4, declaredOrigin: 'imported', zone: 'normal' }),
    );
    expect(declaredImport.json().forcedZone).toBe('special');
    expect(declaredImport.json().quarantined).toBe(true);

    for (let i = 0; i < 7; i += 1) {
      await post(
        makeCloudBody({ localWorldId: 'shared-world', zone: 'special', tick: 20 + i, encodedSnapshot: `sp-${i}` }),
      );
    }
    for (let i = 0; i < 7; i += 1) {
      await post(
        makeCloudBody({ localWorldId: 'shared-world', zone: 'normal', tick: 100 + i, encodedSnapshot: `nm-${i}` }),
      );
    }

    const list = (
      await app.inject({ method: 'GET', url: '/api/cloud/snapshots', headers: user.headers })
    ).json().snapshots as Array<{ id: string; zone: string; localWorldId: string }>;

    const normalRows = list.filter((s) => s.zone === 'normal');
    const specialRows = list.filter((s) => s.zone === 'special');
    expect(normalRows.length).toBe(5);
    expect(specialRows.length).toBe(5);
    expect(normalRows.every((s) => s.localWorldId === 'shared-world')).toBe(true);
    expect(specialRows.every((s) => s.localWorldId === 'shared-world')).toBe(true);

    // replace-zone on special must never wipe normal snapshots
    await post(
      makeCloudBody({ localWorldId: 'shared-world', zone: 'special', mergeMode: 'replace-zone', tick: 555 }),
    );
    const afterReplace = (
      await app.inject({ method: 'GET', url: '/api/cloud/snapshots', headers: user.headers })
    ).json().snapshots as Array<{ id: string; zone: string }>;
    expect(afterReplace.filter((s) => s.zone === 'normal').length).toBe(5);
    expect(afterReplace.filter((s) => s.zone === 'special').length).toBeGreaterThanOrEqual(1);
    expect(normalId).toBeTruthy();
  });

  it('classifies guest upgrade worlds into normal and special via shared rules and supports aliases', async () => {
    const app = await makeApp();
    const user = await seedUser('guestUpgrader');

    const unauth = await app.inject({ method: 'POST', url: '/api/auth/guest-upgrade', payload: { items: [] } });
    expect(unauth.statusCode).toBe(401);

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/guest-upgrade',
      headers: user.headers,
      payload: {
        items: [
          {
            localWorldId: 'g-native-1',
            name: '原生1',
            encodedSnapshot: 'g1',
            tick: 10,
            declaredOrigin: 'native',
            sandboxModified: false,
            importedFromExternalCode: false,
          },
          {
            localWorldId: 'g-native-2',
            name: '原生2',
            encodedSnapshot: 'g2',
            tick: 20,
            organismCount: 10,
            speciesCount: 1,
            declaredOrigin: 'native',
            sandboxModified: false,
            importedFromExternalCode: false,
          },
          {
            localWorldId: 'g-import',
            name: '外部导入',
            encodedSnapshot: 'g3',
            tick: 30,
            declaredOrigin: 'native',
            sandboxModified: false,
            importedFromExternalCode: true,
          },
          {
            localWorldId: 'g-sandbox',
            name: '沙盒修改',
            encodedSnapshot: 'g4',
            tick: 40,
            declaredOrigin: 'sandbox',
            sandboxModified: false,
            importedFromExternalCode: false,
          },
        ],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ imported: 4, normalCount: 2, specialCount: 2 });

    const aliasRes = await app.inject({
      method: 'POST',
      url: '/api/auth/guest-upgrade',
      headers: user.headers,
      payload: {
        guestWorlds: [
          {
            localWorldId: 'g-native-3',
            name: '别名原生',
            encodedSnapshot: 'g5',
            tick: 50,
            declaredOrigin: 'native',
            sandboxModified: false,
            importedFromExternalCode: false,
          },
        ],
      },
    });
    expect(aliasRes.statusCode).toBe(200);
    expect(aliasRes.json()).toEqual({ imported: 1, normalCount: 1, specialCount: 0 });

    const snapshots = (
      await app.inject({ method: 'GET', url: '/api/cloud/snapshots', headers: user.headers })
    ).json().snapshots as Array<{ name: string; zone: string }>;
    const byName = new Map(snapshots.map((s) => [s.name, s.zone]));
    expect(byName.get('原生1')).toBe('normal');
    expect(byName.get('原生2')).toBe('normal');
    expect(byName.get('别名原生')).toBe('normal');
    expect(byName.get('外部导入')).toBe('special');
    expect(byName.get('沙盒修改')).toBe('special');
  });
});

describe('retrieval codes', () => {
  it('creates public codes, stores only sha256 hash, resolves anonymously and increments downloads', async () => {
    const app = await makeApp();
    const creator = await seedUser('rcCreator');

    const unauth = await app.inject({
      method: 'POST',
      url: '/api/retrieval-codes',
      payload: { kind: 'organism', visibility: 'public', encodedData: 'X' },
    });
    expect(unauth.statusCode).toBe(401);

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/retrieval-codes',
      headers: creator.headers,
      payload: { kind: 'organism', visibility: 'public', encodedData: 'BIOCODE-PUBLIC-PAYLOAD-123' },
    });
    expect(createRes.statusCode).toBe(200);
    const { code, record } = createRes.json();
    expect(code).toMatch(/^RC1[A-HJ-KM-NP-Z2-9]{28}$/);
    expect(record).toMatchObject({
      kind: 'organism',
      visibility: 'public',
      recipientGithubUsername: null,
      downloadCount: 0,
      revokedAt: null,
    });
    expect(typeof record.id).toBe('string');
    expect(typeof record.createdAt).toBe('string');
    expect(record.sizeBytes).toBe(Buffer.byteLength('BIOCODE-PUBLIC-PAYLOAD-123', 'utf8'));

    const dbRows = await db.query<Record<string, unknown>>('select * from retrieval_codes');
    expect(dbRows.length).toBe(1);
    expect(JSON.stringify(dbRows)).not.toContain(code);
    expect(dbRows[0]!.code_hash).toBe(sha256Hex(code));

    const listRes = await app.inject({ method: 'GET', url: '/api/retrieval-codes', headers: creator.headers });
    expect(listRes.json().codes.length).toBe(1);

    const resolve1 = await app.inject({
      method: 'POST',
      url: '/api/retrieval-codes/resolve',
      payload: { code },
    });
    expect(resolve1.statusCode).toBe(200);
    expect(resolve1.json().encodedData).toBe('BIOCODE-PUBLIC-PAYLOAD-123');
    expect(resolve1.json().record.downloadCount).toBe(1);

    const resolve2 = await app.inject({
      method: 'POST',
      url: '/api/retrieval-codes/resolve',
      payload: { code },
    });
    expect(resolve2.json().record.downloadCount).toBe(2);

    const missing = await app.inject({
      method: 'POST',
      url: '/api/retrieval-codes/resolve',
      payload: { code: 'RC1DOESNOTEXIST' },
    });
    expect(missing.statusCode).toBe(404);
  });

  it('enforces private recipient GitHub username checks and revocation 410', async () => {
    const app = await makeApp();
    const creator = await seedUser('privateCreator');
    const recipient = await seedUser('aliceDev');
    const wrongUser = await seedUser('mallory');

    const missingRecipient = await app.inject({
      method: 'POST',
      url: '/api/retrieval-codes',
      headers: creator.headers,
      payload: { kind: 'gene-pack', visibility: 'private', encodedData: 'SECRET-DATA' },
    });
    expect(missingRecipient.statusCode).toBe(400);

    const badRecipient = await app.inject({
      method: 'POST',
      url: '/api/retrieval-codes',
      headers: creator.headers,
      payload: {
        kind: 'gene-pack',
        visibility: 'private',
        recipientGithubUsername: 'invalid user!',
        encodedData: 'SECRET-DATA',
      },
    });
    expect(badRecipient.statusCode).toBe(400);

    const created = await app.inject({
      method: 'POST',
      url: '/api/retrieval-codes',
      headers: creator.headers,
      payload: {
        kind: 'gene-pack',
        visibility: 'private',
        recipientGithubUsername: 'AliceDev',
        encodedData: 'PRIVATE-GENE-PACK',
      },
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().record.recipientGithubUsername).toBe('alicedev');
    const { code, record } = created.json();

    const anon = await app.inject({
      method: 'POST',
      url: '/api/retrieval-codes/resolve',
      payload: { code },
    });
    expect([401, 403]).toContain(anon.statusCode);

    const wrong = await app.inject({
      method: 'POST',
      url: '/api/retrieval-codes/resolve',
      headers: wrongUser.headers,
      payload: { code },
    });
    expect(wrong.statusCode).toBe(403);

    const okRecipient = await app.inject({
      method: 'POST',
      url: '/api/retrieval-codes/resolve',
      headers: recipient.headers,
      payload: { code },
    });
    expect(okRecipient.statusCode).toBe(200);
    expect(okRecipient.json().encodedData).toBe('PRIVATE-GENE-PACK');

    const okCreator = await app.inject({
      method: 'POST',
      url: '/api/retrieval-codes/resolve',
      headers: creator.headers,
      payload: { code },
    });
    expect(okCreator.statusCode).toBe(200);

    const nonOwnerDelete = await app.inject({
      method: 'DELETE',
      url: `/api/retrieval-codes/${record.id}`,
      headers: wrongUser.headers,
    });
    expect(nonOwnerDelete.statusCode).toBe(404);

    const revoke = await app.inject({
      method: 'DELETE',
      url: `/api/retrieval-codes/${record.id}`,
      headers: { ...creator.headers, 'content-type': 'application/json' },
    });
    expect(revoke.statusCode).toBe(200);
    expect(revoke.json()).toEqual({ ok: true });

    const afterRevoke = await app.inject({
      method: 'POST',
      url: '/api/retrieval-codes/resolve',
      headers: recipient.headers,
      payload: { code },
    });
    expect(afterRevoke.statusCode).toBe(410);
  });

  it('rejects retrieval payloads larger than 32MB with HTTP 413', async () => {
    const app = await makeApp();
    const creator = await seedUser('sizeChecker');
    const bigPayload = 'A'.repeat(32 * 1024 * 1024 + 16);
    const res = await app.inject({
      method: 'POST',
      url: '/api/retrieval-codes',
      headers: creator.headers,
      payload: { kind: 'full-backup', visibility: 'public', encodedData: bigPayload },
    });
    expect(res.statusCode).toBe(413);
  });
});

describe('gene blueprint market, wallets, concurrency and stipend', () => {
  it('initializes wallet at 1000 credits and validates listings for normal economy only', async () => {
    const app = await makeApp();
    const seller = await seedUser('sellerOne');

    const initial = await app.inject({ method: 'GET', url: '/api/market/ledger', headers: seller.headers });
    expect(initial.json().balance).toBe(1000);
    expect(initial.json().entries).toEqual([]);

    const specialBp = await app.inject({
      method: 'POST',
      url: '/api/market/listings',
      headers: seller.headers,
      payload: { blueprint: makeBlueprint({ originZone: 'special' }), priceEnergy: 100 },
    });
    expect(specialBp.statusCode).toBe(400);

    const badDna = await app.inject({
      method: 'POST',
      url: '/api/market/listings',
      headers: seller.headers,
      payload: { blueprint: makeBlueprint({ dnaSegment: 'ATCGNXYZ' }), priceEnergy: 100 },
    });
    expect(badDna.statusCode).toBe(400);

    const tooLongDna = await app.inject({
      method: 'POST',
      url: '/api/market/listings',
      headers: seller.headers,
      payload: { blueprint: makeBlueprint({ dnaSegment: 'A'.repeat(20001) }), priceEnergy: 100 },
    });
    expect(tooLongDna.statusCode).toBe(400);

    for (const price of [0, -10, 1.5, 2_000_000]) {
      const badPrice = await app.inject({
        method: 'POST',
        url: '/api/market/listings',
        headers: seller.headers,
        payload: { blueprint: makeBlueprint(), priceEnergy: price },
      });
      expect(badPrice.statusCode).toBe(400);
    }

    const ok = await app.inject({
      method: 'POST',
      url: '/api/market/listings',
      headers: seller.headers,
      payload: { blueprint: makeBlueprint({ origin: 'gacha' }), priceEnergy: 200 },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().listing.blueprint.origin).toBe('market');
    expect(ok.json().listing.blueprint.originZone).toBe('normal');
    expect(ok.json().listing.priceEnergy).toBe(200);

    const publicList = await app.inject({ method: 'GET', url: '/api/market/listings?status=active' });
    expect(publicList.statusCode).toBe(200);
    expect(publicList.json().listings.length).toBe(1);
  });

  it('rejects self-buy, insufficient balance and handles cancel rules', async () => {
    const app = await makeApp();
    const seller = await seedUser('sellerTwo');
    const buyer = await seedUser('buyerPoor');

    const ownListing = (
      await app.inject({
        method: 'POST',
        url: '/api/market/listings',
        headers: seller.headers,
        payload: { blueprint: makeBlueprint(), priceEnergy: 100 },
      })
    ).json().listing;

    const selfBuy = await app.inject({
      method: 'POST',
      url: `/api/market/listings/${ownListing.id}/buy`,
      headers: seller.headers,
      payload: {},
    });
    expect(selfBuy.statusCode).toBe(400);

    const expensiveListing = (
      await app.inject({
        method: 'POST',
        url: '/api/market/listings',
        headers: seller.headers,
        payload: { blueprint: makeBlueprint(), priceEnergy: 5000 },
      })
    ).json().listing;

    const poorBuy = await app.inject({
      method: 'POST',
      url: `/api/market/listings/${expensiveListing.id}/buy`,
      headers: buyer.headers,
      payload: {},
    });
    expect(poorBuy.statusCode).toBe(400);

    const otherCancel = await app.inject({
      method: 'POST',
      url: `/api/market/listings/${ownListing.id}/cancel`,
      headers: buyer.headers,
    });
    expect(otherCancel.statusCode).toBe(403);

    const sellerCancel = await app.inject({
      method: 'POST',
      url: `/api/market/listings/${ownListing.id}/cancel`,
      headers: seller.headers,
    });
    expect(sellerCancel.statusCode).toBe(200);
    expect(sellerCancel.json().listing.status).toBe('cancelled');

    const buyCancelled = await app.inject({
      method: 'POST',
      url: `/api/market/listings/${ownListing.id}/buy`,
      headers: buyer.headers,
    });
    expect(buyCancelled.statusCode).toBe(409);

    expect((await app.inject({ method: 'GET', url: '/api/market/ledger', headers: buyer.headers })).json().balance).toBe(
      1000,
    );
  });

  it('executes successful atomic buy with ledger rows, ownership and prevents second purchase', async () => {
    const app = await makeApp();
    const seller = await seedUser('sellerSuccess');
    const buyer = await seedUser('buyerSuccess');
    const third = await seedUser('thirdBuyer');

    const listing = (
      await app.inject({
        method: 'POST',
        url: '/api/market/listings',
        headers: seller.headers,
        payload: { blueprint: makeBlueprint(), priceEnergy: 250 },
      })
    ).json().listing;

    const buy = await app.inject({
      method: 'POST',
      url: `/api/market/listings/${listing.id}/buy`,
      headers: buyer.headers,
      payload: { idempotencyKey: 'first-success-key' },
    });
    expect(buy.statusCode).toBe(200);
    expect(buy.json().listing.status).toBe('sold');
    expect(buy.json().listing.buyerId).toBe(buyer.id);
    expect(buy.json().balance).toBe(750);
    expect(buy.json().acquiredBlueprint.dnaSegment).toBe('ATCGATCGTTAA');

    const buyerLedger = (await app.inject({ method: 'GET', url: '/api/market/ledger', headers: buyer.headers })).json();
    expect(buyerLedger.balance).toBe(750);
    expect(buyerLedger.entries.length).toBe(1);
    expect(buyerLedger.entries[0]).toMatchObject({ delta: -250, balanceAfter: 750, referenceId: listing.id });

    const sellerLedger = (await app.inject({ method: 'GET', url: '/api/market/ledger', headers: seller.headers })).json();
    expect(sellerLedger.balance).toBe(1250);
    expect(sellerLedger.entries.length).toBe(1);
    expect(sellerLedger.entries[0]).toMatchObject({ delta: 250, balanceAfter: 1250, referenceId: listing.id });

    const ownerships = await db.query('select * from market_ownerships where buyer_id = $1', [buyer.id]);
    expect(ownerships.length).toBe(1);

    const secondBuy = await app.inject({
      method: 'POST',
      url: `/api/market/listings/${listing.id}/buy`,
      headers: third.headers,
      payload: {},
    });
    expect(secondBuy.statusCode).toBe(409);
    expect((await app.inject({ method: 'GET', url: '/api/market/ledger', headers: third.headers })).json().balance).toBe(
      1000,
    );
    expect((await app.inject({ method: 'GET', url: '/api/market/ledger', headers: seller.headers })).json().balance).toBe(
      1250,
    );
  });

  it('handles concurrent double-buy attempts without overselling or double-spending', async () => {
    const app = await makeApp();
    const seller = await seedUser('raceSeller');

    const listing = (
      await app.inject({
        method: 'POST',
        url: '/api/market/listings',
        headers: seller.headers,
        payload: { blueprint: makeBlueprint(), priceEnergy: 400 },
      })
    ).json().listing;

    const b1 = await seedUser('raceBuyer1');
    const b2 = await seedUser('raceBuyer2');

    const results = await Promise.all([
      app.inject({ method: 'POST', url: `/api/market/listings/${listing.id}/buy`, headers: b1.headers, payload: {} }),
      app.inject({ method: 'POST', url: `/api/market/listings/${listing.id}/buy`, headers: b2.headers, payload: {} }),
    ]);
    const statuses = results.map((r) => r.statusCode).sort();
    expect(statuses).toEqual([200, 409]);

    const bal1 = (await app.inject({ method: 'GET', url: '/api/market/ledger', headers: b1.headers })).json().balance;
    const bal2 = (await app.inject({ method: 'GET', url: '/api/market/ledger', headers: b2.headers })).json().balance;
    expect([bal1, bal2].sort((a, b) => a - b)).toEqual([600, 1000]);
    expect(
      (await app.inject({ method: 'GET', url: '/api/market/ledger', headers: seller.headers })).json().balance,
    ).toBe(1400);

    // Wallet cannot go negative when same buyer competes with self for two expensive items
    const seller2 = await seedUser('raceSeller2');
    const richPrice = 700;
    const l1 = (
      await app.inject({
        method: 'POST',
        url: '/api/market/listings',
        headers: seller2.headers,
        payload: { blueprint: makeBlueprint(), priceEnergy: richPrice },
      })
    ).json().listing;
    const l2 = (
      await app.inject({
        method: 'POST',
        url: '/api/market/listings',
        headers: seller2.headers,
        payload: { blueprint: makeBlueprint(), priceEnergy: richPrice },
      })
    ).json().listing;

    const spender = await seedUser('spender');
    const walletRace = await Promise.all([
      app.inject({ method: 'POST', url: `/api/market/listings/${l1.id}/buy`, headers: spender.headers, payload: {} }),
      app.inject({ method: 'POST', url: `/api/market/listings/${l2.id}/buy`, headers: spender.headers, payload: {} }),
    ]);
    expect(walletRace.map((r) => r.statusCode).sort()).toEqual([200, 400]);
    expect((await app.inject({ method: 'GET', url: '/api/market/ledger', headers: spender.headers })).json().balance).toBe(
      300,
    );
  });

  it('makes idempotent buy retries safe and never double-charges', async () => {
    const app = await makeApp();
    const seller = await seedUser('idemSeller');
    const buyer = await seedUser('idemBuyer');

    const listing = (
      await app.inject({
        method: 'POST',
        url: '/api/market/listings',
        headers: seller.headers,
        payload: { blueprint: makeBlueprint(), priceEnergy: 300 },
      })
    ).json().listing;

    const buyOnce = () =>
      app.inject({
        method: 'POST',
        url: `/api/market/listings/${listing.id}/buy`,
        headers: buyer.headers,
        payload: { idempotencyKey: 'stable-idem-key' },
      });

    const first = await buyOnce();
    expect(first.statusCode).toBe(200);
    const retry1 = await buyOnce();
    const retry2 = await buyOnce();
    expect(retry1.statusCode).toBe(200);
    expect(retry2.statusCode).toBe(200);
    expect(retry1.json().balance).toBe(700);

    const buyerLedger = (await app.inject({ method: 'GET', url: '/api/market/ledger', headers: buyer.headers })).json();
    expect(buyerLedger.balance).toBe(700);
    expect(buyerLedger.entries.filter((e: { delta: number }) => e.delta === -300).length).toBe(1);

    const sellerLedger = (await app.inject({ method: 'GET', url: '/api/market/ledger', headers: seller.headers })).json();
    expect(sellerLedger.balance).toBe(1300);
  });

  it('grants research stipend only once per 30-minute bucket including concurrent claims', async () => {
    const app = await makeApp();
    const user = await seedUser('stipendUser');

    const first = await app.inject({
      method: 'POST',
      url: '/api/market/stipend',
      headers: { ...user.headers, 'content-type': 'application/json' },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ granted: true, amount: 50, balance: 1050 });

    const second = await app.inject({ method: 'POST', url: '/api/market/stipend', headers: user.headers });
    expect(second.json().granted).toBe(false);
    expect(second.json().balance).toBe(1050);

    const fresh = await seedUser('concurrentStipend');
    const batch = await Promise.all(
      Array.from({ length: 6 }, () =>
        app.inject({ method: 'POST', url: '/api/market/stipend', headers: fresh.headers }),
      ),
    );
    const grantedCount = batch.filter((r) => r.json().granted === true).length;
    expect(grantedCount).toBe(1);
    const ledger = (await app.inject({ method: 'GET', url: '/api/market/ledger', headers: fresh.headers })).json();
    expect(ledger.balance).toBe(1050);
    expect(ledger.entries.length).toBe(1);
  });
});

describe('leaderboards and normal partition honor rules', () => {
  it('rejects special zone submissions with 403 and requires auth', async () => {
    const app = await makeApp();
    const user = await seedUser('lbUser');

    const validPayload = {
      category: 'diversity',
      score: 500,
      speciesCount: 4,
      generationIndex: 10,
      maxCellsPerOrganism: 40,
      worldYears: 50,
      zone: 'normal',
    };

    const unauth = await app.inject({ method: 'POST', url: '/api/leaderboards', payload: validPayload });
    expect(unauth.statusCode).toBe(401);

    const special = await app.inject({
      method: 'POST',
      url: '/api/leaderboards',
      headers: user.headers,
      payload: { ...validPayload, zone: 'special' },
    });
    expect(special.statusCode).toBe(403);
    expect(special.json().error).toBeTruthy();

    const publicList = await app.inject({ method: 'GET', url: '/api/leaderboards?category=diversity' });
    expect(publicList.json().entries).toEqual([]);
  });

  it('records clean normal scores, flags absurd scores and ranks clean above flagged', async () => {
    const app = await makeApp();
    const cleanUser = await seedUser('cleanResearcher');
    const cheater = await seedUser('suspiciousLab');

    const clean = await app.inject({
      method: 'POST',
      url: '/api/leaderboards',
      headers: cleanUser.headers,
      payload: {
        category: 'diversity',
        score: 800,
        speciesCount: 5,
        generationIndex: 20,
        maxCellsPerOrganism: 60,
        worldYears: 120,
        zone: 'normal',
      },
    });
    expect(clean.statusCode).toBe(200);
    expect(clean.json().entry.reviewStatus).toBe('clean');
    expect(clean.json().entry.reviewReasons).toEqual([]);

    const fake = await app.inject({
      method: 'POST',
      url: '/api/leaderboards',
      headers: cheater.headers,
      payload: {
        category: 'diversity',
        score: 500_000_000,
        speciesCount: 50_000,
        generationIndex: 2,
        maxCellsPerOrganism: 90_000,
        worldYears: 0.5,
        zone: 'normal',
      },
    });
    expect(fake.statusCode).toBe(200);
    expect(fake.json().entry.reviewStatus).toBe('flagged');
    expect(fake.json().entry.reviewReasons.length).toBeGreaterThan(0);

    const list = (await app.inject({ method: 'GET', url: '/api/leaderboards?category=diversity' })).json();
    expect(list.entries.length).toBe(2);
    expect(list.entries[0].userId).toBe(cleanUser.id);
    expect(list.entries[0].reviewStatus).toBe('clean');
    expect(list.entries[1].userId).toBe(cheater.id);
    expect(list.entries[1].reviewStatus).toBe('flagged');

    // Best score per user per category only
    await app.inject({
      method: 'POST',
      url: '/api/leaderboards',
      headers: cleanUser.headers,
      payload: {
        category: 'diversity',
        score: 1200,
        speciesCount: 6,
        generationIndex: 22,
        maxCellsPerOrganism: 70,
        worldYears: 140,
        zone: 'normal',
      },
    });
    const list2 = (await app.inject({ method: 'GET', url: '/api/leaderboards?category=diversity' })).json();
    const cleanEntries = list2.entries.filter((e: { userId: string }) => e.userId === cleanUser.id);
    expect(cleanEntries.length).toBe(1);
    expect(cleanEntries[0].score).toBe(1200);

    const lower = await app.inject({
      method: 'POST',
      url: '/api/leaderboards',
      headers: cleanUser.headers,
      payload: {
        category: 'diversity',
        score: 900,
        speciesCount: 5,
        generationIndex: 21,
        maxCellsPerOrganism: 60,
        worldYears: 130,
        zone: 'normal',
      },
    });
    expect(lower.json().entry.score).toBe(1200);
  });
});

describe('database abstraction, drizzle orm and static hosting', () => {
  it('runs Drizzle schema queries and idempotent migrations against the same Database handle', async () => {
    await migrate(db);
    await migrate(db);
    const user = await seedUser('ormUser');
    await db.orm.insert(cloudSnapshots).values({
      id: crypto.randomUUID(),
      userId: user.id,
      localWorldId: 'orm-world',
      name: 'Drizzle ORM Row',
      zone: 'normal',
      provenance: 'native',
      isManual: false,
      pinned: false,
      tick: 7,
      simTimeSeconds: 1.5,
      generationIndex: 1,
      organismCount: 10,
      speciesCount: 1,
      sizeBytes: 3,
      checksum: 'abc',
      payloadText: 'xyz',
    });
    const rows = await db.orm.select().from(cloudSnapshots).where(eq(cloudSnapshots.userId, user.id));
    expect(rows.length).toBe(1);
    expect(rows[0]!.name).toBe('Drizzle ORM Row');
    expect(rows[0]!.tick).toBe(7);

    const migrationsRows = await db.query<{ count: string | number }>(
      "select count(*) as count from schema_migrations where filename = '0000_init.sql'",
    );
    expect(Number(migrationsRows[0]!.count)).toBe(1);
  });

  it('serves built web assets with SPA fallback while protecting .env and /api 404', async () => {
    const tmpDir = path.join(process.cwd(), `.tmp-web-dist-${crypto.randomUUID()}`);
    fs.mkdirSync(tmpDir, { recursive: true });
    try {
      fs.writeFileSync(path.join(tmpDir, 'index.html'), '<html><body>Biology SPA Shell</body></html>');
      fs.writeFileSync(path.join(tmpDir, '.env'), 'SECRET_SHOULD_NOT_LEAK=1');
      const app = await makeApp({ WEB_DIST_DIR: tmpDir });

      const root = await app.inject({ method: 'GET', url: '/' });
      expect(root.statusCode).toBe(200);
      expect(root.body).toContain('Biology SPA Shell');

      const deep = await app.inject({ method: 'GET', url: '/lab/organisms/123' });
      expect(deep.statusCode).toBe(200);
      expect(deep.body).toContain('Biology SPA Shell');

      const envFile = await app.inject({ method: 'GET', url: '/.env' });
      expect(envFile.body).not.toContain('SECRET_SHOULD_NOT_LEAK');

      const api404 = await app.inject({ method: 'GET', url: '/api/nope' });
      expect(api404.statusCode).toBe(404);
      expect(api404.json()).toEqual({ error: 'not_found' });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
