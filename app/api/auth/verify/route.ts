import { authDatabase } from '@/lib/auth/db';
import { resetPasswordWithCode } from '@/lib/auth/service';
import { normalizeEmail, sessionCookieHeader } from '@/lib/auth/core';
import { authErrorResponse, readJsonBody } from '@/lib/auth/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 兼容旧客户端：纯验证码登录已改为「验证码验证后设置/重置密码」，
// 必须同时提交 password 与 confirmPassword，行为同 /api/auth/reset-password。
export async function POST(request: Request) {
  try {
    const body = await readJsonBody(request);
    const email = normalizeEmail(body.email);
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const { user, token } = await resetPasswordWithCode(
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
