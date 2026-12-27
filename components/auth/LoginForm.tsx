"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";

const inputClasses =
  "h-11 w-full rounded-sm border border-line/25 bg-surface px-3 text-[15px] text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-cinnabar";

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => setCountdown((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  async function post(path: string, body: Record<string, string>) {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "请求失败，请稍后重试。");
    return data;
  }

  async function sendCode() {
    setBusy(true); setError(""); setMessage("");
    try {
      const data = await post("/api/auth/send-code", { email });
      setSent(true);
      setCountdown(60);
      setMessage(data.message || "验证码已发送，请查收邮箱。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "发送失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setBusy(true); setError("");
    try {
      await post("/api/auth/verify", { email, code });
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      <label className="grid gap-1.5 text-sm text-ink-2">
        邮箱
        <input
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className={inputClasses}
        />
      </label>
      <label className="grid gap-1.5 text-sm text-ink-2">
        验证码
        <div className="flex gap-2">
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="6 位数字"
            maxLength={6}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
            className={inputClasses}
          />
          <Button
            variant="secondary"
            size="lg"
            className="shrink-0"
            disabled={busy || countdown > 0 || !email}
            onClick={sendCode}
          >
            {countdown > 0 ? `${countdown} 秒后重发` : sent ? "重新发送" : "发送验证码"}
          </Button>
        </div>
      </label>
      {message ? <p className="text-sm text-jade">{message}</p> : null}
      {error ? <p className="text-sm text-cinnabar">{error}</p> : null}
      <Button size="lg" disabled={busy || !email || code.length !== 6} onClick={verify}>
        登录
      </Button>
      <p className="text-[13px] leading-relaxed text-ink-3">
        未注册的邮箱验证后自动创建账号。登录仅用于保存你的使用记录，排盘与解读仍仅供传统文化学习参考。
      </p>
    </div>
  );
}
