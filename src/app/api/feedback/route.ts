import { NextRequest } from "next/server";

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? "";
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID ?? "";
const TELEGRAM_THREAD_ID = process.env.TELEGRAM_THREAD_ID ?? "";
const STATS_API_URL = "https://api.mmishchenko.dev/api/feedback-stats";
const STATS_API_KEY = process.env.STATS_API_KEY ?? "";

// Rate limit: 1 feedback per IP per 10 minutes
const recentFeedback = new Map<string, number>();
const COOLDOWN_MS = 10 * 60 * 1000;

// Visitor text goes into an HTML message; escape it so it stays plain text.
const escapeHtml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export async function POST(request: NextRequest) {
  // Cloudflare sets cf-connecting-ip and Vercel sets x-real-ip; the first X-Forwarded-For entry is chosen by the caller.
  const ip =
    request.headers.get("cf-connecting-ip")?.trim() || request.headers.get("x-real-ip")?.trim() || "unknown";
  const now = Date.now();
  const lastSent = recentFeedback.get(ip);
  if (lastSent && now - lastSent < COOLDOWN_MS) {
    return Response.json({ error: "Thanks! You already sent feedback recently." }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }

  const { type, message } = body as { type?: string; message?: string };

  const validTypes = ["liked", "want-more", "completed", "zone-rating", "completion", "feedback", "topic-request", "report-issue"];
  if (typeof type !== "string" || !validTypes.includes(type)) {
    return Response.json({ error: "Invalid feedback type" }, { status: 400 });
  }

  const { zone, rating } = body as { zone?: string; rating?: string };

  if (zone && (typeof zone !== "string" || zone.length > 100)) {
    return Response.json({ error: "Invalid zone" }, { status: 400 });
  }

  if (type === "zone-rating") {
    if (typeof zone !== "string" || !["practical", "useful", "meh"].includes(rating ?? "")) {
      return Response.json({ error: "Invalid zone rating" }, { status: 400 });
    }
  }

  if (type === "completion") {
    if (!["practical", "useful", "meh"].includes(rating ?? "")) {
      return Response.json({ error: "Invalid completion rating" }, { status: 400 });
    }
  }

  if (message && (typeof message !== "string" || message.length > 500)) {
    return Response.json({ error: "Message too long" }, { status: 400 });
  }

  recentFeedback.set(ip, now);

  // Send Telegram notification if configured
  if (TELEGRAM_BOT_TOKEN && TELEGRAM_CHAT_ID) {
    const { zone: zoneSlug, rating: ratingValue } = body as { zone?: string; rating?: string };
    let emoji = type === "liked" ? "❤️" : type === "completed" ? "🏆" : "📬";
    const lines = [`<b>Investing Map Feedback</b>`];

    if (type === "zone-rating") {
      emoji = ratingValue === "practical" ? "🎯" : ratingValue === "useful" ? "💡" : "😐";
      lines[0] = `${emoji} <b>Zone Rating</b>`;
      lines.push(`Zone: ${escapeHtml(zoneSlug ?? "")}`);
      lines.push(`Rating: ${ratingValue}`);
    } else if (type === "completion") {
      emoji = "🏆";
      lines[0] = `${emoji} <b>Journey Completed!</b>`;
      lines.push(`Rating: ${ratingValue}`);
      if (message) lines.push(`Feedback: ${escapeHtml(message)}`);
    } else if (type === "feedback") {
      emoji = "💬";
      lines[0] = `${emoji} <b>General Feedback</b>`;
      if (message) lines.push(escapeHtml(message));
    } else if (type === "topic-request") {
      emoji = "📚";
      lines[0] = `${emoji} <b>Topic Request</b>`;
      if (message) lines.push(escapeHtml(message));
    } else if (type === "report-issue") {
      emoji = "🐛";
      lines[0] = `${emoji} <b>Issue Report</b>`;
      if (message) lines.push(escapeHtml(message));
    } else {
      lines[0] = `${emoji} ${lines[0]}`;
      lines.push(`Type: ${type}`);
      if (message) lines.push(`Message: ${escapeHtml(message)}`);
    }
    lines.push(`<i>${new Date().toISOString()}</i>`);

    const text = lines.filter(Boolean).join("\n");

    try {
      const tgRes = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: TELEGRAM_CHAT_ID,
          text,
          parse_mode: "HTML",
          ...(TELEGRAM_THREAD_ID ? { message_thread_id: Number(TELEGRAM_THREAD_ID) } : {}),
        }),
      });
      if (!tgRes.ok) {
        console.error('[feedback] Telegram send failed:', tgRes.status, await tgRes.text());
      }
    } catch (err) {
      console.error('[feedback] Telegram fetch error:', err);
    }
  }

  // Store stats on dashboard
  if (STATS_API_KEY) {
    try {
      const statsRes = await fetch(STATS_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": STATS_API_KEY },
        body: JSON.stringify({ type, ip }),
      });
      if (!statsRes.ok) {
        console.error('[feedback] stats API failed:', statsRes.status);
      }
    } catch (err) {
      console.error('[feedback] stats fetch error:', err);
    }
  }

  return Response.json({ success: true });
}
