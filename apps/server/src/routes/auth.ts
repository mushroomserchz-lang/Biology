import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context';
import {
  OAUTH_STATE_COOKIE,
  SESSION_COOKIE,
  createSession,
  deleteSession,
  getRequestUser,
  oauthStateCookieOptions,
  randomToken,
  sessionCookieOptions,
} from '../lib/auth';

let lastSessionCleanup = 0;

export function registerAuthRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/auth/github', async (_req, reply) => {
    if (!ctx.oauthConfigured) {
      return reply.code(503).send({
        error: 'oauth_not_configured',
        message: 'GitHub 登录尚未配置，请设置 GITHUB_CLIENT_ID 与 GITHUB_CLIENT_SECRET。游客模式不受影响。',
      });
    }
    const state = randomToken(24);
    reply.setCookie(OAUTH_STATE_COOKIE, state, oauthStateCookieOptions(ctx.secureCookies));
    const clientId = ctx.env.GITHUB_CLIENT_ID as string;
    const redirectUri = `${ctx.appOrigin}/api/auth/github/callback`;
    const authorizeUrl =
      `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(clientId)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}&scope=read:user&state=${encodeURIComponent(state)}`;
    return reply.code(302).redirect(authorizeUrl);
  });

  app.get('/api/auth/github/callback', async (req, reply) => {
    const query = (req.query ?? {}) as { code?: unknown; state?: unknown };
    const state = typeof query.state === 'string' ? query.state : '';
    const code = typeof query.code === 'string' ? query.code : '';
    const cookieState = req.cookies[OAUTH_STATE_COOKIE];

    if (!state || !cookieState || state !== cookieState) {
      reply.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });
      return reply.code(400).send({
        error: 'invalid_oauth_state',
        message: 'OAuth state 校验失败或已过期，请重新发起登录。',
      });
    }

    if (!ctx.oauthConfigured || !code) {
      reply.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });
      return reply.code(302).redirect(`${ctx.appOrigin}/?login=error`);
    }

    const clientId = ctx.env.GITHUB_CLIENT_ID as string;
    const clientSecret = ctx.env.GITHUB_CLIENT_SECRET as string;
    const redirectUri = `${ctx.appOrigin}/api/auth/github/callback`;
    const loginError = () => {
      reply.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });
      return reply.code(302).redirect(`${ctx.appOrigin}/?login=error`);
    };

    try {
      const tokenResponse = await ctx.fetchImpl('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
          state,
        }).toString(),
      });

      if (!tokenResponse.ok) return loginError();
      const tokenData = (await tokenResponse.json().catch(() => null)) as {
        access_token?: unknown;
      } | null;
      const accessToken = tokenData?.access_token;
      if (typeof accessToken !== 'string' || !accessToken) return loginError();

      const userResponse = await ctx.fetchImpl('https://api.github.com/user', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'User-Agent': 'biology-evolution-sandbox',
          Accept: 'application/vnd.github+json',
        },
      });
      if (!userResponse.ok) return loginError();

      const ghUser = (await userResponse.json().catch(() => null)) as {
        id?: unknown;
        login?: unknown;
        avatar_url?: unknown;
      } | null;
      if (!ghUser || (typeof ghUser.id !== 'number' && typeof ghUser.id !== 'string') || typeof ghUser.login !== 'string' || !ghUser.login) {
        return loginError();
      }

      const githubId = String(ghUser.id);
      const username = ghUser.login;
      const avatarUrl = typeof ghUser.avatar_url === 'string' && ghUser.avatar_url ? ghUser.avatar_url : null;

      const rows = await ctx.db.query(
        `insert into users (id, github_id, username, avatar_url, created_at)
         values ($1, $2, $3, $4, now())
         on conflict (github_id) do update set username = excluded.username, avatar_url = excluded.avatar_url
         returning id, github_id, username, avatar_url, created_at`,
        [crypto.randomUUID(), githubId, username, avatarUrl],
      );
      const userRow = rows[0];
      if (!userRow) return loginError();

      const token = await createSession(ctx.db, String(userRow.id));
      reply.setCookie(SESSION_COOKIE, token, sessionCookieOptions(ctx.secureCookies));
      reply.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });
      return reply.code(302).redirect(`${ctx.appOrigin}/?login=success`);
    } catch {
      return loginError();
    }
  });

  app.get('/api/auth/session', async (req, reply) => {
    const user = await getRequestUser(req, ctx.db);
    if (Date.now() - lastSessionCleanup > 10 * 60 * 1000) {
      lastSessionCleanup = Date.now();
      void ctx.db.query('delete from sessions where expires_at < now()').catch(() => undefined);
    }
    return reply.send({
      user,
      oauthConfigured: ctx.oauthConfigured,
      cloudEnabled: true,
    });
  });

  app.post('/api/auth/logout', async (req, reply) => {
    await deleteSession(ctx.db, req.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.send({ ok: true });
  });
}
