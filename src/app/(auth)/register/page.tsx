import type { Metadata } from "next";
import { RegisterForm } from "@/features/auth/components/RegisterForm";

export const metadata: Metadata = {
  title: "Đăng ký tài khoản",
};

interface RegisterPageProps {
  searchParams: Promise<{ redirect?: string; next?: string }>;
}

export default async function RegisterPage({ searchParams }: RegisterPageProps) {
  const params = await searchParams;
  return <RegisterForm redirectTo={params.redirect ?? params.next} />;
}
