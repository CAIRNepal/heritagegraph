import type { Metadata } from 'next';
import {
  Jost,
  Cormorant_Garamond,
  Geist_Mono,
  Noto_Sans_Devanagari,
  Noto_Serif_Devanagari,
  Noto_Naskh_Arabic,
} from 'next/font/google';
import './globals.css';
import NextAuthSessionProvider from './SessionProvider';
import { ChatContextWrapper } from '@/providers/ChatContextWrapper';
import React from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages } from 'next-intl/server';

// Latin faces from the brand sheet: Jost for interface and body text,
// Cormorant Garamond (SemiBold for display) for headings and the wordmark.
// The next/font variable classes sit on <html> (not <body>) so :root in
// globals.css can resolve them. They define --font-jost / --font-cormorant,
// which globals.css maps onto --font-sans / --font-serif.
const jost = Jost({
  variable: '--font-jost',
  // latin-ext carries the Turkish letters (ğ ş İ ı) of the Turkish interface.
  subsets: ['latin', 'latin-ext'],
  display: 'swap',
});

const cormorant = Cormorant_Garamond({
  variable: '--font-cormorant',
  subsets: ['latin', 'latin-ext'],
  weight: ['500', '600', '700'],
  display: 'swap',
});

// Devanagari. Neither Jost nor Cormorant ships a Devanagari subset, so every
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

// Arabic script, for record content in Ottoman Turkish (`ota`, right-to-left).
// The interface is never Arabic-script, so this face is bound only to content
// marked :lang(ota) in globals.css and is not preloaded; the browser fetches it
// the first time such text is on screen.
const notoNaskhArabic = Noto_Naskh_Arabic({
  variable: '--font-arabic',
  subsets: ['arabic'],
  weight: ['400', '600'],
  display: 'swap',
  preload: false,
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
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-touch-icon.png',
  },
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
      className={`${jost.variable} ${cormorant.variable} ${geistMono.variable} ${notoSansDevanagari.variable} ${notoSerifDevanagari.variable} ${notoNaskhArabic.variable}`}
      suppressHydrationWarning
    >
      <body
        className="font-sans antialiased"
        suppressHydrationWarning
      >
        {/* Before paint: if the curator splash already ran in this tab, mark
            <html> so CSS hides it and later hard loads do not flash it. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(sessionStorage.getItem('hg-curator-splash')==='1')document.documentElement.dataset.hgSplash='seen'}catch(e){}",
          }}
        />
        <NextIntlClientProvider locale={locale} messages={messages}>
          <NextAuthSessionProvider>
            {/* One assistant for every shell: mounted here so moving between
                pages (and route groups) never remounts the open panel. */}
            <ChatContextWrapper surface="dashboard">{children}</ChatContextWrapper>
          </NextAuthSessionProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
