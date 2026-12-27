import { AuthError } from './core';

// Resend REST API 发信。Key 只从环境变量 RESEND_API_KEY 读取，绝不硬编码。
// 发件地址默认 noreply@tianjipan.tech，可用 AUTH_EMAIL_FROM 覆盖（域名须先在 Resend 验证）。
export async function sendLoginCode(email: string, code: string): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new AuthError(503, '登录服务尚未配置完成，请稍后再试。');
  const from = process.env.AUTH_EMAIL_FROM || '天机盘 <noreply@tianjipan.tech>';
  const text = `你的天机盘验证码是 ${code}，10 分钟内有效，用于注册或重置密码。\n\n如非本人操作，请忽略本邮件。天机盘仅供传统文化学习参考。`;
  const html = `<div style="font-family:sans-serif;color:#1c1a16;line-height:1.7">
<p>你的天机盘验证码是（用于注册或重置密码）：</p>
<p style="font-size:28px;letter-spacing:6px;font-weight:600">${code}</p>
<p>10 分钟内有效。如非本人操作，请忽略本邮件。</p>
<p style="color:#6e675b;font-size:13px">天机盘 · 仅供传统文化学习参考</p></div>`;
  let response: Response;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [email], subject: '天机盘验证码', text, html }),
      signal: AbortSignal.timeout(10000), cache: 'no-store',
    });
  } catch {
    throw new AuthError(503, '验证码发送失败，请稍后重试。');
  }
  if (!response.ok) throw new AuthError(503, '验证码发送失败，请稍后重试。');
}
