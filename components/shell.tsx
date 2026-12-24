import Link from 'next/link';
import { CHAIN_ID } from '@/lib/promise/config';

const NETWORK = CHAIN_ID === 31337 ? 'a demo chain on your computer' : 'Base Sepolia, a test network';

export function Shell({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <div className="flex min-h-screen flex-col">
      <p className="bg-ink px-4 py-2 text-center text-sm text-paper">
        Runs on {NETWORK}. The coins have no value, and the contract has not been audited.
      </p>
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-5">
        <Link href="/" className="flex items-center gap-2.5 text-xl font-bold tracking-tight">
          <svg viewBox="0 0 180 180" className="h-9 w-9" aria-hidden="true">
            <circle cx="90" cy="90" r="87" fill="#F6D86B" />
            <path d="M50 147 L70 33" stroke="#231F20" strokeWidth="12" strokeLinecap="round" />
            <path d="M75 31 L146 73 L65 98 Z" fill="#BF4128" />
          </svg>
          StakeIt
        </Link>
        <nav className="flex items-center gap-5 font-medium">
          <Link href="/climb" className="underline-offset-4 hover:underline">
            My climb
          </Link>
          <a href="https://github.com/sonozaki7/StakeIt" className="underline-offset-4 hover:underline">
            GitHub
          </a>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-5 pb-20">{children}</main>
      <footer className="border-t-2 border-ink/10 px-5 py-6 text-center text-sm text-soft">
        Open source under the MIT licence.{' '}
        <a className="underline" href="https://github.com/sonozaki7/StakeIt/blob/main/docs/contract.md">
          How the contract works
        </a>
      </footer>
    </div>
  );
}
