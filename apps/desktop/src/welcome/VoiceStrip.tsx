import { EngineActions } from "../reading/EngineActions";
import { engineActions, reportFor, type Shown } from "../reading/statusLine";
import { ReportButton } from "../report/ReportButton";
import type { EngineStatus } from "../tauri";
import { Icon } from "../ui/Icon";
import { Progress } from "../ui/Progress";
import { voiceStrip } from "./steps";

/** The voice, at the bottom of every step: its progress, "Voice ready", or its problem with what can be done. */
export function VoiceStrip({ engine, problem }: { engine: EngineStatus; problem: Shown | null }) {
  const strip = voiceStrip(engine);
  const seen = { engine, error: null, state: { error: null } };
  const actions = strip.kind === "warn" || strip.kind === "problem" ? engineActions(seen) : [];
  return (
    <div className="voice-strip">
      {problem && (
        <p className="strip-line problem" role="alert">
          <Icon name="alert" />
          <span className="strip-text">
            {problem.shown} <ReportButton problem={problem.problem} />
          </span>
        </p>
      )}
      <div className={`strip-line ${strip.kind}`}>
        {strip.kind === "ready" && <Icon name="ok" />}
        {(strip.kind === "warn" || strip.kind === "problem") && <Icon name="alert" />}
        <span className="strip-text">
          {/* Always there, so a screen reader says each new line; the count is outside it (it changes four times a second). */}
          <span role="status">{strip.line}</span>
          {strip.kind === "busy" && strip.count && <span> · {strip.count}</span>}
        </span>
      </div>
      {strip.kind === "busy" && (
        <Progress
          label="Setting up the voice"
          value={strip.done ?? undefined}
          max={strip.total ?? undefined}
          valueText={strip.count ?? undefined}
        />
      )}
      {actions.length > 0 && (
        <div className="strip-actions">
          <EngineActions actions={actions} engine={seen.engine} problem={reportFor(seen)} />
        </div>
      )}
    </div>
  );
}
