import type { Metadata } from 'next';
import { Shell } from '@/components/shell';
import { ClimbScreen } from './screen';

export const metadata: Metadata = { title: 'My climb – StakeIt', robots: 'noindex' };

export default function ClimbPage(): React.ReactElement {
  return (
    <Shell>
      <ClimbScreen />
    </Shell>
  );
}
