import { randomUUID } from 'node:crypto';
import type { Queryable } from '../visitlog';
import { ensureAuthSchema } from './db';
import { sendLoginCode } from './mail';
import {
  AuthError, CODE_DAILY_PER_EMAIL, CODE_DAILY_PER_IP, CODE_MAX_ATTEMPTS,
  CODE_MINUTE_PER_IP, CODE_RESEND_MS, CODE_TTL_MS, SESSION_TTL_MS,
  LOGIN_FAILURE_WINDOW_MS, LOGIN_MAX_FAILURES_PER_EMAIL,
  LOGIN_MAX_FAILURES_PER_EMAIL_IP, LOGIN_MAX_FAILURES_PER_IP,
  codeMatches, generateCode, generateSessionToken, hashCode, hashPassword,
  hashToken, validateNewPassword, verifyPassword,
} from './core';

export interface AuthUser { id: string; email: string; createdAt: string; hasPassword: boolean }
type SendMail = (email: string, code: string) => Promise<void>;

function toAuthUser(row: { id: string; email: string; created_at: unknown; password_hash?: string | null }): AuthUser {
  return {
    id: row.id, email: row.email,
    createdAt: new Date(row.created_at as string).toISOString(),
    hasPassword: Boolean(row.password_hash),
  };
}

export type CodePurpose = 'register' | 'reset';

// 发送验证码。按用途明示注册状态（站长要求的一致体验）：
// 注册时已设密码的邮箱直接提示去登录/重置、不发码；无密码老用户放行补设；
// 重置时未注册邮箱提示先注册、不发码。登录接口的统一错误话术不受影响。
export async function requestLoginCode(
  db: Queryable, email: string, ipHash: string,
  send: SendMail = sendLoginCode, now = Date.now(), purpose: CodePurpose = 'register',
): Promise<void> {
  await ensureAuthSchema(db);
  const existing = (await db.query(
    'SELECT password_hash FROM users WHERE email = $1', [email],
  )).rows[0];
  if (purpose === 'register' && existing?.password_hash) {
    throw new AuthError(409, '该邮箱已注册，请登录或重置密码。', 'EMAIL_ALREADY_REGISTERED');
  }
  if (purpose === 'reset' && !existing) {
    throw new AuthError(404, '该邮箱未注册，请先注册。', 'EMAIL_NOT_REGISTERED');
  }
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

// 校验并消费验证码（一次性）。失败计数与上限沿用验证码登录时期的规则。
async function consumeCode(db: Queryable, email: string, code: string, now: number): Promise<void> {
  if (!/^\d{6}$/.test(code)) throw new AuthError(400, '请输入 6 位数字验证码。');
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
}

async function createSession(db: Queryable, userId: string, now: number): Promise<string> {
  const token = generateSessionToken();
  await db.query(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at) VALUES ($1,$2,$3,$4,$3)',
    [hashToken(token), userId, new Date(now), new Date(now + SESSION_TTL_MS)],
  );
  // 顺手清理过期会话与旧验证码，避免表无限增长。
  await db.query('DELETE FROM sessions WHERE expires_at <= $1', [new Date(now)]);
  await db.query('DELETE FROM email_codes WHERE created_at < $1', [new Date(now - 86400000)]);
  return token;
}

// 验证码验证 + 设置密码的共用路径（注册与重置仅差对已有密码账号的态度）。
// 密码先校验再消费验证码，填错密码不会把验证码作废。
async function setPasswordWithCode(
  db: Queryable, email: string, code: string,
  password: unknown, confirmPassword: unknown,
  mode: 'register' | 'reset', now: number,
): Promise<{ user: AuthUser; token: string }> {
  const validPassword = validateNewPassword(password, confirmPassword);
  await ensureAuthSchema(db);
  // 注册状态检查提前到消费验证码之前，已注册/未注册都不白白消耗验证码。
  const existing = (await db.query(
    'SELECT id, email, created_at, password_hash FROM users WHERE email = $1', [email],
  )).rows[0];
  if (mode === 'register' && existing?.password_hash) {
    throw new AuthError(409, '该邮箱已注册，请登录或重置密码。', 'EMAIL_ALREADY_REGISTERED');
  }
  if (mode === 'reset' && !existing) {
    throw new AuthError(404, '该邮箱未注册，请先注册。', 'EMAIL_NOT_REGISTERED');
  }
  await consumeCode(db, email, code, now);
  const passwordHash = await hashPassword(validPassword);
  const user = (await db.query(
    `INSERT INTO users (id, email, password_hash, last_login_at) VALUES ($1,$2,$3,$4)
     ON CONFLICT (email) DO UPDATE
       SET password_hash = EXCLUDED.password_hash, last_login_at = EXCLUDED.last_login_at
     RETURNING id, email, created_at, password_hash`,
    [randomUUID(), email, passwordHash, new Date(now)],
  )).rows[0];
  if (mode === 'reset') {
    // 重置密码后旧会话全部失效，防旧设备/被盗会话继续可用。
    await db.query('DELETE FROM sessions WHERE user_id = $1', [user.id]);
  }
  const token = await createSession(db, user.id, now);
  return { user: toAuthUser(user), token };
}

