import { describe, expect, it } from "vitest";
import { speakPart, speakTechnical, splitName } from "./lexicon";

const spoken = (pieces: { spoken: string }[]) => pieces.map((p) => p.spoken).join(" ");

describe("speakPart", () => {
  it("uses the pronunciation lexicon, case-insensitively", () => {
    expect(speakPart("src")).toBe("source");
    expect(speakPart("NPM")).toBe("N P M");
    expect(speakPart("Ctrl")).toBe("control");
  });

  it("spells out 2–4 capital letters", () => {
    expect(speakPart("HTTP")).toBe("H T T P");
    expect(speakPart("API")).toBe("A P I");
  });

  it("leaves anything else unchanged", () => {
    expect(speakPart("json")).toBe("json");
    expect(speakPart("P")).toBe("P");
    expect(speakPart("README5")).toBe("README5");
  });

  it("spells out short lowercase parts with no vowels", () => {
    expect(speakPart("tsx")).toBe("T S X");
    expect(speakPart("pdf")).toBe("P D F");
    expect(speakPart("yml")).toBe("yaml");
    expect(speakPart("JSON")).toBe("json");
  });
});

describe("splitName", () => {
  it("splits camelCase and lowercases ordinary parts", () => {
    expect(spoken(splitName("getUserById", 0))).toBe("get user by I D");
  });

  it("splits acronyms from the following word", () => {
    expect(spoken(splitName("HTTPServer", 0))).toBe("H T T P server");
  });

  it("treats _ and - as silent separators", () => {
    expect(spoken(splitName("user_id", 0))).toBe("user I D");
    expect(spoken(splitName("fetch-user", 0))).toBe("fetch user");
  });

  it("reads SCREAMING_SNAKE_CASE parts as words, spelling only acronyms", () => {
    expect(spoken(splitName("NODE_ENV", 0))).toBe("node env");
    expect(spoken(splitName("MAX_SIZE", 0))).toBe("max size");
    expect(spoken(splitName("API_KEY", 0))).toBe("A P I key");
    expect(spoken(splitName("HTTP_PROXY", 0))).toBe("H T T P proxy");
    expect(spoken(splitName("OPENAI_API_KEY", 0))).toBe("openai A P I key");
    expect(spoken(splitName("AI_MODEL", 0))).toBe("A I model");
    expect(spoken(splitName("UTF_8", 0))).toBe("U T F 8");
  });

  it("records absolute source offsets for each part", () => {
    expect(splitName("user_id", 10)).toEqual([
      { sourceStart: 10, sourceEnd: 14, spoken: "user" },
      { sourceStart: 15, sourceEnd: 17, spoken: "I D" },
    ]);
  });
});

describe("speakTechnical", () => {
  it("names symbols, splits names, and drops other characters", () => {
    expect(spoken(speakTechnical("users.json", 0))).toBe("users dot json");
    expect(spoken(speakTechnical("a/b?q=1&x#top", 0))).toBe("a slash b question mark q equals 1 and x hash top");
    expect(spoken(speakTechnical("host:8080", 0))).toBe("host 8080");
  });

  it("maps each symbol to its own source character", () => {
    expect(speakTechnical("a.b", 5)).toEqual([
      { sourceStart: 5, sourceEnd: 6, spoken: "a" },
      { sourceStart: 6, sourceEnd: 7, spoken: "dot" },
      { sourceStart: 7, sourceEnd: 8, spoken: "b" },
    ]);
  });
});
