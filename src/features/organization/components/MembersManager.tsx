"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useMemo, useState, useTransition } from "react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { EditorialModal } from "@/components/EditorialModal";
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

  // Add member modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const [newRole, setNewRole] = useState<OrgMemberRole>("CHECK_IN_STAFF");
  const [modalError, setModalError] = useState<string | null>(null);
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
    setModalError(null);

    startTransition(async () => {
      const result = await addOrgMemberAction(orgId, {
        identifier,
        role: newRole,
      });

      if (!result.ok) {
        setModalError(result.error);
        return;
      }

      setIdentifier("");
      setNewRole("CHECK_IN_STAFF");
      setAddModalOpen(false);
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

      {/* Action & Filter Toolbar */}
      <div className="tc-panel p-3 mb-3">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pb-3 mb-3 border-bottom">
          <div className="small text-secondary fw-semibold tc-tabular">
            Hiển thị <strong className="text-dark">{filteredMembers.length}</strong> /{" "}
            {members.length} thành viên của <strong className="text-dark">{orgName}</strong>
          </div>
          <button
            type="button"
            className="btn btn-tc-primary px-3"
            onClick={() => {
              setModalError(null);
              setAddModalOpen(true);
            }}
          >
            <i className="fa-solid fa-user-plus" aria-hidden="true" />
            <span>Thêm thành viên</span>
          </button>
        </div>

        <div className="row g-3 align-items-end">
          <div className="col-md-6">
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
          <div className="col-sm-6 col-md-3">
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
        </div>
      </div>

      {/* Add Member Modal */}
      <EditorialModal
        open={addModalOpen}
        title={`Thêm thành viên vào ${orgName}`}
        variant="danger"
        busy={isPending}
        onClose={() => {
          if (!isPending) {
            setModalError(null);
            setAddModalOpen(false);
          }
        }}
      >
        <form onSubmit={handleAddMember}>
          <div className="px-4 py-3 d-flex flex-column gap-3">
            {modalError ? (
              <div className="alert alert-danger py-2 small mb-0" role="alert">
                {modalError}
              </div>
            ) : null}
            <div>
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
            <div>
              <label htmlFor="member-role" className="form-label small fw-semibold">
                Vai trò trong tổ chức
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
          </div>
          <div className="d-flex justify-content-end gap-2 px-4 py-3 border-top bg-light">
            <button
              type="button"
              className="btn btn-tc-outline px-4"
              disabled={isPending}
              onClick={() => setAddModalOpen(false)}
            >
              Hủy
            </button>
            <button type="submit" className="btn btn-tc-primary px-4" disabled={isPending}>
              {isPending ? "Đang thêm..." : "Thêm thành viên"}
            </button>
          </div>
        </form>
      </EditorialModal>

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
