import "./style.css";
import { brand } from "../lib/domain";
export const metadata = {
  title: brand.name,
  manifest: "/manifest.webmanifest",
  icons: { apple: "/192.png" },
};
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
