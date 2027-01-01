// Prints the hero's words for the voice, straight apostrophes (Kokoro reads them more reliably).
import { heroSpoken } from "../src/data/hero.ts";

process.stdout.write(heroSpoken.replaceAll("’", "'"));
