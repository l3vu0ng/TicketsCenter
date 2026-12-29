"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { EditorialModal } from "@/components/EditorialModal";
import { FeedbackBanner } from "@/components/FeedbackBanner";
import { StatusPill } from "@/components/StatusPill";
import { BuyerNavTabs } from "@/features/purchase/components/BuyerNavTabs";
import { changePasswordAction, sendVerifyOtpAction, updateProfileAction } from "../actions";
import type { UserProfileData } from "../queries";

interface ProfilePanelProps {
  data: UserProfileData;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "TC";
  if (parts.length === 1) return (parts[0] ?? "TC").slice(0, 2).toUpperCase();
  const first = parts[0]?.[0] ?? "";
  const last = parts[parts.length - 1]?.[0] ?? "";
  return `${first}${last}`.toUpperCase();
}

export function ProfilePanel({ data }: ProfilePanelProps) {
  const { user, memberships, orgRequest } = data;

  const [displayName, setDisplayName] = useState(user.name);
  const [displayPhone, setDisplayPhone] = useState(user.phone ?? "");
  const [pageBanner, setPageBanner] = useState<{
    variant: "success" | "danger";
    text: string;
  } | null>(null);

  // Edit profile modal state
  const [editOpen, setEditOpen] = useState(false);
  const [nameInput, setNameInput] = useState(user.name);
  const [phoneInput, setPhoneInput] = useState(user.phone ?? "");
  const [profileError, setProfileError] = useState<string | null>(null);
  const [isSavingProfile, startSaveProfile] = useTransition();

  // Change password modal state
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isChangingPassword, startChangePassword] = useTransition();

  // Trigger verification email directly from profile
  const [isSendingVerify, startSendVerify] = useTransition();

  function openEditModal() {
    setNameInput(displayName);
    setPhoneInput(displayPhone);
    setProfileError(null);
    setEditOpen(true);
  }

  function openPasswordModal() {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPasswordError(null);
    setPasswordOpen(true);
  }

  function handleProfileSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileError(null);

    startSaveProfile(async () => {
      const result = await updateProfileAction({ name: nameInput, phone: phoneInput });
      if (!result.ok) {
        setProfileError(result.error);
        return;
      }
      setDisplayName(result.data.name);
      setDisplayPhone(result.data.phone ?? "");
      setEditOpen(false);
      setPageBanner({ variant: "success", text: "Đã cập nhật thông tin cá nhân thành công." });
    });
  }

  function handlePasswordSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError(null);

    if (newPassword !== confirmPassword) {
      setPasswordError("Mật khẩu xác nhận không khớp.");
      return;
    }

    startChangePassword(async () => {
      const result = await changePasswordAction({ currentPassword, newPassword });
      if (!result.ok) {
        setPasswordError(result.error);
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordOpen(false);
      setPageBanner({
        variant: "success",
        text: "Đổi mật khẩu thành công. Các phiên đăng nhập khác đã được thu hồi.",
      });
    });
  }

  function handleTriggerVerifyEmail() {
    setPageBanner(null);
    startSendVerify(async () => {
      const result = await sendVerifyOtpAction(user.email);
      if (!result.ok) {
        setPageBanner({ variant: "danger", text: result.error });
        return;
      }
      setPageBanner({
        variant: "success",
        text: `Đã gửi email xác minh kèm nút kích hoạt tới ${result.data.email}. Vui lòng kiểm tra hộp thư.`,
      });
    });
  }

  return (
    <div className="container py-4 py-md-5 tc-buyer-shell">
      <BuyerNavTabs active="profile" />

      <div className="tc-page-header">
        <div>
          <h1 className="tc-section-title mb-1">Hồ sơ tài khoản</h1>
          <p className="small text-secondary mb-0">
            Thông tin cá nhân, trạng thái xác minh và các tổ chức bạn đang tham gia.
          </p>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <button type="button" className="btn btn-tc-dark px-3" onClick={openEditModal}>
            <i className="fa-regular fa-pen-to-square" aria-hidden="true" />
            <span>Chỉnh sửa thông tin</span>
          </button>
          <button type="button" className="btn btn-tc-outline px-3" onClick={openPasswordModal}>
            <i className="fa-solid fa-key" aria-hidden="true" />
            <span>Đổi mật khẩu</span>
          </button>
        </div>
      </div>

      {pageBanner ? (
        <FeedbackBanner
          variant={pageBanner.variant}
          message={pageBanner.text}
          onDismiss={() => setPageBanner(null)}
          className="mb-4"
        />
      ) : null}

      {/* Unverified Email Banner */}
      {!user.emailVerified ? (
        <div
          className="tc-callout d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4"
          role="alert"
        >
          <div>
            <strong>Email chưa được xác minh.</strong> Nhấn gửi lại để nhận email chứa nút kích
            hoạt tài khoản trước khi giữ chỗ hoặc mua vé.
          </div>
          <div className="d-flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-tc-primary btn-sm px-3 text-nowrap"
              disabled={isSendingVerify}
              onClick={handleTriggerVerifyEmail}
            >
              {isSendingVerify ? "Đang gửi..." : "Gửi email xác minh"}
            </button>
            <Link
              href={`/verify-email?email=${encodeURIComponent(user.email)}`}
              className="btn btn-tc-outline btn-sm px-3 text-nowrap"
            >
              Nhập mã xác minh
            </Link>
          </div>
        </div>
      ) : null}

      {/* Complete Public & Account Profile Summary Card */}
      <section className="tc-panel tc-panel-accent mb-4" aria-label="Thông tin tài khoản">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 pb-3 mb-3 border-bottom">
          <div className="d-flex flex-wrap align-items-center gap-3">
            <div
              className="d-inline-flex align-items-center justify-content-center bg-dark text-white fw-bold fs-5"
              style={{ width: 56, height: 56 }}
              aria-hidden="true"
            >
              {getInitials(displayName)}
            </div>
            <div>
              <div className="h5 fw-bold mb-1">{displayName}</div>
              <div className="d-flex flex-wrap gap-2">
                <StatusPill
                  status={user.platformRole}
                  label={user.platformRole === "ADMIN" ? "Quản trị viên" : "Khách hàng"}
                  variant={user.platformRole === "ADMIN" ? "red" : "neutral"}
                />
                <StatusPill
                  status={user.emailVerified ? "ACTIVE" : "PENDING"}
                  label={user.emailVerified ? "Email đã xác minh" : "Chưa xác minh email"}
                  variant={user.emailVerified ? "success" : "amber"}
                />
              </div>
            </div>
          </div>
        </div>

        <dl className="row g-3 mb-0 small">
          <div className="col-md-6">
            <dt className="text-secondary fw-normal mb-1">Họ và tên</dt>
            <dd className="fw-semibold text-dark mb-0">{displayName}</dd>
          </div>
          <div className="col-md-6">
            <dt className="text-secondary fw-normal mb-1">Tên đăng nhập</dt>
            <dd className="tc-mono fw-semibold text-dark mb-0">@{user.username}</dd>
          </div>
          <div className="col-md-6">
            <dt className="text-secondary fw-normal mb-1">Email đăng nhập</dt>
            <dd className="fw-semibold text-dark mb-0">{user.email}</dd>
          </div>
          <div className="col-md-6">
            <dt className="text-secondary fw-normal mb-1">Số điện thoại</dt>
            <dd className="fw-semibold text-dark tc-tabular mb-0">
              {displayPhone || <span className="text-secondary fw-normal">Chưa cập nhật</span>}
            </dd>
          </div>
          <div className="col-md-6">
            <dt className="text-secondary fw-normal mb-1">Trạng thái tài khoản</dt>
            <dd className="fw-semibold text-dark mb-0">
              {user.emailVerified ? "Đang hoạt động (đủ quyền đặt vé)" : "Chờ xác minh email"}
            </dd>
          </div>
          <div className="col-md-6">
            <dt className="text-secondary fw-normal mb-1">Tổ chức tham gia</dt>
            <dd className="fw-semibold text-dark tc-tabular mb-0">
              {memberships.length > 0 ? `${memberships.length} tổ chức` : "Chưa tham gia tổ chức"}
            </dd>
          </div>
        </dl>
      </section>

      {/* Organization Memberships */}
      <section className="tc-panel">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <h2 className="h6 fw-bold text-uppercase mb-0">Tổ chức tham gia</h2>
          <Link
            href="/organizer-request"
            className="small fw-semibold text-danger text-decoration-none"
          >
            + Đăng ký mở ban tổ chức
          </Link>
        </div>

        {orgRequest ? (
          <div className="border p-3 mb-3 bg-light small">
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
              <div>
                <span className="text-secondary">Yêu cầu gần nhất: </span>
                <strong>{orgRequest.name}</strong>
              </div>
              <StatusPill status={orgRequest.status} />
            </div>
            {orgRequest.status === "REJECTED" && orgRequest.rejectionReason ? (
              <p className="text-danger mb-0 mt-2">Lý do từ chối: {orgRequest.rejectionReason}</p>
            ) : null}
          </div>
        ) : null}

        {memberships.length === 0 ? (
          <p className="text-secondary small mb-0">
            Bạn chưa tham gia ban tổ chức nào. Bạn có thể gửi yêu cầu mở ban tổ chức để tự phát
            hành sự kiện trên TicketsCenter.
          </p>
        ) : (
          <div className="table-responsive">
            <table className="table table-bordered align-middle mb-0 small">
              <thead className="table-light">
                <tr>
                  <th scope="col">Tổ chức</th>
                  <th scope="col">Vai trò</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col" className="text-end">
                    Truy cập
                  </th>
                </tr>
              </thead>
              <tbody>
                {memberships.map((m) => (
                  <tr key={m.organizationId}>
                    <td className="fw-semibold">
                      {m.organizationStatus === "APPROVED" ? (
                        <Link
                          href={`/organizers/${m.organizationId}`}
                          className="text-dark text-decoration-none"
                        >
                          {m.organizationName}
                        </Link>
                      ) : (
                        m.organizationName
                      )}
                    </td>
                    <td>{m.role === "MANAGER" ? "Quản lý" : "Nhân viên soát vé"}</td>
                    <td>
                      <StatusPill status={m.organizationStatus} />
                    </td>
                    <td className="text-end">
                      {m.organizationStatus === "APPROVED" ? (
                        <Link
                          href={m.role === "MANAGER" ? "/organizer" : "/check-in"}
                          className="text-danger fw-semibold text-decoration-none"
                        >
                          {m.role === "MANAGER" ? "Cổng tổ chức →" : "Soát vé →"}
                        </Link>
                      ) : (
                        <span className="text-secondary">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Edit Profile Modal */}
      <EditorialModal
        open={editOpen}
        title="Chỉnh sửa thông tin cá nhân"
        variant="dark"
        busy={isSavingProfile}
        onClose={() => {
          if (!isSavingProfile) setEditOpen(false);
        }}
      >
        <form onSubmit={handleProfileSubmit} noValidate>
          <div className="px-4 py-3 d-flex flex-column gap-3">
            {profileError ? (
              <div className="alert alert-danger py-2 small mb-0" role="alert">
                {profileError}
              </div>
            ) : null}
            <div>
              <label htmlFor="modal-profile-name" className="form-label small fw-semibold">
                Họ và tên *
              </label>
              <input
                id="modal-profile-name"
                name="name"
                type="text"
                className="form-control"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                minLength={2}
                maxLength={200}
                required
              />
            </div>
            <div>
              <label htmlFor="modal-profile-phone" className="form-label small fw-semibold">
                Số điện thoại
              </label>
              <input
                id="modal-profile-phone"
                name="phone"
                type="tel"
                inputMode="tel"
                className="form-control"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+84 912 345 678"
                maxLength={30}
              />
            </div>
          </div>
          <div className="d-flex justify-content-end gap-2 px-4 py-3 border-top bg-light">
            <button
              type="button"
              className="btn btn-tc-outline px-4"
              disabled={isSavingProfile}
              onClick={() => setEditOpen(false)}
            >
              Hủy
            </button>
            <button type="submit" className="btn btn-tc-dark px-4" disabled={isSavingProfile}>
              {isSavingProfile ? "Đang lưu..." : "Lưu thay đổi"}
            </button>
          </div>
        </form>
      </EditorialModal>

      {/* Change Password Modal */}
      <EditorialModal
        open={passwordOpen}
        title="Đổi mật khẩu tài khoản"
        variant="danger"
        busy={isChangingPassword}
        onClose={() => {
          if (!isChangingPassword) setPasswordOpen(false);
        }}
      >
        <form onSubmit={handlePasswordSubmit} noValidate>
          <div className="px-4 py-3 d-flex flex-column gap-3">
            {passwordError ? (
              <div className="alert alert-danger py-2 small mb-0" role="alert">
                {passwordError}
              </div>
            ) : null}
            <div>
              <label htmlFor="modal-current-password" className="form-label small fw-semibold">
                Mật khẩu hiện tại *
              </label>
              <input
                id="modal-current-password"
                name="currentPassword"
                type="password"
                className="form-control"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </div>
            <div>
              <label htmlFor="modal-new-password" className="form-label small fw-semibold">
                Mật khẩu mới (tối thiểu 12 ký tự) *
              </label>
              <input
                id="modal-new-password"
                name="newPassword"
                type="password"
                className="form-control"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={12}
                maxLength={256}
                autoComplete="new-password"
                required
              />
            </div>
            <div>
              <label htmlFor="modal-confirm-new-password" className="form-label small fw-semibold">
                Xác nhận mật khẩu mới *
              </label>
              <input
                id="modal-confirm-new-password"
                name="confirmPassword"
                type="password"
                className="form-control"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={12}
                maxLength={256}
                autoComplete="new-password"
                required
              />
            </div>
            <div className="small text-secondary">
              Quên mật khẩu hiện tại?{" "}
              <Link href="/forgot-password" className="text-danger fw-semibold text-decoration-underline">
                Gửi OTP đặt lại mật khẩu qua email
              </Link>
            </div>
          </div>
          <div className="d-flex justify-content-end gap-2 px-4 py-3 border-top bg-light">
            <button
              type="button"
              className="btn btn-tc-outline px-4"
              disabled={isChangingPassword}
              onClick={() => setPasswordOpen(false)}
            >
              Hủy
            </button>
            <button
              type="submit"
              className="btn btn-tc-primary px-4"
              disabled={isChangingPassword}
            >
              {isChangingPassword ? "Đang cập nhật..." : "Cập nhật mật khẩu"}
            </button>
          </div>
        </form>
      </EditorialModal>
    </div>
  );
}
