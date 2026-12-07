import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import {
  assertUrlAllowed,
  defaultTransport,
  isBlockedIp,
  parseIpv4Loose,
  parseIpv6,
  safeFetch,
  type HttpTransport,
} from "./ssrf";

describe("parseIpv4Loose", () => {
  it("parses dotted decimal addresses", () => {
    expect(parseIpv4Loose("127.0.0.1")).toBe(0x7f000001);
    expect(parseIpv4Loose("255.255.255.255")).toBe(0xffffffff);
  });

  it("parses decimal, hexadecimal, and octal forms", () => {
    expect(parseIpv4Loose("2130706433")).toBe(0x7f000001);
    expect(parseIpv4Loose("0x7f000001")).toBe(0x7f000001);
    expect(parseIpv4Loose("017700000001")).toBe(0x7f000001);
    expect(parseIpv4Loose("127.1")).toBe(0x7f000001);
    expect(parseIpv4Loose("0x7f.0x0.0x0.0x1")).toBe(0x7f000001);
  });

  it("rejects malformed values", () => {
    expect(parseIpv4Loose("256.0.0.1")).toBeNull();
    expect(parseIpv4Loose("1.2.3.4.5")).toBeNull();
    expect(parseIpv4Loose("example.com")).toBeNull();
    expect(parseIpv4Loose("")).toBeNull();
  });
});

describe("parseIpv6", () => {
  it("parses compressed and full addresses", () => {
    expect(parseIpv6("::1")).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIpv6("2001:db8::1")).toEqual([
      0x2001, 0x0db8, 0, 0, 0, 0, 0, 1,
    ]);
    expect(parseIpv6("[::ffff:127.0.0.1]")).toEqual([
      0, 0, 0, 0, 0, 0xffff, 0x7f00, 1,
    ]);
  });

  it("rejects malformed values", () => {
    expect(parseIpv6("not-an-ip")).toBeNull();
    expect(parseIpv6("2001:db8:::1")).toBeNull();
  });
});

describe("isBlockedIp", () => {
  it.each([
    "0.0.0.0",
    "10.0.0.1",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "192.0.2.1",
    "192.168.0.1",
    "198.18.0.1",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "255.255.255.255",
  ])("blocks private or reserved IPv4 %s", (ip) => {
    expect(isBlockedIp(ip)).toBe(true);
  });

  it.each([
    "::",
    "::1",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "ff02::1",
    "2001:db8::1",
    "::ffff:127.0.0.1",
    "::ffff:10.0.0.1",
    "2002:7f00:1::",
    "64:ff9b::7f00:1",
  ])("blocks private or reserved IPv6 %s", (ip) => {
    expect(isBlockedIp(ip)).toBe(true);
  });

  it.each([
    "8.8.8.8",
    "1.1.1.1",
    "93.184.216.34",
    "2606:4700:4700::1111",
    "2001:4860:4860::8888",
  ])("allows public address %s", (ip) => {
    expect(isBlockedIp(ip)).toBe(false);
  });

  it("fails closed on unparseable input", () => {
    expect(isBlockedIp("not-an-ip")).toBe(true);
    expect(isBlockedIp("")).toBe(true);
  });
});

describe("assertUrlAllowed", () => {
  it("blocks non-http schemes", async () => {
    await expect(assertUrlAllowed("file:///etc/passwd")).rejects.toMatchObject({
      code: "FETCH_BLOCKED",
    });
    await expect(assertUrlAllowed("ftp://example.com/x")).rejects.toMatchObject({
      code: "FETCH_BLOCKED",
    });
  });

  it("blocks credentials in the URL", async () => {
    await expect(
      assertUrlAllowed("http://user:pass@example.com/"),
    ).rejects.toMatchObject({ code: "FETCH_BLOCKED" });
  });

  it("blocks non-standard TCP ports", async () => {
    await expect(
      assertUrlAllowed("https://example.com:8080/internal"),
    ).rejects.toMatchObject({ code: "FETCH_BLOCKED" });
    await expect(
      assertUrlAllowed("http://example.com:6379/"),
    ).rejects.toMatchObject({ code: "FETCH_BLOCKED" });
  });

  it("blocks private IP literals including decimal and hex encodings", async () => {
    for (const url of [
      "http://127.0.0.1/",
      "http://2130706433/",
      "http://0x7f000001/",
      "http://[::1]/",
      "http://169.254.169.254/latest/meta-data/",
    ]) {
      await expect(assertUrlAllowed(url)).rejects.toMatchObject({
        code: "FETCH_BLOCKED",
      });
    }
  });

  it("blocks a hostname that resolves to a private address", async () => {
    await expect(
      assertUrlAllowed("https://evil.example/", async () => ["10.0.0.5"]),
    ).rejects.toMatchObject({ code: "FETCH_BLOCKED" });
  });

  it("blocks DNS rebinding when any resolved address is private", async () => {
    await expect(
      assertUrlAllowed("https://mixed.example/", async () => [
        "93.184.216.34",
        "127.0.0.1",
      ]),
    ).rejects.toMatchObject({ code: "FETCH_BLOCKED" });
  });

  it("allows a public hostname", async () => {
    const result = await assertUrlAllowed(
      "https://example.com/page",
      async () => ["93.184.216.34"],
    );
    expect(result.url.toString()).toBe("https://example.com/page");
    expect(result.addresses).toEqual(["93.184.216.34"]);
  });

  it("reports DNS failures as FETCH_FAILED", async () => {
    await expect(
      assertUrlAllowed("https://missing.example/", async () => {
        throw new Error("ENOTFOUND");
      }),
    ).rejects.toMatchObject({ code: "FETCH_FAILED" });
  });
});

