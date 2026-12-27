import { authDatabase } from '@/lib/auth/db';
import { registerWithCode } from '@/lib/auth/service';
import { normalizeEmail, sessionCookieHeader } from '@/lib/auth/core';
import { authErrorResponse, readJsonBody } from '@/lib/auth/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 注册：邮箱验证码验证 + 设置密码（二次确认），成功自动登录。
export async function POST(request: Request) {
  try {
    const body = await readJsonBody(request);
    const email = normalizeEmail(body.email);
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const { user, token } = await registerWithCode(
      authDatabase(), email, code, body.password, body.confirmPassword,
    );
    return Response.json(
      { ok: true, user },
      { headers: { 'Set-Cookie': sessionCookieHeader(token) } },
    );
  } catch (error) {
    return authErrorResponse(error);
  }
}
