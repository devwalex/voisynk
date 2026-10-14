const REGIONS: Readonly<Record<string, string>> = { a: "US", b: "UK" };
const GENDERS: Readonly<Record<string, string>> = { f: "female", m: "male" };

/** "bm_george" → "George (UK, male)"; ids that don't follow Kokoro's English pattern come back unchanged. */
export function voiceLabel(id: string): string {
  const match = /^([ab])([fm])_(\w+)$/.exec(id);
  if (!match) return id;
  const [, region, gender, name] = match;
  return `${name[0].toUpperCase()}${name.slice(1)} (${REGIONS[region]}, ${GENDERS[gender]})`;
}
