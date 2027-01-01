import crypto from 'node:crypto';
import type { AuthUser } from '@biology/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Database } from '../db';
import { toIso } from './http';

export const SESSION_COOKIE = 'biology_session';
export const OAUTH_STATE_COOKIE = 'oauth_state';
export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sessionCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure,
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}

export function oauthStateCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure,
    maxAge: 10 * 60,
  };
}

function mapAuthUserRow(row: Record<string, any>): AuthUser {
  return {
    id: String(row.id),
    githubId: String(row.github_id),
    username: String(row.username),
    avatarUrl: row.avatar_url == null ? null : String(row.avatar_url),
    createdAt: toIso(row.created_at),
  };
}

export async function getSessionUser(db: Database, token: string | undefined): Promise<AuthUser | null> {
  if (!token) return null;
  const tokenHash = sha256Hex(token);
  const rows = await db.query(
    `select u.id, u.github_id, u.username, u.avatar_url, u.created_at
     from sessions s
     join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > now()
     limit 1`,
    [tokenHash],
  );
  const row = rows[0];
  if (!row) return null;
  return mapAuthUserRow(row);
}

export async function getRequestUser(req: FastifyRequest, db: Database): Promise<AuthUser | null> {
  return getSessionUser(db, req.cookies?.[SESSION_COOKIE]);
}

export async function requireUser(
  req: FastifyRequest,
  reply: FastifyReply,
  db: Database,
): Promise<AuthUser | null> {
  const user = await getRequestUser(req, db);
  if (!user) {
    reply.code(401).send({ error: 'unauthorized', message: '请先登录后再访问该资源。' });
    return null;
  }
  return user;
}

export async function createSession(db: Database, userId: string): Promise<string> {
  const token = randomToken(32);
  const tokenHash = sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);
  await db.query(
    'insert into sessions (token_hash, user_id, expires_at, created_at) values ($1, $2, $3, now())',
    [tokenHash, userId, expiresAt],
  );
  return token;
}

export async function deleteSession(db: Database, token: string | undefined): Promise<void> {
  if (!token) return;
  await db.query('delete from sessions where token_hash = $1', [sha256Hex(token)]);
}
