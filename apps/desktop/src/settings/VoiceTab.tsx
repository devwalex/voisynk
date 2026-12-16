import { EngineActions } from "../reading/EngineActions";
import { settingsActions, waitingForInternet } from "../reading/statusLine";
import type { EngineStatus } from "../tauri";
import { Group, Row } from "../ui/Group";
import { Status } from "../ui/Status";
import { CacheRow } from "./CacheRow";
import { ModelMenu } from "./ModelMenu";
import { MODELS, modelLine } from "./models";
import type { TabProps } from "./tabs";
import { engineHeadline, engineTone } from "./voice";

/** The speech engine (its status and actions) and the speech model */
export function VoiceTab({ engine }: TabProps & { engine: EngineStatus }) {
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
