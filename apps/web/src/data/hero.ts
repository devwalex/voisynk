// The hero's words. "Hear it" plays them in Voisynk's voice; scripts/hero-voice.sh makes that voice
// from heroSpoken, so change these and run it again.
export const hero = {
  line1: "Your eyes and ears",
  line2: "on the same line.",
  sub: "Voisynk reads any text aloud and highlights each word as it’s spoken, right in the app you’re reading. The voice runs on your computer, so nothing you read leaves it.",
} as const;

export const heroSpoken = `${hero.line1} ${hero.line2} ${hero.sub}`;
