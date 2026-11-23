import { useState } from "react";
import type { EngineStatus } from "../tauri";
import { Icon } from "../ui/Icon";
import { shortcutLabel } from "../settings/accelerator";
import { Keys } from "../ui/Keys";

const SAMPLE = "Voisynk reads any text you select, in any app, and highlights each word as it speaks.";

/** A first reading, through the real shortcut and panel. While the voice is being set up it waits, and says Finish
 * works meanwhile; once ready it asks for the shortcut (or, when another app has its keys, says to go back and choose
 * another), and says so when a reading starts. When the voice failed or
 * stopped it says so, and points to what to do below. */
export function TryStep({ engine, shortcut, taken, readings }: { engine: EngineStatus; shortcut: string | null; taken: boolean; readings: number }) {
  // Only a reading that starts after this step showed counts.
  const [before] = useState(readings);
  const ready = engine.state === "ready";
  const broken = engine.state === "failed" || engine.state === "installFailed" || engine.state === "stopped";
  return (
    <>
      <h2 id="step-title" tabIndex={-1} aria-describedby="step-count">
        Try it
      </h2>
      {ready && taken && shortcut ? (
        <p>{shortcutLabel(shortcut)} is used by another app. Go back to choose another shortcut.</p>
      ) : ready ? (
        <p>Select the sentence below, then press {shortcut ? <Keys accelerator={shortcut} /> : "your Read selection shortcut"}.</p>
      ) : broken ? (
        <p className="soft">The voice isn't working right now. What to do is below. You can finish now and try it later.</p>
      ) : (
        <p className="soft">Almost there: the voice is still being set up. This step starts by itself when it's ready.</p>
      )}
      <p className={ready ? "setup-sample" : "setup-sample waiting"}>{SAMPLE}</p>
      <p className="setup-done" role="status">
        {ready && readings > before && (
          <>
            <Icon name="ok" />
            That's it. Do the same in any app.
          </>
        )}
      </p>
      {!ready && !broken && (
        <p className="setup-note">
          You can finish now and start using Voisynk: anything you ask it to read starts as soon as the voice is ready.
          The dot on Voisynk's menu bar icon goes away when it's ready.
        </p>
      )}
    </>
  );
}
