// CHANGELOG.md → the What's new page. A version's heading is "## 0.1.0", optionally followed by
// any text, read as the date after one separator ("· ", "– ", "— " or "- "), as release-lib.mjs's
// notesFor accepts any text after the version.

export interface Release {
  version: string;
  date: string | null;
  body: string; // the section's Markdown
}

const HEADING = /^## (\d+\.\d+\.\d+)(?:\s+(.*?))?\s*$/;
const dateOf = (rest: string | undefined) => rest?.replace(/^[·–—-]\s*/, "").trim() || null;

export function parseChangelog(markdown: string): Release[] {
  const releases: Release[] = [];
  let current: { version: string; date: string | null; lines: string[] } | null = null;
  const finish = () => {
    if (!current) return;
    const body = current.lines.join("\n").trim();
    if (body) releases.push({ version: current.version, date: current.date, body });
  };
  for (const line of markdown.split(/\r?\n/)) {
    const m = HEADING.exec(line);
    if (m) {
      finish();
      current = { version: m[1], date: dateOf(m[2]), lines: [] };
    } else if (current) {
      if (line.startsWith("## ")) { finish(); current = null; } // a heading that isn't a version ends the section
      else current.lines.push(line);
    }
  }
  finish();
  const parts = (v: string) => v.split(".").map(Number);
  return releases.sort((a, b) => {
    const [x, y] = [parts(a.version), parts(b.version)];
    return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
  });
}
