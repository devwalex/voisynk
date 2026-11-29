/** A speech model Voisynk can read with. */
export interface SpeechModel {
  id: string;
  name: string;
  description: string;
  voices: number;
  size: string;
}

/** The models offered: Kokoro alone for now. Choosing, downloading and removing others is its own project. `voices`: the
 * voices Voisynk offers (adapters/speech/kokoro/voices.txt, checked by a test), not all of Kokoro's. */
export const MODELS: SpeechModel[] = [{ id: "kokoro", name: "Kokoro", description: "Natural-sounding English voices", voices: 6, size: "330 MB" }];

/** The line under the menu: "Natural-sounding English voices · 6 voices · 330 MB". */
export function modelLine(model: SpeechModel): string {
  return `${model.description} · ${model.voices} voices · ${model.size}`;
}
