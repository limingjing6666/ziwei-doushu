import { pageMetadata } from "@/lib/brand";
import { LoginForm } from "@/components/auth/LoginForm";

export const metadata = pageMetadata("登录", "使用邮箱验证码登录天机盘。", "/login");

export default function LoginPage() {
  return (
    <div className="container-page py-14">
      <div className="mx-auto max-w-md rounded-md border border-line/15 bg-surface p-7 shadow-pop">
        <h1 className="text-2xl">登录天机盘</h1>
        <p className="mb-6 mt-2 text-sm text-ink-3">
          输入邮箱获取验证码，无需设置密码。
        </p>
        <LoginForm />
      </div>
    </div>
  );
}
