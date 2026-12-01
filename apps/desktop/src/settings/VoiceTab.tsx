import { useId } from "react";
import { EngineActions } from "../reading/EngineActions";
import { settingsActions, waitingForInternet } from "../reading/statusLine";
import type { EngineStatus, Settings } from "../tauri";
import { Group, Row } from "../ui/Group";
import { Status } from "../ui/Status";
import { CacheRow } from "./CacheRow";
import { ModelMenu } from "./ModelMenu";
import { MODELS, modelLine } from "./models";
import type { TabProps } from "./tabs";
import { engineHeadline, engineTone } from "./voice";

/** The speech engine (its status and actions, where it runs) and the speech it keeps. */
export function VoiceTab({ settings, save, engine }: TabProps & { engine: EngineStatus }) {
  // Changing where it runs restarts the engine, which would cancel and restart the setup: it waits until the voice is set up.
  const settingUp = engine.state === "installing";
  const hintId = useId();
  const failed = engine.state === "failed" || engine.state === "installFailed";
  const detail = failed ? (
    <span className="problem-text">{engine.error}</span>
  ) : engine.state === "waitingForInternet" ? (
    waitingForInternet(engine.update)
  ) : null;
  return (
    <>
      <h2 className="group-title">Speech engine</h2>
      <Group>
        <Row label={<Status tone={engineTone(engine)}>{engineHeadline(engine)}</Status>} detail={detail}>
          <EngineActions actions={settingsActions(engine)} engine={engine} problem={failed ? engine.problem : null} />
        </Row>
        <Row label="Runs on" detail={settingUp ? <span id={hintId}>This can be changed once the voice is set up.</span> : null}>
          <select aria-label="Runs on" aria-describedby={settingUp ? hintId : undefined} value={settings.device} disabled={settingUp} onChange={(e) => save({ device: e.target.value as Settings["device"] })}>
            <option value="auto">Auto</option>
            <option value="cpu">CPU</option>
            <option value="mps">Apple GPU</option>
          </select>
        </Row>
      </Group>
      <h2 className="group-title">Saved speech</h2>
      <CacheRow engine={engine} />
      <h2 className="group-title">Speech model</h2>
      <Group>
        <Row label="Model" detail={modelLine(MODELS[0])}>
          <ModelMenu models={MODELS} value={MODELS[0].id} onChoose={() => {}} />
        </Row>
      </Group>
    </>
  );
}
