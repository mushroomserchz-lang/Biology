import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(process.cwd() + '/apps/server/package.json');
const { Client } = require('pg');

const ADMIN_URL = process.env.PG_VERIFY_ADMIN_URL || 'postgresql://postgres@127.0.0.1:5432/postgres';
const DB_NAME = process.env.PG_VERIFY_DB || 'biology_pgverify';
const DB_USER = process.env.PG_VERIFY_USER || 'biology';
const DB_PASSWORD = process.env.PG_VERIFY_PASSWORD || 'biology_local_pass';
const adminSetup = new Client({ connectionString: ADMIN_URL });
await adminSetup.connect();
await adminSetup.query(`DROP DATABASE IF EXISTS "${DB_NAME}" WITH (FORCE)`).catch(() => null);
await adminSetup.query(`CREATE DATABASE "${DB_NAME}" OWNER "${DB_USER}"`);
await adminSetup.end();
const DB_URL = `postgresql://${DB_USER}:${encodeURIComponent(DB_PASSWORD)}@127.0.0.1:5432/${DB_NAME}`;
const BASE = 'http://127.0.0.1:3100';
const client = new Client({ connectionString: DB_URL });
await client.connect();



// Ensure clean state using peer sudo via exec? Use postgres superuser via unix socket through runuser.
const users = [
  { id: 'u_alice', gh: '9001', name: 'Alice', token: 'tok-alice-1234567890' },
  { id: 'u_bob', gh: '9002', name: 'Bob', token: 'tok-bob-1234567890' },
  { id: 'user_carol_internal', gh: '9003', name: 'Carol', token: 'tok-carol-1234567890' }
];

const child = spawn('node', ['dist/index.js'], {
  cwd: '/workspace/apps/server',
  env: {
    ...process.env,
    NODE_ENV: 'production',
    PORT: '3100',
    HOST: '127.0.0.1',
    APP_ORIGIN: BASE,
    DATABASE_URL: DB_URL,
    GITHUB_CLIENT_ID: '',
    GITHUB_CLIENT_SECRET: '',
    CLOUD_AUTO_SNAPSHOTS: '5',
    CLOUD_MANUAL_SLOTS: '3',
  },
  stdio: ['ignore', 'pipe', 'pipe']
});
let logs = '';
child.stdout.on('data', (d) => { logs += d.toString(); });
child.stderr.on('data', (d) => { logs += d.toString(); });

