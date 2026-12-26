import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { Provider } from '@/components/provider';
import './global.css';

const ibmPlexSans = localFont({
  src: [{ path: './fonts/ibm-plex-sans-latin.woff2', weight: '400 700', style: 'normal' }],
  variable: '--font-ibm-plex-sans',
  display: 'swap',
  adjustFontFallback: false,
  fallback: ['RoveSansFallback'],
  declarations: [{ prop: 'font-stretch', value: '100%' }],
});

const jetbrainsMono = localFont({
  src: [{ path: './fonts/jetbrains-mono-latin.woff2', weight: '100 800', style: 'normal' }],
  variable: '--font-jetbrains-mono',
  display: 'swap',
  adjustFontFallback: false,
  fallback: ['RoveMonoFallback'],
});

export const metadata: Metadata = {
  metadataBase: new URL('https://docs.rove.run'),
  title: { default: 'Rove docs', template: '%s — Rove docs' },
  description:
    'Documentation for Rove, an agentic development environment (ADE) for the terminal: every coding agent in one window, an isolated git worktree per task, hosted engine sessions, and agents that hand tasks to each other.',
  openGraph: {
    type: 'website',
    siteName: 'Rove docs',
    url: 'https://docs.rove.run',
  },
  twitter: { card: 'summary_large_image' },
};

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="en"
      className={`${ibmPlexSans.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <body className="flex flex-col min-h-screen">
        <Provider>{children}</Provider>
      </body>
    </html>
  );
}
