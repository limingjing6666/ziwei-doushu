import { authDatabase } from '@/lib/auth/db';
import { resetPasswordWithCode } from '@/lib/auth/service';
import { normalizeEmail, sessionCookieHeader } from '@/lib/auth/core';
import { authErrorResponse, readJsonBody } from '@/lib/auth/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 忘记密码 / 老用户补设密码：验证码验证后重置（二次确认），成功自动登录。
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
