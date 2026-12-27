import { authDatabase } from '@/lib/auth/db';
import { requestLoginCode, type CodePurpose } from '@/lib/auth/service';
import { AuthError, hashIp, normalizeEmail } from '@/lib/auth/core';
import { authErrorResponse, readJsonBody } from '@/lib/auth/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = await readJsonBody(request);
    const email = normalizeEmail(body.email);
    const purpose: CodePurpose = body.purpose === 'reset' ? 'reset'
      : body.purpose === 'register' || body.purpose === undefined ? 'register'
      : (() => { throw new AuthError(400, '验证码用途不正确。'); })();
    await requestLoginCode(authDatabase(), email, hashIp(request), undefined, Date.now(), purpose);
    return Response.json({ ok: true, message: '验证码已发送，请查收邮箱（10 分钟内有效）。' });
  } catch (error) {
    return authErrorResponse(error);
  }
}
