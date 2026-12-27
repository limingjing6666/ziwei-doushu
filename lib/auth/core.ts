import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

// 账号核心常量与纯函数。验证码、密码与会话令牌都只以哈希形式落库。
export const CODE_TTL_MS = 10 * 60 * 1000; // 验证码 10 分钟有效
export const CODE_RESEND_MS = 60 * 1000; // 同邮箱 60 秒内不可重发
export const CODE_MAX_ATTEMPTS = 5; // 单个验证码最多尝试 5 次
export const CODE_DAILY_PER_EMAIL = 10; // 同邮箱每日最多发送 10 次
export const CODE_MINUTE_PER_IP = 5; // 同 IP 每分钟最多发送 5 次
export const CODE_DAILY_PER_IP = 50; // 同 IP 每日最多发送 50 次
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 登录态 30 天
export const SESSION_COOKIE = 'tjp_session';
export const PASSWORD_MIN_LENGTH = 8; // 密码至少 8 位
export const PASSWORD_MAX_LENGTH = 128;
export const LOGIN_FAILURE_WINDOW_MS = 15 * 60 * 1000; // 密码登录失败统计窗口
export const LOGIN_MAX_FAILURES_PER_EMAIL_IP = 5; // 同邮箱+同 IP 15 分钟内失败上限
export const LOGIN_MAX_FAILURES_PER_EMAIL = 10; // 同邮箱 15 分钟内失败上限（防分布式爆破）
export const LOGIN_MAX_FAILURES_PER_IP = 30; // 同 IP 15 分钟内失败上限（防撞库）

export class AuthError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message); this.status = status; this.code = code;
  }
}

export function normalizeEmail(raw: unknown): string {
  if (typeof raw !== 'string') throw new AuthError(400, '请输入邮箱地址。');
  const email = raw.trim().toLowerCase();
  // 宽松校验：本地部分 + @ + 含点的域名；不追求 RFC 全集，投递失败由发信服务兜底。
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AuthError(400, '邮箱格式不正确，请检查后重试。');
  }
  return email;
}

export function generateCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

function authSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new AuthError(503, '登录服务尚未配置完成，请稍后再试。');
  }
  return secret;
}

// 验证码哈希绑定邮箱，防跨邮箱重放；密钥只从环境变量读取。
export function hashCode(email: string, code: string): string {
  return createHmac('sha256', authSecret()).update(`${email}:${code}`).digest('hex');
}

export function codeMatches(email: string, code: string, storedHash: string): boolean {
  const a = Buffer.from(hashCode(email, code), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function hashIp(request: Request): string {
  const ip = (request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || request.headers.get('x-real-ip') || 'unknown').slice(0, 200);
  return createHash('sha256').update(ip).digest('hex').slice(0, 32);
}

export function sessionCookieHeader(token: string, maxAgeSeconds = SESSION_TTL_MS / 1000): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export function readSessionToken(request: Request): string | null {
  const cookie = request.headers.get('cookie') || '';
  for (const part of cookie.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) return rest.join('=') || null;
  }
  return null;
}

// 设置/重置密码前的校验：长度 + 二次确认。前端也会拦，这里是后端兜底，
// 且必须在消耗验证码之前调用，避免密码填错把验证码作废。
export function validateNewPassword(password: unknown, confirmPassword: unknown): string {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) {
    throw new AuthError(400, `密码至少 ${PASSWORD_MIN_LENGTH} 位，请重新设置。`);
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    throw new AuthError(400, `密码不能超过 ${PASSWORD_MAX_LENGTH} 位，请重新设置。`);
  }
  if (typeof confirmPassword !== 'string' || confirmPassword !== password) {
    throw new AuthError(400, '两次输入的密码不一致，请检查后重试。');
  }
  return password;
}

// 密码哈希：Node 内置 scrypt 加随机盐，不引入新依赖。
// 存储格式 scrypt$N$r$p$salt(base64)$hash(base64)，参数随哈希保存便于日后升级。
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

function scryptAsync(password: string, salt: Buffer, keylen: number, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, { N: n, r, p, maxmem: 128 * 1024 * 1024 }, (error, derived) => {
      if (error) reject(error); else resolve(derived);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN, SCRYPT_N, SCRYPT_R, SCRYPT_P);
  return ['scrypt', SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString('base64'), derived.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) {
    // 无密码账号/不存在的邮箱也跑一次同等成本的哈希，避免响应时间泄露账号状态。
    await hashPassword(password).catch(() => {});
    return false;
  }
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const n = Number(parts[1]); const r = Number(parts[2]); const p = Number(parts[3]);
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)
    || n < 1024 || n > 1048576 || r < 1 || r > 32 || p < 1 || p > 16) return false;
  let salt: Buffer; let expected: Buffer;
  try {
    salt = Buffer.from(parts[4], 'base64');
    expected = Buffer.from(parts[5], 'base64');
  } catch { return false; }
  if (salt.length === 0 || expected.length === 0 || expected.length > 256) return false;
  try {
    const derived = await scryptAsync(password, salt, expected.length, n, r, p);
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch { return false; }
}
