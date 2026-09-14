import { NextRequest } from "next/server";

/**
 * Best-effort per-IP rate limiting for the public AI routes.
 *
 * Serverless instances are ephemeral and there may be several at once, so this
 * is a speed bump against runaway usage, not a hard guarantee. It exists because
 * these endpoints spend real money per call.
 */
const WINDOW_MS = 60_000;
const buckets = new Map<string, { count: number; resetAt: number }>();

export function clientIp(request: NextRequest): string {
  const fwd = request.headers.get("x-forwarded-for");
  return fwd?.split(",")[0]?.trim() || "unknown";
}

export function rateLimit(key: string, max: number): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || now > bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (bucket.count >= max) return false;

  bucket.count += 1;
  return true;
}

/**
 * Shared counter in Postgres, so the limit actually holds across serverless
 * instances. Falls back to the in-memory bucket if the DB is unreachable —
 * a paused/unavailable database must not take the assistant down with it.
 */
export async function rateLimitShared(
  key: string,
  max: number,
  windowSeconds = 60
): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return rateLimit(key, max);

  try {
    const res = await fetchWithTimeout(
      `${url}/rest/v1/rpc/check_ai_rate_limit`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
        body: JSON.stringify({
          p_key: key,
          p_max: max,
          p_window_seconds: windowSeconds,
        }),
      },
      3_000
    );

    if (!res.ok) return rateLimit(key, max);
    return (await res.json()) === true;
  } catch {
    return rateLimit(key, max);
  }
}

/**
 * Turn OpenAI's SSE stream into plain text deltas for the browser.
 *
 * Closes on the explicit `[DONE]` sentinel rather than waiting for upstream EOF:
 * relying on EOF left the response open when the final read never resolved, which
 * hung the serverless function until Vercel killed it (~40% of requests).
 */
export function openAiTextStream(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  return new ReadableStream({
    async start(controller) {
      const reader = body.getReader();
      let buffer = "";
      let closed = false;

      const close = () => {
        if (!closed) {
          closed = true;
          controller.close();
        }
      };

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;

            const payload = trimmed.slice(5).trim();
            if (!payload) continue;
            if (payload === "[DONE]") {
              close();
              return;
            }

            try {
              const delta = JSON.parse(payload).choices?.[0]?.delta?.content;
              if (delta) controller.enqueue(encoder.encode(delta));
            } catch {
              // Ignore partial/non-JSON keepalive frames.
            }
          }
        }
        close();
      } catch (err) {
        if (!closed) {
          closed = true;
          controller.error(err);
        }
      } finally {
        reader.cancel().catch(() => {});
      }
    },
  });
}

/** Stop unbounded client input from turning into an unbounded token bill. */
export const LIMITS = {
  message: 2_000,
  recipeContext: 12_000,
  rawText: 8_000,
  historyTurns: 10,
} as const;

export function truncate(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

/** Fetch with a hard timeout so a stalled upstream can't pin the function open. */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  ms = 30_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Surface quota exhaustion distinctly — that failure mode took the site down before. */
export function upstreamError(status: number, detail: string) {
  const isQuota =
    status === 429 || detail.includes("insufficient_quota") || detail.includes("credit_balance");
  return {
    status: isQuota ? 429 : 502,
    body: isQuota
      ? { error: "AI credits exhausted", code: "insufficient_quota" }
      : { error: "AI service error" },
  };
}
