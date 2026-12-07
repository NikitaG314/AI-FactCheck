import { describe, expect, it } from "vitest";
import {
  isJsonContentType,
  isSameOriginRequest,
  readJsonBodyWithLimit,
} from "./http-request";

describe("isSameOriginRequest", () => {
  it("allows same-origin and direct CLI requests", () => {
    expect(
      isSameOriginRequest(
        new Request("http://localhost:3000/api/check", {
          method: "POST",
          headers: {
            host: "localhost:3000",
            origin: "http://localhost:3000",
            "sec-fetch-site": "same-origin",
          },
        }),
      ),
    ).toBe(true);

    expect(
      isSameOriginRequest(
        new Request("http://localhost:3000/api/check", { method: "POST" }),
      ),
    ).toBe(true);
  });

  it("rejects cross-site Sec-Fetch-Site, mismatched Origin, null Origin, and mismatched Referer", () => {
    expect(
      isSameOriginRequest(
        new Request("http://localhost:3000/api/check", {
          method: "POST",
          headers: { "sec-fetch-site": "cross-site" },
        }),
      ),
    ).toBe(false);

    expect(
      isSameOriginRequest(
        new Request("http://localhost:3000/api/check", {
          method: "POST",
          headers: {
            host: "localhost:3000",
            origin: "https://evil.example",
          },
        }),
      ),
    ).toBe(false);

    expect(
      isSameOriginRequest(
        new Request("http://localhost:3000/api/check", {
          method: "POST",
          headers: {
            host: "localhost:3000",
            origin: "null",
          },
        }),
      ),
    ).toBe(false);

    expect(
      isSameOriginRequest(
        new Request("http://localhost:3000/api/c/slug12345678", {
          method: "DELETE",
          headers: {
            host: "localhost:3000",
            referer: "http://evil.example/page",
          },
        }),
      ),
    ).toBe(false);
  });
});

describe("isJsonContentType", () => {
  it("accepts application/json with parameters and rejects text/plain", () => {
    expect(
      isJsonContentType(
        new Request("http://localhost:3000/api/check", {
          method: "POST",
          headers: { "content-type": "application/json; charset=utf-8" },
        }),
      ),
    ).toBe(true);

    expect(
      isJsonContentType(
        new Request("http://localhost:3000/api/check", {
          method: "POST",
          headers: { "content-type": "text/plain" },
        }),
      ),
    ).toBe(false);
  });
});

describe("readJsonBodyWithLimit", () => {
  it("parses valid small JSON and rejects oversized or malformed bodies", async () => {
    const ok = await readJsonBodyWithLimit(
      new Request("http://localhost:3000/api/check", {
        method: "POST",
        body: JSON.stringify({ text: "Water boils at 100 degrees Celsius." }),
      }),
      1024,
    );
    expect(ok).toEqual({
      ok: true,
      data: { text: "Water boils at 100 degrees Celsius." },
    });

    const tooBig = await readJsonBodyWithLimit(
      new Request("http://localhost:3000/api/check", {
        method: "POST",
        body: JSON.stringify({ text: "x".repeat(200) }),
      }),
      100,
    );
    expect(tooBig).toMatchObject({ ok: false, status: 413, code: "INPUT_INVALID" });

    const badJson = await readJsonBodyWithLimit(
      new Request("http://localhost:3000/api/check", {
        method: "POST",
        body: "{bad",
      }),
      100,
    );
    expect(badJson).toMatchObject({ ok: false, status: 400, code: "INPUT_INVALID" });
  });
});
