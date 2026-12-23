import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';

const geist = localFont({ src: './fonts/GeistVF.woff', weight: '100 900' });

export const metadata: Metadata = {
  title: 'StakeIt – keep the promises you make to yourself',
  description: 'Put something real behind a promise to yourself, and let your friends be the judge.',
};

export const viewport: Viewport = { themeColor: '#231F20' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>): React.ReactElement {
  return (
    <html lang="en">
      <body className={`${geist.className} antialiased`}>{children}</body>
    </html>
  );
}
