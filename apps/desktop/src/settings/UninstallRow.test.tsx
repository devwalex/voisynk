import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../tauri", () => ({ commands: { uninstall: vi.fn() } }));

import { commands } from "../tauri";
import { UninstallView, confirmUninstall, type UninstallState } from "./UninstallRow";

const uninstall = vi.mocked(commands.uninstall);
const noop = { onAsk: () => {}, onCancel: () => {}, onConfirm: () => {} };
const view = (state: UninstallState) => renderToStaticMarkup(<UninstallView state={state} {...noop} />);

beforeEach(() => {
  uninstall.mockReset();
});

describe("the uninstall row", () => {
  it("at first names what it does and offers Uninstall…", () => {
    const html = view("idle");
    expect(html).toContain("Uninstall Voisynk");
    expect(html).toContain("Removes Voisynk, its voice and everything it saved.");
    expect(html).toContain("Uninstall…");
    expect(html).not.toContain("Cancel");
  });

  it("asks once, with Cancel and a danger Uninstall", () => {
    const html = view("asking");
    expect(html).toContain("Uninstall Voisynk? This can&#x27;t be undone.");
    expect(html).toContain(">Cancel<");
    expect(html).toMatch(/class="button danger"[^>]*>Uninstall</);
    expect(html).not.toContain("disabled");
  });

  it("disables both buttons while it waits", () => {
    const html = view("waiting");
    expect(html.match(/disabled=""/g)).toHaveLength(2);
  });

  it("after a failure says so in plain words and offers the first state's button again", () => {
    const html = view("failed");
    expect(html).toContain("Couldn&#x27;t uninstall Voisynk. Try again.");
    expect(html).toContain("Uninstall…");
  });
});

describe("confirming", () => {
  it("calls uninstall once and waits", async () => {
    uninstall.mockReturnValue(new Promise(() => {}));
    const seen: UninstallState[] = [];
    void confirmUninstall((s) => seen.push(s));
    expect(uninstall).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(["waiting"]);
  });

  it("goes to the failed state when it rejects, never showing the raw error", async () => {
    uninstall.mockRejectedValue("rm: /Users/x: Permission denied");
    const seen: UninstallState[] = [];
    await confirmUninstall((s) => seen.push(s));
    expect(seen).toEqual(["waiting", "failed"]);
  });
});
