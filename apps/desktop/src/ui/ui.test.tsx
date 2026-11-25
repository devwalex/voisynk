import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button } from "./Button";
import { Group, Row } from "./Group";
import { Icon } from "./Icon";
import { IconButton } from "./IconButton";
import { keyCaps, Keys } from "./Keys";
import { Progress } from "./Progress";
import { PanelPositionPicker } from "./PanelPositionPicker";
import { Pill } from "./Pill";
import { Status } from "./Status";
import { Switch } from "./Switch";
import { TabBar } from "./TabBar";

describe("the shared parts", () => {
  it("hides icons from screen readers", () => {
    const html = renderToStaticMarkup(<Icon name="ok" />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toMatch(/class="(?:[^"]*\s)?icon(?:\s|")/); // Lucide puts its own classes first
  });

  it("says a status in words, never by colour alone", () => {
    const html = renderToStaticMarkup(<Status tone="ok">Allowed</Status>);
    expect(html).toContain("Allowed");
    expect(html).toContain('class="status ok"');
    expect(html).toContain('aria-hidden="true"');
  });

  it("makes real buttons that don't submit", () => {
    expect(renderToStaticMarkup(<Button variant="primary">Continue</Button>)).toBe(
      '<button type="button" class="button primary">Continue</button>',
    );
    expect(renderToStaticMarkup(<Button>Back</Button>)).toContain('class="button plain"');
  });

  it("never lets a caller make a button submit", () => {
    const html = renderToStaticMarkup(<Button type="submit">x</Button>);
    expect(html).toContain('type="button"');
    expect(html).not.toContain('type="submit"');
  });

  it("passes the rest on to the button: hidden, busy", () => {
    const html = renderToStaticMarkup(<IconButton icon="stop" label="Stop" hidden aria-busy />);
    expect(html).toContain('hidden=""');
    expect(html).toContain('aria-busy="true"');
  });

  it("keeps the progress bar inside its track", () => {
    expect(renderToStaticMarkup(<Progress label="p" value={-5} max={200} />)).toContain("width:0%");
    const over = renderToStaticMarkup(<Progress label="p" value={300} max={200} />);
    expect(over).toContain("width:100%");
    expect(over).toContain('aria-valuenow="200"');
  });

  it("puts a row's second line under its label", () => {
    const html = renderToStaticMarkup(
      <Group>
        <Row label="Accessibility" detail="To read the text you select">
          <span>x</span>
        </Row>
      </Group>,
    );
    expect(html).toContain('<div class="group">');
    expect(html).toContain("<small>To read the text you select</small>");
    const id = html.match(/<span id="([^"]+)">Accessibility<\/span>/)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`<div class="row-control" role="group" aria-labelledby="${id}"><span>x</span></div>`);
  });

  it("splits a shortcut into its key caps", () => {
    expect(keyCaps("⌥⇧Space")).toEqual(["⌥", "⇧", "Space"]);
    expect(keyCaps("⌃⌥R")).toEqual(["⌃", "⌥", "R"]);
    expect(keyCaps("F5")).toEqual(["F5"]);
    expect(keyCaps("⌥Keypad 5")).toEqual(["⌥", "Keypad 5"]);
    expect(keyCaps("⌃⌥↑")).toEqual(["⌃", "⌥", "↑"]);
    expect(renderToStaticMarkup(<Keys accelerator="Alt+Space" />)).toBe('<span class="keys"><kbd>⌥</kbd><kbd>Space</kbd></span>');
  });

  it("shows progress with a value, or turning without one", () => {
    const known = renderToStaticMarkup(<Progress label="Download" value={50} max={200} valueText="50 of 200 MB" />);
    expect(known).toContain('role="progressbar"');
    expect(known).toContain('aria-valuenow="50"');
    expect(known).toContain('aria-valuetext="50 of 200 MB"');
    expect(known).toContain("width:25%");
    const turning = renderToStaticMarkup(<Progress label="Setting up" />);
    expect(turning).toContain('class="progress turning"');
    expect(turning).not.toContain("aria-valuenow");
  });

  it("names a button that is only an icon, and says its key in the tooltip", () => {
    const html = renderToStaticMarkup(<IconButton icon="close" label="Close" shortcut="Esc" />);
    expect(html).toMatch(/^<button [^>]*class="icon-button"/);
    expect(html).toContain('aria-label="Close"');
    expect(html).toContain('title="Close (Esc)"');
    expect(html).toContain('aria-hidden="true"');
    expect(renderToStaticMarkup(<IconButton icon="stop" label="Stop" />)).toContain('title="Stop"');
  });

  it("keeps a caller's class and never lets an icon button submit", () => {
    const html = renderToStaticMarkup(<IconButton icon="play" label="Play" className="play waiting" type="submit" />);
    expect(html).toContain('class="icon-button play waiting"');
    expect(html).not.toContain('type="submit"');
  });

  it("draws a select as a pill, still a real select", () => {
    const html = renderToStaticMarkup(
      <Pill aria-label="Speed" value={1} onChange={() => {}}>
        <option value={1}>1×</option>
      </Pill>,
    );
    expect(html).toMatch(/^<span class="pill"><select [^>]*aria-label="Speed"/);
    expect(html).toContain("<option value=\"1\" selected=\"\">1×</option>");
    expect(html).toContain('aria-hidden="true"'); // the chevron
  });

  it("can show an icon in place of the chosen option, the select still there to open", () => {
    const html = renderToStaticMarkup(
      <Pill icon="voice" aria-label="Voice" title="Voice: Heart" value="h" onChange={() => {}}>
        <option value="h">Heart</option>
      </Pill>,
    );
    expect(html).toMatch(/^<span class="pill icon-pill"><svg [^>]*aria-hidden="true"/);
    expect(html).toMatch(/<select [^>]*aria-label="Voice"[^>]*title="Voice: Heart"/);
  });
});

