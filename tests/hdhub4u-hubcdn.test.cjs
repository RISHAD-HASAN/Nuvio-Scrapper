const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function load(route) {
  const calls = [];
  const c = {
    module: { exports: {} },
    console: { log() {}, error() {} },
    require: (n) => require(n),
    fetch: (url, opts = {}) => {
      calls.push({ url: String(url), opts });
      const r = route(String(url), opts);
      return Promise.resolve({
        ok: (r.status || 200) < 400,
        status: r.status || 200,
        url: r.url || String(url),
        headers: r.headers || {},
        text: r.text || (() => Promise.resolve(r.body || ''))
      });
    }
  };
  vm.createContext(c);
  vm.runInContext(fs.readFileSync('providers/hdhub4u.js', 'utf8'), c);
  c.calls = calls;
  return c;
}

const b64 = (s) => Buffer.from(s).toString('base64');

test('HubCdn extracts direct reurl and attaches filename/size from a two-byte read', async () => {
  const c = load((url, opts) => {
    if (url === 'https://hubcdn.test/file/abc') {
      return { body: '<script>var reurl = "https://cdn.example/File.1080p.mkv";</script>' };
    }
    if (url === 'https://cdn.example/File.1080p.mkv') {
      assert.equal(opts.headers.Range, 'bytes=0-1');
      return { headers: { 'content-disposition': 'attachment; filename="File.1080p.mkv"', 'content-range': 'bytes 0-1/1024' } };
    }
    return { status: 404 };
  });
  const links = await c.hubCdnExtractor('https://hubcdn.test/file/abc', 'https://hdhub4u.test/');
  assert.equal(links.length, 1);
  assert.equal(links[0].source, 'HubCdn');
  assert.equal(links[0].url, 'https://cdn.example/File.1080p.mkv');
  assert.equal(links[0].quality, 1080);
  assert.equal(links[0].fileName, 'File.1080p.mkv');
  assert.equal(links[0].size, 1024);
});

test('HubCdn decodes a base64 reurl value', async () => {
  const target = 'https://cdn.example/Pack.1080p.mkv';
  const c = load((url, opts) => {
    if (url === 'https://hubcdn.test/file/xyz') {
      return { body: `<script>var reurl = "${b64(target)}";</script>` };
    }
    if (url === target) {
      return { headers: { 'content-disposition': `attachment; filename="Pack.1080p.mkv"`, 'content-range': 'bytes 0-1/2048' } };
    }
    return { status: 404 };
  });
  const links = await c.hubCdnExtractor('https://hubcdn.test/file/xyz', 'https://hdhub4u.test/');
  assert.equal(links.length, 1);
  assert.equal(links[0].url, target);
  assert.equal(links[0].quality, 1080);
  assert.equal(links[0].fileName, 'Pack.1080p.mkv');
});

test('getStreams derives quality from release title when the link has no resolution', async () => {
  const c = load(() => ({ body: '' }));
  c.getTMDBDetails = async () => ({ title: 'Series', year: 2026 });
  c.search = async () => [{ title: 'Series', url: 'https://hdhub4u.test/series/' }];
  c.findBestTitleMatch = (_, results) => results[0];
  c.getDownloadLinks = async () => ({ finalLinks: [
    { source: 'HubCdn', quality: 0, episode: 1, releaseTitle: '1080p – Drive | Instant | WATCH', url: 'https://cdn.example/ep1.mkv' }
  ] });
  const streams = await c.getStreams('123', 'tv', 1, 1);
  assert.equal(streams.length, 1);
  assert.equal(streams[0].quality, '1080p');
});

test('Hblinks headings give nameless HubCdn files a resolution and drop those below 1080p', async () => {
  const row = (label, id) => `<h3>${label} &#8211; <a href="https://hubcdn.test/file/${id}">Instant</a></h3>`;
  const c = load((url) => {
    if (url === 'https://hblinks.test/archives/1') return { body: `<div class="entry-content">${row('480p', 'a')}${row('720p', 'b')}${row('1080p', 'c')}${row('Bonus', 'd')}</div>` };
    const id = url.split('/').pop();
    if (url.includes('hubcdn.test')) return { body: `<script>var reurl = "https://cdn.example/${id}";</script>` };
    return { headers: { 'content-range': 'bytes 0-1/1024' } };
  });
  const links = await c.hbLinksExtractor('https://hblinks.test/archives/1');
  assert.deepEqual(Array.from(links, (link) => [link.url, link.quality]), [['https://cdn.example/c', 1080], ['https://cdn.example/d', 0]]);
  assert.equal(c.calls.some((call) => /\/file\/[ab]$/.test(call.url)), false);
});
