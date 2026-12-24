'use client';

import { useState } from 'react';
import { RepCamera, SetTitle, type FinishedSet } from '@/components/rep-camera';
import type { Exercise } from '@/lib/reps/counter';
import { EXERCISES } from '@/lib/reps/words';

/** The counter without a promise, to try it out. */
export function PracticeScreen({ exercise }: { exercise: Exercise }): React.ReactElement {
  const [set, setSet] = useState<FinishedSet | null>(null);
  const other: Exercise = exercise === 'squat' ? 'pullup' : 'squat';

  return (
    <RepCamera
      exercise={exercise}
      progress={null}
      back={{ href: '/', label: 'StakeIt' }}
      aside={
        <a className="underline" href={`/count?exercise=${other}`}>
          Count {EXERCISES[other].many} instead
        </a>
      }
      onFinish={setSet}
    >
      {set && (
        <>
          <SetTitle set={set} exercise={exercise} />
          <p className="mt-6 text-lg">This was practice. Nothing was saved or sent.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a className="btn-main" href={`/new?exercise=${exercise}&reps=${set.reps}`}>
              Promise to do this every week
            </a>
            <a className="btn-quiet" href={`/count?exercise=${exercise}`}>
              Again
            </a>
          </div>
        </>
      )}
    </RepCamera>
  );
}
