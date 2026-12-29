import type { Metadata } from "next";
import { VerifyEmailForm } from "@/features/auth/components/VerifyEmailForm";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = {
  title: "Xác minh email",
};

interface VerifyEmailPageProps {
  searchParams: Promise<{ email?: string; sent?: string; code?: string; redirect?: string }>;
}

export default async function VerifyEmailPage({ searchParams }: VerifyEmailPageProps) {
  const params = await searchParams;
  let initialEmail = params.email ?? "";

  if (!initialEmail) {
    try {
      const user = await getCurrentUser();
      if (user?.email) {
        initialEmail = user.email;
      }
    } catch {
      // Ignore if session cannot be resolved
    }
  }

  const initialCode = (params.code ?? "").replace(/\D/g, "").slice(0, 6);

  return (
    <VerifyEmailForm
      initialEmail={initialEmail}
      initialSent={params.sent === "1"}
      initialCode={initialCode}
      redirectTo={params.redirect}
    />
  );
}
