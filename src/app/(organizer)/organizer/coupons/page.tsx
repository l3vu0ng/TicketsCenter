import type { Metadata } from "next";
import { CouponsManager } from "@/features/coupon/components/CouponsManager";
import { listOrganizationCoupons } from "@/features/coupon/queries";
import { getOrganizerContext } from "@/features/organization/queries";

export const metadata: Metadata = {
  title: "Mã khuyến mãi | TicketsCenter",
};

export default async function OrganizerCouponsPage() {
  const { activeOrg } = await getOrganizerContext();
  const coupons = await listOrganizationCoupons(activeOrg.organizationId);
  const serverNowIso = new Date().toISOString();

  const serializedCoupons = coupons.map((c) => ({
    id: c.id,
    organizationId: c.organizationId,
    code: c.code,
    discountType: c.discountType,
    percentageValue: c.percentageValue,
    fixedAmount: c.fixedAmount,
    maxDiscountAmount: c.maxDiscountAmount,
    maxUses: c.maxUses,
    validFromIso: c.validFrom.toISOString(),
    validToIso: c.validTo.toISOString(),
    active: c.active,
    createdAtIso: c.createdAt.toISOString(),
    updatedAtIso: c.updatedAt.toISOString(),
    reservedCount: c.reservedCount,
    consumedCount: c.consumedCount,
    usedCount: c.usedCount,
    totalRedemptions: c.totalRedemptions,
    orderReferenceCount: c.orderReferenceCount,
    canDelete: c.canDelete,
  }));

  return (
    <div>
      <div className="mb-4 pb-3 border-bottom">
        <h1 className="tc-section-title mb-2">Quản lý mã khuyến mãi</h1>
        <p className="small text-secondary mb-0">
          Tạo, chỉnh sửa, bật/tắt và theo dõi lượt sử dụng thực tế mã khuyến mãi của tổ chức{" "}
          <strong>{activeOrg.organizationName}</strong>.
        </p>
      </div>

      <CouponsManager
        orgId={activeOrg.organizationId}
        orgName={activeOrg.organizationName}
        coupons={serializedCoupons}
        serverNowIso={serverNowIso}
      />
    </div>
  );
}
