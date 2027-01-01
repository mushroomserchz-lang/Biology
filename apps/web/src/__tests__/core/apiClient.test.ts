import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudSaveRequest, MarketListing } from '@biology/shared';
import { ApiError, apiClient, buildApiUrl } from '../../api/client';
import { makeBlueprint } from './fixtures';

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: async () => body
  } as unknown as Response;
}

describe('REST API 客户端 (client.ts URL 与错误处理)', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.biology.test');
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('buildApiUrl 处理 baseUrl 尾斜杠与查询参数', () => {
    expect(buildApiUrl('/api/auth/session')).toBe('https://api.biology.test/api/auth/session');
    expect(buildApiUrl('/api/leaderboards', { category: 'diversity', kind: 'diversity' })).toBe(
      'https://api.biology.test/api/leaderboards?category=diversity&kind=diversity'
    );
    vi.stubEnv('VITE_API_BASE_URL', '');
    expect(buildApiUrl('/api/auth/github')).toBe('/api/auth/github');
  });

  it('云端存档上传 POST /api/cloud/snapshots 带 credentials 与 JSON 头并返回 CloudSaveResponse', async () => {
    const responseBody = {
      saved: [],
      forcedZone: 'special' as const,
      quarantined: true,
      reason: '外部导入世界进入特殊区隔离'
    };
    fetchMock.mockResolvedValueOnce(jsonResponse(responseBody));

    const req: CloudSaveRequest = {
      localWorldId: 'world_123',
      name: '测试云端存档',
      kind: 'manual',
      pinned: true,
      tick: 120,
      simTimeSeconds: 600,
      generationIndex: 4,
      organismCount: 35,
      speciesCount: 3,
      encodedSnapshot: 'BIO1.abcdef',
      declaredOrigin: 'imported',
      sandboxModified: false,
      importedFromExternalCode: true,
      zone: 'normal'
    };

    const res = await apiClient.saveCloudSnapshot(req);
    expect(res).toEqual(responseBody);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.biology.test/api/cloud/snapshots');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(init.body)).toEqual(req);
  });

  it('检索码创建与解析携带 public/private 及 recipientGithubUsername 字段；吊销使用 DELETE 且 405 时回退 POST', async () => {
    const record = {
      id: 'rc_1',
      kind: 'organism' as const,
      visibility: 'private' as const,
      recipientGithubUsername: 'biologist-chen',
      sizeBytes: 4096,
      downloadCount: 0,
      revokedAt: null,
      createdAt: new Date().toISOString()
    };
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: 'BIO-RETRIEVE-XYZ', record }, 201));
    const created = await apiClient.createRetrievalCode({
      kind: 'organism',
      visibility: 'private',
      recipientGithubUsername: 'biologist-chen',
      encodedData: 'BIO1.orgcode'
    });
    expect(created.code).toBe('BIO-RETRIEVE-XYZ');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.biology.test/api/retrieval-codes');
    expect(JSON.parse(init.body)).toEqual({
      kind: 'organism',
      visibility: 'private',
      recipientGithubUsername: 'biologist-chen',
      encodedData: 'BIO1.orgcode'
    });

    fetchMock.mockResolvedValueOnce(jsonResponse({ record, encodedData: 'BIO1.orgcode' }));
    const resolved = await apiClient.resolveRetrievalCode(' BIO-RETRIEVE-XYZ ');
    expect(resolved.encodedData).toBe('BIO1.orgcode');
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({ code: 'BIO-RETRIEVE-XYZ' });
    expect(fetchMock.mock.calls[1]![0]).toBe('https://api.biology.test/api/retrieval-codes/resolve');

    // DELETE then 405 fallback to POST /revoke
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }, 200));
    await apiClient.revokeRetrievalCode('rc_1');
    expect(fetchMock.mock.calls[2]![0]).toBe('https://api.biology.test/api/retrieval-codes/rc_1');
    expect(fetchMock.mock.calls[2]![1].method).toBe('DELETE');

    fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'method not allowed' }, 405));
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }, 200));
    await apiClient.revokeRetrievalCode('rc_1');
    expect(fetchMock.mock.calls[3]![1].method).toBe('DELETE');
    expect(fetchMock.mock.calls[4]![0]).toBe('https://api.biology.test/api/retrieval-codes/rc_1/revoke');
    expect(fetchMock.mock.calls[4]![1].method).toBe('POST');
  });

  it('市场购买返回 listing、balance 与 acquiredBlueprint 映射字段', async () => {
    const bp = makeBlueprint('bp_market_42');
    const listing: MarketListing = {
      id: 'ml_99',
      sellerId: 'user_seller',
      sellerName: '卖家',
      blueprint: bp,
      priceEnergy: 250,
      status: 'sold',
      buyerId: 'user_buyer',
      createdAt: new Date().toISOString()
    };
    fetchMock.mockResolvedValueOnce(jsonResponse({ listing, balance: 1750, acquiredBlueprint: bp }));

    const res = await apiClient.buyMarketListing('ml_99');
    expect(res.balance).toBe(1750);
    expect(res.listing.status).toBe('sold');
    expect(res.acquiredBlueprint.id).toBe('bp_market_42');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.biology.test/api/market/listings/ml_99/buy');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({});
  });

  it('排行榜查询兼容 category 与 kind 参数，非 2xx 抛出携带 status 的 ApiError', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ entries: [{ id: 'e1', score: 99 }] }));
    const entries = await apiClient.getLeaderboards('diversity');
    expect(entries).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain('category=diversity');
    expect(url).toContain('kind=diversity');
    expect(init.credentials).toBe('include');

    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'special_zone_forbidden', message: '特殊区世界不能进入普通排行榜' }, 403));
    let caught: unknown;
    try {
      await apiClient.submitLeaderboard({
        category: 'generations',
        score: 50,
        speciesCount: 4,
        generationIndex: 50,
        maxCellsPerOrganism: 12,
        worldYears: 100,
        zone: 'special'
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).status).toBe(403);
    expect((caught as ApiError).message).toBe('特殊区世界不能进入普通排行榜');
    expect((caught as ApiError).code).toBe('special_zone_forbidden');
  });

  it('网络错误抛出 status=0 的可读 ApiError', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(apiClient.getSession()).rejects.toMatchObject({ name: 'ApiError', status: 0 });
  });
});
