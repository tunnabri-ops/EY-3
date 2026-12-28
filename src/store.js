'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

function defaultStorePath() {
  return process.env.EY3_HOME
    ? path.join(process.env.EY3_HOME, 'cache.json')
    : path.join(os.homedir(), '.ey-3', 'cache.json');
}

class Store {
  constructor(file = defaultStorePath()) {
    this.file = file;
    this.docs = [];
    if (fs.existsSync(file)) {
      try { this.docs = JSON.parse(fs.readFileSync(file, 'utf8')).docs || []; }
      catch { this.docs = []; }
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ docs: this.docs }, null, 2));
    fs.renameSync(tmp, this.file);
  }

  add(doc) {
    const entry = {
      url: doc.url, title: doc.title || '', description: doc.description || '',
      markdown: doc.markdown || '', text: doc.text || '', summary: doc.summary || '',
      words: doc.words || 0, fetchedAt: new Date().toISOString(),
    };
    const at = this.docs.findIndex((d) => d.url === entry.url);
    if (at >= 0) this.docs[at] = entry; else this.docs.push(entry);
    this.save();
    return entry;
  }

  list() {
    return this.docs.map(({ url, title, words, fetchedAt }) => ({ url, title, words, fetchedAt }));
  }

  remove(url) {
    const before = this.docs.length;
    this.docs = this.docs.filter((d) => d.url !== url);
    if (this.docs.length !== before) this.save();
    return this.docs.length !== before;
  }
}

module.exports = { Store, defaultStorePath };
