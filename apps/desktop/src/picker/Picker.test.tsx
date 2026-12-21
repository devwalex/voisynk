import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../tauri", () => ({ commands: { pickerDone: vi.fn() } }));

import { Picker } from "./Picker";

describe("the picker", () => {
  it("shows its hint while no box is drawn", () => {
    expect(renderToStaticMarkup(<Picker />)).toContain('class="picker-hint"');
  });
});
