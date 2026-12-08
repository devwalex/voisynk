// What the panel says in place of a reading: a notice, which goes away on its own, or a wait, which stays.

/** How long a notice ("Nothing selected") shows before the panel goes away, unless something is being read. */
export const NOTICE_MS = 2000;

/**
 * A message in place of a reading. `waiting`: it says what a pick is waiting for ("Getting ready to read the screen"),
 * and stays until the reading, a notice or an error replaces it, so the panel doesn't go away meanwhile.
 */
export interface Notice {
  text: string;
  waiting: boolean;
}

export function notice(text: string): Notice {
  return { text, waiting: false };
}

export function waiting(text: string): Notice {
  return { text, waiting: true };
}

/** How long `shown` stays before the panel goes away; null when it stays (a wait, or no notice). */
export function noticeLasts(shown: Notice | null): number | null {
  return shown && !shown.waiting ? NOTICE_MS : null;
}
