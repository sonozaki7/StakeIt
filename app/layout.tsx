import type { Metadata } from 'next';
import localFont from 'next/font/local';
import './globals.css';

const geist = localFont({ src: './fonts/GeistVF.woff', weight: '100 900' });

export const metadata: Metadata = {
  title: 'StakeIt - Commitment Contracts',
  description: 'Put something real behind the promises you make to yourself.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>): React.ReactElement {
  return (
    <html lang="en">
      <body className={`${geist.className} antialiased`}>
        {children}
      </body>
    </html>
  );
}
