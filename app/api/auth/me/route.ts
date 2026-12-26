import { authDatabase } from '@/lib/auth/db';
import { currentUser } from '@/lib/auth/service';
import { readSessionToken } from '@/lib/auth/core';
import { authErrorResponse } from '@/lib/auth/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const user = await currentUser(authDatabase(), readSessionToken(request));
    return Response.json({ user });
  } catch (error) {
    return authErrorResponse(error);
  }
}
