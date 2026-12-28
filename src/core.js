'use strict';
/**
 * EY-3 core: turn public web pages and feeds into clean, agent-ready text.
 * Pure functions where possible; network access lives in fetchPage only.
 */

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', lsquo: '‘', rsquo: '’',
  ldquo: '“', rdquo: '”', copy: '©', reg: '®', trade: '™',
  laquo: '«', raquo: '»', middot: '·', bull: '•', deg: '°',
};

function decodeEntities(text) {
  return String(text || '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X'
        ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code) : m;
    }
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, body)
      ? NAMED_ENTITIES[body] : m;
  });
}

function collapseWs(text) {
  return decodeEntities(text).replace(/[\t\r ]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

function stripTags(html) {
  return collapseWs(String(html || '').replace(/<[^>]*>/g, ' '));
}

function attr(tag, name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : '';
}

function absoluteUrl(href, base) {
  if (!href) return '';
  try { return base ? new URL(href, base).toString() : new URL(href).toString(); }
  catch { return ''; }
}

/** Remove blocks that are never article content. */
function cleanHtml(html) {
  return String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe|form|button|nav|footer|header|aside)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(script|style)\b[^>]*>[\s\S]*$/gi, ' ');
}

/** Prefer <main>/<article> when present and substantial. */
function mainRegion(html) {
  for (const tag of ['main', 'article']) {
    const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}\\s*>`, 'i').exec(html);
    if (m && stripTags(m[1]).length >= 200) return m[1];
  }
  const body = /<body\b[^>]*>([\s\S]*?)<\/body\s*>/i.exec(html);
  return body ? body[1] : html;
}

function metaContent(html, key) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const name = (attr(tag, 'name') || attr(tag, 'property')).toLowerCase();
    if (name === key.toLowerCase()) return attr(tag, 'content');
  }
  return '';
}

function extractLinks(html, baseUrl) {
  const links = [];
  const seen = new Set();
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const href = attr(`<a${m[1]}>`, 'href');
    if (!href || /^(javascript:|mailto:|tel:|#)/i.test(href)) continue;
    const url = absoluteUrl(href, baseUrl);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    links.push({ text: stripTags(m[2]).slice(0, 160), url });
  }
  return links;
}

function extractImages(html, baseUrl) {
  const images = [];
  for (const tag of html.match(/<img\b[^>]*>/gi) || []) {
    const src = absoluteUrl(attr(tag, 'src') || attr(tag, 'data-src'), baseUrl);
    if (src) images.push({ alt: attr(tag, 'alt'), src });
  }
  return images;
}

/** Convert the main region to Markdown, block by block. */
function htmlToMarkdown(html, baseUrl = '') {
  let region = mainRegion(cleanHtml(html));
  const blocks = [];
  region = region
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre\s*>/gi, (_, code) => {
      blocks.push('```\n' + decodeEntities(code.replace(/<[^>]*>/g, '')).trim() + '\n```');
      return `\n\u0001${blocks.length - 1}\u0001\n`;
    })
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi,
      (_, level, inner) => `\n${'#'.repeat(Number(level))} ${stripTags(inner)}\n`)
    .replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote\s*>/gi,
      (_, inner) => '\n' + stripTags(inner).split('\n').map((l) => `> ${l}`).join('\n') + '\n')
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li\s*>/gi, (_, inner) => `\n- ${inline(inner, baseUrl)}`)
    .replace(/<\/(p|div|section|article|tr|ul|ol|table)\s*>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n');
  region = inline(region, baseUrl, true);
  region = region.replace(/\u0001(\d+)\u0001/g, (_, i) => blocks[Number(i)]);
  return region
    .split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trimEnd()).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim();
}

function inline(html, baseUrl, keepBlocks = false) {
  let out = String(html)
    .replace(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (_, attrs, inner) => {
      const href = attr(`<a${attrs}>`, 'href');
      const text = stripTags(inner);
      const url = href && !/^(javascript:|#)/i.test(href) ? absoluteUrl(href, baseUrl) : '';
      return url && text ? `[${text}](${url})` : text;
    })
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, (_, _t, inner) => `**${stripTags(inner)}**`)
    .replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, (_, _t, inner) => `*${stripTags(inner)}*`)
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code\s*>/gi, (_, inner) => '`' + stripTags(inner) + '`');
  out = keepBlocks
    ? decodeEntities(out.replace(/<[^>]*>/g, ' '))
    : stripTags(out);
  return out;
}

function wordCount(text) {
  const words = String(text || '').match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu);
  return words ? words.length : 0;
}

function estimateTokens(text) {
  return Math.ceil(String(text || '').length / 4);
}

const STOP = new Set(('the a an and or of to in is are was were be been for on with as by at from ' +
  'it its this that these those you your we our they their he she his her not but if then than so ' +
  'can could will would should may might do does did have has had').split(' '));

function terms(text) {
  return (String(text || '').toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) || [])
    .filter((w) => w.length > 2 && !STOP.has(w));
}

/** Extractive summary: highest-scoring sentences, kept in original order. */
function summarize(text, maxSentences = 3) {
  const plain = String(text || '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#+\s*/gm, '').replace(/[*`>]/g, '');
  const sentences = plain.split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => wordCount(s) >= 6 && wordCount(s) <= 60);
  if (sentences.length <= maxSentences) return sentences.join(' ');
  const freq = new Map();
  for (const t of terms(plain)) freq.set(t, (freq.get(t) || 0) + 1);
  const scored = sentences.map((s, i) => {
    const ts = terms(s);
    const score = ts.reduce((sum, t) => sum + (freq.get(t) || 0), 0) / Math.max(1, ts.length)
      + (i < 3 ? 0.5 : 0);
    return { s, i, score };
  });
  return scored.sort((a, b) => b.score - a.score).slice(0, maxSentences)
    .sort((a, b) => a.i - b.i).map((x) => x.s).join(' ');
}

