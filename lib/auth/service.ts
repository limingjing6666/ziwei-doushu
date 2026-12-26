import { randomUUID } from 'node:crypto';
import type { Queryable } from '../visitlog';
import { ensureAuthSchema } from './db';
import { sendLoginCode } from './mail';
import {
  AuthError, CODE_DAILY_PER_EMAIL, CODE_DAILY_PER_IP, CODE_MAX_ATTEMPTS,
  CODE_MINUTE_PER_IP, CODE_RESEND_MS, CODE_TTL_MS, SESSION_TTL_MS,
  codeMatches, generateCode, generateSessionToken, hashCode, hashToken,
} from './core';

export interface AuthUser { id: string; email: string; createdAt: string }
type SendMail = (email: string, code: string) => Promise<void>;

// 发送验证码。防枚举：无论邮箱是否已注册，行为与响应完全一致（登录即注册）。
export async function requestLoginCode(
  db: Queryable, email: string, ipHash: string,
  send: SendMail = sendLoginCode, now = Date.now(),
): Promise<void> {
  await ensureAuthSchema(db);
  const recent = await db.query(
    `SELECT
       count(*) FILTER (WHERE email = $1 AND created_at > $2)::int AS email_minute,
       count(*) FILTER (WHERE email = $1 AND created_at > $3)::int AS email_day,
       count(*) FILTER (WHERE ip_hash = $4 AND created_at > $2)::int AS ip_minute,
       count(*) FILTER (WHERE ip_hash = $4 AND created_at > $3)::int AS ip_day
     FROM email_codes WHERE created_at > $3`,
    [email, new Date(now - CODE_RESEND_MS), new Date(now - 86400000), ipHash],
  );
  const c = recent.rows[0];
  if (c.email_minute > 0) throw new AuthError(429, '验证码已发送，请 60 秒后再试。');
  if (c.email_day >= CODE_DAILY_PER_EMAIL) throw new AuthError(429, '该邮箱今日发送次数已达上限，请明天再试。');
  if (c.ip_minute >= CODE_MINUTE_PER_IP || c.ip_day >= CODE_DAILY_PER_IP) {
    throw new AuthError(429, '请求太频繁，请稍后再试。');
  }
  const code = generateCode();
  await db.query(
    'INSERT INTO email_codes (email, code_hash, ip_hash, created_at, expires_at) VALUES ($1,$2,$3,$4,$5)',
    [email, hashCode(email, code), ipHash, new Date(now), new Date(now + CODE_TTL_MS)],
  );
  try {
    await send(email, code);
  } catch (error) {
    // 发信失败则作废该验证码，避免用户拿不到码却被 60 秒重发限制挡住。
    await db.query('UPDATE email_codes SET consumed_at = $2 WHERE email = $1 AND consumed_at IS NULL', [email, new Date(now)]);
    throw error;
  }
}

// 校验验证码并登录（新邮箱自动建号）。返回会话令牌原文，只经 HttpOnly cookie 下发。
export async function verifyLoginCode(
  db: Queryable, email: string, code: string, now = Date.now(),
): Promise<{ user: AuthUser; token: string }> {
  if (!/^\d{6}$/.test(code)) throw new AuthError(400, '请输入 6 位数字验证码。');
  await ensureAuthSchema(db);
  const rows = (await db.query(
    `SELECT id, code_hash, attempts, expires_at FROM email_codes
     WHERE email = $1 AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1`,
    [email],
  )).rows;
  const row = rows[0];
  if (!row || new Date(row.expires_at).getTime() <= now) {
    throw new AuthError(400, '验证码已过期，请重新获取。');
  }
  if (row.attempts >= CODE_MAX_ATTEMPTS) {
    throw new AuthError(429, '尝试次数过多，请重新获取验证码。');
  }
  if (!codeMatches(email, code, row.code_hash)) {
    await db.query('UPDATE email_codes SET attempts = attempts + 1 WHERE id = $1', [row.id]);
    throw new AuthError(400, '验证码不正确，请检查后重试。');
  }
  await db.query('UPDATE email_codes SET consumed_at = $2 WHERE id = $1', [row.id, new Date(now)]);
  const user = (await db.query(
    `INSERT INTO users (id, email, last_login_at) VALUES ($1,$2,$3)
     ON CONFLICT (email) DO UPDATE SET last_login_at = EXCLUDED.last_login_at
     RETURNING id, email, created_at`,
    [randomUUID(), email, new Date(now)],
  )).rows[0];
  const token = generateSessionToken();
  await db.query(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at) VALUES ($1,$2,$3,$4,$3)',
    [hashToken(token), user.id, new Date(now), new Date(now + SESSION_TTL_MS)],
  );
  // 顺手清理过期会话与旧验证码，避免表无限增长。
  await db.query('DELETE FROM sessions WHERE expires_at <= $1', [new Date(now)]);
  await db.query('DELETE FROM email_codes WHERE created_at < $1', [new Date(now - 86400000)]);
  return { user: { id: user.id, email: user.email, createdAt: new Date(user.created_at).toISOString() }, token };
}

export async function currentUser(db: Queryable, token: string | null, now = Date.now()): Promise<AuthUser | null> {
  if (!token) return null;
  await ensureAuthSchema(db);
  const rows = (await db.query(
    `SELECT u.id, u.email, u.created_at FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > $2`,
    [hashToken(token), new Date(now)],
  )).rows;
  if (!rows[0]) return null;
  await db.query('UPDATE sessions SET last_seen_at = $2 WHERE token_hash = $1', [hashToken(token), new Date(now)]);
  return { id: rows[0].id, email: rows[0].email, createdAt: new Date(rows[0].created_at).toISOString() };
}

export async function logout(db: Queryable, token: string | null): Promise<void> {
  if (!token) return;
  await ensureAuthSchema(db);
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
}
