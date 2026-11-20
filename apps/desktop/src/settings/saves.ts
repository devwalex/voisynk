// Settings' changes reach Rust one at a time: two quick changes sent together could each be built on what was there
// before the other, and the one answered last would undo the first.
import { message, type Settings } from "../tauri";

export interface Saves {
  /** Save `changes` made on top of `current` (what Settings shows): sent at once when no save is on its way; otherwise
   * after it, merged into what that one returned. */
  save(current: Settings, changes: Partial<Settings>): void;
  /** The changes waiting to be sent: kept on screen over the settings an event brings meanwhile. */
  waiting(): Partial<Settings>;
}

/** What a refusal says was kept (update_settings' Refusal), or null for any other failure. */
function kept(err: unknown): Settings | null {
  if (err && typeof err === "object" && "settings" in err && err.settings && typeof err.settings === "object") {
    return err.settings as Settings;
  }
  return null;
}

/** What Rust said when it refused a save (update_settings' Refusal, in plain words), or null for any other failure. */
export function refusal(err: unknown): string | null {
  return kept(err) ? message(err) : null;
}

/**
 * Saves sent with `send` one at a time. `onSaved` gets what Rust kept (with the changes waiting on top, until they're
 * sent too), and `onRefused` a save's failure, after which the changes waiting are sent on what Rust kept.
 */
export function oneAtATime(
  send: (next: Settings) => Promise<Settings>,
  onSaved: (saved: Settings) => void,
  onRefused: (err: unknown) => void,
): Saves {
  let sending = false;
  let waiting: Partial<Settings> | null = null;

  function sendNow(next: Settings) {
    sending = true;
    send(next).then(answered, (err) => {
      onRefused(err);
      answered(kept(err) ?? next);
    });
  }

  function answered(saved: Settings) {
    if (!waiting) {
      sending = false;
      onSaved(saved);
      return;
    }
    const next = { ...saved, ...waiting };
    waiting = null;
    onSaved(next);
    sendNow(next);
  }

  return {
    save(current, changes) {
      if (sending) waiting = { ...waiting, ...changes };
      else sendNow({ ...current, ...changes });
    },
    waiting: () => ({ ...waiting }),
  };
}
