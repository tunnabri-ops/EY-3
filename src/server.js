'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const core = require('./core');
const { Store } = require('./store');

function send(res, status, body, type = 'application/json') {
  const data = type === 'application/json' ? JSON.stringify(body) : body;
  res.writeHead(status, { 'content-type': `${type}; charset=utf-8` });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 3_000_000) { reject(new Error('Body too large')); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function createServer({ store = new Store(), allowPrivate = false } = {}) {
  const indexHtml = path.join(__dirname, '..', 'public', 'index.html');
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        return send(res, 200, fs.readFileSync(indexHtml, 'utf8'), 'text/html');
      }
      if (req.method === 'GET' && url.pathname === '/api/docs') {
        return send(res, 200, { docs: store.list() });
      }
      if (req.method === 'GET' && url.pathname === '/api/search') {
        const q = url.searchParams.get('q') || '';
        return send(res, 200, { results: core.searchDocs(store.docs, q) });
      }
      if (req.method === 'POST' && url.pathname === '/api/read') {
        const body = JSON.parse(await readBody(req) || '{}');
        let result;
        if (body.html) result = { kind: 'page', ...core.readHtml(body.html, body.url || '') };
        else if (body.url) result = await core.readUrl(body.url, { allowPrivate });
        else return send(res, 400, { error: 'Provide "url" or "html"' });
        if (result.kind === 'page' && body.save !== false && result.url) store.add(result);
        return send(res, 200, result);
      }
      if (req.method === 'POST' && url.pathname === '/api/pack') {
        const body = JSON.parse(await readBody(req) || '{}');
        return send(res, 200, core.packContext(store.docs, body.query || '', body.budget || 4000));
      }
      return send(res, 404, { error: 'Not found' });
    } catch (err) {
      return send(res, 400, { error: err.message });
    }
  });
}

function serve(port = 4173) {
  const server = createServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`EY-3 studio: http://127.0.0.1:${port}`);
  });
  return server;
}

module.exports = { createServer, serve };
