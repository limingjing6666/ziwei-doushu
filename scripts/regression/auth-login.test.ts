import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { requestLoginCode, verifyLoginCode, currentUser, logout } from '../../lib/auth/service';
import { AuthError, hashCode, normalizeEmail, sessionCookieHeader } from '../../lib/auth/core';

async function main() {
  process.env.AUTH_SECRET = 'test-secret-at-least-32-characters-long';
  const db = new PGlite();
  const sent: { email: string; code: string }[] = [];
  const send = async (email: string, code: string) => { sent.push({ email, code }); };
  const t0 = Date.now();

  // 邮箱规范化与格式校验
  assert.equal(normalizeEmail('  User@Example.COM '), 'user@example.com');
  assert.throws(() => normalizeEmail('not-an-email'), AuthError);

  // 发送验证码：只存哈希，不存明文
  await requestLoginCode(db, 'user@example.com', 'ip-hash-1', send, t0);
  assert.equal(sent.length, 1);
  assert.match(sent[0].code, /^\d{6}$/);
  const stored = (await db.query('SELECT code_hash FROM email_codes')).rows as { code_hash: string }[];
  assert.equal(stored[0].code_hash, hashCode('user@example.com', sent[0].code));
  assert.notEqual(stored[0].code_hash, sent[0].code);

  // 60 秒内重发被拒
  await assert.rejects(requestLoginCode(db, 'user@example.com', 'ip-hash-1', send, t0 + 1000),
    (e: unknown) => e instanceof AuthError && e.status === 429);

  // 错误验证码计数，正确验证码登录并自动建号
  const wrong = sent[0].code === '000000' ? '111111' : '000000';
  await assert.rejects(verifyLoginCode(db, 'user@example.com', wrong, t0 + 2000), AuthError);
  const { user, token } = await verifyLoginCode(db, 'user@example.com', sent[0].code, t0 + 3000);
  assert.equal(user.email, 'user@example.com');
  assert.ok(token.length >= 32);

  // 验证码一次性：重复使用被拒
  await assert.rejects(verifyLoginCode(db, 'user@example.com', sent[0].code, t0 + 4000), AuthError);

  // 会话：当前用户、过期、登出
  assert.equal((await currentUser(db, token, t0 + 5000))?.email, 'user@example.com');
  assert.equal(await currentUser(db, 'bogus-token', t0 + 5000), null);
  assert.equal(await currentUser(db, token, t0 + 31 * 86400000), null);
  await logout(db, token);
  assert.equal(await currentUser(db, token, t0 + 6000), null);

  // 过期验证码被拒（10 分钟）
  await requestLoginCode(db, 'late@example.com', 'ip-hash-2', send, t0);
  const lateCode = sent[sent.length - 1].code;
  await assert.rejects(verifyLoginCode(db, 'late@example.com', lateCode, t0 + 11 * 60000), AuthError);

  // 尝试次数上限：5 次错误后正确码也被拒
  await requestLoginCode(db, 'brute@example.com', 'ip-hash-3', send, t0);
  const bruteCode = sent[sent.length - 1].code;
  const bruteWrong = bruteCode === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) {
    await assert.rejects(verifyLoginCode(db, 'brute@example.com', bruteWrong, t0 + i * 1000), AuthError);
  }
  await assert.rejects(verifyLoginCode(db, 'brute@example.com', bruteCode, t0 + 6000),
    (e: unknown) => e instanceof AuthError && e.status === 429);

  // 同 IP 每分钟发送上限
  for (let i = 0; i < 5; i++) {
    await requestLoginCode(db, `ip${i}@example.com`, 'ip-hash-flood', send, t0);
  }
  await assert.rejects(requestLoginCode(db, 'ip9@example.com', 'ip-hash-flood', send, t0),
    (e: unknown) => e instanceof AuthError && e.status === 429);

  // Cookie 安全属性
  const cookie = sessionCookieHeader('token-value');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);

  console.log('auth-login.test.ts: all assertions passed');
}

main().catch((error) => { console.error(error); process.exit(1); });
