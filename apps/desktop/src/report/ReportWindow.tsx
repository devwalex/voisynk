import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { commands } from "../tauri";
import { buttons, CLOSE_AFTER, NOTE_LIMIT, opened, reportText, send, SENT, typed, type ReportView } from "./report";

/** Report this problem: the problem's message, an optional note, what will be sent, and Send. One window at a time: a
 * second Report replaces what it shows ("report-open"). */
export function ReportWindow() {
  const [view, setView] = useState<ReportView>({ state: "loading" });

  useEffect(() => {
    let live = true;
    const show = (problem: number | null) =>
      void commands.reportPreview(problem).then((preview) => live && setView(opened(preview)), () => {});
    const stop = listen<number>("report-open", (event) => show(event.payload));
    // Listen first, then ask: a report opened in between is then heard rather than lost.
    void stop.then(() => show(null));
    return () => {
      live = false;
      void stop.then((unlisten) => unlisten());
    };
  }, []);

  // Sent: the window closes by itself.
  useEffect(() => {
    if (view.state !== "sent") return;
    const timer = setTimeout(() => void getCurrentWindow().hide(), CLOSE_AFTER);
    return () => clearTimeout(timer);
  }, [view.state]);

  const close = () => void getCurrentWindow().hide();
  const { dismiss, send: canSend } = buttons(view);
  if (view.state === "loading") return null;
  if (view.state === "sent") {
    return (
      <div className="settings-page report-page">
        <p role="status">{SENT}</p>
      </div>
    );
  }
  return (
    <div className="settings-page report-page">
      <p className="report-message">{view.message}</p>
      {view.state === "open" && (
        <>
          <label htmlFor="report-note">What were you doing? (optional)</label>
          <textarea
            id="report-note"
            maxLength={NOTE_LIMIT}
            value={view.note}
            onChange={(event) => setView((current) => typed(current, event.target.value))}
          />
          <details>
            <summary>What will be sent</summary>
            <pre className="report-text">{reportText(view.text, view.note)}</pre>
          </details>
          <p className="settings-soft">Nothing you've read is included.</p>
          {view.error && (
            <p className="settings-problem" role="alert">
              {view.error}
            </p>
          )}
        </>
      )}
      <div className="report-buttons">
        <button type="button" onClick={close}>
          {dismiss}
        </button>
        {canSend && view.state === "open" && (
          <button
            type="button"
            aria-disabled={view.sending}
            onClick={() => {
              if (view.sending) return;
              setView({ ...view, sending: true, error: null });
              void send(view, commands.sendReport).then(setView);
            }}
          >
            Send
          </button>
        )}
      </div>
    </div>
  );
}
