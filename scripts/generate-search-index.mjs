#!/usr/bin/env node
/**
 * Generates a lightweight search-index.json for the nav search bar.
 * Includes title, slug, category name, and thumbnail image for each recipe.
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, "..", "data");
const outPath = path.join(__dirname, "..", "public", "search-index.json");

// Category ID -> display name
const PERSONAL_CATS = {};
const personal = JSON.parse(
  fs.readFileSync(path.join(dataDir, "personal_recipes.json"), "utf-8")
);
for (const cat of personal.categories) {
  PERSONAL_CATS[cat.id] = cat.name;
}

const cookbook = JSON.parse(
  fs.readFileSync(path.join(dataDir, "cookbook.json"), "utf-8")
);

const index = [];

// Cookbook recipes
for (const part of cookbook.parts || []) {
  for (const chapter of part.chapters || []) {
    for (const recipe of chapter.recipes || []) {
      index.push({
        t: recipe.title,
        s: recipe.slug,
        c: chapter.title || "Cookbook",
        i: recipe.image
          ? recipe.image.replace(/\.webp$/, "-400w.webp")
          : null,
      });
    }
  }
}

// Personal recipes
for (const recipe of personal.recipes) {
  index.push({
    t: recipe.title,
    s: recipe.slug,
    c: PERSONAL_CATS[recipe.category] || recipe.category,
    i: recipe.image ? recipe.image.replace(/\.webp$/, "-400w.webp") : null,
  });
}

// Sort alphabetically
index.sort((a, b) => a.t.localeCompare(b.t));

fs.writeFileSync(outPath, JSON.stringify(index));
console.log(`Search index: ${index.length} recipes -> ${outPath}`);
