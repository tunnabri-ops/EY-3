'use strict';
const fs = require('node:fs');
const core = require('./core');
const { Store } = require('./store');
const { serve } = require('./server');
const { startMcp } = require('./mcp');

const HELP = `EY-3 — give your agent eyes on the public web

Usage:
  ey-3 read <url|file.html> [--json] [--no-save] [--ignore-robots]
  ey-3 feed <url|file.xml> [--json]
  ey-3 sitemap <url|file.xml> [--json]
  ey-3 robots <url> [path]          Check whether robots.txt allows a path
  ey-3 search <words...>            BM25 search over your cached pages
  ey-3 pack <words...> [--budget N] Agent-ready context from the cache
  ey-3 list                         Cached pages
  ey-3 remove <url>                 Drop a cached page
  ey-3 serve [--port 4173]          Local web studio (127.0.0.1)
  ey-3 mcp                          MCP stdio server for agents
  ey-3 demo                         Read the bundled sample page

Pages are cached in ~/.ey-3/cache.json (override with EY3_HOME).
Only public http/https pages are fetched; robots.txt is respected by default.`;

function flag(args, name) { return args.includes(name); }
function option(args, name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}
function positional(args) {
  return args.filter((a, i) => !a.startsWith('--')
    && !(i > 0 && ['--budget', '--port'].includes(args[i - 1])));
}

function printPage(page) {
  console.log(`# ${page.title || '(untitled)'}`);
  if (page.url) console.log(`Source: ${page.url}`);
  console.log(`${page.words} words · ${page.readingMinutes} min · ~${page.tokens} tokens · ${page.links.length} links\n`);
  if (page.summary) console.log(`Summary: ${page.summary}\n`);
  console.log(page.markdown);
}

async function loadInput(target, options) {
  if (/^https?:\/\//i.test(target)) return core.fetchText(target, options);
  return { url: '', body: fs.readFileSync(target, 'utf8') };
}

async function main(argv) {
  const [command, ...args] = argv;
  const store = new Store();
  const fetchOptions = { respectRobots: !flag(args, '--ignore-robots') };

  switch (command) {
    case 'read': {
      const target = positional(args)[0];
      if (!target) throw new Error('Usage: ey-3 read <url|file.html>');
      let page;
      if (/^https?:\/\//i.test(target)) {
        const result = await core.readUrl(target, fetchOptions);
        if (result.kind !== 'page') { console.log(JSON.stringify(result, null, 2)); return; }
        page = result;
      } else {
        page = core.readHtml(fs.readFileSync(target, 'utf8'), '');
      }
      if (!flag(args, '--no-save') && page.url) store.add(page);
      if (flag(args, '--json')) console.log(JSON.stringify(page, null, 2));
      else printPage(page);
      return;
    }
    case 'feed': {
      const target = positional(args)[0];
      if (!target) throw new Error('Usage: ey-3 feed <url|file.xml>');
      const { url, body } = await loadInput(target, fetchOptions);
      const feed = core.parseFeed(body, url);
      if (flag(args, '--json')) { console.log(JSON.stringify(feed, null, 2)); return; }
      console.log(`# ${feed.title || 'Feed'} (${feed.items.length} items)`);
      for (const item of feed.items) console.log(`- ${item.title}\n  ${item.link}${item.published ? ` · ${item.published}` : ''}`);
      return;
    }
    case 'sitemap': {
      const target = positional(args)[0];
      if (!target) throw new Error('Usage: ey-3 sitemap <url|file.xml>');
      const { body } = await loadInput(target, fetchOptions);
      const urls = core.parseSitemap(body);
      if (flag(args, '--json')) { console.log(JSON.stringify(urls, null, 2)); return; }
      for (const u of urls) console.log(`${u.loc}${u.lastmod ? `  (updated ${u.lastmod})` : ''}`);
      console.log(`${urls.length} URLs`);
      return;
    }
    case 'robots': {
      const [target, pathArg] = positional(args);
      if (!target) throw new Error('Usage: ey-3 robots <url> [path]');
      const url = core.validateUrl(target);
      const { body } = await core.fetchText(new URL('/robots.txt', url).toString(),
        { respectRobots: false });
      const path = pathArg || url.pathname;
      console.log(`${core.robotsAllows(body, '*', path) ? 'ALLOWED' : 'DISALLOWED'}: ${path} on ${url.origin}`);
      return;
    }
    case 'search': {
      const query = positional(args).join(' ');
      if (!query) throw new Error('Usage: ey-3 search <words...>');
      const results = core.searchDocs(store.docs, query);
      if (!results.length) { console.log('No cached page matches. Read some pages first: ey-3 read <url>'); return; }
      for (const r of results) console.log(`[${r.score}] ${r.title || r.url}\n  ${r.url}\n  ${r.snippet}`);
      return;
    }
    case 'pack': {
      const query = positional(args).join(' ');
      if (!query) throw new Error('Usage: ey-3 pack <words...> [--budget N]');
      const packed = core.packContext(store.docs, query, Number(option(args, '--budget', 4000)));
      console.log(packed.context || 'Nothing relevant in the cache yet.');
      console.error(`\n(${packed.tokens} tokens from ${packed.sources.length} sources)`);
      return;
    }
    case 'list': {
      const docs = store.list();
      if (!docs.length) { console.log('Cache is empty.'); return; }
      for (const d of docs) console.log(`${d.fetchedAt.slice(0, 10)}  ${d.words} words  ${d.title || d.url}\n  ${d.url}`);
      return;
    }
    case 'remove': {
      const target = positional(args)[0];
      console.log(store.remove(target) ? `Removed ${target}` : `Not in cache: ${target}`);
      return;
    }
    case 'serve': serve(Number(option(args, '--port', 4173))); return;
    case 'mcp': startMcp(store); return;
    case 'demo': {
      const path = require('node:path');
      const html = fs.readFileSync(path.join(__dirname, '..', 'examples', 'sample.html'), 'utf8');
      printPage(core.readHtml(html, 'https://example.com/field-notes'));
      return;
    }
    case undefined:
    case 'help':
    case '--help': console.log(HELP); return;
    default: throw new Error(`Unknown command: ${command}\n\n${HELP}`);
  }
}

module.exports = { main, HELP };
