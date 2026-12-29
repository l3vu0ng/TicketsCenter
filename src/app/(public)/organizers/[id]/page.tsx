import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EventCard } from "@/features/event/components/EventCard";
import { FollowOrganizerButton } from "@/features/organization/components/FollowOrganizerButton";
import { getPublicOrganizerProfile } from "@/features/organization/public-profile";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Hồ sơ Ban tổ chức",
};

interface OrganizerPublicPageProps {
  params: Promise<{ id: string }>;
}

export default async function OrganizerPublicPage({ params }: OrganizerPublicPageProps) {
  const { id } = await params;
  const user = await getCurrentUser().catch(() => null);
  const profile = await getPublicOrganizerProfile(id, user?.id ?? null);

  if (!profile) {
    notFound();
  }

  return (
    <section className="container py-4 py-md-5">
      <nav aria-label="Đường dẫn trang" className="mb-4">
        <ol className="breadcrumb small mb-0">
          <li className="breadcrumb-item">
            <Link href="/" className="text-secondary text-decoration-none">
              Trang chủ
            </Link>
          </li>
          <li className="breadcrumb-item active text-dark fw-semibold" aria-current="page">
            {profile.name}
          </li>
        </ol>
      </nav>

      {/* Organizer Header Panel */}
      <header className="tc-panel tc-panel-accent mb-5">
        <div className="d-flex flex-wrap align-items-start justify-content-between gap-4">
          <div className="min-w-0" style={{ maxWidth: 680 }}>
            <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
              <span className="tc-pill tc-pill-success">Ban tổ chức đã xác thực</span>
              <span className="tc-pill tc-tabular">
                {profile.upcomingEvents.length} sự kiện sắp diễn ra
              </span>
            </div>
            <h1 className="h2 fw-bold mb-2">{profile.name}</h1>
            {profile.description ? (
              <p className="text-secondary mb-3 lh-base">{profile.description}</p>
            ) : null}
            <div className="d-flex flex-wrap gap-4 small text-secondary">
              <span>
                <i className="fa-regular fa-envelope me-2" aria-hidden="true" />
                {profile.contactEmail}
              </span>
              {profile.contactPhone ? (
                <span className="tc-tabular">
                  <i className="fa-solid fa-phone me-2" aria-hidden="true" />
                  {profile.contactPhone}
                </span>
              ) : null}
            </div>
          </div>

          <FollowOrganizerButton
            organizationId={profile.id}
            initialFollowing={profile.isFollowing}
            initialFollowerCount={profile.followerCount}
            isSignedIn={user !== null}
          />
        </div>
      </header>

      {/* Upcoming Events */}
      <section className="mb-5">
        <h2 className="tc-section-title">Sự kiện sắp diễn ra</h2>
        {profile.upcomingEvents.length === 0 ? (
          <div className="tc-panel text-center py-5">
            <p className="text-secondary mb-0">
              Ban tổ chức hiện chưa có sự kiện nào sắp diễn ra. Hãy theo dõi để nhận thông báo khi
              có show mới.
            </p>
          </div>
        ) : (
          <div className="row row-cols-1 row-cols-md-2 row-cols-lg-3 g-4">
            {profile.upcomingEvents.map((event) => (
              <div key={event.id} className="col">
                <EventCard event={event} />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Past Events */}
      {profile.pastEvents.length > 0 ? (
        <section>
          <h2 className="tc-section-title">Sự kiện đã tổ chức</h2>
          <div className="row row-cols-1 row-cols-md-2 row-cols-lg-3 g-4">
            {profile.pastEvents.map((event) => (
              <div key={event.id} className="col">
                <EventCard event={event} />
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </section>
  );
}