describe("safeFetch", () => {
  const publicResolver = async (): Promise<string[]> => ["93.184.216.34"];

  it("returns decoded HTML for an allowed response", async () => {
    const transport: HttpTransport = {
      async request() {
        return {
          statusCode: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
          body: new TextEncoder().encode("<html><body>Hello</body></html>"),
        };
      },
    };

    const result = await safeFetch("https://example.com/", {
      resolveHost: publicResolver,
      transport,
    });

    expect(result.status).toBe(200);
    expect(result.contentType).toBe("text/html");
    expect(result.body).toContain("Hello");
    expect(result.isPdf).toBe(false);
  });

  it("revalidates redirect targets and blocks private addresses", async () => {
    let calls = 0;
    const transport: HttpTransport = {
      async request() {
        calls += 1;
        return {
          statusCode: 302,
          headers: { location: "http://127.0.0.1/admin" },
          body: new Uint8Array(),
        };
      },
    };

    await expect(
      safeFetch("https://example.com/", {
        resolveHost: publicResolver,
        transport,
      }),
    ).rejects.toMatchObject({ code: "FETCH_BLOCKED" });
    expect(calls).toBe(1);
  });

  it("follows a safe redirect and reports the final URL", async () => {
    const requested: string[] = [];
    const transport: HttpTransport = {
      async request(url) {
        requested.push(url.toString());
        if (requested.length === 1) {
          return {
            statusCode: 301,
            headers: { location: "https://example.com/final" },
            body: new Uint8Array(),
          };
        }
        return {
          statusCode: 200,
          headers: { "content-type": "text/html" },
          body: new TextEncoder().encode("<html><body>Final</body></html>"),
        };
      },
    };

    const result = await safeFetch("https://example.com/start", {
      resolveHost: publicResolver,
      transport,
    });

    expect(requested).toEqual([
      "https://example.com/start",
      "https://example.com/final",
    ]);
    expect(result.finalUrl).toBe("https://example.com/final");
    expect(result.body).toContain("Final");
  });

  it("rejects unsupported content types", async () => {
    const transport: HttpTransport = {
      async request() {
        return {
          statusCode: 200,
          headers: { "content-type": "image/png" },
          body: new Uint8Array([1, 2, 3]),
        };
      },
    };

    await expect(
      safeFetch("https://example.com/image.png", {
        resolveHost: publicResolver,
        transport,
      }),
    ).rejects.toMatchObject({ code: "FETCH_BLOCKED" });
  });

  it("returns raw bytes for PDF responses", async () => {
    const transport: HttpTransport = {
      async request() {
        return {
          statusCode: 200,
          headers: { "content-type": "application/pdf" },
          body: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
        };
      },
    };

    const result = await safeFetch("https://example.com/report.pdf", {
      resolveHost: publicResolver,
      transport,
    });

    expect(result.isPdf).toBe(true);
    expect(result.body).toBeInstanceOf(Uint8Array);
  });
});

describe("defaultTransport", () => {
  it("connects through the pinned address when Node asks for all addresses", async () => {
    const server = createServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<html><body>pinned lookup works</body></html>");
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    const address = server.address();
    const port =
      typeof address === "object" && address !== null ? address.port : 0;

    try {
      const response = await defaultTransport.request(
        new URL(`http://127.0.0.1:${port}/`),
        ["127.0.0.1"],
        { timeoutMs: 2_000, maxBytes: 10_000 },
      );

      expect(response.statusCode).toBe(200);
      expect(Buffer.from(response.body).toString("utf8")).toContain(
        "pinned lookup works",
      );
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });
});
