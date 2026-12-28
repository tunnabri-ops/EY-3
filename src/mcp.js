'use strict';
/** Minimal MCP stdio server (JSON-RPC 2.0, newline-delimited). */
const readline = require('node:readline');
const core = require('./core');
const { Store } = require('./store');

const TOOLS = [
  { name: 'read_url', description: 'Fetch a public web page, feed or sitemap and return clean Markdown/text. Respects robots.txt; refuses private addresses.',
    inputSchema: { type: 'object', properties: { url: { type: 'string' }, save: { type: 'boolean' } }, required: ['url'] } },
  { name: 'read_html', description: 'Convert supplied HTML into Markdown with title, summary, links and stats.',
    inputSchema: { type: 'object', properties: { html: { type: 'string' }, url: { type: 'string' } }, required: ['html'] } },
  { name: 'parse_feed', description: 'Parse RSS/Atom XML into items.',
    inputSchema: { type: 'object', properties: { xml: { type: 'string' }, url: { type: 'string' } }, required: ['xml'] } },
  { name: 'search_cache', description: 'BM25-search pages previously read into the local cache.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  { name: 'pack_context', description: 'Pack the most relevant cached chunks for a query into a token budget, with sources.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, budget: { type: 'number' } }, required: ['query'] } },
];

async function callTool(name, args, store) {
  switch (name) {
    case 'read_url': {
      const result = await core.readUrl(args.url);
      if (result.kind === 'page' && args.save !== false) store.add(result);
      return result;
    }
    case 'read_html': return { kind: 'page', ...core.readHtml(args.html, args.url || '') };
    case 'parse_feed': return core.parseFeed(args.xml, args.url || '');
    case 'search_cache': return { results: core.searchDocs(store.docs, args.query) };
    case 'pack_context': return core.packContext(store.docs, args.query, args.budget || 4000);
    default: throw new Error(`Unknown tool: ${name}`);
  }
}

function startMcp(store = new Store()) {
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', async (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    const reply = (result) => process.stdout.write(
      JSON.stringify({ jsonrpc: '2.0', id: msg.id ?? null, result }) + '\n');
    try {
      if (msg.method === 'initialize') {
        reply({ protocolVersion: '2024-11-05', capabilities: { tools: {} },
          serverInfo: { name: 'ey-3', version: '1.0.0' } });
      } else if (msg.method === 'tools/list') reply({ tools: TOOLS });
      else if (msg.method === 'tools/call') {
        const out = await callTool(msg.params.name, msg.params.arguments || {}, store);
        reply({ content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] });
      } else if (msg.id !== undefined) {
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id,
          error: { code: -32601, message: `Method not found: ${msg.method}` } }) + '\n');
      }
    } catch (err) {
      if (msg.id !== undefined) {
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id,
          error: { code: -32000, message: err.message } }) + '\n');
      }
    }
  });
}

module.exports = { startMcp, TOOLS, callTool };
