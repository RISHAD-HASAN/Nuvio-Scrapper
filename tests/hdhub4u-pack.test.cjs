const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const parser = require('./helpers/nuvio-parser.cjs');

function load(route) {
  const calls = [];
  const c = {
    module: { exports: {} },
    console: { log() {}, error() {} },
    require: n => require(n),
    fetch: (url, opts = {}) => {
      calls.push({ url: String(url), opts });
      const r = route(String(url), opts);
      return Promise.resolve({
        ok: (r.status || 200) < 400,
        status: r.status || 200,
        url: r.url || String(url),
        headers: r.headers || {},
        text: r.text || (() => Promise.resolve(r.body || '')),
        json: () => Promise.resolve(JSON.parse(r.body || '{}'))
      });
    }
  };
  vm.createContext(c);
  vm.runInContext(fs.readFileSync('providers/hdhub4u.js', 'utf8'), c);
  c.calls = calls;
  return c;
}

test('HDHub4u resolves a HubDrive 4K pack into episode-tagged single streams', async () => {
  const seriesPage = `
    <html><head><title>Series</title></head><body>
      <h1 class="page-title"><span>Series Season 1</span></h1>
      <h4>EPiSODE 1</h4>
      <a href="https://hubdrive.test/file/ep1">1080p</a>
      <h4>4K/2160p WEB-DL PACK [32GB] <a href="https://hubdrive.test/packs/4k">4K</a></h4>
    </body></html>`;
  const packPage = `
    <html><head><title>HubDrive | Series 4K Pack</title></head><body>
      <a href="/file/zip-pack">Whole pack</a>
      <a href="/file/4k-ep1">E01 4K</a>
    </body></html>`;
  const filePage = `
    <html><head><title>HubDrive | Series.S01E01.4K.2160p.WEB-DL.mkv</title></head><body>
      <a class="btn btn-primary btn-user btn-success1 m-1" href="https://hubcloud.test/drive/abc">HubCloud</a>
    </body></html>`;
  const hubCloudPage = `
    <html><body>
      <div class="card-header">Series.S01E01.4K.2160p.WEB-DL.mkv</div>
      <i id="size">3.9 GB</i>
      <a class="btn" href="https://cdn.example/Series.S01E01.4K.2160p.WEB-DL.mkv">FSL Server</a>
    </body></html>`;
  const c = load((url) => {
    if (url.includes('raw.githubusercontent.com')) return { body: '{}' };
    if (url === 'https://series.test/series/') return { body: seriesPage };
    if (url === 'https://hubdrive.test/packs/4k') return { body: packPage };
    if (url === 'https://hubdrive.test/file/zip-pack') return { body: '<title>Whole Pack.zip</title>' };
    if (url === 'https://hubdrive.test/file/4k-ep1' || url === 'https://hubdrive.test/file/ep1') return { body: filePage };
    if (url === 'https://hubcloud.test/drive/abc') return { body: hubCloudPage };
    return { status: 404, body: 'not found' };
  });

  const { finalLinks, isMovie } = await c.getDownloadLinks('https://series.test/series/', 'tv', 1);
  assert.equal(isMovie, false);
  const packLinks = finalLinks.filter((link) => link.episode === 1 && link.quality === 2160);
  assert.equal(packLinks.length, 1);
  assert.equal(packLinks[0].url, 'https://cdn.example/Series.S01E01.4K.2160p.WEB-DL.mkv');
  assert.match(packLinks[0].fileName, /4K\.2160p/);
  assert.ok(finalLinks.every((link) => !link.url.includes('.zip')));
});
