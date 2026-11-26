import { describe, expect, it } from "vitest";
import { parseSseFrame } from "./parse-sse";

describe("parseSseFrame", () => {
  it("parses an event name and JSON data", () => {
    expect(
      parseSseFrame('event: step\ndata: {"step":"search","status":"start"}'),
    ).toEqual({
      event: "step",
      data: '{"step":"search","status":"start"}',
    });
  });

  it("joins multiple data lines", () => {
    expect(parseSseFrame("event: note\ndata: first\ndata: second")).toEqual({
      event: "note",
      data: "first\nsecond",
    });
  });

  it("defaults the event name to message", () => {
    expect(parseSseFrame('data: {"ok":true}')).toEqual({
      event: "message",
      data: '{"ok":true}',
    });
  });

  it("returns null for empty or comment-only frames", () => {
    expect(parseSseFrame("")).toBeNull();
    expect(parseSseFrame(": keep-alive")).toBeNull();
  });
});
