const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const parser = require('./helpers/nuvio-parser.cjs');
function load(id, extra) {
  const c = Object.assign({ module: { exports: {} }, console: { log() {}, error() {} }, require: name => name === 'cheerio-without-node-native' ? parser : require(name) }, extra);
  vm.createContext(c); vm.runInContext(fs.readFileSync('providers/' + id + '.js', 'utf8'), c);
  return c;
}
test('no request leaves a long timer behind, and deadlines still fire', async () => {
  const waits = [];
  const c = load('4khdhub', { setTimeout: (run, ms) => { waits.push(ms); return setTimeout(run, 0); }, clearTimeout, fetch: () => new Promise(() => {}) });
  await assert.rejects(c.providerFetch('https://example.com', { timeout: 1100 }), /timed out/);
  assert.deepEqual(waits, [250, 250, 250, 250, 100]);
});
test('only 1080p and above is listed; unlabelled files stay', () => {
  const c = load('hdhub4u'), url = n => 'https://cdn.example/' + n;
  const kept = c.providerFinalize(['480p', '720p', '1080p', '2160p', '4K', undefined].map((quality, n) => ({ name: 'x', url: url(n), quality })));
  assert.deepEqual(Array.from(kept, s => s.quality).sort(), ['1080p', '2160p', '4K', undefined].sort());
  assert.equal(c.providerTooLow('720p & 1080p WEB-DL'), false);
});
test('a dead file is dropped, a busy one stays, and each file is read once', async () => {
  let reads = 0;
  const status = { a: 206, b: 403, c: 404 };
  const c = load('hdhub4u', { fetch: async url => { reads++; const code = status[url.slice(-1)]; return { ok: code < 400, status: code, url, headers: { 'content-type': 'video/mp4' }, text: async () => '' }; } });
  const links = ['a', 'b', 'c', 'a'].map(n => ({ url: 'https://cdn.example/' + n }));
  assert.deepEqual(Array.from(await c.providerAlive(links, {}), l => l.url.slice(-1)), ['a', 'a']);
  assert.equal(reads, 3);
});
