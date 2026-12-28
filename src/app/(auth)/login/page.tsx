import type { Metadata } from "next";
import { LoginForm } from "@/features/auth/components/LoginForm";

export const metadata: Metadata = {
  title: "Đăng nhập",
};

interface LoginPageProps {
  searchParams: Promise<{ redirect?: string; next?: string; reset?: string; registered?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const notice =
    params.reset === "1"
      ? "Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới."
      : params.registered === "1"
        ? "Đăng ký và xác minh tài khoản thành công. Vui lòng đăng nhập."
        : undefined;

  return <LoginForm redirectTo={params.redirect ?? params.next} notice={notice} />;
}
