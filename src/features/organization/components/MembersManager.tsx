"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useMemo, useState, useTransition } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { FeedbackBanner } from "@/components/FeedbackBanner";
import { StatusPill } from "@/components/StatusPill";
import { addOrgMemberAction, updateOrgMemberAction } from "@/features/organization/actions";
import type { OrgMemberRole, UserStatus } from "@/lib/session";
import { formatVnDateTime } from "@/lib/time";

export interface SerializedOrgMember {
  id: string;
  organizationId: string;
  userId: string;
  name: string;
  username: string;
  email: string;
  userStatus: UserStatus;
  role: OrgMemberRole;
  active: boolean;
  joinedAt: string;
}

export interface MembersManagerProps {
  orgId: string;
  orgName: string;
  members: SerializedOrgMember[];
  activeManagerCount: number;
}

export function MembersManager({
  orgId,
  orgName,
  members,
  activeManagerCount,
}: MembersManagerProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // Add member form state
  const [identifier, setIdentifier] = useState("");
  const [newRole, setNewRole] = useState<OrgMemberRole>("CHECK_IN_STAFF");
  const [feedback, setFeedback] = useState<{ type: "success" | "danger"; text: string } | null>(
    null,
  );

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<"ALL" | OrgMemberRole>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");

  // Deactivate confirm modal
  const [deactivateTarget, setDeactivateTarget] = useState<SerializedOrgMember | null>(null);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      if (roleFilter !== "ALL" && m.role !== roleFilter) return false;
      if (statusFilter === "ACTIVE" && !m.active) return false;
      if (statusFilter === "INACTIVE" && m.active) return false;
      if (q) {
        const hay = `${m.name} ${m.username} ${m.email}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [members, searchQuery, roleFilter, statusFilter]);

  function isSoleActiveManager(member: SerializedOrgMember): boolean {
    return (
      member.role === "MANAGER" &&
      member.active &&
      member.userStatus === "ACTIVE" &&
      activeManagerCount <= 1
    );
  }

  function handleAddMember(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFeedback(null);

    startTransition(async () => {
      const result = await addOrgMemberAction(orgId, {
        identifier,
        role: newRole,
      });

      if (!result.ok) {
        setFeedback({ type: "danger", text: result.error });
        return;
      }

      setIdentifier("");
      setNewRole("CHECK_IN_STAFF");
      setFeedback({ type: "success", text: "Đã thêm thành viên vào tổ chức thành công." });
      router.refresh();
    });
  }

  function handleRoleChange(member: SerializedOrgMember, nextRole: OrgMemberRole) {
    if (nextRole === member.role) return;
    setFeedback(null);

    startTransition(async () => {
      const result = await updateOrgMemberAction(orgId, member.id, {
        role: nextRole,
        active: member.active,
      });

      if (!result.ok) {
        setFeedback({ type: "danger", text: result.error });
        return;
      }

      setFeedback({
        type: "success",
        text: `Đã cập nhật vai trò của ${member.name} thành ${
          nextRole === "MANAGER" ? "Quản lý tổ chức" : "Nhân viên soát vé"
        }.`,
      });
      router.refresh();
    });
  }

  function handleToggleActive(member: SerializedOrgMember, nextActive: boolean) {
    setFeedback(null);

    startTransition(async () => {
      const result = await updateOrgMemberAction(orgId, member.id, {
        role: member.role,
        active: nextActive,
      });

      if (!result.ok) {
        setFeedback({ type: "danger", text: result.error });
        setDeactivateTarget(null);
        return;
      }

      setDeactivateTarget(null);
      setFeedback({
        type: "success",
        text: nextActive
          ? `Đã kích hoạt lại thành viên ${member.name}.`
          : `Đã vô hiệu hóa quyền truy cập của ${member.name}.`,
      });
      router.refresh();
    });
  }

  return (
    <div>
      {feedback ? (
        <FeedbackBanner
          variant={feedback.type}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
          className="mb-4"
        />
      ) : null}

      {/* Add Member Panel */}
      <div className="tc-panel tc-panel-accent mb-4">
        <h2 className="h6 fw-bold text-uppercase mb-3">
          <i className="fa-solid fa-user-plus me-2 text-danger" aria-hidden="true" />
          Thêm thành viên vào {orgName}
        </h2>
        <form onSubmit={handleAddMember} className="row g-3 align-items-end">
          <div className="col-md-6">
            <label htmlFor="member-identifier" className="form-label small fw-semibold">
              Email hoặc tên đăng nhập <span className="text-danger">*</span>
            </label>
            <input
              id="member-identifier"
              type="text"
              className="form-control"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="vd: staff@company.vn hoặc ten-dang-nhap"
              disabled={isPending}
            />
          </div>
          <div className="col-md-3">
            <label htmlFor="member-role" className="form-label small fw-semibold">
              Vai trò
            </label>
            <select
              id="member-role"
              className="form-select"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as OrgMemberRole)}
              disabled={isPending}
            >
              <option value="CHECK_IN_STAFF">Nhân viên soát vé</option>
              <option value="MANAGER">Quản lý tổ chức</option>
            </select>
          </div>
          <div className="col-md-3">
            <button type="submit" className="btn btn-tc-primary w-100" disabled={isPending}>
              <i className="fa-solid fa-plus me-1" aria-hidden="true" />
              {isPending ? "Đang thêm..." : "Thêm thành viên"}
            </button>
          </div>
        </form>
      </div>

      {/* Filter Toolbar */}
      <div className="tc-panel p-3 mb-3">
        <div className="row g-3 align-items-end">
          <div className="col-md-5">
            <label htmlFor="member-filter-search" className="form-label small fw-semibold mb-1">
              Tìm kiếm
            </label>
            <input
              id="member-filter-search"
              type="search"
              className="form-control"
              placeholder="Họ tên, tên đăng nhập hoặc email..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="col-sm-6 col-md-3">
            <label htmlFor="member-filter-role" className="form-label small fw-semibold mb-1">
              Vai trò
            </label>
            <select
              id="member-filter-role"
              className="form-select"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as "ALL" | OrgMemberRole)}
            >
              <option value="ALL">Tất cả vai trò</option>
              <option value="MANAGER">Quản lý tổ chức</option>
              <option value="CHECK_IN_STAFF">Nhân viên soát vé</option>
            </select>
          </div>
          <div className="col-sm-6 col-md-2">
            <label htmlFor="member-filter-status" className="form-label small fw-semibold mb-1">
              Trạng thái
            </label>
            <select
              id="member-filter-status"
              className="form-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "ALL" | "ACTIVE" | "INACTIVE")}
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="ACTIVE">Hoạt động</option>
              <option value="INACTIVE">Vô hiệu hóa</option>
            </select>
          </div>
          <div className="col-md-2 text-md-end small text-secondary fw-semibold tc-tabular pb-2">
            {filteredMembers.length} / {members.length} thành viên
          </div>
        </div>
      </div>

      {/* Members Table */}
      <div className="tc-panel p-0">
        <div className="table-responsive">
          <table className="table table-hover align-middle mb-0">
            <thead className="table-light">
              <tr className="small text-uppercase">
                <th className="ps-3 py-3">Thành viên</th>
                <th className="py-3">Email</th>
                <th className="py-3">Vai trò</th>
                <th className="py-3">Trạng thái</th>
                <th className="py-3">Ngày tham gia</th>
                <th className="pe-3 py-3 text-end">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {filteredMembers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-5 text-secondary">
                    Không tìm thấy thành viên nào phù hợp.
                  </td>
                </tr>
              ) : (
                filteredMembers.map((member) => {
                  const lockedLastManager = isSoleActiveManager(member);
                  const lockHint =
                    "Quản lý hoạt động cuối cùng của tổ chức — không thể hạ quyền hoặc vô hiệu hóa.";

                  return (
                    <tr key={member.id}>
                      <td className="ps-3 py-3">
                        <div className="fw-bold">{member.name}</div>
                        <div className="small text-secondary tc-mono">@{member.username}</div>
                        {lockedLastManager ? (
                          <div className="small text-danger mt-1">
                            <i className="fa-solid fa-lock me-1" aria-hidden="true" />
                            Quản lý hoạt động duy nhất
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 small">{member.email}</td>
                      <td className="py-3" style={{ minWidth: 190 }}>
                        <select
                          aria-label={`Vai trò của ${member.name}`}
                          className="form-select"
                          value={member.role}
                          disabled={isPending || lockedLastManager}
                          title={lockedLastManager ? lockHint : undefined}
                          onChange={(e) =>
                            handleRoleChange(member, e.target.value as OrgMemberRole)
                          }
                        >
                          <option value="MANAGER">Quản lý tổ chức</option>
                          <option value="CHECK_IN_STAFF">Nhân viên soát vé</option>
                        </select>
                      </td>
                      <td className="py-3">
                        <StatusPill status={member.active ? "ACTIVE" : "DISABLED"} />
                      </td>
                      <td className="py-3 small tc-tabular text-nowrap">
                        {formatVnDateTime(member.joinedAt)}
                      </td>
                      <td className="pe-3 py-3 text-end text-nowrap">
                        {member.active ? (
                          <button
                            type="button"
                            className="btn btn-tc-outline px-3"
                            disabled={isPending || lockedLastManager}
                            title={lockedLastManager ? lockHint : "Vô hiệu hóa thành viên này"}
                            onClick={() => setDeactivateTarget(member)}
                          >
                            <i className="fa-solid fa-user-slash me-1" aria-hidden="true" />
                            Vô hiệu hóa
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-tc-dark px-3"
                            disabled={isPending}
                            onClick={() => handleToggleActive(member, true)}
                          >
                            <i className="fa-solid fa-user-check me-1" aria-hidden="true" />
                            Kích hoạt lại
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confirm Deactivate Modal */}
      <ConfirmModal
        open={Boolean(deactivateTarget)}
        title="Xác nhận vô hiệu hóa thành viên"
        confirmLabel="Vô hiệu hóa"
        variant="danger"
        loading={isPending}
        onConfirm={() => {
          if (deactivateTarget) {
            handleToggleActive(deactivateTarget, false);
          }
        }}
        onClose={() => setDeactivateTarget(null)}
        description={
          deactivateTarget ? (
            <span>
              Bạn có chắc chắn muốn vô hiệu hóa quyền truy cập của{" "}
              <strong>{deactivateTarget.name}</strong> (<code>@{deactivateTarget.username}</code>)
              trong tổ chức <strong>{orgName}</strong>?
            </span>
          ) : null
        }
      />
    </div>
  );
}
