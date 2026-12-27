import { authDatabase } from '@/lib/auth/db';
import { loginWithPassword } from '@/lib/auth/service';
import { hashIp, normalizeEmail, sessionCookieHeader } from '@/lib/auth/core';
import { authErrorResponse, readJsonBody } from '@/lib/auth/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 密码登录（日常登录方式）。失败限流与防枚举在 service 层处理。
export async function POST(request: Request) {
  try {
    const body = await readJsonBody(request);
    const email = normalizeEmail(body.email);
    const { user, token } = await loginWithPassword(
      authDatabase(), email, body.password, hashIp(request),
    );
    return Response.json(
      { ok: true, user },
      { headers: { 'Set-Cookie': sessionCookieHeader(token) } },
    );
  } catch (error) {
    return authErrorResponse(error);
  }
}
