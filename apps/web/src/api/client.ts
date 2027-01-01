import type {
  AuthSessionResponse,
  CloudSaveRequest,
  CloudSaveResponse,
  CloudWorldSummary,
  CreateRetrievalCodeRequest,
  CreateRetrievalCodeResponse,
  CurrencyLedgerEntry,
  GeneCardBlueprint,
  LeaderboardEntry,
  LeaderboardSubmitRequest,
  MarketListing
} from '@biology/shared';

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly data?: unknown;

  constructor(status: number, message: string, code?: string, data?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    if (code !== undefined) this.code = code;
    if (data !== undefined) this.data = data;
  }
}

export interface ApiRequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean | undefined | null>;
  signal?: AbortSignal;
}

export interface BuyMarketListingResponse {
  listing: MarketListing;
  balance: number;
  acquiredBlueprint: GeneCardBlueprint;
}

export interface MarketLedgerResponse {
  balance: number;
  entries: CurrencyLedgerEntry[];
}

export interface StipendResponse {
  granted: boolean;
  amount: number;
  balance: number;
}

export interface ResolveRetrievalCodeResponse {
  record: import('@biology/shared').RetrievalCodeRecord;
  encodedData: string;
}

export interface GuestUpgradeResponse {
  importedWorlds?: number;
  importedSnapshots?: number;
  imported?: number;
  count?: number;
  [key: string]: unknown;
}

export interface LeaderboardListResponse {
  entries?: LeaderboardEntry[];
  leaderboard?: LeaderboardEntry[];
  items?: LeaderboardEntry[];
}

export function getApiBaseUrl(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const procEnv = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const raw = env?.VITE_API_BASE_URL || procEnv?.VITE_API_BASE_URL || '';
  return raw.replace(/\/+$/, '');
}

export function buildApiUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined | null>
): string {
  const base = getApiBaseUrl();
  let cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (base.endsWith('/api') && cleanPath.startsWith('/api/')) {
    cleanPath = cleanPath.slice(4);
  }
  let url = `${base}${cleanPath}`;
  if (query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) params.set(key, String(value));
    }
    const qs = params.toString();
    if (qs) url += `${url.includes('?') ? '&' : '?'}${qs}`;
  }
  return url;
}

async function parseResponseBody(res: Response): Promise<unknown> {
  if (res.status === 204) return undefined;
  try {
    if (typeof res.json === 'function') return await res.json();
  } catch {
    // Fall through to text parsing for non-JSON error bodies.
  }
  try {
    if (typeof res.text === 'function') {
      const text = await res.text();
      if (!text) return undefined;
      try {
        return JSON.parse(text);
      } catch {
        return { message: text };
      }
    }
  } catch {
    // Ignore body read failures.
  }
  return undefined;
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const url = buildApiUrl(path, options.query);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers ?? {})
  };
  const init: RequestInit = {
    method: options.method ?? (options.body !== undefined ? 'POST' : 'GET'),
    credentials: 'include',
    headers
  };
  if (options.body !== undefined) init.body = JSON.stringify(options.body);
  if (options.signal) init.signal = options.signal;

  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err) {
    throw new ApiError(0, '无法连接到后端服务（网络离线或服务未启动），本地功能不受影响。', 'NETWORK_ERROR', err);
  }

  const data = await parseResponseBody(res);
  if (!res.ok) {
    const record = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const message =
      (typeof record.message === 'string' && record.message.trim() ? record.message : undefined) ??
      (typeof record.error === 'string' && record.error.trim() ? record.error : undefined) ??
      (res.statusText ? `${res.status} ${res.statusText}` : `请求失败（HTTP ${res.status}）`);
    const code = typeof record.error === 'string' ? record.error : undefined;
    throw new ApiError(res.status, message, code, data);
  }
  return data as T;
}

export function getGithubLoginUrl(): string {
  return buildApiUrl('/api/auth/github');
}

export async function getSession(): Promise<AuthSessionResponse> {
  return apiRequest<AuthSessionResponse>('/api/auth/session');
}

export async function checkHealth(): Promise<unknown> {
  return apiRequest<unknown>('/api/health');
}

export async function logout(): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST', body: {} });
}

export async function guestUpgrade(items: Array<Record<string, unknown>>): Promise<GuestUpgradeResponse> {
  return apiRequest<GuestUpgradeResponse>('/api/auth/guest-upgrade', {
    method: 'POST',
    body: { items, guestWorlds: items }
  });
}

export async function listCloudSnapshots(): Promise<{ snapshots: CloudWorldSummary[] }> {
  return apiRequest<{ snapshots: CloudWorldSummary[] }>('/api/cloud/snapshots');
}

