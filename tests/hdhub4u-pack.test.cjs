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
    require: n => n === 'cheerio-without-node-native' ? parser : require(n),
    fetch: (url, opts = {}) => {
      calls.push({ url: String(url), opts });
      const r = route(String(url), opts);
      return Promise.resolve({
        ok: (r.status ?? 200) >= 200 && (r.status ?? 200) < 400,
        status: r.status ?? 200,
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

test('HDHub4u keeps every episode to its own links', async () => {
  const link = (name) => `<a href="https://cdn.example/${name}.mkv">720p Drive</a>`;
  const pages = {
    // Links below the heading, episodes split by a line.
    lines: [1, 2, 3].map(n => `<h4>EPiSODE ${n}</h4><p>${link(`S01E0${n}.a`)}</p><p>${link(`S01E0${n}.b`)}</p><hr>`).join(''),
    // Links inside the heading, with nothing between episodes.
    headings: [1, 2, 3].map(n => `<h4>E0${n} <a href="https://cdn.example/S01E0${n}.a.mkv">Drive</a></h4><p><a href="https://cdn.example/S01E0${n}.b.mkv">Watch</a></p>`).join('')
  };
  for (const [layout, body] of Object.entries(pages)) {
    const c = load(url => url.includes('raw.githubusercontent.com') ? { body: '{}' } : { body: `<html><body>${body}</body></html>` });
    for (const episode of [1, 2, 3]) {
      const { finalLinks } = await c.getDownloadLinks('https://series.test/series/', 'tv', episode);
      assert.deepEqual(Array.from(finalLinks, l => l.url).sort(), [`https://cdn.example/S01E0${episode}.a.mkv`, `https://cdn.example/S01E0${episode}.b.mkv`], `${layout}, episode ${episode}`);
    }
  }
});

test('HDHub4u matches pack files by S01E02 names, not by list order', async () => {
  const c = load((url) => {
    if (url.endsWith('/packs/all')) return { body: '<title>Pack</title><a href="/file/b">b</a><a href="/file/a">a</a>' };
    const name = url.endsWith('/file/b') ? 'Show.S01E02.1080p.mkv' : 'Show.S01E01.1080p.mkv';
    return { body: `<title>HubDrive | ${name}</title><a class="btn btn-primary btn-user btn-success1 m-1" href="https://cdn.example/${name}">Get</a>` };
  });
  const links = await c.resolvePackEpisodeLinks('https://hubdrive.test/packs/all', '', 1);
  assert.deepEqual(Array.from(links, l => l.url), ['https://cdn.example/Show.S01E01.1080p.mkv']);
});

test('HDHub4u hides deleted, over-quota, unreachable and web page links', async () => {
  const video = { status: 206, headers: { 'content-type': 'video/x-matroska' } };
  const hosts = {
    'ok.example': video, 'busy.example': { status: 429 },
    'quota.example': { status: 403 }, 'gone.example': { status: 404 }, 'down.example': { status: 0 },
    'page.example': { headers: { 'content-type': 'text/html; charset=UTF-8' } }
  };
  const c = load((url, opts) => {
    // Working hosts refuse HEAD, so the check has to read a few bytes.
    assert.notEqual(opts.method, 'HEAD');
    assert.equal(opts.headers.Range, 'bytes=0-1');
    return hosts[new URL(url).hostname];
  });
  c.getTMDBDetails = async () => ({ title: 'Film', year: 2026 });
  c.search = async () => [{ title: 'Film', url: 'https://hdhub4u.test/film/' }];
  c.findBestTitleMatch = (_, results) => results[0];
  c.getDownloadLinks = async () => ({ finalLinks: Object.keys(hosts).map(host => ({ source: 'HubCloud', quality: 1080, url: `https://${host}/film.mkv` })) });
  const streams = await c.module.exports.getStreams('1', 'movie');
  assert.deepEqual(Array.from(streams, s => new URL(s.url).hostname).sort(), ['busy.example', 'ok.example']);
});

test('HDHub4u follows volume pages by episode range and reads EP headings', async () => {
  const link = (name) => `<a href="https://cdn.example/${name}.mkv">Drive</a>`;
  const pages = {
    '/vol-3/': `<h3>EP-08 [FINAL EP] ${link('E08.a')}</h3><div><h2>EPiSODE 8 | ${link('E08.b')}</h2><hr>
      <h4><a href="/vol-1/">VOL – 1 [E01-04] HERE</a></h4><hr><h4><a href="/vol-2/">VOL – 2 [E05-07] HERE</a></h4></div>`,
    '/vol-1/': [1, 2, 3, 4].map(n => `<h4>EPiSODE ${n}</h4><p>${link('E0' + n)}</p><hr>`).join(''),
    '/vol-2/': [5, 6, 7].map(n => `<h4>EPiSODE ${n}</h4><p>${link('E0' + n)}</p><hr>`).join('') + '<h4><a href="/vol-1/">VOL – 1 [E01-04] HERE</a></h4>'
  };
  const c = load(url => url.includes('raw.githubusercontent.com') ? { body: '{}' } : { body: `<html><body>${pages[new URL(url).pathname] || ''}</body></html>` });
  for (const [episode, files] of [[1, ['E01']], [6, ['E06']], [8, ['E08.a', 'E08.b']], [9, []]]) {
    const { finalLinks } = await c.getDownloadLinks('https://series.test/vol-3/', 'tv', episode);
    assert.deepEqual(Array.from(finalLinks, l => l.url).sort(), files.map(name => `https://cdn.example/${name}.mkv`), `episode ${episode}`);
    assert.ok(finalLinks.every(l => l.episode === episode));
  }
});
