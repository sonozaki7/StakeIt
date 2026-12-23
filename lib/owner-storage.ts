const key = (goalId: string): string => `stakeit:owner:${goalId}`;

/** Storage can be blocked, for example in some private windows. */
export function storageWorks(): boolean {
  try {
    window.localStorage.setItem('stakeit:test', '1');
    window.localStorage.removeItem('stakeit:test');
    return true;
  } catch {
    return false;
  }
}

export function saveOwnerToken(goalId: string, token: string): void {
  try {
    window.localStorage.setItem(key(goalId), token);
  } catch {
    // Storage can be blocked, for example in a private window.
  }
}

export function loadOwnerToken(goalId: string): string | null {
  try {
    return window.localStorage.getItem(key(goalId));
  } catch {
    return null;
  }
}
