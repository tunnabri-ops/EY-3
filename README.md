# EY-3

**Give your agent eyes on the public web.** EY-3 reads a public web page, RSS/Atom
feed or sitemap and returns clean, quotable Markdown — no navigation menus, cookie
banners or tracking scripts. Everything it reads is cached locally, so you (or your
agent) can BM25-search it offline and pack the most relevant chunks, with sources,
into a token budget.

Zero dependencies. Node.js 18+. No API keys, no accounts.

> Inspired by [Panniantong/Agent-Reach](https://github.com/Panniantong/Agent-Reach),
> the viral "give your AI agent eyes to see the internet" CLI. EY-3 is an original,
> smaller take: public pages and feeds only, read honestly — see Limits.

## Quick start

```sh
git clone https://github.com/tunnabri-ops/EY-3.git
cd EY-3

node bin/ey-3.js demo                                  # bundled sample page
node bin/ey-3.js read https://example.com/article      # page → Markdown (cached)
node bin/ey-3.js feed https://example.com/feed.xml     # RSS/Atom items
node bin/ey-3.js search token budget                   # search your cache
node bin/ey-3.js pack token budget --budget 2000       # cited context for an agent
node bin/ey-3.js serve                                 # local studio on 127.0.0.1:4173
```

## Commands

| Command | What it does |
|---|---|
| `read <url\|file.html>` | Extract title, metadata, Markdown, summary, links, stats (`--json`, `--no-save`, `--ignore-robots`) |
| `feed <url\|file.xml>` | Parse an RSS/Atom feed into items |
| `sitemap <url\|file.xml>` | List sitemap URLs (or a sitemap index) |
| `robots <url> [path]` | Check whether the site's robots.txt allows a path |
| `search <words...>` | BM25 search over cached pages, with snippets |
| `pack <words...> [--budget N]` | Most relevant cached chunks packed to a token budget, each with its source URL |
| `list` / `remove <url>` | Inspect or drop cached pages |
| `serve [--port 4173]` | Local web studio (binds 127.0.0.1 only) |
| `mcp` | MCP stdio server for coding agents |
| `demo` | Read the bundled sample page |

Read pages are cached in `~/.ey-3/cache.json` (override the folder with `EY3_HOME`).

## For agents (MCP)

```json
{
  "mcpServers": {
    "ey-3": { "command": "node", "args": ["/path/to/EY-3/bin/ey-3.js", "mcp"] }
  }
}
```

Tools: `read_url`, `read_html`, `parse_feed`, `search_cache`, `pack_context`.
See [SKILL.md](SKILL.md) for usage guidance.

## How reading works

- Prefers `<main>`/`<article>` when present; strips scripts, styles, nav, header,
  footer, forms and other non-content blocks before conversion.
- Markdown keeps headings, paragraphs, lists, blockquotes, code blocks, bold/italic
  and links (resolved to absolute URLs). Images are reported with alt text.
- Summary is extractive — it only quotes sentences from the page, in order.
- Stats include word count, reading time, estimated tokens and link density, so an
  agent can judge whether a page is mostly content or mostly navigation.
- Chunking is heading-aware; `pack` ranks cached pages by BM25 and fills the budget
  with their best chunks, each labelled with its source.

## Safety and limits (stated plainly)

- **Public pages only.** EY-3 does not log in, bypass paywalls, solve CAPTCHAs, or
  scrape login-walled platforms. If a page needs an account, EY-3 cannot read it.
- **robots.txt is respected by default.** `--ignore-robots` exists for sites you own
  or have permission to read; using it elsewhere is your responsibility.
- Private/local addresses (localhost, LAN ranges, link-local) and URLs with embedded
  credentials are refused, including after redirects.
- Responses are capped at 2 MB and 15 seconds; only text/XML/JSON content types.
- Extraction is heuristic HTML parsing, not a browser: JavaScript-rendered content
  that is not in the initial HTML will be missing. There is no PDF/Office parsing.
- Token counts are estimates (characters ÷ 4), not a specific model's tokenizer.
- The summary is extractive, not written by a model — it cannot say anything the
  page did not say. That is deliberate: citations stay honest.

## Tests

```sh
npm test   # node --test, fully offline (local test servers only)
```

## Licence

MIT — see [LICENSE](LICENSE).
