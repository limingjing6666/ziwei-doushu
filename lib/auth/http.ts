import { checkOrigin } from '../ai/rate-limit';
import { AiError } from '../ai/input';
import { AuthError } from './core';

// 登录接口共用：来源检查（复用 AI 接口白名单）+ JSON 体解析 + 统一错误响应。
export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  checkOrigin(request);
  const text = await request.text();
  if (text.length > 4096) throw new AuthError(413, '请求内容过大。');
  try {
    const body = JSON.parse(text || '{}');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body as Record<string, unknown>;
  } catch {
    throw new AuthError(400, '请求格式不正确。');
  }
}

export function authErrorResponse(error: unknown): Response {
  if (error instanceof AuthError || error instanceof AiError) {
    const code = error instanceof AuthError ? error.code : undefined;
    return Response.json({ error: error.message, ...(code ? { code } : {}) }, { status: error.status });
  }
  return Response.json({ error: '登录服务暂时不可用，请稍后重试。' }, { status: 503 });
}
