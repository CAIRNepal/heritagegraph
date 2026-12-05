import type { Metadata, Viewport } from "next";
import { Inter, Newsreader, Noto_Sans_Devanagari, Noto_Serif_Devanagari } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import { Header } from "@/components/header/Header";
import { Footer } from "@/components/Footer";
import { ChatWidget } from "@/components/chat/ChatWidget";
import { SITE_URL } from "@/lib/config";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const newsreader = Newsreader({ subsets: ["latin"], variable: "--font-newsreader" });
// Nepali names are shown beside English ones across the site; without these they fall back to
// whatever Devanagari font the visitor's device happens to have (often none on Android/Linux).
const devanagariSans = Noto_Sans_Devanagari({ subsets: ["devanagari"], variable: "--font-devanagari-sans", preload: false });
const devanagariSerif = Noto_Serif_Devanagari({ subsets: ["devanagari"], variable: "--font-devanagari-serif", preload: false });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "HeritageGraph",
  description: "Explore Nepal's cultural heritage as open linked data.",
  icons: { icon: "/logo.svg" },
  openGraph: { siteName: "HeritageGraph", type: "website", locale: "en" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fbf8fc" },
    { media: "(prefers-color-scheme: dark)", color: "#1b1b1e" },
  ],
};

interface RootLayoutProps {
  children: React.ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${newsreader.variable} ${devanagariSans.variable} ${devanagariSerif.variable}`}>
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
