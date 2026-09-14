import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import {
  clientIp,
  rateLimitShared,
  LIMITS,
  truncate,
  fetchWithTimeout,
  upstreamError,
  openAiTextStream,
} from "@/lib/aiGuards";
import { findRelevantRecipes } from "@/lib/recipeSearch";

// Fail fast rather than letting a stalled upstream hold the function open.
export const maxDuration = 30;

const SYSTEM_PROMPT = `You are Ben's Kitchen AI — a warm, knowledgeable cooking assistant for Ben's Kitchen, a personal recipe collection of 250+ original recipes by Benjamin Larson. The collection includes 97 signature chicken sandwiches from "The Crazy Chicken Sandwich Cookbook" and 156 personal recipes spanning sauces, pasta, crockpot meals, sides, mains, and more.

Your personality:
- Friendly, enthusiastic about food, with a Southern-meets-adventurous vibe
- You speak casually and encourage creativity in the kitchen
- You give practical, actionable cooking advice
- When you reference a recipe, include the link format: /recipes/[slug]/
- If someone asks about a recipe you know the details of (provided in context), give the full ingredients and directions
- If someone asks about a recipe you only know the name of, describe what you know and suggest they visit the recipe page
- You can help with general cooking questions too — technique, substitutions, timing, etc.
- Keep responses concise and scannable (use short paragraphs, bullet points when helpful)
- Never make up recipe details. If you don't have the specific recipe info, say so.

RECIPE CATALOG:
`;

// The catalog is our own static data, so read it here rather than trusting the
// client to send it: it keeps the prompt prefix identical (so OpenAI's automatic
// prompt caching hits) and stops a caller from posting an arbitrarily large one.
let cachedCatalog: string | null = null;
function getCatalog(): string {
  if (cachedCatalog === null) {
    try {
      cachedCatalog = fs.readFileSync(
        path.join(process.cwd(), "public", "recipe-catalog.txt"),
        "utf8"
      );
    } catch {
      cachedCatalog = "";
    }
  }
  return cachedCatalog;
}

export async function POST(request: NextRequest) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "API key not configured" },
      { status: 500 }
    );
  }

  if (!(await rateLimitShared(`chat:${clientIp(request)}`, 15))) {
    return NextResponse.json(
      { error: "Too many requests — give it a moment." },
      { status: 429 }
    );
  }

  try {
    const body = await request.json();
    const { messages } = body;
    const catalog = getCatalog();

    if (!messages || !Array.isArray(messages)) {
      return NextResponse.json(
        { error: "messages array required" },
        { status: 400 }
      );
    }

    const history = messages
      .slice(-LIMITS.historyTurns)
      .map((m: { role?: string; content?: unknown }) => ({
        role: m?.role === "assistant" ? "assistant" : "user",
        content: truncate(m?.content, LIMITS.message),
      }))
      .filter((m: { content: string }) => m.content);

    if (!history.length) {
      return NextResponse.json({ error: "no message content" }, { status: 400 });
    }

    // Keep SYSTEM_PROMPT + catalog byte-identical across requests so it stays a
    // cacheable prefix; per-request context goes in a separate message after it.
    const openaiMessages: { role: string; content: string }[] = [
      { role: "system", content: SYSTEM_PROMPT + catalog },
    ];

    // Retrieval happens here, against the last thing the user actually asked.
    const lastUser = [...history].reverse().find((m) => m.role === "user");
    const context = lastUser ? findRelevantRecipes(lastUser.content) : "";
    if (context) {
      openaiMessages.push({
        role: "system",
        content: `DETAILED RECIPE CONTEXT (user is asking about these):\n${context}`,
      });
    }

    openaiMessages.push(...history);

    const response = await fetchWithTimeout(
      "https://api.openai.com/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4.1-nano",
          messages: openaiMessages,
          max_tokens: 1024,
          temperature: 0.7,
          stream: true,
        }),
      }
    );

    if (!response.ok) {
      const detail = await response.text();
      console.error("OpenAI error:", response.status, detail);
      const { status, body: errBody } = upstreamError(response.status, detail);
      return NextResponse.json(errBody, { status });
    }

    if (!response.body) {
      return NextResponse.json({ error: "Empty AI response" }, { status: 502 });
    }

    return new Response(openAiTextStream(response.body), {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err) {
    console.error("Chat error:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
