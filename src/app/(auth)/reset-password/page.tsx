import type { Metadata } from "next";
import { ResetPasswordForm } from "@/features/auth/components/ResetPasswordForm";

export const metadata: Metadata = {
  title: "Đặt lại mật khẩu",
};

interface ResetPasswordPageProps {
  searchParams: Promise<{ email?: string; code?: string }>;
}

export default async function ResetPasswordPage({ searchParams }: ResetPasswordPageProps) {
  const params = await searchParams;
  const initialCode = (params.code ?? "").replace(/\D/g, "").slice(0, 6);
  return <ResetPasswordForm initialEmail={params.email ?? ""} initialCode={initialCode} />;
}
