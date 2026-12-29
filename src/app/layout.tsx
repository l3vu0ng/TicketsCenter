import type { Metadata } from "next";
import { Suspense } from "react";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "bootstrap/dist/css/bootstrap.min.css";
import "@/styles/tokens.css";
import "@/styles/layout.css";
import "@/styles/features.css";
import { NavigationProgress } from "@/components/NavigationProgress";

export const metadata: Metadata = {
  title: {
    default: "TicketsCenter — Nền tảng bán vé sự kiện",
    template: "%s | TicketsCenter",
  },
  description:
    "Khám phá sự kiện, chọn ghế giữ chỗ, thanh toán trực tuyến, vé điện tử QR và soát vé tại cổng.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <head>
        <link
          rel="stylesheet"
          href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css"
          crossOrigin="anonymous"
          referrerPolicy="no-referrer"
        />
      </head>
      <body>
        <Suspense fallback={null}>
          <NavigationProgress />
        </Suspense>
        <a href="#main-content" className="tc-skip-link">
          Đến nội dung chính
        </a>
        {children}
      </body>
    </html>
  );
}
