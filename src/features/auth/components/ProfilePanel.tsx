"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { StatusPill } from "@/components/StatusPill";
import { changePasswordAction, updateProfileAction } from "../actions";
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

  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone ?? "");
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [isSavingProfile, startSaveProfile] = useTransition();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isChangingPassword, startChangePassword] = useTransition();

  function handleProfileSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileError(null);
    setProfileNotice(null);

    startSaveProfile(async () => {
      const result = await updateProfileAction({ name, phone });
      if (!result.ok) {
        setProfileError(result.error);
        return;
      }
      setName(result.data.name);
      setPhone(result.data.phone ?? "");
      setProfileNotice("Đã lưu thay đổi hồ sơ.");
    });
  }

  function handlePasswordSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError(null);
    setPasswordNotice(null);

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
      setPasswordNotice("Đổi mật khẩu thành công. Các phiên đăng nhập khác đã được thu hồi.");
    });
  }

  return (
    <div className="container py-5" style={{ maxWidth: 920 }}>
      {/* Buyer Navigation Tabs */}
      <nav
        className="d-flex flex-wrap gap-2 border-bottom pb-3 mb-4"
        aria-label="Điều hướng tài khoản"
      >
        <Link
          href="/me/profile"
          aria-current="page"
          className="btn btn-tc-dark px-3 d-inline-flex align-items-center"
        >
          Hồ sơ
        </Link>
        <Link
          href="/me/orders"
          className="btn btn-tc-outline px-3 d-inline-flex align-items-center"
        >
          Đơn hàng của tôi
        </Link>
        <Link
          href="/me/tickets"
          className="btn btn-tc-outline px-3 d-inline-flex align-items-center"
        >
          Vé của tôi
        </Link>
        <Link
          href="/me/refunds"
          className="btn btn-tc-outline px-3 d-inline-flex align-items-center"
        >
          Hoàn vé
        </Link>
      </nav>

      <div className="mb-4">
        <h1 className="tc-section-title mb-2">Hồ sơ tài khoản</h1>
        <p className="text-secondary mb-0">
          Quản lý thông tin cá nhân, bảo mật mật khẩu và các tổ chức bạn tham gia.
        </p>
      </div>

      {/* Unverified Email Banner */}
      {!user.emailVerified ? (
        <div
          className="tc-callout d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4"
          role="alert"
        >
          <div>
            <strong>Email chưa được xác minh.</strong> Bạn cần xác minh email qua mã OTP 6 chữ số
            trước khi giữ chỗ hoặc mua vé sự kiện.
          </div>
          <Link
            href={`/verify-email?email=${encodeURIComponent(user.email)}`}
            className="btn btn-tc-primary px-3 d-inline-flex align-items-center text-nowrap"
          >
            Xác minh email ngay
          </Link>
        </div>
      ) : null}

      {/* Account Summary */}
      <section className="tc-panel tc-panel-accent mb-4">
        <div className="d-flex flex-wrap align-items-center gap-3 mb-3">
          <div
            className="d-inline-flex align-items-center justify-content-center bg-dark text-white fw-bold fs-5"
            style={{ width: 56, height: 56 }}
            aria-hidden="true"
          >
            {getInitials(name)}
          </div>
          <div>
            <div className="h5 fw-bold mb-1">{name}</div>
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

        <dl className="row mb-0 small pt-3 border-top">
          <dt className="col-sm-4 text-secondary fw-normal">Email đăng nhập</dt>
          <dd className="col-sm-8 fw-semibold mb-2">{user.email}</dd>
          <dt className="col-sm-4 text-secondary fw-normal">Tên đăng nhập</dt>
          <dd className="col-sm-8 tc-mono mb-0">@{user.username}</dd>
        </dl>
      </section>

      {/* Edit Profile Form */}
      <section className="tc-panel mb-4">
        <h2 className="h6 fw-bold text-uppercase mb-3">Thông tin cá nhân</h2>

        {profileError ? (
          <div className="alert alert-danger py-2 small mb-3" role="alert">
            {profileError}
          </div>
        ) : null}
        {profileNotice ? (
          <div className="alert alert-success py-2 small mb-3" role="status" aria-live="polite">
            {profileNotice}
          </div>
        ) : null}

        <form onSubmit={handleProfileSubmit} className="row g-3" noValidate>
          <div className="col-md-6">
            <label htmlFor="profile-name" className="form-label small fw-semibold">
              Họ và tên *
            </label>
            <input
              id="profile-name"
              name="name"
              type="text"
              className="form-control"
              value={name}
              onChange={(e) => setName(e.target.value)}
              minLength={2}
              maxLength={200}
              required
            />
          </div>
          <div className="col-md-6">
            <label htmlFor="profile-phone" className="form-label small fw-semibold">
              Số điện thoại
            </label>
            <input
              id="profile-phone"
              name="phone"
              type="tel"
              inputMode="tel"
              className="form-control"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+84 912 345 678"
              maxLength={30}
            />
          </div>
          <div className="col-12">
            <button type="submit" className="btn btn-tc-dark px-4" disabled={isSavingProfile}>
              {isSavingProfile ? "Đang lưu..." : "Lưu thay đổi"}
            </button>
          </div>
        </form>
      </section>

      {/* Change Password Form */}
      <section className="tc-panel mb-4">
        <h2 className="h6 fw-bold text-uppercase mb-3">Đổi mật khẩu</h2>

        {passwordError ? (
          <div className="alert alert-danger py-2 small mb-3" role="alert">
            {passwordError}
          </div>
        ) : null}
        {passwordNotice ? (
          <div className="alert alert-success py-2 small mb-3" role="status" aria-live="polite">
            {passwordNotice}
          </div>
        ) : null}

        <form onSubmit={handlePasswordSubmit} className="row g-3" noValidate>
          <div className="col-12">
            <label htmlFor="current-password" className="form-label small fw-semibold">
              Mật khẩu hiện tại *
            </label>
            <input
              id="current-password"
              name="currentPassword"
              type="password"
              className="form-control"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>
          <div className="col-md-6">
            <label htmlFor="new-password" className="form-label small fw-semibold">
              Mật khẩu mới (tối thiểu 12 ký tự) *
            </label>
            <input
              id="new-password"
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
          <div className="col-md-6">
            <label htmlFor="confirm-new-password" className="form-label small fw-semibold">
              Xác nhận mật khẩu mới *
            </label>
            <input
              id="confirm-new-password"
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
          <div className="col-12">
            <button type="submit" className="btn btn-tc-outline px-4" disabled={isChangingPassword}>
              {isChangingPassword ? "Đang cập nhật..." : "Cập nhật mật khẩu"}
            </button>
          </div>
        </form>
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
                    <td className="fw-semibold">{m.organizationName}</td>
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
    </div>
  );
}
