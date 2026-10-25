import { open } from "@tauri-apps/plugin-dialog";
import type { SourceFormat } from "@voisynk/core";
import { useState } from "react";
import { ReadingView } from "../reading/ReadingView";
import { useReading } from "../reading/useReading";
import { commands, message } from "../tauri";

/** The reader window: paste text or open a .txt/.md file, then read it. */
export function ReaderWindow() {
  const reading = useReading();
  const [text, setText] = useState("");
  const [format, setFormat] = useState<SourceFormat>("text");
  const [problem, setProblem] = useState<string | null>(null);

  async function openFile() {
    setProblem(null);
    try {
      const path = await open({ multiple: false, filters: [{ name: "Text", extensions: ["txt", "md", "markdown"] }] });
      if (typeof path !== "string") return;
      const contents = await commands.readTextFile(path);
      const fileFormat: SourceFormat = /\.(md|markdown)$/i.test(path) ? "markdown" : "text";
      setText(contents);
      setFormat(fileFormat);
      reading.open(contents, fileFormat, `the file ${path.split("/").pop()}`);
    } catch (err) {
      setProblem(message(err));
    }
  }

  return (
    <div className="reader-page">
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste text or Markdown…" aria-label="Your text" />
      <div className="reader-actions">
        <button type="button" onClick={() => reading.open(text, format, "the Voisynk window")} disabled={!text.trim()}>
          Read
        </button>
        <select aria-label="Format" value={format} onChange={(e) => setFormat(e.target.value as SourceFormat)}>
          <option value="text">Text</option>
          <option value="markdown">Markdown</option>
        </select>
        <button type="button" onClick={() => void openFile()}>
          Open file…
        </button>
        {problem && <span className="settings-problem">{problem}</span>}
      </div>
      <ReadingView reading={reading} maxTextHeight={360} />
    </div>
  );
}
