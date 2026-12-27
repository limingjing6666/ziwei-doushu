"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { buttonClasses } from "@/components/ui/Button";

// 页眉登录入口：未登录显示「登录」，已登录显示邮箱与退出。
export function AuthNav() {
  const pathname = usePathname();
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me")
      .then((response) => response.json())
      .then((data) => { if (!cancelled) { setEmail(data.user?.email ?? null); setLoaded(true); } })
      .catch(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
  }, [pathname]);

  if (!loaded) return null;
  if (!email) {
    return (
      <Link href="/login" className={buttonClasses("ghost", "sm")}>
        登录
      </Link>
    );
  }
  return (
    <span className="flex items-center gap-1">
      <span className="hidden max-w-36 truncate text-[13px] text-ink-3 sm:block">{email}</span>
      <button
        type="button"
        className={buttonClasses("ghost", "sm")}
        onClick={async () => {
          await fetch("/api/auth/logout", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
          }).catch(() => {});
          setEmail(null);
          router.refresh();
        }}
      >
        退出
      </button>
    </span>
  );
}
