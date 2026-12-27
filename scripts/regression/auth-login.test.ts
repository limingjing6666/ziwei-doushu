import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import {
  requestLoginCode, registerWithCode, resetPasswordWithCode,
  loginWithPassword, currentUser, logout,
} from '../../lib/auth/service';
import {
  AuthError, hashCode, hashPassword, normalizeEmail,
  sessionCookieHeader, validateNewPassword, verifyPassword,
} from '../../lib/auth/core';

async function main() {
  process.env.AUTH_SECRET = 'test-secret-at-least-32-characters-long';
  const db = new PGlite();
  const sent: { email: string; code: string }[] = [];
  const send = async (email: string, code: string) => { sent.push({ email, code }); };
  const lastCode = (email: string) => [...sent].reverse().find((item) => item.email === email)!.code;
  const t0 = Date.now();
  const isStatus = (status: number) => (e: unknown) => e instanceof AuthError && e.status === status;

  // 邮箱规范化与格式校验
  assert.equal(normalizeEmail('  User@Example.COM '), 'user@example.com');
  assert.throws(() => normalizeEmail('not-an-email'), AuthError);

  // 密码校验：至少 8 位、二次确认一致
  assert.throws(() => validateNewPassword('short', 'short'), /至少 8 位/);
  assert.throws(() => validateNewPassword('long-enough-1', 'long-enough-2'), /不一致/);
  assert.equal(validateNewPassword('long-enough-1', 'long-enough-1'), 'long-enough-1');

  // scrypt 加盐哈希：格式、非明文、同密码两次哈希不同、校验对错
  const hash1 = await hashPassword('correct horse battery');
  const hash2 = await hashPassword('correct horse battery');
  assert.match(hash1, /^scrypt\$16384\$8\$1\$/);
  assert.notEqual(hash1, hash2);
  assert.ok(!hash1.includes('correct horse'));
  assert.equal(await verifyPassword('correct horse battery', hash1), true);
  assert.equal(await verifyPassword('wrong password', hash1), false);
  assert.equal(await verifyPassword('anything', null), false);
  assert.equal(await verifyPassword('anything', 'garbage'), false);

  // 发送验证码：只存哈希，不存明文；60 秒内重发被拒
  await requestLoginCode(db, 'user@example.com', 'ip-hash-1', send, t0);
  assert.match(lastCode('user@example.com'), /^\d{6}$/);
  const storedCode = (await db.query('SELECT code_hash FROM email_codes')).rows as { code_hash: string }[];
  assert.equal(storedCode[0].code_hash, hashCode('user@example.com', lastCode('user@example.com')));
  await assert.rejects(requestLoginCode(db, 'user@example.com', 'ip-hash-1', send, t0 + 1000), isStatus(429));

  // 注册：二次确认不一致 / 密码太短都被后端拦下，且不消耗验证码
  const regCode = lastCode('user@example.com');
  await assert.rejects(
    registerWithCode(db, 'user@example.com', regCode, 'password-123', 'password-456', t0 + 2000),
    /不一致/,
  );
  await assert.rejects(
    registerWithCode(db, 'user@example.com', regCode, 'short', 'short', t0 + 2000),
    /至少 8 位/,
  );
  // 错误验证码计数
  const wrongCode = regCode === '000000' ? '111111' : '000000';
  await assert.rejects(
    registerWithCode(db, 'user@example.com', wrongCode, 'password-123', 'password-123', t0 + 2500),
    AuthError,
  );
  // 同一验证码仍可完成注册，成功自动登录
  const registered = await registerWithCode(
    db, 'user@example.com', regCode, 'password-123', 'password-123', t0 + 3000,
  );
  assert.equal(registered.user.email, 'user@example.com');
  assert.equal(registered.user.hasPassword, true);
  assert.ok(registered.token.length >= 32);
  assert.equal((await currentUser(db, registered.token, t0 + 4000))?.email, 'user@example.com');
  const storedUser = (await db.query(
    'SELECT password_hash FROM users WHERE email = $1', ['user@example.com'],
  )).rows as { password_hash: string }[];
  assert.match(storedUser[0].password_hash, /^scrypt\$/);
  assert.ok(!storedUser[0].password_hash.includes('password-123'));

  // 验证码一次性：重复使用被拒
  await assert.rejects(
    resetPasswordWithCode(db, 'user@example.com', regCode, 'password-789', 'password-789', t0 + 5000),
    AuthError,
  );

  // 密码登录：成功 / 错密码 / 未注册邮箱，错误话术一致不泄露注册状态
  const loggedIn = await loginWithPassword(db, 'user@example.com', 'password-123', 'ip-hash-1', t0 + 6000);
  assert.equal(loggedIn.user.email, 'user@example.com');
  const wrongPasswordError = await loginWithPassword(db, 'user@example.com', 'password-999', 'ip-hash-1', t0 + 7000)
    .catch((e: unknown) => e);
  const unknownEmailError = await loginWithPassword(db, 'nobody@example.com', 'password-123', 'ip-hash-1', t0 + 7000)
    .catch((e: unknown) => e);
  assert.ok(wrongPasswordError instanceof AuthError && wrongPasswordError.status === 401);
  assert.ok(unknownEmailError instanceof AuthError && unknownEmailError.status === 401);
  assert.equal((wrongPasswordError as AuthError).message, (unknownEmailError as AuthError).message);

  // 已注册邮箱注册发码：发码前直接 409 提示登录/重置，且不发邮件
  const sentBeforeRegistered = sent.length;
  const alreadyRegisteredError = await requestLoginCode(
    db, 'user@example.com', 'ip-hash-1', send, t0 + 61000, 'register',
  ).catch((e: unknown) => e);
  assert.ok(alreadyRegisteredError instanceof AuthError && alreadyRegisteredError.status === 409);
  assert.equal((alreadyRegisteredError as AuthError).code, 'EMAIL_ALREADY_REGISTERED');
  assert.equal(sent.length, sentBeforeRegistered);
  // 已注册邮箱直接提交注册也被提前拦截，不消耗手头验证码（重置码随后仍可用，见下）

  // 忘记密码：验证码重置（二次确认不一致先拦且不消耗码），旧会话失效，旧密码失效
  await requestLoginCode(db, 'user@example.com', 'ip-hash-1', send, t0 + 122000, 'reset');
  const resetCode = lastCode('user@example.com');
  await assert.rejects(
    resetPasswordWithCode(db, 'user@example.com', resetCode, 'new-password-1', 'new-password-2', t0 + 123000),
    /不一致/,
  );
  const reset = await resetPasswordWithCode(
    db, 'user@example.com', resetCode, 'new-password-1', 'new-password-1', t0 + 124000,
  );
  assert.equal((await currentUser(db, reset.token, t0 + 125000))?.email, 'user@example.com');
  assert.equal(await currentUser(db, loggedIn.token, t0 + 125000), null);
  await assert.rejects(loginWithPassword(db, 'user@example.com', 'password-123', 'ip-hash-1', t0 + 126000), isStatus(401));
  const relogin = await loginWithPassword(db, 'user@example.com', 'new-password-1', 'ip-hash-1', t0 + 127000);
  assert.equal(relogin.user.hasPassword, true);

  // 老用户（验证码时代注册、无密码）：密码登录走不通，验证码设密码后可登录
  await db.query(
    'INSERT INTO users (id, email, password_hash, created_at) VALUES ($1,$2,NULL,$3)',
    ['legacy-user-id', 'legacy@example.com', new Date(t0)],
  );
  await assert.rejects(
    loginWithPassword(db, 'legacy@example.com', 'whatever-123', 'ip-hash-2', t0 + 128000),
    isStatus(401),
  );
  // 无密码老用户注册发码放行补设密码
  await requestLoginCode(db, 'legacy@example.com', 'ip-hash-2', send, t0 + 129000, 'register');
  const legacy = await resetPasswordWithCode(
    db, 'legacy@example.com', lastCode('legacy@example.com'), 'legacy-pass-1', 'legacy-pass-1', t0 + 130000,
  );
  assert.equal(legacy.user.hasPassword, true);
  assert.equal(
    (await loginWithPassword(db, 'legacy@example.com', 'legacy-pass-1', 'ip-hash-2', t0 + 131000)).user.email,
    'legacy@example.com',
  );

  // 未注册邮箱重置发码：直接提示先注册，不发邮件
  const sentBeforeUnregistered = sent.length;
  const notRegisteredError = await requestLoginCode(
    db, 'ghost@example.com', 'ip-hash-6', send, t0, 'reset',
  ).catch((e: unknown) => e);
  assert.ok(notRegisteredError instanceof AuthError && notRegisteredError.status === 404);
  assert.equal((notRegisteredError as AuthError).code, 'EMAIL_NOT_REGISTERED');
  assert.equal(sent.length, sentBeforeUnregistered);
  // 未注册邮箱直接走重置提交也被拦截，不变相建号
  await requestLoginCode(db, 'ghost@example.com', 'ip-hash-6', send, t0 + 1000, 'register');
  await assert.rejects(
    resetPasswordWithCode(db, 'ghost@example.com', lastCode('ghost@example.com'), 'ghost-pass-123', 'ghost-pass-123', t0 + 2000),
    isStatus(404),
  );
  assert.equal(
    ((await db.query('SELECT count(*)::int AS n FROM users WHERE email = $1', ['ghost@example.com'])).rows as { n: number }[])[0].n,
    0,
  );

  // 未注册邮箱 60 秒后可重发：旧码失效、新码可用
  await requestLoginCode(db, 'resend@example.com', 'ip-hash-7', send, t0, 'register');
  const oldResendCode = lastCode('resend@example.com');
  await requestLoginCode(db, 'resend@example.com', 'ip-hash-7', send, t0 + 61000, 'register');
  const newResendCode = lastCode('resend@example.com');
  if (oldResendCode !== newResendCode) {
    await assert.rejects(
      registerWithCode(db, 'resend@example.com', oldResendCode, 'resend-pass-1', 'resend-pass-1', t0 + 62000),
      AuthError,
    );
  }
  const resendRegistered = await registerWithCode(
    db, 'resend@example.com', newResendCode, 'resend-pass-1', 'resend-pass-1', t0 + 63000,
  );
  assert.equal(resendRegistered.user.email, 'resend@example.com');

  // 密码登录失败限流：同邮箱+IP 15 分钟内失败 5 次后，正确密码也被拒；窗口过后恢复
  await requestLoginCode(db, 'limited@example.com', 'ip-hash-3', send, t0);
  await registerWithCode(
    db, 'limited@example.com', lastCode('limited@example.com'), 'limited-pass-1', 'limited-pass-1', t0 + 1000,
  );
  for (let i = 0; i < 5; i++) {
    await assert.rejects(
      loginWithPassword(db, 'limited@example.com', 'wrong-pass-1', 'ip-hash-3', t0 + 2000 + i * 1000),
      isStatus(401),
    );
  }
  await assert.rejects(
    loginWithPassword(db, 'limited@example.com', 'limited-pass-1', 'ip-hash-3', t0 + 8000),
    isStatus(429),
  );
  const afterWindow = await loginWithPassword(
    db, 'limited@example.com', 'limited-pass-1', 'ip-hash-3', t0 + 16 * 60000,
  );
  assert.equal(afterWindow.user.email, 'limited@example.com');

  // 会话过期与登出
  assert.equal(await currentUser(db, 'bogus-token', t0 + 5000), null);
  assert.equal(await currentUser(db, relogin.token, t0 + 31 * 86400000), null);
  await logout(db, relogin.token);
  assert.equal(await currentUser(db, relogin.token, t0 + 128000), null);

  // 过期验证码被拒（10 分钟）
  await requestLoginCode(db, 'late@example.com', 'ip-hash-4', send, t0);
  await assert.rejects(
    registerWithCode(db, 'late@example.com', lastCode('late@example.com'), 'late-pass-123', 'late-pass-123', t0 + 11 * 60000),
    AuthError,
  );

  // 验证码尝试次数上限：5 次错误后正确码也被拒
  await requestLoginCode(db, 'brute@example.com', 'ip-hash-5', send, t0);
  const bruteCode = lastCode('brute@example.com');
  const bruteWrong = bruteCode === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) {
    await assert.rejects(
      registerWithCode(db, 'brute@example.com', bruteWrong, 'brute-pass-123', 'brute-pass-123', t0 + i * 1000),
      AuthError,
    );
  }
  await assert.rejects(
    registerWithCode(db, 'brute@example.com', bruteCode, 'brute-pass-123', 'brute-pass-123', t0 + 6000),
    isStatus(429),
  );

  // 同 IP 每分钟发送上限
  for (let i = 0; i < 5; i++) {
    await requestLoginCode(db, `ip${i}@example.com`, 'ip-hash-flood', send, t0);
  }
  await assert.rejects(requestLoginCode(db, 'ip9@example.com', 'ip-hash-flood', send, t0), isStatus(429));

  // Cookie 安全属性
  const cookie = sessionCookieHeader('token-value');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);

  console.log('auth-login.test.ts: all assertions passed');
}

main().catch((error) => { console.error(error); process.exit(1); });
