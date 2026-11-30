import type { Metadata } from 'next';
import {
  Inter,
  Newsreader,
  Geist_Mono,
  Noto_Sans_Devanagari,
  Noto_Serif_Devanagari,
} from 'next/font/google';
import './globals.css';
import NextAuthSessionProvider from './SessionProvider';
import React from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages } from 'next-intl/server';

// Latin faces per DESIGN.md. The next/font variable classes sit on <html> (not
// <body>) so :root in globals.css can resolve them. They define --font-inter / --font-newsreader, which
// globals.css maps onto --font-sans / --font-serif.
const inter = Inter({
  variable: '--font-inter',
  subsets: ['latin'],
  display: 'swap',
});

const newsreader = Newsreader({
  variable: '--font-newsreader',
  subsets: ['latin'],
  display: 'swap',
});

// Devanagari. Neither Inter nor Newsreader ships a Devanagari subset, so every
// ne.json string previously rendered in whatever the OS happened to fall back
// to — different on macOS, Windows and Android, and never the intended face.
// These two are bound to --font-sans / --font-serif for `:root:lang(ne)` in
// globals.css, so existing font-sans / font-serif utilities pick them up with
// no per-component changes. Weights are kept tight to protect the LCP budget.
const notoSansDevanagari = Noto_Sans_Devanagari({
  variable: '--font-devanagari',
  subsets: ['devanagari'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

const notoSerifDevanagari = Noto_Serif_Devanagari({
  variable: '--font-devanagari-serif',
  subsets: ['devanagari'],
  weight: ['400', '600', '700'],
  display: 'swap',
});

const geistMono = Geist_Mono({
  subsets: ['latin'],
  weight: ['400', '600', '700'],
  variable: '--font-geist-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title:
    'HeritageGraph: Preserving Cultural Heritage and Identity Through Knowledge Graphs',
  description:
    'HeritageGraph is a research initiative by CAIR-Nepal that uses AI and Knowledge Graphs to digitally preserve cultural heritage, history, art, and traditions—safeguarding shared identity for future generations.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    title: 'HeritageGraph',
  },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const locale = await getLocale();
  const messages = await getMessages();

  return (
    <html
      lang={locale}
      className={`${inter.variable} ${newsreader.variable} ${geistMono.variable} ${notoSansDevanagari.variable} ${notoSerifDevanagari.variable}`}
      suppressHydrationWarning
    >
      <body
        className="font-sans antialiased"
        suppressHydrationWarning
      >
        <NextIntlClientProvider locale={locale} messages={messages}>
          <NextAuthSessionProvider>{children}</NextAuthSessionProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