async function api(token, method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(token ? { Cookie: `biology_session=${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      Origin: BASE
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  return { status: res.status, data };
}

try {
  let up = false;
  for (let i = 0; i < 40; i++) {
    try {
      const h = await api(null, 'GET', '/api/health');
      if (h.status === 200) { up = true; break; }
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  assert(up, 'server did not become healthy: ' + logs.slice(-1000));
  console.log('OK health on real PostgreSQL');

  for (const u of users) {
    await client.query('insert into users (id, github_id, username) values ($1,$2,$3)', [u.id, u.gh, u.name]);
    await client.query('insert into sessions (token_hash, user_id, expires_at) values ($1,$2, now() + interval \'1 day\')', [crypto.createHash('sha256').update(u.token).digest('hex'), u.id]);
  }

  const snapBody = (i, zone = 'normal', extra = {}) => ({
    localWorldId: 'world-1', name: `snap-${zone}-${i}`, kind: 'auto', pinned: false,
    tick: i, simTimeSeconds: i, generationIndex: i, organismCount: 5, speciesCount: 2,
    encodedSnapshot: `SNAPSHOT-BYTES-${zone}-${i}-${'x'.repeat(50)}`,
    declaredOrigin: 'native', sandboxModified: false, importedFromExternalCode: false,
    zone, ...extra
  });

  for (let i = 1; i <= 7; i++) {
    const r = await api(users[0].token, 'POST', '/api/cloud/snapshots', snapBody(i, 'normal'));
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.forcedZone, 'normal');
  }
  let list = (await api(users[0].token, 'GET', '/api/cloud/snapshots')).data;
  assert.equal(list.snapshots.filter((s) => s.zone === 'normal' && !s.isManual).length, 5);

  const quarantine = await api(users[0].token, 'POST', '/api/cloud/snapshots', snapBody(99, 'normal', { importedFromExternalCode: true, declaredOrigin: 'imported' }));
  assert.equal(quarantine.data.forcedZone, 'special');
  assert.equal(quarantine.data.quarantined, true);
  for (let i = 1; i <= 6; i++) {
    await api(users[0].token, 'POST', '/api/cloud/snapshots', snapBody(i, 'special'));
  }
  list = (await api(users[0].token, 'GET', '/api/cloud/snapshots')).data;
  assert.equal(list.snapshots.filter((s) => s.zone === 'normal' && !s.isManual).length, 5);
  assert.equal(list.snapshots.filter((s) => s.zone === 'special' && !s.isManual).length, 5);
  console.log('OK strict cloud quarantine and per-zone rotation on real PostgreSQL');

  const bp = {
    id: 'bp_test_1', name: '纤毛推进蓝图', description: '测试交易基因蓝图', rarity: 'rare',
    origin: 'custom', originZone: 'normal', dnaSegment: 'ATCG'.repeat(40),
    summary: { dominantTraits: ['motilityCilia'], instructionCount: 4, complexity: 2, expressionCost: 3, summary: 'cilia', tags: ['motility'] },
    createdAt: new Date().toISOString()
  };
  const createListing = await api(users[0].token, 'POST', '/api/market/listings', { blueprint: bp, priceEnergy: 300 });
  assert.equal(createListing.status, 200, JSON.stringify(createListing.data));
  const listingId = createListing.data.listing.id;
  await api(users[1].token, 'POST', '/api/market/stipend', {});

  // Concurrent buy from Bob and Carol (fresh wallet for Carol too)
  await api(users[2].token, 'GET', '/api/market/ledger', undefined);
  const buyResults = await Promise.all([
    api(users[1].token, 'POST', `/api/market/listings/${listingId}/buy`, { idempotencyKey: 'buy-bob-1' }),
    api(users[2].token, 'POST', `/api/market/listings/${listingId}/buy`, { idempotencyKey: 'buy-carol-1' })
  ]);
  const okCount = buyResults.filter((r) => r.status === 200).length;
  assert.equal(okCount, 1, 'exactly one buyer should win, got ' + JSON.stringify(buyResults.map((r) => r.status)));
  const bobWon = buyResults[0].status === 200;
  const winnerToken = bobWon ? users[1].token : users[2].token;
  const winnerKey = bobWon ? 'buy-bob-1' : 'buy-carol-1';
  const winnerResult = bobWon ? buyResults[0] : buyResults[1];
  const retry = await api(winnerToken, 'POST', `/api/market/listings/${listingId}/buy`, { idempotencyKey: winnerKey });
  assert.equal(retry.status, 200);
  assert.equal(retry.data.balance, winnerResult.data.balance);

  const ledgerSeller = (await api(users[0].token, 'GET', '/api/market/ledger')).data;
  const ledgerWinner = (await api(winnerToken, 'GET', '/api/market/ledger')).data;
  assert.equal(ledgerSeller.balance, 1000 + 300);
  const winnerBalNow = (await api(winnerToken, 'GET', '/api/market/ledger')).data.balance;
  assert.equal(ledgerWinner.balance, winnerBalNow);
  assert.equal(winnerBalNow, winnerResult.data.balance);
  assert.equal(winnerResult.data.acquiredBlueprint.id, bp.id);
  console.log('OK atomic concurrent market trade and idempotent retry on real PostgreSQL');

  const rc = await api(users[0].token, 'POST', '/api/retrieval-codes', { kind: 'organism', visibility: 'public', encodedData: 'BIO-TEST-DATA-123456' });
  assert.equal(rc.status, 200);
  const dbRow = (await client.query('select code_hash from retrieval_codes where id = $1', [rc.data.record.id])).rows[0];
  assert.notEqual(dbRow.code_hash, rc.data.code);
  assert.ok(dbRow.code_hash.length === 64);
  const resolved = await api(null, 'POST', '/api/retrieval-codes/resolve', { code: rc.data.code });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.data.encodedData, 'BIO-TEST-DATA-123456');
  console.log('OK retrieval code hash-only storage and public resolution');

  const lbSpecial = await api(users[0].token, 'POST', '/api/leaderboards', {
    category: 'diversity', score: 10, speciesCount: 5, generationIndex: 10, maxCellsPerOrganism: 5, worldYears: 100, zone: 'special'
  });
  assert.equal(lbSpecial.status, 403);
  const lbNormal = await api(users[0].token, 'POST', '/api/leaderboards', {
    category: 'diversity', score: 12, speciesCount: 5, generationIndex: 10, maxCellsPerOrganism: 5, worldYears: 100, zone: 'normal'
  });
  assert.equal(lbNormal.status, 200);
  console.log('OK leaderboard zone enforcement and clean submission');

  console.log('ALL REAL POSTGRESQL VERIFICATION CHECKS PASSED');
} finally {
  child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 500));
  await client.end();
  const cleanup = new Client({ connectionString: ADMIN_URL });
  await cleanup.connect();
  await cleanup.query(`DROP DATABASE IF EXISTS "${DB_NAME}" WITH (FORCE)`).catch(() => null);
  await cleanup.end();
}