/** Full read of one HTML document. */
function readHtml(html, baseUrl = '') {
  const raw = String(html || '');
  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(raw);
  const markdown = htmlToMarkdown(raw, baseUrl);
  const text = markdown.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[#*`>]/g, '');
  const words = wordCount(text);
  const links = extractLinks(cleanHtml(raw), baseUrl);
  const linkWords = links.reduce((n, l) => n + wordCount(l.text), 0);
  const canonicalTag = (raw.match(/<link\b[^>]*>/gi) || [])
    .find((t) => /rel\s*=\s*["']?canonical/i.test(t));
  return {
    url: baseUrl,
    title: stripTags(titleTag ? titleTag[1] : '') || metaContent(raw, 'og:title'),
    description: metaContent(raw, 'description') || metaContent(raw, 'og:description'),
    author: metaContent(raw, 'author'),
    published: metaContent(raw, 'article:published_time'),
    canonical: canonicalTag ? absoluteUrl(attr(canonicalTag, 'href'), baseUrl) : '',
    markdown,
    text,
    summary: summarize(text),
    links,
    images: extractImages(raw, baseUrl),
    words,
    readingMinutes: Math.max(1, Math.round(words / 200)),
    tokens: estimateTokens(markdown),
    linkDensity: words ? Math.round((linkWords / words) * 1000) / 1000 : 0,
  };
}

/* ---------------- feeds, sitemaps, robots ---------------- */

function tagText(block, names) {
  for (const name of names) {
    const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}\\s*>`, 'i').exec(block);
    if (m) return stripTags(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'));
  }
  return '';
}

function parseFeed(xml, baseUrl = '') {
  const raw = String(xml || '');
  const isAtom = /<feed[\s>]/i.test(raw) && /<entry[\s>]/i.test(raw);
  const blocks = raw.match(isAtom ? /<entry\b[\s\S]*?<\/entry\s*>/gi
    : /<item\b[\s\S]*?<\/item\s*>/gi) || [];
  const head = blocks.length ? raw.slice(0, raw.indexOf(blocks[0])) : raw;
  const items = blocks.map((block) => {
    let link = tagText(block, ['link']);
    if (!link) {
      const linkTag = (block.match(/<link\b[^>]*>/gi) || [])
        .find((t) => !/rel\s*=\s*["']?(self|hub)/i.test(t));
      link = linkTag ? attr(linkTag, 'href') : '';
    }
    return {
      title: tagText(block, ['title']),
      link: absoluteUrl(link, baseUrl),
      published: tagText(block, ['pubDate', 'published', 'updated', 'dc:date']),
      author: tagText(block, ['author', 'dc:creator']),
      summary: tagText(block, ['description', 'summary', 'content:encoded']).slice(0, 500),
    };
  }).filter((i) => i.title || i.link);
  return { title: tagText(head, ['title']), link: absoluteUrl(tagText(head, ['link']), baseUrl), items };
}

function parseSitemap(xml) {
  const raw = String(xml || '');
  const urls = [];
  for (const m of raw.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url\s*>/gi)) {
    urls.push({ loc: tagText(m[1], ['loc']), lastmod: tagText(m[1], ['lastmod']) });
  }
  if (!urls.length) {
    for (const m of raw.matchAll(/<sitemap\b[^>]*>([\s\S]*?)<\/sitemap\s*>/gi)) {
      urls.push({ loc: tagText(m[1], ['loc']), lastmod: tagText(m[1], ['lastmod']), index: true });
    }
  }
  return urls.filter((u) => u.loc);
}

function parseRobots(text) {
  const groups = [];
  let current = null;
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === 'user-agent') {
      if (!current || current.rules.length) { current = { agents: [], rules: [] }; groups.push(current); }
      current.agents.push(value.toLowerCase());
    } else if (current && (key === 'allow' || key === 'disallow')) {
      if (value) current.rules.push({ type: key, path: value });
    }
  }
  return groups;
}

/** Longest-match robots check for one agent + path. */
function robotsAllows(robotsText, agent, path) {
  const groups = parseRobots(robotsText);
  const name = String(agent || '*').toLowerCase();
  const group = groups.find((g) => g.agents.includes(name))
    || groups.find((g) => g.agents.includes('*'));
  if (!group) return true;
  let best = null;
  for (const rule of group.rules) {
    const pattern = rule.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\\\*/g, '.*').replace(/\\\$$/, '$');
    if (new RegExp(`^${pattern}`).test(path)) {
      if (!best || rule.path.length > best.path.length
        || (rule.path.length === best.path.length && rule.type === 'allow')) best = rule;
    }
  }
  return !best || best.type === 'allow';
}

/* ---------------- URL safety + fetching ---------------- */

function isPrivateHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::1' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

function validateUrl(input, { allowPrivate = false } = {}) {
  let url;
  try { url = new URL(String(input)); } catch { throw new Error(`Not a valid URL: ${input}`); }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error(`Only http/https URLs are supported (got ${url.protocol})`);
  }
  if (url.username || url.password) throw new Error('URLs with embedded credentials are refused');
  if (!allowPrivate && isPrivateHost(url.hostname)) {
    throw new Error(`Refusing private/local address: ${url.hostname}`);
  }
  return url;
}

async function fetchText(input, options = {}) {
  const {
    timeoutMs = 15000, maxBytes = 2_000_000, allowPrivate = false,
    respectRobots = true, agent = 'EY-3/1.0 (+https://github.com/tunnabri-ops/EY-3)',
    fetchImpl = globalThis.fetch,
  } = options;
  const url = validateUrl(input, { allowPrivate });
  if (respectRobots) {
    try {
      const robotsUrl = new URL('/robots.txt', url);
      const res = await fetchImpl(robotsUrl, {
        headers: { 'user-agent': agent }, signal: AbortSignal.timeout(Math.min(timeoutMs, 5000)),
      });
      if (res.ok) {
        const text = await res.text();
        if (!robotsAllows(text, 'ey-3', url.pathname + url.search)
          && !robotsAllows(text, '*', url.pathname + url.search)) {
          throw new Error(`robots.txt disallows ${url.pathname} — not fetching`);
        }
      }
    } catch (err) {
      if (/robots\.txt disallows/.test(err.message)) throw err;
      // A missing/unreachable robots.txt does not block the read.
    }
  }
  const res = await fetchImpl(url, {
    headers: { 'user-agent': agent, accept: 'text/html,application/xhtml+xml,application/xml,text/plain,*/*;q=0.5' },
    redirect: 'follow', signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.url) validateUrl(res.url, { allowPrivate });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const type = (res.headers.get('content-type') || '').toLowerCase();
  if (type && !/(text\/|xml|json)/.test(type)) {
    throw new Error(`Unsupported content type: ${type}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error(`Response too large (${buf.length} bytes, limit ${maxBytes})`);
  return { url: res.url || url.toString(), status: res.status, contentType: type, body: buf.toString('utf8') };
}

async function readUrl(input, options = {}) {
  const page = await fetchText(input, options);
  if (/<(rss|feed)[\s>]/i.test(page.body.slice(0, 2000))) {
    return { kind: 'feed', url: page.url, feed: parseFeed(page.body, page.url) };
  }
  if (/<(urlset|sitemapindex)[\s>]/i.test(page.body.slice(0, 2000))) {
    return { kind: 'sitemap', url: page.url, urls: parseSitemap(page.body) };
  }
  return { kind: 'page', ...readHtml(page.body, page.url) };
}

/* ---------------- search + chunking over a local cache ---------------- */

function searchDocs(docs, query, limit = 10) {
  const qTerms = [...new Set(terms(query))];
  if (!qTerms.length || !docs.length) return [];
  const prepared = docs.map((doc) => {
    const tokens = terms(`${doc.title || ''} ${doc.title || ''} ${doc.text || doc.markdown || ''}`);
    const freq = new Map();
    for (const t of tokens) freq.set(t, (freq.get(t) || 0) + 1);
    return { doc, freq, length: tokens.length };
  });
  const avgLen = prepared.reduce((n, p) => n + p.length, 0) / prepared.length || 1;
  const df = new Map(qTerms.map((t) => [t, prepared.filter((p) => p.freq.has(t)).length]));
  const k1 = 1.5; const b = 0.75;
  return prepared.map(({ doc, freq, length }) => {
    let score = 0;
    for (const t of qTerms) {
      const tf = freq.get(t) || 0;
      if (!tf) continue;
      const idf = Math.log(1 + (docs.length - df.get(t) + 0.5) / (df.get(t) + 0.5));
      score += idf * (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (length / avgLen)));
    }
    return { url: doc.url, title: doc.title, score: Math.round(score * 1000) / 1000,
      snippet: snippet(doc.text || doc.markdown || '', qTerms) };
  }).filter((r) => r.score > 0).sort((a, b2) => b2.score - a.score).slice(0, limit);
}

function snippet(text, qTerms) {
  const lower = String(text).toLowerCase();
  let at = -1;
  for (const t of qTerms) { const i = lower.indexOf(t); if (i >= 0 && (at < 0 || i < at)) at = i; }
  if (at < 0) return String(text).replace(/\s+/g, ' ').slice(0, 200);
  const start = Math.max(0, at - 80);
  return (start ? '…' : '') + String(text).slice(start, at + 160).replace(/\s+/g, ' ') + '…';
}

/** Split Markdown into heading-aware chunks that fit a token budget. */
function chunkMarkdown(markdown, maxTokens = 800) {
  const sections = [];
  let heading = '';
  let body = [];
  const flush = () => { if (body.join('').trim()) sections.push({ heading, text: body.join('\n').trim() }); body = []; };
  for (const line of String(markdown || '').split('\n')) {
    if (/^#{1,6}\s/.test(line)) { flush(); heading = line.replace(/^#+\s*/, ''); body.push(line); }
    else body.push(line);
  }
  flush();
  const chunks = [];
  for (const section of sections) {
    const paragraphs = section.text.split(/\n{2,}/);
    let current = '';
    for (const para of paragraphs) {
      if (current && estimateTokens(`${current}\n\n${para}`) > maxTokens) {
        chunks.push({ heading: section.heading, text: current, tokens: estimateTokens(current) });
        current = para;
      } else current = current ? `${current}\n\n${para}` : para;
      while (estimateTokens(current) > maxTokens) {
        const cut = current.lastIndexOf(' ', maxTokens * 4);
        const head = current.slice(0, cut > 0 ? cut : maxTokens * 4);
        chunks.push({ heading: section.heading, text: head, tokens: estimateTokens(head) });
        current = current.slice(head.length).trim();
      }
    }
    if (current.trim()) chunks.push({ heading: section.heading, text: current, tokens: estimateTokens(current) });
  }
  return chunks;
}

/** Pack the most relevant chunks of several docs into one token budget. */
function packContext(docs, query, budgetTokens = 4000) {
  const ranked = searchDocs(docs, query, docs.length);
  const byUrl = new Map(docs.map((d) => [d.url, d]));
  const parts = [];
  let used = 0;
  for (const hit of ranked) {
    const doc = byUrl.get(hit.url);
    for (const chunk of chunkMarkdown(doc.markdown || doc.text || '',
      Math.max(50, Math.min(800, budgetTokens)))) {
      if (used + chunk.tokens > budgetTokens) continue;
      parts.push(`## ${doc.title || doc.url}\nSource: ${doc.url}\n\n${chunk.text}`);
      used += chunk.tokens;
    }
  }
  return { context: parts.join('\n\n---\n\n'), tokens: used, sources: ranked.map((r) => r.url) };
}

module.exports = {
  decodeEntities, stripTags, htmlToMarkdown, readHtml, summarize, wordCount,
  estimateTokens, parseFeed, parseSitemap, parseRobots, robotsAllows,
  isPrivateHost, validateUrl, fetchText, readUrl, searchDocs, chunkMarkdown, packContext,
};
