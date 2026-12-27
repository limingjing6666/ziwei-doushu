import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

// 邮箱验证码登录的核心常量与纯函数。验证码与会话令牌都只以哈希形式落库。
export const CODE_TTL_MS = 10 * 60 * 1000; // 验证码 10 分钟有效
export const CODE_RESEND_MS = 60 * 1000; // 同邮箱 60 秒内不可重发
export const CODE_MAX_ATTEMPTS = 5; // 单个验证码最多尝试 5 次
export const CODE_DAILY_PER_EMAIL = 10; // 同邮箱每日最多发送 10 次
export const CODE_MINUTE_PER_IP = 5; // 同 IP 每分钟最多发送 5 次
export const CODE_DAILY_PER_IP = 50; // 同 IP 每日最多发送 50 次
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 登录态 30 天
export const SESSION_COOKIE = 'tjp_session';

export class AuthError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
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
