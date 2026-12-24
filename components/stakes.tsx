export type StakeState = 'kept' | 'missed' | 'open' | 'now' | 'ahead';

export const STATE_WORDS: Record<StakeState, string> = {
  kept: 'kept',
  missed: 'missed',
  open: 'waiting for the judges',
  now: 'happening now',
  ahead: 'not started',
};

/** One stake in the ground. The flag is up if the promise was kept, and down if it was not. */
export function Stake({ state, className }: { state: StakeState; className?: string }): React.ReactElement {
  return (
    <svg viewBox="0 0 56 84" className={className} aria-hidden="true">
      {state === 'missed' ? (
        <g>
          <path d="M14 78 L50 64" stroke="#231F20" strokeWidth="6" strokeLinecap="round" />
          <path d="M49 64 L30 54 L33 71 Z" fill="#B9AE9F" />
        </g>
      ) : (
        <g>
          <path
            d="M14 78 L20 8"
            stroke="#231F20"
            strokeWidth="6"
            strokeLinecap="round"
            opacity={state === 'ahead' ? 0.25 : 1}
          />
          {state === 'kept' && (
            <g className="flag-up">
              <path className="flag-wave" d="M22 8 L54 25 L19 38 Z" fill="#BF4128" />
            </g>
          )}
          {state === 'now' && <path d="M22 8 L54 25 L19 38 Z" fill="#F6D86B" stroke="#231F20" strokeWidth="2" />}
          {state === 'open' && (
            <path d="M22 8 L54 25 L19 38 Z" fill="none" stroke="#231F20" strokeWidth="2.5" strokeDasharray="4 4" />
          )}
        </g>
      )}
    </svg>
  );
}

export function StakeRow({
  states,
  unit,
  notes,
}: {
  states: StakeState[];
  unit: string;
  notes?: string[];
}): React.ReactElement {
  return (
    <ol className="grid grid-cols-[repeat(auto-fit,minmax(3.75rem,1fr))] gap-y-4">
      {states.map((state, i) => (
        <li key={i} className="border-b-4 border-ink text-center">
          <span className="sr-only">
            {unit} {i + 1}: {STATE_WORDS[state]}
          </span>
          <span aria-hidden="true" className="block text-xs font-semibold text-soft">
            {notes?.[i] || '\u00a0'}
          </span>
          <Stake key={state} state={state} className="mx-auto h-20 w-14 sm:h-24 sm:w-16" />
        </li>
      ))}
    </ol>
  );
}
