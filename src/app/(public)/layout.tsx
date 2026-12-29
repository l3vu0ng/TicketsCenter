import { GlobalHoldBar } from "@/components/GlobalHoldBar";
import { PublicFooter } from "@/components/PublicFooter";
import { PublicHeader } from "@/components/PublicHeader";
import { getActiveUserHoldSummary } from "@/features/purchase/queries";
import { getCurrentUser } from "@/lib/session";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser().catch(() => null);
  const activeHold = user ? await getActiveUserHoldSummary(user.id).catch(() => null) : null;

  return (
    <div className="d-flex flex-column min-vh-100">
      <PublicHeader />
      {activeHold ? (
        <GlobalHoldBar
          eventId={activeHold.eventId}
          eventTitle={activeHold.eventTitle}
          expiresAtIso={activeHold.expiresAt.toISOString()}
          serverNowIso={new Date().toISOString()}
          totalQuantity={activeHold.totalQuantity}
          subtotalAmount={activeHold.subtotalAmount}
        />
      ) : null}
      <main id="main-content" className="flex-grow-1">
        {children}
      </main>
      <PublicFooter />
    </div>
  );
}
