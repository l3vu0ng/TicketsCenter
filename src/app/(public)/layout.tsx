import { PublicFooter } from "@/components/PublicFooter";
import { PublicHeader } from "@/components/PublicHeader";

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="d-flex flex-column min-vh-100">
      <PublicHeader />
      <main id="main-content" className="flex-grow-1">
        {children}
      </main>
      <PublicFooter />
    </div>
  );
}