// 注册：邮箱验证码验证 + 设置密码（二次确认），成功自动登录。
// 验证码时代的老用户（无密码）走注册流程即为其补设密码。
export async function registerWithCode(
  db: Queryable, email: string, code: string,
  password: unknown, confirmPassword: unknown, now = Date.now(),
): Promise<{ user: AuthUser; token: string }> {
  return setPasswordWithCode(db, email, code, password, confirmPassword, 'register', now);
}

// 忘记密码 / 老用户补设密码：验证码验证后重置（二次确认），成功自动登录。
export async function resetPasswordWithCode(
  db: Queryable, email: string, code: string,
  password: unknown, confirmPassword: unknown, now = Date.now(),
): Promise<{ user: AuthUser; token: string }> {
  return setPasswordWithCode(db, email, code, password, confirmPassword, 'reset', now);
}

// 密码登录。失败限流按邮箱、IP、邮箱+IP 三个维度统计 15 分钟窗口；
// 错误提示统一，不泄露邮箱是否注册、是否已设密码。
export async function loginWithPassword(
  db: Queryable, email: string, password: unknown, ipHash: string, now = Date.now(),
): Promise<{ user: AuthUser; token: string }> {
  await ensureAuthSchema(db);
  const failures = (await db.query(
    `SELECT
       count(*) FILTER (WHERE email = $1 AND ip_hash = $2)::int AS pair_failures,
       count(*) FILTER (WHERE email = $1)::int AS email_failures,
       count(*) FILTER (WHERE ip_hash = $2)::int AS ip_failures
     FROM login_attempts
     WHERE success = false AND created_at > $3 AND (email = $1 OR ip_hash = $2)`,
    [email, ipHash, new Date(now - LOGIN_FAILURE_WINDOW_MS)],
  )).rows[0];
  if (failures.pair_failures >= LOGIN_MAX_FAILURES_PER_EMAIL_IP
    || failures.email_failures >= LOGIN_MAX_FAILURES_PER_EMAIL
    || failures.ip_failures >= LOGIN_MAX_FAILURES_PER_IP) {
    throw new AuthError(429, '登录尝试次数过多，请 15 分钟后再试，或用验证码重置密码。');
  }
  const candidate = typeof password === 'string' ? password : '';
  const row = (await db.query(
    'SELECT id, email, created_at, password_hash FROM users WHERE email = $1', [email],
  )).rows[0];
  const ok = candidate.length > 0 && candidate.length <= 1024
    && await verifyPassword(candidate, row?.password_hash ?? null);
  await db.query(
    'INSERT INTO login_attempts (email, ip_hash, success, created_at) VALUES ($1,$2,$3,$4)',
    [email, ipHash, ok, new Date(now)],
  );
  await db.query('DELETE FROM login_attempts WHERE created_at < $1', [new Date(now - 86400000)]);
  if (!ok || !row) {
    throw new AuthError(401, '邮箱或密码不正确，请检查后重试。');
  }
  await db.query('UPDATE users SET last_login_at = $2 WHERE id = $1', [row.id, new Date(now)]);
  const token = await createSession(db, row.id, now);
  return { user: toAuthUser(row), token };
}

export async function currentUser(db: Queryable, token: string | null, now = Date.now()): Promise<AuthUser | null> {
  if (!token) return null;
  await ensureAuthSchema(db);
  const rows = (await db.query(
    `SELECT u.id, u.email, u.created_at, u.password_hash FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > $2`,
    [hashToken(token), new Date(now)],
  )).rows;
  if (!rows[0]) return null;
  await db.query('UPDATE sessions SET last_seen_at = $2 WHERE token_hash = $1', [hashToken(token), new Date(now)]);
  return toAuthUser(rows[0]);
}

export async function logout(db: Queryable, token: string | null): Promise<void> {
  if (!token) return;
  await ensureAuthSchema(db);
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
}
