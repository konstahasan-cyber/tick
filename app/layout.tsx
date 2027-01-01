import "./style.css";
import { brand } from "../lib/domain";
export const metadata = {
  title: brand.name,
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/192.png", sizes: "192x192" },
      { url: "/mark.svg", type: "image/svg+xml", sizes: "any" },
    ],
    apple: "/192.png",
  },
};
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
