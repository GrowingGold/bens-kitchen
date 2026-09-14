import fs from "fs";
import path from "path";

/**
 * Recipe retrieval for the chat route.
 *
 * This used to run in the browser, which meant shipping the whole ~830 KB
 * knowledge file to every visitor and trusting whatever context came back. It
 * runs here now: nothing to download, and the model only ever sees our data.
 */
export interface RecipeKnowledge {
  t: string;
  s: string;
  c: string;
  src: string;
  d: string;
  i: string[];
  dir: string[];
  sc?: string;
}

let cached: RecipeKnowledge[] | null = null;

function load(): RecipeKnowledge[] {
  if (cached === null) {
    try {
      cached = JSON.parse(
        fs.readFileSync(
          path.join(process.cwd(), "public", "recipe-knowledge.json"),
          "utf8"
        )
      );
    } catch {
      cached = [];
    }
  }
  return cached ?? [];
}

/** Score recipes against the query and format the top matches for the prompt. */
export function findRelevantRecipes(text: string, limit = 5): string {
  const recipes = load();
  if (!recipes.length) return "";

  const words = text.toLowerCase().split(/\s+/);
  const scored = recipes
    .map((rec) => {
      let score = 0;
      const title = rec.t.toLowerCase();
      const category = rec.c.toLowerCase();
      const description = rec.d.toLowerCase();
      for (const w of words) {
        if (w.length < 3) continue;
        if (title.includes(w)) score += 3;
        if (category.includes(w)) score += 1;
        if (description.includes(w)) score += 1;
      }
      return { rec, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  if (!scored.length) return "";

  return scored
    .map(({ rec }) => {
      const catLabel = rec.sc ? `${rec.c} > ${rec.sc}` : rec.c;
      const lines = [
        `**${rec.t}** [${catLabel}] (${rec.src}) — /recipes/${rec.s}/`,
        `Description: ${rec.d}`,
        `Ingredients: ${rec.i.join("; ")}`,
      ];
      if (rec.dir.length) {
        lines.push(
          `Directions: ${rec.dir.map((d, i) => `${i + 1}. ${d}`).join(" ")}`
        );
      }
      return lines.join("\n");
    })
    .join("\n\n");
}
