import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Pixelify_Sans, Silkscreen } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const pixel = Pixelify_Sans({ variable: "--font-pixel", subsets: ["latin"], weight: ["400", "500", "700"] });
const pixelCaps = Silkscreen({ variable: "--font-pixel-caps", subsets: ["latin"], weight: ["400", "700"] });

export const metadata: Metadata = {
  title: "Pocket Desk / Night Platform",
  description:
    "A pixel-art iPhone widget for the late shift: your last train home to Lakeside, SORA rates, S&P 500 forward P/E and the NEA 24-hour forecast. Install it with Scriptable.",
};

export const viewport: Viewport = { themeColor: "#1C1B19" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${pixel.variable} ${pixelCaps.variable}`}>
      <body>{children}</body>
    </html>
  );
}
