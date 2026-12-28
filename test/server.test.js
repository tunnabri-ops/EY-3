'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const core = require('../src/core');
const { Store } = require('../src/store');
const { createServer } = require('../src/server');
const { callTool, TOOLS } = require('../src/mcp');

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ey3-'));
  return new Store(path.join(dir, 'cache.json'));
}

test('store adds, replaces, lists and removes docs', () => {
  const store = tmpStore();
  store.add({ url: 'https://example.com/a', title: 'A', markdown: 'one', text: 'one', words: 1 });
  store.add({ url: 'https://example.com/a', title: 'A2', markdown: 'two', text: 'two', words: 1 });
  assert.equal(store.list().length, 1);
  assert.equal(store.list()[0].title, 'A2');
  assert.equal(store.remove('https://example.com/a'), true);
  assert.equal(store.remove('https://example.com/a'), false);
});

test('fetchText + readUrl work against a local server, robots respected', async (t) => {
  const origin = http.createServer((req, res) => {
    if (req.url === '/robots.txt') { res.end('User-agent: *\nDisallow: /blocked\n'); return; }
    if (req.url === '/feed.xml') {
      res.writeHead(200, { 'content-type': 'application/rss+xml' });
      res.end('<rss version="2.0"><channel><title>F</title><item><title>I</title>' +
        '<link>http://example.com/i</link></item></channel></rss>');
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<html><head><title>Local Page</title></head><body><main><h1>Local Page</h1><p>' +
      'A local test page with enough words to extract cleanly for the reader test today. '.repeat(4) +
      '</p></main></body></html>');
  });
  await new Promise((r) => origin.listen(0, '127.0.0.1', r));
  t.after(() => origin.close());
  const base = `http://127.0.0.1:${origin.address().port}`;

  const page = await core.readUrl(`${base}/article`, { allowPrivate: true });
  assert.equal(page.kind, 'page');
  assert.equal(page.title, 'Local Page');

  const feed = await core.readUrl(`${base}/feed.xml`, { allowPrivate: true });
  assert.equal(feed.kind, 'feed');
  assert.equal(feed.feed.items[0].title, 'I');

  await assert.rejects(
    core.readUrl(`${base}/blocked`, { allowPrivate: true }), /robots\.txt disallows/);
  const allowed = await core.readUrl(`${base}/blocked`,
    { allowPrivate: true, respectRobots: false });
  assert.equal(allowed.kind, 'page');
});

test('studio API reads pasted HTML, caches pages and searches', async (t) => {
  const store = tmpStore();
  const server = createServer({ store });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  const home = await (await fetch(`${base}/`)).text();
  assert.match(home, /EY-3/);

  const read = await (await fetch(`${base}/api/read`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      url: 'https://example.com/tokens',
      html: '<html><head><title>Token Budgets</title></head><body><main><p>' +
        'Tokens are a budget and clean Markdown saves them for agents every day. '.repeat(4) +
        '</p></main></body></html>',
    }),
  })).json();
  assert.equal(read.title, 'Token Budgets');
  assert.equal(store.list().length, 1);

  const search = await (await fetch(`${base}/api/search?q=tokens`)).json();
  assert.equal(search.results[0].url, 'https://example.com/tokens');

  const bad = await fetch(`${base}/api/read`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(bad.status, 400);
});

test('MCP tools are listed and callable', async () => {
  assert.equal(TOOLS.length, 5);
  const store = tmpStore();
  const out = await callTool('read_html',
    { html: '<title>T</title><main><p>' + 'hello world again today now '.repeat(20) + '</p></main>' }, store);
  assert.equal(out.title, 'T');
  await assert.rejects(callTool('nope', {}, store), /Unknown tool/);
});
