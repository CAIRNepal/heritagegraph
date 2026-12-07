import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Jost, Noto_Sans_Devanagari, Noto_Serif_Devanagari } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import { Header } from "@/components/header/Header";
import { Footer } from "@/components/Footer";
import { ChatWidget } from "@/components/chat/ChatWidget";
import { SITE_URL } from "@/lib/config";

// Brand sheet faces: Jost for interface and body text, Cormorant Garamond (SemiBold) for display.
const jost = Jost({ subsets: ["latin"], variable: "--font-jost" });
const cormorant = Cormorant_Garamond({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-cormorant" });
// Nepali names are shown beside English ones across the site; without these they fall back to
// whatever Devanagari font the visitor's device happens to have (often none on Android/Linux).
const devanagariSans = Noto_Sans_Devanagari({ subsets: ["devanagari"], variable: "--font-devanagari-sans", preload: false });
const devanagariSerif = Noto_Serif_Devanagari({ subsets: ["devanagari"], variable: "--font-devanagari-serif", preload: false });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "HeritageGraph",
  description: "Explore Nepal's cultural heritage as open linked data.",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    apple: "/apple-touch-icon.png",
  },
  openGraph: { siteName: "HeritageGraph", type: "website", locale: "en" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f3ea" },
    { media: "(prefers-color-scheme: dark)", color: "#0c2b31" },
  ],
};

interface RootLayoutProps {
  children: React.ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="en" suppressHydrationWarning className={`${jost.variable} ${cormorant.variable} ${devanagariSans.variable} ${devanagariSerif.variable}`}>
      <body className="flex min-h-screen flex-col antialiased">
        <ThemeProvider>
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[100] focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:outline-2 focus:outline-accent"
          >
            Skip to content
          </a>
          <Header />
          <main id="main" tabIndex={-1} className="flex-1 outline-none">
            {children}
          </main>
          <Footer />
          <ChatWidget />
        </ThemeProvider>
      </body>
    </html>
  );
}