describe("PanelPositionPicker", () => {
  it("is a radio group of five pictures, the chosen one checked and the only one in the tab order", () => {
    const html = renderToStaticMarkup(<PanelPositionPicker value="top-right" onChange={() => {}} />);
    expect(html).toContain('role="radiogroup"');
    expect(html.match(/role="radio"/g)).toHaveLength(5);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-checked="true" tabindex="0" class="position on"[^>]*><span class="screen at-top-right"/);
    expect(html.match(/tabindex="-1"/g)).toHaveLength(4);
    expect(html).toContain("Just below what you selected");
  });

  it("names each picture by its label and describes it by its detail", () => {
    const html = renderToStaticMarkup(<PanelPositionPicker value="top-right" onChange={() => {}} />);
    const described = html.match(/aria-describedby="([^"]+)"/);
    expect(described).not.toBeNull();
    expect(html).toMatch(new RegExp(`id="${described![1]}">Just below what you selected`));
  });

  it("makes a switch a checkbox with the switch role, named by its text", () => {
    const html = renderToStaticMarkup(<Switch label="Launch at login" checked onChange={() => {}} />);
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-label="Launch at login"');
    expect(html).toContain('checked=""');
  });

  it("makes a tab bar a tab list, the chosen tab selected and the only one in the tab order", () => {
    const tabs = [
      { id: "general", label: "General", icon: "settings" },
      { id: "voice", label: "Voice", icon: "voice" },
    ] as const;
    const html = renderToStaticMarkup(<TabBar label="Settings" tabs={tabs} value="voice" onChange={() => {}} panelId="tab-panel" />);
    expect(html).toContain('role="tablist"');
    expect(html).toContain('id="tab-voice" aria-selected="true" aria-controls="tab-panel" tabindex="0"');
    expect(html).toContain('id="tab-general" aria-selected="false" aria-controls="tab-panel" tabindex="-1"');
    expect(html).toContain("General");
  });

  it("says a busy status in blue words, with an icon", () => {
    expect(renderToStaticMarkup(<Status tone="busy">Starting</Status>)).toContain('class="status busy"');
  });
});
