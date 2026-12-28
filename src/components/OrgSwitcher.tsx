"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { switchActiveOrgAction } from "@/features/organization/actions";
import type { OrgMembershipSummary } from "@/lib/session";

export interface OrgSwitcherProps {
  orgs: OrgMembershipSummary[];
  activeOrgId: string;
}

export function OrgSwitcher({ orgs, activeOrgId }: OrgSwitcherProps) {
  const router = useRouter();
  const [pendingOrgId, setPendingOrgId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleChange(nextOrgId: string) {
    setPendingOrgId(nextOrgId);
    setError(null);

    startTransition(async () => {
      const result = await switchActiveOrgAction(nextOrgId);
      if (!result.ok) {
        setPendingOrgId(null);
        setError(result.error);
        return;
      }
      router.refresh();
      setPendingOrgId(null);
    });
  }

  return (
    <div className="d-inline-flex align-items-center gap-2">
      <label
        htmlFor="tc-org-switcher"
        className="small fw-semibold text-secondary d-none d-md-inline mb-0 text-nowrap"
      >
        <i className="fa-solid fa-building me-1" aria-hidden="true" />
        Tổ chức:
      </label>
      <select
        id="tc-org-switcher"
        aria-label="Chọn tổ chức đang quản lý"
        className="form-select fw-semibold border-dark"
        style={{ minWidth: 210, maxWidth: 280 }}
        value={pendingOrgId ?? activeOrgId}
        disabled={isPending || orgs.length <= 1}
        onChange={(e) => handleChange(e.target.value)}
      >
        {orgs.map((org) => (
          <option key={org.organizationId} value={org.organizationId}>
            {org.organizationName}
          </option>
        ))}
      </select>
      {error ? (
        <span className="small text-danger" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
