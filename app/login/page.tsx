import { pageMetadata } from "@/lib/brand";
import { LoginForm } from "@/components/auth/LoginForm";

export const metadata = pageMetadata("登录", "使用邮箱与密码登录天机盘；注册时以邮箱验证码验证并设置密码。", "/login");

export default function LoginPage() {
  return (
    <div className="container-page py-14">
      <div className="mx-auto max-w-md rounded-md border border-line/15 bg-surface p-7 shadow-pop">
        <h1 className="text-2xl">登录 / 注册天机盘</h1>
        <p className="mb-6 mt-2 text-sm text-ink-3">
          日常用邮箱与密码登录；首次注册先验证邮箱验证码，再设置密码。
        </p>
        <LoginForm />
      </div>
    </div>
  );
}
