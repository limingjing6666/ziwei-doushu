"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/ui/cn";

const inputClasses =
  "h-11 w-full rounded-sm border border-line/25 bg-surface px-3 text-[15px] text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-cinnabar";

type Mode = "login" | "register" | "reset";

// 登录页双模式：日常用邮箱+密码登录；注册用邮箱验证码验证后设置密码（二次确认）；
// 忘记密码与老用户（无密码）走验证码重置。风格沿用宣纸·墨线·朱砂。
export function LoginForm() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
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

  function switchMode(next: Mode) {
    setMode(next);
    setError("");
    setMessage("");
    setPassword("");
    setConfirmPassword("");
  }

  async function post(path: string, body: Record<string, string>) {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data.error || "请求失败，请稍后重试。") as Error & { code?: string };
      err.code = data.code;
      throw err;
    }
    return data;
  }

  // 发码/提交时后端明示注册状态：已注册切登录、未注册切注册，邮箱保留。
  function handleAuthStateError(err: unknown): boolean {
    const code = (err as { code?: string } | null)?.code;
    if (code === "EMAIL_ALREADY_REGISTERED") {
      switchMode("login");
      setError("该邮箱已注册，请登录或重置密码。");
      return true;
    }
    if (code === "EMAIL_NOT_REGISTERED") {
      switchMode("register");
      setError("该邮箱未注册，请先注册。");
      return true;
    }
    return false;
  }

  async function sendCode() {
    setBusy(true); setError(""); setMessage("");
    try {
      const data = await post("/api/auth/send-code", { email, purpose: mode === "reset" ? "reset" : "register" });
      setSent(true);
      setCountdown(60);
      setMessage(data.message || "验证码已发送，请查收邮箱。");
    } catch (err) {
      if (!handleAuthStateError(err)) {
        setError(err instanceof Error ? err.message : "发送失败，请稍后重试。");
      }
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(""); setMessage("");
    if (mode !== "login") {
      if (password.length < 8) {
        setError("密码至少 8 位，请重新设置。");
        return;
      }
      if (password !== confirmPassword) {
        setError("两次输入的密码不一致，请检查后重试。");
        return;
      }
    }
    setBusy(true);
    try {
      if (mode === "login") {
        await post("/api/auth/login", { email, password });
      } else if (mode === "register") {
        await post("/api/auth/register", { email, code, password, confirmPassword });
      } else {
        await post("/api/auth/reset-password", { email, code, password, confirmPassword });
      }
      router.push("/");
      router.refresh();
    } catch (err) {
      if (!handleAuthStateError(err)) {
        setError(err instanceof Error ? err.message : "操作失败，请稍后重试。");
      }
    } finally {
      setBusy(false);
    }
  }

  const submitDisabled = busy || !email
    || (mode === "login" ? !password : code.length !== 6 || !password || !confirmPassword);
  const submitLabel = mode === "login" ? "登录" : mode === "register" ? "注册并登录" : "重置密码并登录";

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <div className="grid grid-cols-2 rounded-sm border border-line/20 p-1" role="tablist" aria-label="登录或注册">
        {(["login", "register"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={mode === tab || (tab === "login" && mode === "reset")}
            onClick={() => switchMode(tab)}
            className={cn(
              "h-9 rounded-sm text-sm transition-colors",
              mode === tab || (tab === "login" && mode === "reset")
                ? "bg-cinnabar-fill font-medium text-paper-fixed"
                : "text-ink-2 hover:bg-surface-2 hover:text-ink",
            )}
          >
            {tab === "login" ? "登录" : "注册"}
          </button>
        ))}
      </div>

      {mode === "reset" ? (
        <p className="text-sm text-ink-2">
          忘记密码，或以前用验证码登录、还没设过密码？验证邮箱后重新设置密码即可。
        </p>
      ) : null}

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

      {mode !== "login" ? (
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
      ) : null}

      <label className="grid gap-1.5 text-sm text-ink-2">
        {mode === "reset" ? "新密码" : "密码"}
        <input
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          placeholder={mode === "login" ? "请输入密码" : "至少 8 位"}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className={inputClasses}
        />
        {mode !== "login" ? (
          <span className="text-[13px] text-ink-3">密码至少 8 位，建议字母与数字组合。</span>
        ) : null}
      </label>

      {mode !== "login" ? (
        <label className="grid gap-1.5 text-sm text-ink-2">
          再次确认密码
          <input
            type="password"
            autoComplete="new-password"
            placeholder="再输入一次密码"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            className={inputClasses}
          />
          {confirmPassword && confirmPassword !== password ? (
            <span className="text-[13px] text-cinnabar">两次输入的密码不一致。</span>
          ) : null}
        </label>
      ) : null}

      {message ? <p className="text-sm text-jade">{message}</p> : null}
      {error ? <p className="text-sm text-cinnabar">{error}</p> : null}

      <Button type="submit" size="lg" disabled={submitDisabled}>
        {busy ? "请稍候…" : submitLabel}
      </Button>

      {mode === "login" ? (
        <div className="flex items-center justify-between text-[13px]">
          <button type="button" className="text-cinnabar underline-offset-4 hover:underline" onClick={() => switchMode("reset")}>
            忘记密码 / 验证码重置
          </button>
          <button type="button" className="text-ink-3 underline-offset-4 hover:underline" onClick={() => switchMode("register")}>
            还没有账号？注册
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="justify-self-start text-[13px] text-ink-3 underline-offset-4 hover:underline"
          onClick={() => switchMode("login")}
        >
          已有账号？直接登录
        </button>
      )}

      <p className="text-[13px] leading-relaxed text-ink-3">
        登录仅用于保存你的使用记录，排盘与解读仍仅供传统文化学习参考。
      </p>
    </form>
  );
}
