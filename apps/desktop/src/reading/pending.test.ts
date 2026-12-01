import { describe, expect, it } from "vitest";
import type { EngineStatus } from "../tauri";
import { advance, pendingFor, PENDING_LIMIT_MS } from "./pending";

const ready = (key: string): EngineStatus => ({ state: "ready", url: "http://127.0.0.1:1", key });
const starting: EngineStatus = { state: "starting" };
const stopped: EngineStatus = { state: "stopped" };
const failed: EngineStatus = { state: "failed", error: "x" };
const installFailed: EngineStatus = { state: "installFailed", error: "x" };
const installing: EngineStatus = { state: "installing", step: "files", done: 1, total: 2, update: false };
const offline: EngineStatus = { state: "waitingForInternet", update: false };

describe("a click on an engine button", () => {
  it("from ready stays pending until the engine is ready with a new key", () => {
    let p = pendingFor("restart", ready("a"), 0);
    p = advance(p, ready("a"), 100)!;
    expect(p).not.toBeNull();
    p = advance(p, stopped, 200)!;
    expect(p).not.toBeNull();
    p = advance(p, starting, 300)!;
    expect(p).not.toBeNull();
    expect(advance(p, ready("b"), 400)).toBeNull();
  });

  it("is over at failed after starting", () => {
    let p = pendingFor("restart", ready("a"), 0);
    p = advance(p, stopped, 100)!;
    p = advance(p, starting, 200)!;
    expect(advance(p, failed, 300)).toBeNull();
  });

  it("from installFailed stays pending until it has left and come back", () => {
    let p = pendingFor("retry", installFailed, 0);
    p = advance(p, installFailed, 100)!;
    expect(p).not.toBeNull();
    for (const s of [stopped, installing, starting]) p = advance(p, s, 200)!;
    expect(p).not.toBeNull();
    expect(advance(p, installFailed, 300)).toBeNull();
  });

  it("is over at waitingForInternet after leaving", () => {
    let p = pendingFor("repair", failed, 0);
    expect(advance(p, offline, 50)).not.toBeNull();
    p = advance(p, installing, 100)!;
    expect(advance(p, offline, 200)).toBeNull();
  });

  it("ends at the limit unless the engine is setting up", () => {
    const p = pendingFor("restart", starting, 1000);
    expect(advance(p, starting, 1000 + PENDING_LIMIT_MS - 1)).not.toBeNull();
    expect(advance(p, starting, 1000 + PENDING_LIMIT_MS)).toBeNull();
    const q = pendingFor("repair", installing, 1000);
    expect(advance(q, installing, 1000 + PENDING_LIMIT_MS)).not.toBeNull();
  });

  it("is nothing without a click", () => {
    expect(advance(null, ready("a"), 0)).toBeNull();
  });
});
