import { describe, expect, it } from "vitest";
import type { Settings } from "../tauri";
import { oneAtATime, refusal } from "./saves";

const base: Settings = {
  voice: "af_heart",
  speed: 1,
  shortcuts: { readSelection: "Alt+Space", pickFromScreen: "Alt+Shift+Space" },
  device: "auto",
  launchAtLogin: false,
  autoplay: true,
  panelPosition: "bottom-right",
  highlight: { enabled: true, style: "fill", color: "#ffe066", sentenceBand: true },
  checkForUpdates: true,
  unavailable: [],
};

/** update_settings as Settings calls it: each call is kept, and answered when the test says. */
function rust() {
  const sent: Settings[] = [];
  const answers: { keep: (saved: Settings) => void; refuse: (err: unknown) => void }[] = [];
  const send = (next: Settings) => {
    sent.push(next);
    return new Promise<Settings>((keep, refuse) => answers.push({ keep, refuse }));
  };
  const shown: Settings[] = [];
  const refused: unknown[] = [];
  const saves = oneAtATime(send, (saved) => shown.push(saved), (err) => refused.push(err));
  return { sent, answers, shown, refused, saves };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("Settings' saves", () => {
  it("sends a change at once when none is on its way, and shows what Rust kept", async () => {
    const { sent, answers, shown, saves } = rust();
    saves.save(base, { autoplay: false });
    expect(sent).toEqual([{ ...base, autoplay: false }]);
    answers[0].keep({ ...base, autoplay: false });
    await settle();
    expect(shown).toEqual([{ ...base, autoplay: false }]);
  });

  it("sends a change made while one is on its way after it, merged into what that one returned", async () => {
    const { sent, answers, shown, saves } = rust();
    saves.save(base, { shortcuts: { ...base.shortcuts, readSelection: "Alt+T" } });
    saves.save({ ...base, shortcuts: { ...base.shortcuts, readSelection: "Alt+T" } }, { launchAtLogin: true });
    expect(sent).toHaveLength(1);
    // Rust couldn't use Alt+T and kept Alt+Space: the second save mustn't send Alt+T again.
    answers[0].keep(base);
    await settle();
    expect(sent[1]).toEqual({ ...base, launchAtLogin: true });
    expect(shown).toEqual([{ ...base, launchAtLogin: true }]);
    answers[1].keep({ ...base, launchAtLogin: true });
    await settle();
    expect(shown).toEqual([{ ...base, launchAtLogin: true }, { ...base, launchAtLogin: true }]);
  });

  it("sends every change made meanwhile as one save, the latest of each winning", async () => {
    const { sent, answers, saves } = rust();
    saves.save(base, { autoplay: false });
    saves.save(base, { launchAtLogin: true });
    saves.save(base, { speed: 1.5 });
    saves.save(base, { launchAtLogin: false });
    answers[0].keep({ ...base, autoplay: false });
    await settle();
    expect(sent).toEqual([
      { ...base, autoplay: false },
      { ...base, autoplay: false, launchAtLogin: false, speed: 1.5 },
    ]);
  });

  it("says what was waiting, to keep it on screen over what an event brings", async () => {
    const { answers, saves } = rust();
    expect(saves.waiting()).toEqual({});
    saves.save(base, { autoplay: false });
    expect(saves.waiting()).toEqual({});
    saves.save(base, { speed: 1.5 });
    expect(saves.waiting()).toEqual({ speed: 1.5 });
    answers[0].keep(base);
    await settle();
    expect(saves.waiting()).toEqual({});
  });

  it("shows a refusal, and what Rust kept, and sends the change waiting on what it kept", async () => {
    const { sent, answers, shown, refused, saves } = rust();
    saves.save(base, { launchAtLogin: true });
    saves.save({ ...base, launchAtLogin: true }, { autoplay: false });
    const refusal = { error: "Couldn't change launch at startup. Try again.", problem: 2, settings: base };
    answers[0].refuse(refusal);
    await settle();
    expect(refused).toEqual([refusal]);
    expect(sent[1]).toEqual({ ...base, autoplay: false });
    expect(shown).toEqual([{ ...base, autoplay: false }]);
  });

  it("shows what Rust kept after a refusal with nothing waiting", async () => {
    const { answers, shown, refused, saves } = rust();
    saves.save(base, { launchAtLogin: true });
    answers[0].refuse({ error: "Couldn't change launch at startup. Try again.", problem: null, settings: base });
    await settle();
    expect(refused).toHaveLength(1);
    expect(shown).toEqual([base]);
  });

  it("sends the change waiting on what was sent when the failure says nothing kept", async () => {
    const { sent, answers, shown, refused, saves } = rust();
    saves.save(base, { autoplay: false });
    saves.save(base, { speed: 1.5 });
    answers[0].refuse("The window is gone");
    await settle();
    expect(refused).toEqual(["The window is gone"]);
    expect(sent[1]).toEqual({ ...base, autoplay: false, speed: 1.5 });
    expect(shown).toEqual([{ ...base, autoplay: false, speed: 1.5 }]);
  });

  it("sends at once again once the saves on their way are answered", async () => {
    const { sent, answers, saves } = rust();
    saves.save(base, { autoplay: false });
    answers[0].keep({ ...base, autoplay: false });
    await settle();
    saves.save({ ...base, autoplay: false }, { speed: 2 });
    expect(sent).toEqual([{ ...base, autoplay: false }, { ...base, autoplay: false, speed: 2 }]);
  });
});

describe("refusal", () => {
  it("is what Rust said when it refused a save, and null for any other failure", () => {
    const refused = { error: "Both shortcuts can't be the same. Choose another one.", problem: null, settings: {} };
    expect(refusal(refused)).toBe("Both shortcuts can't be the same. Choose another one.");
    expect(refusal("the window went away")).toBeNull();
    expect(refusal(new Error("x"))).toBeNull();
  });
});
