'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../src/core');

const sample = fs.readFileSync(path.join(__dirname, '..', 'examples', 'sample.html'), 'utf8');
const feedXml = fs.readFileSync(path.join(__dirname, '..', 'examples', 'feed.xml'), 'utf8');

test('decodeEntities handles named, decimal and hex entities', () => {
  assert.equal(core.decodeEntities('Fish &amp; Chips &#8212; &#x2014; &unknown;'),
    'Fish & Chips — — &unknown;');
});

test('readHtml extracts title, metadata and canonical', () => {
  const page = core.readHtml(sample, 'https://example.com/field-notes');
  assert.equal(page.title, 'Field Notes on Small Tools');
  assert.equal(page.author, 'A. Rahman');
  assert.match(page.description, /small, sharp tools/);
  assert.equal(page.canonical, 'https://example.com/field-notes');
});

test('readHtml drops nav, footer and scripts, keeps main content', () => {
  const page = core.readHtml(sample, 'https://example.com/field-notes');
  assert.match(page.markdown, /Small tools win/);
  assert.doesNotMatch(page.markdown, /never extracted/);
  assert.doesNotMatch(page.markdown, /Copyright example/);
});

test('markdown keeps headings, lists, quotes, code and absolute links', () => {
  const page = core.readHtml(sample, 'https://example.com/field-notes');
  assert.match(page.markdown, /^# Field Notes/m);
  assert.match(page.markdown, /^- Respects robots\.txt/m);
  assert.match(page.markdown, /^> Give the agent eyes/m);
  assert.match(page.markdown, /```\ney-3 read/);
  assert.match(page.markdown, /\[agent guide\]\(https:\/\/example\.com\/guides\/agents\)/);
});

test('links are deduplicated and skip javascript/mailto/anchors', () => {
  const page = core.readHtml(
    '<main><p>' + 'word '.repeat(60) + '</p><a href="/a">A</a><a href="/a">A2</a>' +
    '<a href="javascript:void(0)">x</a><a href="mailto:a@b.c">m</a><a href="#top">t</a></main>',
    'https://example.com/');
  assert.deepEqual(page.links.map((l) => l.url), ['https://example.com/a']);
});

test('stats: words, reading time, tokens, link density', () => {
  const page = core.readHtml(sample, 'https://example.com/');
  assert.ok(page.words > 80);
  assert.equal(page.readingMinutes, 1);
  assert.ok(page.tokens > 0);
  assert.ok(page.linkDensity >= 0 && page.linkDensity < 1);
});

test('summarize returns extractive sentences in original order', () => {
  const text = 'Cats sleep for long hours every single day at home. ' +
    'Dogs need daily walks and regular exercise outside. ' +
    'Cats groom themselves carefully and sleep in warm sunny places. ' +
    'Birds sing early in the morning before sunrise each day.';
  const summary = core.summarize(text, 2);
  assert.ok(summary.length > 0);
  assert.ok(text.includes(summary.split('. ')[0].replace(/\.$/, '')));
});

test('parseFeed reads RSS items with CDATA descriptions', () => {
  const feed = core.parseFeed(feedXml, 'https://example.com/blog');
  assert.equal(feed.title, 'Example Engineering Blog');
  assert.equal(feed.items.length, 2);
  assert.equal(feed.items[0].link, 'https://example.com/blog/reader');
  assert.match(feed.items[0].summary, /clean/);
});

test('parseFeed reads Atom entries', () => {
  const atom = '<feed><title>Notes</title><entry><title>One</title>' +
    '<link href="https://example.com/one"/><published>2026-12-28T00:00:00Z</published>' +
    '<summary>First</summary></entry></feed>';
  const feed = core.parseFeed(atom);
  assert.equal(feed.items[0].title, 'One');
  assert.equal(feed.items[0].link, 'https://example.com/one');
});

test('parseSitemap reads urls and sitemap indexes', () => {
  const urls = core.parseSitemap('<urlset><url><loc>https://example.com/a</loc>' +
    '<lastmod>2026-12-01</lastmod></url></urlset>');
  assert.deepEqual(urls, [{ loc: 'https://example.com/a', lastmod: '2026-12-01' }]);
  const index = core.parseSitemap('<sitemapindex><sitemap><loc>https://example.com/s1.xml</loc></sitemap></sitemapindex>');
  assert.equal(index[0].index, true);
});

test('robotsAllows honours disallow, allow overrides and wildcards', () => {
  const robots = 'User-agent: *\nDisallow: /private/\nAllow: /private/public.html\nDisallow: /*.pdf$\n';
  assert.equal(core.robotsAllows(robots, '*', '/private/secret'), false);
  assert.equal(core.robotsAllows(robots, '*', '/private/public.html'), true);
  assert.equal(core.robotsAllows(robots, '*', '/files/report.pdf'), false);
  assert.equal(core.robotsAllows(robots, '*', '/blog/post'), true);
});

test('robotsAllows prefers the specific agent group', () => {
  const robots = 'User-agent: *\nDisallow: /\n\nUser-agent: ey-3\nAllow: /\n';
  assert.equal(core.robotsAllows(robots, 'ey-3', '/anything'), true);
  assert.equal(core.robotsAllows(robots, 'otherbot', '/anything'), false);
});

test('validateUrl refuses non-http, credentials and private hosts', () => {
  assert.throws(() => core.validateUrl('file:///etc/passwd'), /Only http/);
  assert.throws(() => core.validateUrl('https://user:pass@example.com/'), /credentials/);
  assert.throws(() => core.validateUrl('http://127.0.0.1:8080/'), /private/);
  assert.throws(() => core.validateUrl('http://192.168.1.1/'), /private/);
  assert.throws(() => core.validateUrl('http://localhost/'), /private/);
  assert.equal(core.validateUrl('https://example.com/a').hostname, 'example.com');
  assert.equal(core.validateUrl('http://127.0.0.1/', { allowPrivate: true }).hostname, '127.0.0.1');
});

test('isPrivateHost covers the usual ranges', () => {
  for (const h of ['10.0.0.5', '172.16.0.1', '172.31.255.1', '169.254.1.1', '::1', 'nas.local']) {
    assert.equal(core.isPrivateHost(h), true, h);
  }
  for (const h of ['8.8.8.8', '172.32.0.1', 'example.com']) {
    assert.equal(core.isPrivateHost(h), false, h);
  }
});

test('searchDocs ranks by BM25 and returns snippets', () => {
  const docs = [
    { url: 'https://a.example/', title: 'Token budgets', text: 'Tokens are a budget. Pack context carefully to save tokens.' },
    { url: 'https://b.example/', title: 'Cooking', text: 'Rice, lentils and a hot pan make dinner.' },
  ];
  const results = core.searchDocs(docs, 'token budget context');
  assert.equal(results.length, 1);
  assert.equal(results[0].url, 'https://a.example/');
  assert.match(results[0].snippet, /[Tt]oken/);
});

test('chunkMarkdown respects the token budget and keeps headings', () => {
  const md = '# Guide\n\n' + 'alpha beta gamma delta. '.repeat(120) +
    '\n\n## Second\n\nShort closing section here.';
  const chunks = core.chunkMarkdown(md, 100);
  assert.ok(chunks.length > 2);
  for (const chunk of chunks) assert.ok(chunk.tokens <= 110, String(chunk.tokens));
  assert.equal(chunks[chunks.length - 1].heading, 'Second');
});

test('packContext stays in budget and cites sources', () => {
  const docs = [
    { url: 'https://a.example/', title: 'Tokens', markdown: '# Tokens\n\nTokens are a budget for agents. '.repeat(20), text: 'Tokens are a budget for agents.' },
    { url: 'https://b.example/', title: 'Cooking', markdown: '# Cooking\n\nRice and lentils.', text: 'Rice and lentils.' },
  ];
  const packed = core.packContext(docs, 'tokens budget', 200);
  assert.ok(packed.tokens <= 200);
  assert.match(packed.context, /Source: https:\/\/a\.example\//);
  assert.deepEqual(packed.sources, ['https://a.example/']);
});
