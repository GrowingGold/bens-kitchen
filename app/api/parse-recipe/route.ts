import { NextRequest, NextResponse } from "next/server";
import {
  clientIp,
  rateLimitShared,
  LIMITS,
  fetchWithTimeout,
  upstreamError,
} from "@/lib/aiGuards";

const SYSTEM_PROMPT = `You parse messy, free-form recipe text into structured JSON for Ben's Kitchen.

Return ONLY a JSON object with exactly these keys:
- "title": string — a clean recipe title
- "description": string — one appetizing sentence, max 200 chars
- "ingredients": string[] — one entry per ingredient, quantity included
- "directions": string[] — one entry per step, in order, no leading numbers
- "difficulty": "Easy" | "Medium" | "Hard"
- "cookTime": string — e.g. "30 min", "1 hr 15 min"
- "servings": number
- "heatLevel": number — spiciness 0 (not spicy) to 5 (extremely spicy)

Rules:
- Never invent ingredients or steps that aren't implied by the input.
- If the input omits something, infer a sensible value (servings 4, difficulty "Medium", heatLevel 0).
- Keep the author's voice in the description where possible.`;

export async function POST(request: NextRequest) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "API key not configured" },
      { status: 500 }
    );
  }

  // Submissions are rare and each one costs a call — keep this tighter than chat.
  if (!(await rateLimitShared(`parse:${clientIp(request)}`, 5))) {
    return NextResponse.json(
      { error: "Too many submissions — give it a moment." },
      { status: 429 }
    );
  }

  try {
    const { raw_text } = await request.json();

    if (!raw_text || typeof raw_text !== "string" || !raw_text.trim()) {
      return NextResponse.json({ error: "raw_text required" }, { status: 400 });
    }

    const response = await fetchWithTimeout("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "gpt-4.1-nano",
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: raw_text.slice(0, LIMITS.rawText) },
        ],
        response_format: { type: "json_object" },
        max_tokens: 2048,
        temperature: 0.2,
      }),
    });

    if (!response.ok) {
      const detail = await response.text();
      console.error("OpenAI error:", response.status, detail);
      const { status, body: errBody } = upstreamError(response.status, detail);
      return NextResponse.json(errBody, { status });
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      return NextResponse.json({ error: "Empty AI response" }, { status: 502 });
    }

    return NextResponse.json(JSON.parse(content));
  } catch {
    return NextResponse.json({ error: "Failed to parse recipe" }, { status: 500 });
  }
}
