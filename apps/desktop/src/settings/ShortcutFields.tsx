import { useEffect, useRef, useState } from "react";
import { commands, type Shortcuts } from "../tauri";
import { Group, Row } from "../ui/Group";
import { Icon } from "../ui/Icon";
import { Keys } from "../ui/Keys";
import { DEFAULT_SHORTCUTS, recordKey, resetLabel, shortcutLabel, takenByTheOther, unavailableNotice } from "./accelerator";

const SHORTCUTS: { key: keyof Shortcuts; label: string; detail: string }[] = [
  { key: "readSelection", label: "Read selection", detail: "Reads the text you selected" },
  { key: "pickFromScreen", label: "Pick from screen", detail: "Drag a box around text on the screen" },
];

/** One shortcut's field: its keys with a pencil ("Click to change" on hover), or, while recording, "Press keys…" and Esc. */
export function ShortcutField({
  label,
  keys,
  recording,
  onStart,
  onStop,
  fieldRef,
}: {
  label: string;
  keys: string;
  recording: boolean;
  onStart: () => void;
  onStop: () => void;
  fieldRef?: (button: HTMLButtonElement | null) => void;
}) {
  return (
    <button
      type="button"
      ref={fieldRef}
      className={recording ? "shortcut-field recording" : "shortcut-field"}
      title={recording ? undefined : "Click to change"}
      aria-pressed={recording}
      aria-label={recording ? `${label} shortcut: press the keys, or Esc to cancel` : `${label} shortcut, ${shortcutLabel(keys)}. Press to change`}
      onClick={onStart}
      onBlur={onStop}
    >
      {recording ? (
        <>
          <span className="soft">Press keys…</span>
          <kbd>Esc</kbd>
        </>
      ) : (
        <>
          <Keys accelerator={keys} />
          <Icon name="pencil" className="pencil" />
        </>
      )}
    </button>
  );
}

/**
 * The two shortcuts, each a field to click and press new keys in, with ↺ back to its default; under them, why a
 * recording was refused and which shortcut another app has. Settings' General tab and setup's Shortcuts step use it.
 * While recording, the shortcuts are paused, so pressing one is recorded rather than run; Esc, a click elsewhere or the
 * window losing focus stops it.
 */
export function ShortcutFields({
  shortcuts,
  unavailable,
  onChange,
  hint = false,
}: {
  shortcuts: Shortcuts;
  unavailable?: (keyof Shortcuts)[];
  onChange: (next: Shortcuts) => void;
  hint?: boolean;
}) {
  const [recording, setRecording] = useState<keyof Shortcuts | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const field = useRef<HTMLButtonElement | null>(null);
  // The newest shortcuts and callback, for the key listener (it's set up once per recording).
  const latest = useRef({ shortcuts, onChange });
  latest.current = { shortcuts, onChange };

  /** Take `keys` for `key`, unless the other shortcut has them; says whether it did. */
  function choose(key: keyof Shortcuts, keys: string): boolean {
    const taken = takenByTheOther(latest.current.shortcuts, key, keys);
    if (taken) {
      setRefusal(taken);
      return false;
    }
    setRefusal(null);
    latest.current.onChange({ ...latest.current.shortcuts, [key]: keys });
    return true;
  }

  useEffect(() => {
    if (!recording) return;
    void commands.pauseShortcuts().catch(() => {});
    const stop = () => setRecording(null);
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      const recorded = recordKey(event);
      if (recorded.kind === "cancel") return stop();
      if (recorded.kind === "refused") return setRefusal(recorded.reason);
      if (recorded.kind === "wait") return;
      if (choose(recording, recorded.keys)) stop();
    };
    // WebKit doesn't focus a button on a click, so the field's onBlur rarely fires: a click anywhere else ends it too.
    const onPointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node && field.current?.contains(event.target))) stop();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("blur", stop);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("blur", stop);
      void commands.resumeShortcuts().catch(() => {});
    };
  }, [recording]);

  const notices = SHORTCUTS.map(({ key }) => (recording === key ? null : unavailableNotice({ shortcuts, unavailable }, key))).filter(
    (notice): notice is string => notice !== null,
  );
  return (
    <>
      <Group>
        {SHORTCUTS.map(({ key, label, detail }) => {
          const on = recording === key;
          const reset = on ? null : resetLabel(shortcuts, key);
          return (
            <Row key={key} label={label} detail={detail}>
              {reset && (
                <button type="button" className="shortcut-reset" title={reset} aria-label={`${label}: ${reset}`} onClick={() => choose(key, DEFAULT_SHORTCUTS[key])}>
                  <Icon name="reset" />
                </button>
              )}
              <ShortcutField
                label={label}
                keys={shortcuts[key]}
                recording={on}
                fieldRef={
                  on
                    ? (button) => {
                        field.current = button; // nothing returned: React 19 would take it as the ref's cleanup
                      }
                    : undefined
                }
                onStart={() => {
                  setRefusal(null);
                  setRecording(key);
                }}
                onStop={() => setRecording(null)}
              />
            </Row>
          );
        })}
      </Group>
      {hint && <p className="group-note">Click a shortcut, then press the new keys. Esc cancels.</p>}
      {refusal && (
        <p className="problem-line" role="alert">
          {refusal}
        </p>
      )}
      {notices.map((notice) => (
        <p key={notice} className="problem-line" role="alert">
          {notice}
        </p>
      ))}
    </>
  );
}
