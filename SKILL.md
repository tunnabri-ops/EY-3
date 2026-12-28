---
name: ey-3
description: Read public web pages, RSS/Atom feeds and sitemaps into clean Markdown for an agent, cache them locally, BM25-search the cache offline, and pack cited context into a token budget. Use when an agent needs to read a public URL or feed without an API key, or to answer from pages already read. Respects robots.txt; cannot read login-walled or paywalled content.
---

# EY-3 — web reader for agents

## When to use

- The user gives a public URL and wants it read, summarised or quoted.
- A feed or sitemap should be listed before choosing what to read.
- Several pages were already read and the answer should come from that cache,
  with sources, inside a token budget.

## How

Prefer the MCP tools when available: `read_url`, `read_html`, `parse_feed`,
`search_cache`, `pack_context`. Otherwise use the CLI:

```sh
node bin/ey-3.js read <url> --json
node bin/ey-3.js feed <url>
node bin/ey-3.js search <words>
node bin/ey-3.js pack <words> --budget 4000
```

## Rules

- Cite the source URL for anything taken from a page; `pack` output already
  labels every chunk with its source.
- If a read fails (robots.txt, paywall, login wall, non-text content), say so
  plainly. Never invent page content, and never retry with `--ignore-robots`
  unless the user owns the site or confirms permission.
- The summary is extractive; present it as quoted sentences, not as your own
  synthesis, unless you clearly mark your synthesis separately.
- Token counts are estimates — leave headroom in tight budgets.
