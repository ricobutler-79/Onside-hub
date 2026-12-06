import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Onside Hub', template: '%s · Onside Hub' },
  description: 'The Onside team workspace',
  robots: { index: false, follow: false },
  icons: { icon: '/favicon.svg', apple: '/app-icons/apple-touch-icon.png' },
};

export const viewport: Viewport = { themeColor: '#27282d' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <body>{children}</body>
    </html>
  );
}
