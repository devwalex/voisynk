import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../tauri", () => ({ commands: { uninstall: vi.fn() } }));

import { commands } from "../tauri";
import { UninstallView, confirmUninstall, type UninstallState } from "./UninstallRow";

const uninstall = vi.mocked(commands.uninstall);
const noop = { onAsk: () => {}, onCancel: () => {}, onConfirm: () => {} };
const view = (state: UninstallState, message?: string) => renderToStaticMarkup(<UninstallView state={state} message={message} {...noop} />);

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

  it("after a failure shows the sentence it was given", () => {
    const html = view("failed", "Move Voisynk to Applications, open it from there, then try again.");
    expect(html).toContain("Move Voisynk to Applications, open it from there, then try again.");
    expect(html).not.toContain("Couldn&#x27;t uninstall");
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

  it("shows the sentence the command rejects with", async () => {
    uninstall.mockRejectedValue("Move Voisynk to Applications, open it from there, then try again.");
    const seen: [UninstallState, string | undefined][] = [];
    await confirmUninstall((s, m) => seen.push([s, m]));
    expect(seen).toEqual([["waiting", undefined], ["failed", "Move Voisynk to Applications, open it from there, then try again."]]);
  });

  it("shows the fixed sentence when the rejection isn't a sentence", async () => {
    for (const rejection of [new Error("rm: Permission denied"), "", "  ", undefined, 7]) {
      uninstall.mockRejectedValue(rejection);
      const seen: [UninstallState, string | undefined][] = [];
      await confirmUninstall((s, m) => seen.push([s, m]));
      expect(seen).toEqual([["waiting", undefined], ["failed", "Couldn't uninstall Voisynk. Try again."]]);
    }
  });
});
