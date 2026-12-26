import { authDatabase } from '@/lib/auth/db';
import { verifyLoginCode } from '@/lib/auth/service';
import { normalizeEmail, sessionCookieHeader } from '@/lib/auth/core';
import { authErrorResponse, readJsonBody } from '@/lib/auth/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = await readJsonBody(request);
    const email = normalizeEmail(body.email);
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const { user, token } = await verifyLoginCode(authDatabase(), email, code);
    return Response.json(
      { ok: true, user },
      { headers: { 'Set-Cookie': sessionCookieHeader(token) } },
    );
  } catch (error) {
    return authErrorResponse(error);
  }
}
