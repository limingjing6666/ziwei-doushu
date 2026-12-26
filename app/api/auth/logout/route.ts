import { authDatabase } from '@/lib/auth/db';
import { logout } from '@/lib/auth/service';
import { readSessionToken, sessionCookieHeader } from '@/lib/auth/core';
import { authErrorResponse, readJsonBody } from '@/lib/auth/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    await readJsonBody(request);
    await logout(authDatabase(), readSessionToken(request));
    return Response.json(
      { ok: true },
      { headers: { 'Set-Cookie': sessionCookieHeader('', 0) } },
    );
  } catch (error) {
    return authErrorResponse(error);
  }
}
