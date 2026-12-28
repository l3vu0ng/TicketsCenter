import type { Metadata } from "next";
import Link from "next/link";
import { OrgRequestForm } from "@/features/organization/components/OrgRequestForm";
import { getUserOrganizationRequests } from "@/features/organization/queries";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = {
  title: "Đăng ký đối tác Ban Tổ Chức | TicketsCenter",
};

export default async function OrganizerRequestPage() {
  const user = await getCurrentUser();

  if (!user) {
    return (
      <div>
        <h1 className="h4 fw-bold mb-2">Đăng ký Ban Tổ Chức</h1>
        <p className="small text-secondary mb-4">
          Trở thành đối tác chính thức phát hành vé sự kiện trên TicketsCenter.
        </p>

        <div className="border bg-light p-4 text-center">
          <i className="fa-solid fa-lock fa-2x text-secondary mb-3" aria-hidden="true" />
          <h2 className="h6 fw-bold mb-2">Yêu cầu đăng nhập</h2>
          <p className="small text-secondary mb-3">
            Bạn cần đăng nhập tài khoản để gửi hồ sơ đăng ký và theo dõi trạng thái thẩm định.
          </p>
          <Link
            href="/login?redirect=/organizer-request"
            className="btn btn-tc-primary px-4 d-inline-flex align-items-center"
          >
            Đăng nhập ngay
          </Link>
        </div>
      </div>
    );
  }

  const requests = await getUserOrganizationRequests(user.id);
  const serialized = requests.map((r) => ({
    ...r,
    submittedAt: r.submittedAt.toISOString(),
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
  }));

  return (
    <div>
      <div className="mb-4 pb-3 border-bottom">
        <span className="tc-pill mb-2">Hồ sơ Ban Tổ Chức</span>
        <h1 className="h4 fw-bold mb-1">Đăng ký đối tác Ban Tổ Chức</h1>
        <p className="small text-secondary mb-0">
          Sau khi được phê duyệt, tài khoản của bạn sẽ tự động trở thành Quản lý tổ chức và có thể
          tạo sự kiện bán vé ngay.
        </p>
      </div>

      <OrgRequestForm defaultEmail={user.email} existingRequests={serialized} />
    </div>
  );
}
