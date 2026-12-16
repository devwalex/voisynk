import { clock } from "./logbook";

type Step = "text" | "audio" | "placed" | "panel";

/**
 * How long a reading took to start, for the log (times only, never text): from the shortcut press or the drawn box
 * (`asked`, ms since the epoch, from the app) to the text, the audio playing, and the words placed in the app or the
 * panel used instead. Said once, when the audio and (for a reading whose words go to the app) the highlight are known.
 */
export class ReadingTimings {
  private marks = new Map<Step, number>();
  private said = false;

  constructor(private readonly asked: number, private readonly inApp: boolean) {}

  /** The first time each step happened; later ones are ignored. */
  mark(step: Step, at: number): void {
    if (!this.marks.has(step)) this.marks.set(step, at);
  }

  line(now: Date): string | null {
    const audio = this.marks.get("audio");
    const highlight = this.marks.has("placed") || this.marks.has("panel");
    if (this.said || audio === undefined || (this.inApp && !highlight)) return null;
    this.said = true;
    const s = (at: number) => `${((at - this.asked) / 1000).toFixed(2)} s`;
    const parts = (["text", "audio", "placed", "panel"] as Step[])
      .filter((step) => this.marks.has(step))
      .map((step) => `${step} ${s(this.marks.get(step)!)}`);
    const placed = this.marks.get("placed");
    const after = placed !== undefined && placed > audio ? ` (${((placed - audio) / 1000).toFixed(2)} s after the audio)` : "";
    return `── ${clock(now)} · Reading started: ${parts.join(" · ")}${after} ──`;
  }
}
