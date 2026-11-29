import type { Metadata } from 'next';
import { Cairo, IBM_Plex_Sans_Arabic, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const cairo = Cairo({
  subsets: ['arabic', 'latin'],
  weight: ['600', '700', '800'],
  variable: '--font-cairo',
  display: 'swap',
});

const ibmPlexArabic = IBM_Plex_Sans_Arabic({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-ibm-arabic',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-jetbrains',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Lumen — مساعد الذكاء الاصطناعي',
  description:
    'Lumen منصة ذكاء اصطناعي عربية متكاملة للمحادثات الذكية، البحث المباشر في الويب، الذاكرة التراكمية، وإدارة الحسابات.',
  openGraph: {
    title: 'Lumen — مساعد الذكاء الاصطناعي',
    description:
      'Lumen منصة ذكاء اصطناعي عربية متكاملة للمحادثات الذكية، البحث المباشر في الويب، الذاكرة التراكمية، وإدارة الحسابات.',
    type: 'website',
    locale: 'ar_SA',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Lumen — مساعد الذكاء الاصطناعي',
    description:
      'Lumen منصة ذكاء اصطناعي عربية متكاملة للمحادثات الذكية، البحث المباشر في الويب، الذاكرة التراكمية، وإدارة الحسابات.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="ar"
      dir="rtl"
      className={`dark ${cairo.variable} ${ibmPlexArabic.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <body
        className="min-h-screen bg-[#212121] text-[#ECECEC] antialiased selection:bg-amber-500/30 selection:text-white"
        style={{ fontFamily: 'var(--font-ibm-arabic), sans-serif' }}
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
