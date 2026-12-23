export interface Duration {
  weeks: number;
  label: string;
}

const MAX_WEEKS = 52;

/**
 * Reads "10d", "6 weeks" or "2mon". Goals run in whole weeks, so days round up,
 * and the label always says what will really happen.
 */
export function parseDuration(input: string): Duration | null {
  const match = input.trim().match(/^(\d+)\s*(d|days?|w|wks?|weeks?|m|mo|mon|months?)?$/i);
  if (!match) return null;

  const value = parseInt(match[1], 10);
  const unit = (match[2] || 'w').toLowerCase()[0];
  const weeks = unit === 'd' ? Math.ceil(value / 7) : unit === 'm' ? value * 4 : value;

  if (weeks < 1 || weeks > MAX_WEEKS) return null;
  return { weeks, label: `${weeks} week${weeks === 1 ? '' : 's'}` };
}
