import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ProfilePanel } from "@/features/auth/components/ProfilePanel";
import { getUserProfileData } from "@/features/auth/queries";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = {
  title: "Hồ sơ tài khoản",
};

export default async function ProfilePage() {
  const sessionUser = await requireUser({ redirectOnFail: true });
  const profileData = await getUserProfileData(sessionUser.id);

  if (!profileData) {
    redirect("/login");
  }

  return <ProfilePanel data={profileData} />;
}
