import { authDatabase } from '@/lib/auth/db';
import { requestLoginCode } from '@/lib/auth/service';
import { hashIp, normalizeEmail } from '@/lib/auth/core';
import { authErrorResponse, readJsonBody } from '@/lib/auth/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = await readJsonBody(request);
    const email = normalizeEmail(body.email);
    await requestLoginCode(authDatabase(), email, hashIp(request));
    // 防枚举：不暴露邮箱是否已注册，统一话术。
    return Response.json({ ok: true, message: '验证码已发送，请查收邮箱（10 分钟内有效）。' });
  } catch (error) {
    return authErrorResponse(error);
  }
}
