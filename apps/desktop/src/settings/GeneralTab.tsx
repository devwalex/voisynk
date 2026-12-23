import { useId } from "react";
import { Group, Row } from "../ui/Group";
import { PanelPositionPicker } from "../ui/PanelPositionPicker";
import { Switch } from "../ui/Switch";
import { UninstallRow } from "./UninstallRow";
import { ShortcutFields } from "./ShortcutFields";
import type { TabProps } from "./tabs";

/** The shortcuts, reading (autoplay, where the panel shows) and startup. */
export function GeneralTab({ settings, save }: TabProps) {
  const panelLabel = useId();
  return (
    <>
      <h2 className="group-title">Shortcuts</h2>
      <ShortcutFields shortcuts={settings.shortcuts} unavailable={settings.unavailable} onChange={(shortcuts) => save({ shortcuts })} hint />
      <h2 className="group-title">Reading</h2>
      <Group>
        <Row label="Start reading as soon as text is picked">
          <Switch label="Start reading as soon as text is picked" checked={settings.autoplay} onChange={(autoplay) => save({ autoplay })} />
        </Row>
      </Group>
      <p className="group-label" id={panelLabel}>
        Show the panel
      </p>
      <PanelPositionPicker
        labelledBy={panelLabel}
        value={settings.panelPosition}
        onChange={(panelPosition) => panelPosition !== settings.panelPosition && save({ panelPosition })}
      />
      <h2 className="group-title">Startup</h2>
      <Group>
        <Row label="Launch at Startup" detail="Automatically opens Voisynk when you start your Mac.">
          <Switch label="Launch at Startup" checked={settings.launchAtLogin} onChange={(launchAtLogin) => save({ launchAtLogin })} />
        </Row>
      </Group>
      <h2 className="group-title">Uninstall</h2>
      <Group>
        <UninstallRow />
      </Group>
    </>
  );
}
