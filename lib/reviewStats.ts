/**
 * Review aggregates for Recipe structured data, fetched once at build time.
 *
 * Google shows star ratings in search results when a Recipe carries a valid
 * aggregateRating — but only when those ratings are genuinely on the page, which
 * ReviewSection renders. Recipes with no reviews get no aggregateRating at all:
 * emitting a fabricated or zero-count rating is invalid markup.
 */
export interface ReviewStat {
  count: number;
  average: number;
}

let cache: Map<string, ReviewStat> | null = null;

function key(slug: string, source: string): string {
  return `${source}:${slug}`;
}

export async function loadReviewStats(): Promise<Map<string, ReviewStat>> {
  if (cache) return cache;

  const stats = new Map<string, ReviewStat>();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    cache = stats;
    return stats;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const res = await fetch(
      `${url}/rest/v1/reviews?select=recipe_slug,recipe_source,rating`,
      {
        headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
        signal: controller.signal,
      }
    ).finally(() => clearTimeout(timer));

    if (res.ok) {
      const rows: { recipe_slug: string; recipe_source: string; rating: number }[] =
        await res.json();

      const totals = new Map<string, { sum: number; n: number }>();
      for (const row of rows) {
        if (typeof row.rating !== "number") continue;
        const k = key(row.recipe_slug, row.recipe_source);
        const t = totals.get(k) ?? { sum: 0, n: 0 };
        t.sum += row.rating;
        t.n += 1;
        totals.set(k, t);
      }

      for (const [k, t] of totals) {
        stats.set(k, {
          count: t.n,
          average: Math.round((t.sum / t.n) * 10) / 10,
        });
      }
    }
  } catch {
    // A paused or slow database must never fail the build — ship without ratings.
  }

  cache = stats;
  return stats;
}

export function statFor(
  stats: Map<string, ReviewStat>,
  slug: string,
  source: string
): ReviewStat | undefined {
  return stats.get(key(slug, source));
}
