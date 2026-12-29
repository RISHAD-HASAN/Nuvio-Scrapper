// MovieLinkBD provider. Its download buttons need no login or browser session.
// Pages run to half a megabyte, so regular expressions read them: a full parse is slower.
var MLBD_HOME = 'https://movielinkbd.one/';
var MLBD_HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'Accept-Language': 'en-US,en;q=0.9' };

function mlbdPage(url, referer) {
  return fetch(url, { headers: Object.assign({}, MLBD_HEADERS, { Referer: referer }) }).then(response => response.text());
}
// The site changes its address; the front page always names the current one.
function mlbdOrigin() {
  return mlbdPage(MLBD_HOME, MLBD_HOME).then(html => {
    const url = providerHttpUrl((html.match(/<form[^>]*\saction=["']([^"']+)\/search["']/i) || [])[1]);
    if (!url) throw new Error('MovieLinkBD address not found');
    return new URL(url).origin;
  });
}
function mlbdDetails(id, type) {
  return fetch('https://api.themoviedb.org/3/' + type + '/' + id + '?api_key=439c478a771f35c05022f9feabcca01c').then(response => response.json());
}
// data-dl is base64, XORed with a number sequence that starts from data-ds.
function mlbdDecode(encoded, seed, rounds) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let state = parseInt(seed, 16) >>> 0, bits = 0, value = 0, out = '';
  const next = () => state = (Math.imul(state, 1103515245) + 12345) >>> 0;
  for (let i = 0; i < Math.min(Number(rounds) || 0, 10000); i++) next();
  for (const char of String(encoded || '').replace(/=+$/, '')) {
    value = (value << 6 | alphabet.indexOf(char)) & 0xffff;
    bits += 6;
    if (bits >= 8) { bits -= 8; out += String.fromCharCode((value >> bits & 255) ^ (next() >>> 16 & 255)); }
  }
  return out;
}
function mlbdName(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').replace(/&/g, ' and ').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
// years: the film's year, or for a show its first year and the season's own year.
function mlbdMatches(card, title, years, season) {
  const wanted = mlbdName(title), name = mlbdName(card.replace(/\[[^\]]*\]/g, ' ').split(/\((?:19|20)\d{2}\)/)[0]);
  if (!wanted || !(name + ' ').startsWith(wanted + ' ')) return false;
  if (!/^(?: (?:hindi|bangla|bengali|english|org|dual|audio|dubbed|completed?|full|hd|tv|web|series|season \d+|s\d+))*$/.test(name.slice(wanted.length))) return false;
  const year = card.match(/\(((?:19|20)\d{2})\)/);
  if (year && years.length && !years.some(value => Math.abs(value - year[1]) <= 1)) return false;
  const span = card.match(/\b(?:season|s)\s*0*(\d{1,2})(?:\s*(?:-|to|&)\s*(?:season|s)?\s*0*(\d{1,2}))?\b/i);
  if (!span) return true;
  return !!season && season >= Number(span[1]) && season <= Number(span[2] || span[1]);
}
function mlbdText(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/&#0?39;|&rsquo;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}
// Every link on the page as { name: value } of its attributes, plus its text.
function mlbdAnchors(html) {
  return (html.match(/<a\s[^>]*>[\s\S]*?<\/a>/g) || []).map(tag => {
    const out = { text: mlbdText(tag) };
    tag.slice(0, tag.indexOf('>')).replace(/([\w-]+)="([^"]*)"/g, (_, name, value) => { out[name] = value.replace(/&amp;/g, '&'); });
    return out;
  });
}
function mlbdSearch(html, base) {
  return mlbdAnchors(html).filter(a => a.class === 'title' && /^\/(?:movie|series|anime|drama)\//.test(a.href))
    .map(a => ({ url: base + a.href, title: a.text }));
}
function mlbdFiles(html, base, season, episode) {
  const parts = season ? html.split(/ep-card"/).slice(1).filter(part =>
    [['season-number', season], ['range-start', episode], ['range-end', episode]].every(([name, value]) => part.slice(0, 600).includes('data-' + name + '="' + value + '"'))) : [html];
  return mlbdAnchors(parts.join('')).filter(a => a['data-dl'] && !/\bzip\b/i.test(a.text) && !providerTooLow(a.text))
    .map(a => ({ url: providerHttpUrl(mlbdDecode(a['data-dl'], a['data-ds'], a['data-dr']), base), text: a.text })).filter(file => file.url);
}
function mlbdStreams(file, base) {
  return mlbdPage(file.url, base + '/').then(html => {
    const anchors = mlbdAnchors(html), page = host => providerHttpUrl((anchors.find(a => a['data-host'] === host) || {}).href, base);
    // The "oneclick" page lists every server, but not every file has one.
    const servers = page('oneclick') || page('fsl');
    const fileName = mlbdText((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '') || file.text;
    if (!servers) return [];
    return mlbdPage(servers, file.url).then(page => {
      const out = [];
      mlbdAnchors(page).filter(a => /\b(?:btn-srv|fsl-download)\b/.test(a.class)).forEach(a => {
        const url = providerHttpUrl(a.href);
        const height = providerResolution(file.text) || providerResolution(fileName);
        const server = (a['data-btn'] || '').replace(/^Download\s*|\s*-\s*DOWNLOAD NOW$|[[\]]/gi, '').trim();
        const label = providerReleaseLabel(fileName), codec = providerCodec(file.text) || providerCodec(fileName);
        if (url) out.push({
          name: ['MovieLinkBD - ' + server + (height ? ' ' + height + 'p' : ''), label, codec].filter(Boolean).join(' | '),
          title: [fileName, providerDetails(fileName)].filter(Boolean).join('\n'),
          url, quality: height ? height + 'p' : undefined, headers: MLBD_HEADERS,
          sizeBytes: providerSizeBytes((file.text.match(/[\d.]+\s*[MGT]B/i) || [''])[0]),
          behaviorHints: { bingeGroup: 'movielinkbd-' + server + '-' + height }
        });
      });
      return out;
    });
  }).catch(error => { console.log('[MovieLinkBD] ' + error.message); return []; });
}
function getStreams(id, type, season, episode) {
  return Promise.all([mlbdDetails(id, type), mlbdOrigin()]).then(([data, base]) => {
    const title = data.title || data.name;
    const dates = [data.release_date, data.first_air_date].concat((data.seasons || []).filter(item => item.season_number === season).map(item => item.air_date));
    const years = dates.map(date => parseInt(date, 10)).filter(Boolean);
    return mlbdPage(base + '/search?q=' + encodeURIComponent(title), base + '/')
      .then(html => mlbdSearch(html, base).filter(card => mlbdMatches(card.title, title, years, season)).slice(0, 3))
      .then(cards => Promise.all(cards.map(card => mlbdPage(card.url, base + '/').then(html => mlbdFiles(html, base, season, episode)).catch(() => []))))
      .then(lists => Promise.all(lists.reduce((all, list) => all.concat(list), []).map(file => mlbdStreams(file, base))))
      .then(lists => lists.reduce((all, list) => all.concat(list), []));
  });
}
module.exports = { getStreams };
