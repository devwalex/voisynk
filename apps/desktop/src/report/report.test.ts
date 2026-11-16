import { describe, expect, it } from "vitest";
import type { Preview } from "../tauri";
import { buttons, CLOSE_AFTER, NOTE_LIMIT, opened, reportText, send, SENT, typed } from "./report";

const text = "The speech engine stopped unexpectedly.\n\nVoisynk 0.2.0 · macOS 15.6.1 · Mac15,3 (Apple M3)\n\n── The log before it (2 lines) ──\na\nb";
const shown: Preview = { state: "shown", problem: 4, message: "The speech engine stopped unexpectedly.", text, crash: false };

describe("reportText", () => {
  it("shows the report as it will be sent, with the note at its end once there is one (as report.rs does)", () => {
    expect(reportText(text, "")).toBe(text);
    expect(reportText(text, "  \n ")).toBe(text);
    expect(reportText(text, "  It stopped after I switched voices.\n")).toBe(`${text}\n\n── Your note ──\nIt stopped after I switched voices.`);
    // Trimmed as report.rs trims it (Rust's whitespace): U+0085 goes, U+FEFF stays.
    expect(reportText(text, "\u0085Hi\u0085")).toBe(`${text}\n\n── Your note ──\nHi`);
    expect(reportText(text, "\ufeffHi")).toBe(`${text}\n\n── Your note ──\n\ufeffHi`);
  });
});

describe("the report window", () => {
  it("opens on the problem's message, with an empty note, and Cancel and Send", () => {
    const view = opened(shown);
    expect(view).toEqual({ state: "open", problem: 4, message: shown.message, text, crash: false, note: "", error: null, sending: false });
    expect(buttons(view)).toEqual({ dismiss: "Cancel", send: true });
  });

  it("asks about a crash with Not now in place of Cancel", () => {
    const view = opened({ ...shown, crash: true, message: "Voisynk quit unexpectedly last time." });
    expect(buttons(view)).toEqual({ dismiss: "Not now", send: true });
  });

  it("takes a note of up to 1,000 characters, and shows it at the end of what will be sent as it's typed", () => {
    const view = typed(opened(shown), "After a voice change.");
    expect(view.state === "open" && reportText(view.text, view.note)).toBe(`${text}\n\n── Your note ──\nAfter a voice change.`);
    const long = typed(opened(shown), "é".repeat(1500));
    expect(long.state === "open" && [...long.note].length).toBe(NOTE_LIMIT);
    expect(NOTE_LIMIT).toBe(1000);
  });

  it("says Report sent. Thank you. once the report is stored, online or not, and closes 2 s later", async () => {
    const asked: [number, string][] = [];
    const view = await send(typed(opened(shown), "Note."), async (problem, note) => void asked.push([problem, note]));
    expect(view).toEqual({ state: "sent" });
    expect(asked).toEqual([[4, "Note."]]);
    expect(SENT).toBe("Report sent. Thank you.");
    expect(CLOSE_AFTER).toBe(2000);
  });

  it("says so when the report couldn't be stored, and Send can be pressed again", async () => {
    const view = await send(opened(shown), () => Promise.reject("Couldn't send the report. Try again."));
    expect(view).toMatchObject({ state: "open", error: "Couldn't send the report. Try again.", sending: false });
    expect(buttons(view).send).toBe(true);
  });

  it("says a problem is too old once Send finds it gone, with nothing left to send", async () => {
    const view = opened({ state: "shown", problem: 7, message: "The speech engine stopped unexpectedly.", text, crash: false });
    const tooOld = "This problem is too old to report. If it happens again, report it then.";
    expect(await send(view, () => Promise.reject(tooOld))).toEqual({ state: "tooOld", message: tooOld });
  });

  it("says a problem is too old to report, with nothing to send", () => {
    const view = opened({ state: "tooOld", message: "This problem is too old to report. If it happens again, report it then." });
    expect(view).toEqual({ state: "tooOld", message: "This problem is too old to report. If it happens again, report it then." });
    expect(buttons(view)).toEqual({ dismiss: "Cancel", send: false });
  });
});
