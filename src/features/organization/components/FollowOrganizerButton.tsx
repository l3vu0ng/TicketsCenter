"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toggleFollowOrganizerAction } from "../follow-actions";

export interface FollowOrganizerButtonProps {
  organizationId: string;
  initialFollowing: boolean;
  initialFollowerCount: number;
  isSignedIn: boolean;
}

export function FollowOrganizerButton({
  organizationId,
  initialFollowing,
  initialFollowerCount,
  isSignedIn,
}: FollowOrganizerButtonProps) {
  const [following, setFollowing] = useState(initialFollowing);
  const [followerCount, setFollowerCount] = useState(initialFollowerCount);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (!isSignedIn) {
    return (
      <div className="d-flex flex-wrap align-items-center gap-3">
        <Link
          href={`/login?redirect=${encodeURIComponent(`/organizers/${organizationId}`)}`}
          className="btn btn-tc-primary px-4 d-inline-flex align-items-center gap-2"
        >
          <i className="fa-regular fa-bell" aria-hidden="true" />
          <span>Theo dõi ban tổ chức</span>
        </Link>
        <span className="small text-secondary tc-tabular">
          <strong className="text-dark">{followerCount.toLocaleString("vi-VN")}</strong> người theo
          dõi
        </span>
      </div>
    );
  }

  function handleToggle() {
    setError(null);
    startTransition(async () => {
      const res = await toggleFollowOrganizerAction(organizationId);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setFollowing(res.data.following);
      setFollowerCount(res.data.followerCount);
    });
  }

  return (
    <div>
      <div className="d-flex flex-wrap align-items-center gap-3">
        <button
          type="button"
          className={`btn px-4 d-inline-flex align-items-center gap-2 ${
            following ? "btn-tc-dark" : "btn-tc-primary"
          }`}
          disabled={isPending}
          aria-pressed={following}
          onClick={handleToggle}
        >
          <i
            className={following ? "fa-solid fa-check" : "fa-solid fa-plus"}
            aria-hidden="true"
          />
          <span>{following ? "Đang theo dõi" : "Theo dõi ban tổ chức"}</span>
        </button>
        <span className="small text-secondary tc-tabular">
          <strong className="text-dark">{followerCount.toLocaleString("vi-VN")}</strong> người theo
          dõi
        </span>
      </div>
      {error ? (
        <div className="small text-danger mt-2" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
