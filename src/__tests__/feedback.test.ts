import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}"));

function request(body: unknown, headers: Record<string, string>) {
  return new NextRequest("http://localhost/api/feedback", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

async function route() {
  vi.resetModules();
  return import("@/app/api/feedback/route");
}

beforeEach(() => {
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "test-token");
  vi.stubEnv("TELEGRAM_CHAT_ID", "1");
  vi.stubEnv("STATS_API_KEY", "");
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockClear();
});

const sentText = () => JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).text as string;

describe("feedback route", () => {
  it("limits by the address Cloudflare reports, not one the caller sends", async () => {
    const { POST } = await route();
    const send = (spoofed: string) =>
      POST(
        request(
          { type: "liked" },
          { "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": `${spoofed}, 203.0.113.7` },
        ),
      );

    expect((await send("198.51.100.1")).status).toBe(200);
    expect((await send("198.51.100.2")).status).toBe(429);
  });

  it("falls back to X-Real-IP where Cloudflare's header is absent", async () => {
    const { POST } = await route();
    const send = (ip: string) => POST(request({ type: "liked" }, { "x-real-ip": ip }));

    expect((await send("203.0.113.20")).status).toBe(200);
    // A second visitor must not be limited by the first one's message.
    expect((await send("203.0.113.21")).status).toBe(200);
    expect((await send("203.0.113.20")).status).toBe(429);
  });

  it("escapes HTML in the message and zone", async () => {
    const { POST } = await route();
    const evil = '<a href="https://evil.example">x</a>';

    await POST(
      request(
        { type: "zone-rating", rating: "meh", zone: evil },
        { "cf-connecting-ip": "203.0.113.8" },
      ),
    );
    expect(sentText()).not.toContain("<a ");
    expect(sentText()).toContain("Zone: &lt;a href=");

    fetchMock.mockClear();
    await POST(request({ type: "feedback", message: "a & <b>" }, { "cf-connecting-ip": "203.0.113.9" }));
    expect(sentText()).toContain("a &amp; &lt;b&gt;");
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).parse_mode).toBe("HTML");
  });

  it("rejects an oversized zone", async () => {
    const { POST } = await route();

    const res = await POST(
      request(
        { type: "zone-rating", rating: "meh", zone: "z".repeat(101) },
        { "cf-connecting-ip": "203.0.113.10" },
      ),
    );

    expect(res.status).toBe(400);
  });
});