export async function saveCloudSnapshot(body: CloudSaveRequest): Promise<CloudSaveResponse> {
  return apiRequest<CloudSaveResponse>('/api/cloud/snapshots', { method: 'POST', body });
}

export async function getCloudSnapshot(
  id: string
): Promise<{ snapshot: CloudWorldSummary; encodedSnapshot: string }> {
  return apiRequest<{ snapshot: CloudWorldSummary; encodedSnapshot: string }>(
    `/api/cloud/snapshots/${encodeURIComponent(id)}`
  );
}

export async function deleteCloudSnapshot(id: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/api/cloud/snapshots/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function createRetrievalCode(body: CreateRetrievalCodeRequest): Promise<CreateRetrievalCodeResponse> {
  return apiRequest<CreateRetrievalCodeResponse>('/api/retrieval-codes', { method: 'POST', body });
}

export async function listRetrievalCodes(): Promise<unknown> {
  return apiRequest<unknown>('/api/retrieval-codes');
}

export async function resolveRetrievalCode(code: string): Promise<ResolveRetrievalCodeResponse> {
  return apiRequest<ResolveRetrievalCodeResponse>('/api/retrieval-codes/resolve', {
    method: 'POST',
    body: { code: code.trim() }
  });
}

export async function revokeRetrievalCode(id: string): Promise<{ ok: boolean }> {
  const encoded = encodeURIComponent(id);
  try {
    return await apiRequest<{ ok: boolean }>(`/api/retrieval-codes/${encoded}`, { method: 'DELETE' });
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) {
      return apiRequest<{ ok: boolean }>(`/api/retrieval-codes/${encoded}/revoke`, { method: 'POST', body: {} });
    }
    throw err;
  }
}

export async function getMarketListings(): Promise<{ listings: MarketListing[] }> {
  return apiRequest<{ listings: MarketListing[] }>('/api/market/listings');
}

export async function createMarketListing(body: {
  blueprint: GeneCardBlueprint;
  priceEnergy: number;
}): Promise<{ listing: MarketListing }> {
  return apiRequest<{ listing: MarketListing }>('/api/market/listings', { method: 'POST', body });
}

export async function buyMarketListing(listingId: string): Promise<BuyMarketListingResponse> {
  return apiRequest<BuyMarketListingResponse>(
    `/api/market/listings/${encodeURIComponent(listingId)}/buy`,
    { method: 'POST', body: {} }
  );
}

export async function cancelMarketListing(listingId: string): Promise<{ listing: MarketListing }> {
  return apiRequest<{ listing: MarketListing }>(
    `/api/market/listings/${encodeURIComponent(listingId)}/cancel`,
    { method: 'POST', body: {} }
  );
}

export async function getMarketLedger(): Promise<MarketLedgerResponse> {
  return apiRequest<MarketLedgerResponse>('/api/market/ledger');
}

export async function claimMarketStipend(): Promise<StipendResponse> {
  return apiRequest<StipendResponse>('/api/market/stipend', { method: 'POST', body: {} });
}

export function normalizeLeaderboardEntries(raw: unknown): LeaderboardEntry[] {
  if (Array.isArray(raw)) return raw as LeaderboardEntry[];
  if (raw && typeof raw === 'object') {
    const obj = raw as LeaderboardListResponse;
    return obj.entries ?? obj.leaderboard ?? obj.items ?? [];
  }
  return [];
}

export async function getLeaderboards(
  category: LeaderboardEntry['category'] = 'diversity'
): Promise<LeaderboardEntry[]> {
  const raw = await apiRequest<unknown>('/api/leaderboards', {
    method: 'GET',
    query: { category, kind: category }
  });
  return normalizeLeaderboardEntries(raw);
}

export async function submitLeaderboard(
  body: LeaderboardSubmitRequest
): Promise<Record<string, unknown>> {
  return apiRequest<Record<string, unknown>>('/api/leaderboards', { method: 'POST', body });
}

export const apiClient = {
  request: apiRequest,
  buildUrl: buildApiUrl,
  getBaseUrl: getApiBaseUrl,
  getGithubLoginUrl,
  getSession,
  checkHealth,
  logout,
  guestUpgrade,
  listCloudSnapshots,
  saveCloudSnapshot,
  getCloudSnapshot,
  deleteCloudSnapshot,
  createRetrievalCode,
  listRetrievalCodes,
  resolveRetrievalCode,
  revokeRetrievalCode,
  getMarketListings,
  createMarketListing,
  buyMarketListing,
  cancelMarketListing,
  getMarketLedger,
  claimMarketStipend,
  getLeaderboards,
  submitLeaderboard
};

export default apiClient;
