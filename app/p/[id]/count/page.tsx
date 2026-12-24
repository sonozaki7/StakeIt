import type { Metadata } from 'next';
import { CountScreen } from './screen';

export const metadata: Metadata = { title: 'Count a set – StakeIt', referrer: 'no-referrer', robots: 'noindex' };

export default async function PromiseCountPage({ params }: { params: Promise<{ id: string }> }): Promise<React.ReactElement> {
  return <CountScreen id={(await params).id} />;
}
