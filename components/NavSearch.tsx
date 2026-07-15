"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";

interface SearchEntry {
  t: string; // title
  s: string; // slug
  c: string; // category name
  i: string | null; // image
}

export default function NavSearch() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchEntry[]>([]);
  const [index, setIndex] = useState<SearchEntry[] | null>(null);
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  // Load search index on first open
  useEffect(() => {
    if (open && !index) {
      fetch("/search-index.json")
        .then((r) => r.json())
        .then((data) => setIndex(data))
        .catch(() => {});
    }
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open, index]);

  // Filter results
  useEffect(() => {
    if (!index || !query.trim()) {
      setResults([]);
      setSelected(0);
      return;
    }
    const q = query.toLowerCase();
    const matched = index
      .filter((r) => r.t.toLowerCase().includes(q))
      .slice(0, 8);
    setResults(matched);
    setSelected(0);
  }, [query, index]);

  // Keyboard shortcut: Cmd+K or Ctrl+K
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === "Escape") {
        setOpen(false);
        setQuery("");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const navigate = useCallback(
    (slug: string) => {
      setOpen(false);
      setQuery("");
      router.push(`/recipes/${slug}/`);
    },
    [router]
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelected((s) => Math.min(s + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelected((s) => Math.max(s - 1, 0));
    } else if (e.key === "Enter" && results[selected]) {
      navigate(results[selected].s);
    }
  };

  return (
    <>
      {/* Search icon button */}
      <button
        onClick={() => setOpen(true)}
        className="relative text-text/70 hover:text-accent transition-colors duration-300"
        aria-label="Search recipes"
        title="Search (⌘K)"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
      </button>

      {/* Search overlay */}
      {open && (
        <div
          className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-start justify-center pt-[15vh]"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setOpen(false);
              setQuery("");
            }
          }}
        >
          <div className="w-full max-w-lg mx-4 bg-[#111111] border border-[#2A2A2A] rounded-xl shadow-2xl overflow-hidden">
            {/* Input */}
            <div className="flex items-center gap-3 px-4 py-3 border-b border-[#1E1E1E]">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#8A8A8A"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="shrink-0"
              >
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Search recipes..."
                className="flex-1 bg-transparent text-[#F5F0EB] placeholder-[#555555] outline-none text-base"
              />
              <kbd className="hidden sm:inline text-[10px] text-[#555555] border border-[#2A2A2A] rounded px-1.5 py-0.5">
                ESC
              </kbd>
            </div>

            {/* Results */}
            {results.length > 0 && (
              <ul className="max-h-80 overflow-y-auto py-2">
                {results.map((r, i) => (
                  <li key={r.s}>
                    <button
                      onClick={() => navigate(r.s)}
                      onMouseEnter={() => setSelected(i)}
                      className={`w-full text-left px-4 py-2.5 flex items-center gap-3 transition-colors ${
                        i === selected
                          ? "bg-[#1A1A1A] text-[#D4A574]"
                          : "text-[#F5F0EB] hover:bg-[#1A1A1A]"
                      }`}
                    >
                      {r.i && (
                        <img
                          src={r.i}
                          alt=""
                          className="w-10 h-10 rounded-lg object-cover shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">
                          {r.t}
                        </div>
                        <div className="text-xs text-[#8A8A8A]">{r.c}</div>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {/* Empty state */}
            {query.trim() && results.length === 0 && index && (
              <div className="px-4 py-8 text-center text-[#555555] text-sm">
                No recipes found for &ldquo;{query}&rdquo;
              </div>
            )}

            {/* Loading */}
            {query.trim() && !index && (
              <div className="px-4 py-8 text-center text-[#555555] text-sm">
                Loading...
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
