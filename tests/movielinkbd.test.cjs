const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const parser = require('./helpers/nuvio-parser.cjs');

const site = 'https://abc.example', seed = '4d2', rounds = 3;
function load(pages) {
  const c = {
    module: { exports: {} }, calls: [], console: { log() {}, error() {} },
    require: name => name === 'cheerio-without-node-native' ? parser : require(name),
    fetch: async url => {
      c.calls.push(String(url));
      const body = pages[Object.keys(pages).find(key => String(url).startsWith(key))];
      return { ok: body !== undefined, status: body === undefined ? 404 : 200, url: String(url), headers: {}, text: async () => typeof body === 'string' ? body : JSON.stringify(body || '') };
    }
  };
  vm.createContext(c); vm.runInContext(fs.readFileSync('providers/movielinkbd.js', 'utf8'), c);
  return c;
}
function button(path, text) {
  let state = parseInt(seed, 16), out = '';
  const next = () => state = (Math.imul(state, 1103515245) + 12345) >>> 0;
  for (let i = 0; i < rounds; i++) next();
  for (const char of path) out += String.fromCharCode(char.charCodeAt(0) ^ (next() >>> 16 & 255));
  return `<a href="#" data-dl="${Buffer.from(out, 'binary').toString('base64')}" data-ds="${seed}" data-dr="${rounds}">Download ${text}</a>`;
}
const home = `<form id="mlbdHomeSearchForm" action="${site}/search" method="GET"></form>`;
const card = (path, title) => `<a href="${path}" class="title">${title}</a>`;
const file = host => `<h1 class="dlh-htitle">Example.S02E03.1080p.WEB-DL.h264.mkv</h1><a data-host="telegram-entry" href="/file/tg">Telegram</a><a data-host="${host}" href="/file/servers">Go</a>`;
const server = '<a class="btn btn-srv" data-btn="Download [Fast Cloud]" href="https://cdn.example/one">1</a><a class="fsl-download" data-btn="FSL - DOWNLOAD NOW" href="https://cdn.example/two">2</a>';

test('MovieLinkBD opens only the requested episode at 1080p and lists its servers', async () => {
  const episode = (n, html) => `<div class="ep-card" data-season-number="2" data-range-start="${n}" data-range-end="${n}">${html}</div>`;
  const c = load({
    'https://api.themoviedb.org/': { name: 'Example', first_air_date: '2020-01-01', seasons: [{ season_number: 2, air_date: '2023-01-01' }] },
    'https://movielinkbd.one/': home,
    [site + '/search']: card('/series/one', 'Example (2020) S01 Completed') + card('/series/two', 'Example (2023) S02 [Ep 01-08 Added]') + card('/series/x', 'Example Returns (2023) S02'),
    [site + '/series/two']: `<div class="mlbd-download-button-wrap">${button('/file/pack', '[1080p • 9 GB]')}</div>` +
      episode(2, button('/file/wrong', '[1080p • 900 MB]')) + episode(3, button('/file/low', '[720p • 400 MB]') + button('/file/right', '[1080p HEVC • 900 MB]')),
    [site + '/file/right']: file('fsl'),
    [site + '/file/servers']: server
  });
  const streams = await c.module.exports.getStreams('1', 'tv', 2, 3);
  assert.deepEqual(Array.from(streams, s => s.url), ['https://cdn.example/one', 'https://cdn.example/two']);
  assert.match(streams[0].name, /^MovieLinkBD - Fast Cloud 1080p \| 900 MB \| WEB-DL \| H\.265$/);
  assert.match(streams[1].name, /^MovieLinkBD - FSL 1080p/);
  assert.ok(!c.calls.some(url => /file\/(?:pack|wrong|low|tg)|series\/(?:one|x)/.test(url)));
});
test('MovieLinkBD skips ZIP packs and files that only Telegram has', async () => {
  const c = load({
    'https://api.themoviedb.org/': { title: 'Example', release_date: '2020-01-01' },
    'https://movielinkbd.one/': home,
    [site + '/search']: card('/movie/one', 'Example (2020) Hindi ORG'),
    [site + '/movie/one']: `<div class="mlbd-download-button-wrap">${button('/file/zip', 'ZIP [1080p • 9 GB]')}${button('/file/right', '[1080p • 2 GB]')}</div>`,
    [site + '/file/right']: file('gphotos-entry')
  });
  assert.equal((await c.module.exports.getStreams('1', 'movie')).length, 0);
  assert.ok(!c.calls.some(url => url.includes('/file/zip')));
});
test('MovieLinkBD matches whole titles, years and season ranges', () => {
  const c = load({}), ok = (...args) => c.mlbdMatches(...args);
  assert.ok(ok('Non-Stop (2014) Hindi ORG', 'Non-Stop', [2014]));
  assert.ok(ok('Breaking Bad - Completed S05 [ORG Hindi Dubbed]', 'Breaking Bad', [2008, 2012], 5));
  assert.ok(ok('Game Of Thrones Season 1 Hindi [ORG] Complete', 'Game of Thrones', [2011], 1));
  assert.ok(ok('Example S01-S03 Complete', 'Example', [], 2));
  assert.ok(ok('Shogun (2024) S01', 'Shōgun', [2024], 1));
  assert.ok(!ok('Dune Part Two (2024)', 'Dune', [2024]));
  assert.ok(!ok('Dune (1984)', 'Dune', [2021]));
  assert.ok(!ok('Jujutsu Kaisen 0 (2021)', 'Jujutsu Kaisen', [2020], 1));
  assert.ok(!ok('One Piece (2023) S01', 'One Piece', [1999], 1));
  assert.ok(!ok('Breaking Bad (2008) S02', 'Breaking Bad', [2008], 1));
  assert.ok(!ok('Fallout (2024) S01', 'Fallout', [2024]));
});
test('manifest lists exactly the three providers, all switched on', () => {
  const { scrapers } = require('../manifest.json');
  assert.deepEqual(scrapers.map(item => item.id), ['4khdhub', 'hdhub4u', 'movielinkbd']);
  for (const item of scrapers) assert.ok(item.enabled && fs.existsSync(item.filename));
});
