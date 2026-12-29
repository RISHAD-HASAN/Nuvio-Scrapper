// Nuvio Dual Providers 1.1.2. Edit src/ and run npm run build. See NOTICE.md.
// Only the HTTP URL features these providers need. Some Nuvio runtimes don't
// expose URL; others provide a partial version whose hostname isn't writable.
function ProviderURL(value, base) {
  let input = String(value || '').trim().replace(/ /g, '%20');
  const baseUrl = base ? new ProviderURL(String(base)) : null;
  if (/^\/\//.test(input)) {
    if (!baseUrl) throw new Error('A protocol-relative URL needs a base');
    input = baseUrl.protocol + input;
  } else if (!/^[a-z][a-z0-9+.-]*:/i.test(input)) {
    if (!baseUrl) throw new Error('A relative URL needs a base');
    if (!input) input = baseUrl.toString();
    else if (input.charAt(0) === '#') input = baseUrl.origin + baseUrl.pathname + baseUrl.search + input;
    else if (input.charAt(0) === '?') input = baseUrl.origin + baseUrl.pathname + input;
    else if (input.charAt(0) === '/') input = baseUrl.origin + input;
    else input = baseUrl.origin + baseUrl.pathname.replace(/[^/]*$/, '') + input;
  }
  const match = input.match(/^(https?):\/\/([^/?#]+)([^?#]*)(\?[^#]*)?(#.*)?$/i);
  if (!match || /[@\s\\]/.test(match[2])) throw new Error('Invalid HTTP URL');
  const authority = match[2].match(/^(\[[0-9a-f:.]+\]|[^:\[\]]+)(?::(\d+))?$/i);
  if (!authority) throw new Error('Invalid HTTP host');
  this.protocol = match[1].toLowerCase() + ':';
  this.hostname = authority[1].toLowerCase();
  this.port = authority[2] || '';
  this.username = '';
  this.password = '';
  const path = [];
  const segments = (match[3] || '/').split('/');
  for (let i = 0; i < segments.length; i++) {
    const part = segments[i];
    if (part === '.') {
      if (i === segments.length - 1) path.push('');
    } else if (part === '..') {
      if (path.length > 1) path.pop();
      if (i === segments.length - 1) path.push('');
    } else path.push(part);
  }
  this.pathname = path.join('/') || '/';
  this.search = match[4] || '';
  this.hash = match[5] || '';
}
Object.defineProperty(ProviderURL.prototype, 'host', {
  get: function() { return this.hostname + (this.port ? ':' + this.port : ''); }
});
Object.defineProperty(ProviderURL.prototype, 'origin', {
  get: function() { return this.protocol + '//' + this.host; }
});
ProviderURL.prototype.toString = function() {
  return this.origin + this.pathname + this.search + this.hash;
};

// Shared helpers. The build copies these into each provider so Nuvio
// can load a single file without importing local modules.
function providerDelay(ms) {
  // The native host handles request deadlines when timers aren't available.
  return typeof setTimeout === 'function' ? new Promise(resolve => setTimeout(resolve, ms)) : Promise.resolve();
}
function providerClearTimer(timer) {
  if (timer !== undefined && typeof clearTimeout === 'function') clearTimeout(timer);
}
// Nuvio hands over results only after every timer has run out, cancelled ones
// included, so wait in short steps instead of one long timer per request.
function providerDeadline(ms, expire) {
  let left = ms, timer;
  const step = () => {
    if (left <= 0) { expire(); return; }
    const wait = Math.min(left, 250);
    left -= wait;
    timer = setTimeout(step, wait);
  };
  if (typeof setTimeout === 'function') step();
  return () => providerClearTimer(timer);
}
function providerHeaders(headers) {
  return { get: function(name) {
    if (!headers) return null;
    if (typeof headers.get === 'function') return headers.get(name);
    const key = Object.keys(headers).find(k => k.toLowerCase() === name.toLowerCase());
    return key === undefined ? null : headers[key];
  } };
}
var providerActive = 0;
var providerQueue = [];
var providerInflight = Object.create(null);
function providerHttpUrl(value, base) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const u = base ? new ProviderURL(value, base) : new ProviderURL(value);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.toString() : null;
  } catch (_) { return null; }
}
function providerSlot(task) {
  return new Promise((resolve, reject) => {
    const run = () => {
      providerActive++;
      Promise.resolve().then(task).then(resolve, reject).then(() => {
        providerActive--;
        const next = providerQueue.shift();
        if (next) next();
      });
    };
    if (providerActive < 16) run(); else providerQueue.push(run);
  });
}
function providerFetch(url, options) {
  if (!providerHttpUrl(String(url))) return Promise.reject(new Error('Invalid HTTP URL'));
  const opts = options || {};
  function attempt(count) {
    return providerSlot(() => {
      let stop;
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const requestOptions = Object.assign({}, opts);
      if (controller && !requestOptions.signal) requestOptions.signal = controller.signal;
      const timeout = new Promise((_, reject) => {
        stop = providerDeadline(opts.timeout || 15000, () => {
          if (controller) controller.abort();
          reject(new Error('Provider request timed out'));
        });
      });
      // Keep text/JSON reads within the deadline, but never buffer known media.
      const request = Promise.resolve().then(() => fetch(url, requestOptions)).then(res =>
        Promise.resolve().then(() => {
          const headers=providerHeaders(res.headers);
          const media=providerResponseIsVideo(res.url || String(url),headers);
          const head=String(opts.method || 'GET').toUpperCase()==='HEAD';
          const omit=!head && (media || /^(?:application\/octet-stream|audio\/)/i.test(headers.get('content-type') || '') || Number(headers.get('content-length'))>4194304);
          if((head || omit) && res.body && typeof res.body.cancel==='function') {
            try { Promise.resolve(res.body.cancel()).catch(()=>{}); } catch(_) {}
          }
          return (head || omit ? Promise.resolve('') : Promise.resolve(res.text())).then(body=>({
            ok:res.ok,status:res.status,statusText:res.statusText,headers,url:res.url,
            media,bodyOmitted:omit,
            text:()=>omit?Promise.reject(new Error('Refusing to read media or oversized response as text')):Promise.resolve(body),
            json:()=>omit?Promise.reject(new Error('Refusing to parse media or oversized response as JSON')):Promise.resolve().then(()=>JSON.parse(body))
          }));
        })
      );
      return Promise.race([request, timeout]).then(res => {
        stop();
        // Preserve manual redirects used by host extractors.
        if (res.ok === false && !(opts.redirect === 'manual' && res.status >= 300 && res.status < 400)) {
          const error = new Error('HTTP ' + res.status);
          error.retryable = res.status === 429 || res.status >= 500;
          throw error;
        }
        return res;
      }, err => { stop(); throw err; });
    }).catch(err => {
      // A probe with its own time limit is not worth a second wait.
      const canRetry = !opts.timeout && (!opts.method || opts.method.toUpperCase() === 'GET') &&
        err.retryable !== false && count < 1;
      if (!canRetry) throw err;
      return providerDelay(350).then(() => attempt(count + 1));
    });
  }
  return attempt(0);
}
// Hosts answer 403/404 once a file is deleted or over its quota. They refuse
// HEAD for working files too, so only a small read tells the two apart.
var providerProbes = new Map();
function providerProbe(url, headers) {
  // shortcut: some networks cannot reach this mirror, and Nuvio then holds all results back
  // for 40 seconds. Remove once Nuvio stops waiting for requests that are still open.
  if (/\.yecaj284668044\.workers\.dev\//.test(url)) return Promise.resolve({ alive: false, headers: providerHeaders(null) });
  if (!providerProbes.has(url)) providerProbes.set(url, providerFetch(url, { timeout: 6000, headers: Object.assign({}, headers, { Range: 'bytes=0-1' }) })
    .then(response => ({ alive: !/^text\/html/i.test(response.headers.get('content-type') || ''), headers: response.headers }),
      // A busy host may recover by the time of playback; an unreachable one won't.
      error => ({ alive: /^HTTP (?:429|5\d\d)$/.test(error.message), headers: providerHeaders(null) })));
  return providerProbes.get(url);
}
function providerAlive(links, headers) {
  return Promise.all(links.map(link => providerProbe(link.url, Object.assign({}, headers, link.headers))))
    .then(probes => links.filter((_, index) => probes[index].alive));
}
function providerCodec(text) {
  const t = String(text || '');
  if (/\bAV1\b/i.test(t)) return 'AV1';
  if (/\b(?:H[.\s-]?265|X265|HEVC)\b/i.test(t)) return 'H.265';
  if (/\b(?:H[.\s-]?264|X264|AVC)\b/i.test(t)) return 'H.264';
  return null;
}
function providerDetails(text, languageText) {
  const t = String(text || '');
  const languages = ['English','Hindi','Tamil','Telugu','Bengali','Malayalam','Kannada','Punjabi','Japanese','Korean','Chinese','Spanish','French','German','Arabic','Portuguese','Russian','Turkish'];
  const langs = languages.filter(l => new RegExp('\\b' + l + '\\b', 'i').test(languageText || t));
  if (!langs.length && /\bmulti(?:[. -]?audio)?\b/i.test(t)) langs.push('Multi-Audio');
  const source = /\b(?:WEB[. -]?DL|WEB[. -]?RIP|BLU[. -]?RAY|REMUX)\b/i.exec(t);
  const audio = /\b(?:DDP|E[. -]?AC[. -]?3|TRUEHD|DTS(?:[. -]?HD(?:[. -]?MA)?)?|AAC|AC3|FLAC)(?:[. -]?\d(?:\.\d)?)?/i.exec(t);
  const parts = [];
  if (source) parts.push(source[0].toUpperCase().replace(/WEB[. -]?DL/i, 'WEB-DL'));
  if (audio) parts.push(audio[0].toUpperCase());
  if (/\bATMOS\b/i.test(t)) parts.push('Atmos');
  if (langs.length) parts.push(langs.join(' / '));
  return parts.join(' | ');
}
function providerResolution(text) {
  const t = String(text || "").replace(/_/g, " ");
  const m = t.match(/\b(2160|1440|1080|720|576|480|360)p\b/i);
  return m ? Number(m[1]) : /\b4k\b/i.test(t) ? 2160 : 0;
}
// Only 1080p and above is wanted. Text without any resolution passes.
function providerTooLow(text) {
  return /\b(?:360|480|576|720)p?\b/i.test(text) && !/(?:1080|1440|2160)|\b4k\b/i.test(text);
}
function providerRank(value) {
  if (/^(?:4k|2160p)$/i.test(String(value))) return 2160;
  const m = String(value || '').match(/^(\d{3,4})p?$/i);
  return m ? parseInt(m[1], 10) : 0;
}
function providerFinalize(streams) {
  const seen = new Set();
  return (streams || []).filter(s => {
    if (!s || !providerHttpUrl(s.url) || providerTooLow(String(s.quality || '')) || /\.(?:zip|rar|7z)(?:$|[?#])/i.test(s.url)) return false;
    // Do not remove signed query parameters or collapse by resolution.
    const headers = Object.keys(s.headers || {}).sort().map(k => [k, s.headers[k]]);
    const key = JSON.stringify([s.url, headers]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(providerAddSize).sort((a,b) => providerRank(b.quality) - providerRank(a.quality));
}
function providerGetStreams(id, type, season, episode) {
  const normalizedType = type === 'series' ? 'tv' : type || 'movie';
  if (normalizedType !== 'tv' && normalizedType !== 'movie') return Promise.resolve([]);
  if (normalizedType === 'tv' && (!(Number(season) > 0) || !(Number(episode) > 0))) return Promise.resolve([]);
  const key = JSON.stringify([String(id), normalizedType, Number(season), Number(episode)]);
  if (providerInflight[key]) return providerInflight[key];
  const pending = Promise.resolve().then(() => getStreams(id, normalizedType, Number(season) || null, Number(episode) || null))
    .then(providerFinalize).catch(err => { console.log('[Dual providers] ' + err.message); return []; });
  providerInflight[key] = pending.then(value => { delete providerInflight[key]; return value; }, err => { delete providerInflight[key]; throw err; });
  // Share ongoing work only. The next request gets fresh playback links.
  return providerInflight[key];
}

function providerReleaseLabel() {
  const texts = Array.prototype.slice.call(arguments).map(value => String(value || '').replace(/_/g, ' '));
  function sourceOf(text) {
    if (/\bblu[ .-]?ray\b/i.test(text)) return 'BluRay';
    if (/\bweb[ .-]?dl\b/i.test(text)) return 'WEB-DL';
    if (/\bweb[ .-]?rip\b/i.test(text)) return 'WEBRip';
    if (/\bremux\b/i.test(text)) return 'REMUX';
    return null;
  }
  let source = null;
  for (const text of texts) { source = sourceOf(text); if (source) break; }
  if (!source) return null;
  if (source === 'REMUX' && texts.some(text => sourceOf(text) === 'BluRay')) source = 'BluRay';
  const relevant = texts.filter(text => !sourceOf(text) || sourceOf(text) === source || (source === 'BluRay' && sourceOf(text) === 'REMUX'));
  if (source === 'BluRay') {
    return relevant.some(text => /\bremux\b/i.test(text)) ? 'BluRay REMUX' : 'BluRay';
  }
  if (source !== 'WEB-DL' && source !== 'WEBRip') return source;
  // Keep source tags as written. Read the technical part of a release rather
  // than maintaining a list of OTT services or expanding ambiguous names.
  function rawTags(text) {
    const normalized = text.replace(/((?:H[ .-]?26[45]|X26[45]|HEVC|AV1))-[A-Za-z0-9][\s\S]*$/i, '$1').replace(/WEB[ .-]?DL/gi, 'WEB-DL').replace(/WEB[ .-]?RIP/gi, 'WEBRip');
    const tokens = normalized.split(/[\s.()[\]{}|,:]+/).filter(Boolean);
    const technical = token => /^(?:\d{3,4}p|4k|web-dl|webrip)$/i.test(token);
    const ignored = /^(?:WEB-DL|WEBRIP|BLURAY|REMUX|SDR|HDR|HDR10|HDR10\+|DV|DOVI|HLG|HEVC|AVC|AV1|H264|H265|X264|X265|AAC|DDP|DD|DTS|TRUEHD|FLAC|ATMOS|MULTI|DUAL|AUDIO|HQ|HD|UHD|FHD|NFHD|GBPS|MB|TB|HINDI|ENGLISH|TAMIL|TELUGU|BENGALI|JAPANESE|KOREAN|EN|HI|ALL|THE|OF|IT|S[0-9]+|E[0-9]+|S[0-9]+E[0-9]+|EPISODES|COMPLETE|PACK|MOVIE|SERIES)$/i;
    const skip = (token, i) => ignored.test(token) || /^(?:(?:DDP|DD|AAC|AC3|EAC3|DTS)\d*|\d+BIT)$/i.test(token) || (token === 'GB' && /^\d+$/.test(tokens[i - 1] || ''));
    let start = tokens.findIndex(technical);
    if (start < 0) return [];
    // Tags often precede the resolution: "MA 2160p WEB-DL".
    let first = start;
    while (first > 0 && /^[A-Z][A-Z0-9+]{1,11}$/.test(tokens[first - 1]) && !skip(tokens[first - 1], first - 1)) first--;
    const result = [];
    for (let i = first; i < tokens.length; i++) {
      const token = tokens[i];
      if (/^[A-Z][A-Z0-9+]{1,11}$/.test(token) && !skip(token, i) && result.indexOf(token) === -1) result.push(token);
      // A dash following the codec usually begins the release group. Don't
      // mistake names after it for a platform.
      if (/^(?:H[ -]?26[45]|X26[45]|HEVC|AV1)-/i.test(token)) break;
    }
    return result;
  }
  for (const text of relevant) {
    const tags = rawTags(text);
    if (tags.length) return tags.join(' / ') + ' ' + source;
  }
  return source;
}

// Validate host output using headers, not button labels or filename extensions alone.
function providerResponseIsVideo(url,headers) {
  const type=String(headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
  const disposition=headers.get('content-disposition') || '';
  if(/^video\//.test(type) || /^(?:application\/(?:vnd\.apple\.mpegurl|x-mpegurl|dash\+xml))$/.test(type))return true;
  if(/(?:text\/html|application\/json|text\/plain)/.test(type))return false;
  return /filename[^;]*\.(?:mkv|mp4|m3u8|mpd|avi|webm)/i.test(disposition) ||
    (type==='application/octet-stream' && /\.(?:mkv|mp4|m3u8|mpd|avi|webm)(?:$|[?#])/i.test(url));
}
function providerPixelUrl(value) {
  const url=providerHttpUrl(value);if(!url)return null;
  const u=new ProviderURL(url);
  if(!/^(?:www\.)?pixeldrain\.(?:com|net)$/i.test(u.hostname))return url;
  const id=u.pathname.match(/^\/(?:u|api\/file)\/([A-Za-z0-9_-]+)\/?$/);
  if(!id)return null; // Don't turn a list, info endpoint or arbitrary path into a file.
  return u.origin+'/api/file/'+id[1]+u.search;
}
function providerResolveVideo(value,referer,depth,seen,budget) {
  const url=providerPixelUrl(value);depth=depth || 0;seen=seen || new Set();budget=budget || {requests:0};
  if(!url || depth>4 || seen.has(url) || budget.requests>=12)return Promise.resolve([]);
  seen.add(url);
  const headers={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'};
  if(providerHttpUrl(referer))headers.Referer=referer;
  function media(response) {
    const h=response.headers,filename=(h.get('content-disposition') || '').match(/filename\s*=\s*["']?([^"';]+)["']?/i);
    return [{url:providerHttpUrl(response.url || url),headers,fileName:filename?filename[1].trim():undefined,sizeBytes:providerSizeBytes(Number(h.get('content-length')))}];
  }
  function redirect(response) {
    const location=response.headers.get('location') || response.headers.get('hx-redirect');
    return location?providerHttpUrl(location,url):null;
  }
  function request(method) {
    if(++budget.requests>12)return Promise.reject(new Error('Media resolver request limit'));
    return providerFetch(url,{method,headers,redirect:'manual'});
  }
  return request('HEAD').then(response=>{
    const target=redirect(response);
    if(target)return providerResolveVideo(target,url,depth+1,seen,budget);
    if(providerResponseIsVideo(response.url || url,response.headers))return media(response);
    return null;
  }).catch(error=>{
    if(/HTTP (?:401|404|410|429)/.test(error.message))return [];
    return null; // Some public hosts allow GET but reject HEAD.
  }).then(result=>{
    if(result!==null)return result;
    return request('GET').then(response=>{
      const target=redirect(response);
      if(target)return providerResolveVideo(target,url,depth+1,seen,budget);
      if(response.media || providerResponseIsVideo(response.url || url,response.headers))return media(response);
      if(response.bodyOmitted)return [];
      return response.text().then(html=>{
        const candidates=[],unique=new Set();
        function add(raw) {
          const link=providerHttpUrl(raw,response.url || url);
          if(link && !unique.has(link)){unique.add(link);candidates.push(link);}
        }
        const query=new ProviderURL(response.url || url).search;
        const embedded=query.match(/[?&](?:link|url)=(.*)$/i);
        if(embedded){try{add(decodeURIComponent(embedded[1]));}catch(_) {}}
        const $=require('cheerio-without-node-native').load(html);
        $('video[src],source[src]').each((_,el)=>add($(el).attr('src')));
        $('a[href]').each((_,el)=>{
          const a=$(el),href=a.attr('href') || '',text=a.text(),cls=a.attr('class') || '';
          if(a.attr('aria-hidden')==='true' || !href || href.charAt(0)==='#')return;
          if(/download|10\s*gbps|pixelserver|continue|get link/i.test(text) || /(?:btn-success|btn-primary|download-btn|dlbtn-download)/.test(cls))add(href);
        });
        const pattern=/(?:var\s+(?:url|pxl)|(?:window\.)?location(?:\.href)?)\s*=\s*["']([^"']+)["']/ig;
        let match;while((match=pattern.exec(html)))add(match[1].replace(/\\\//g,'/'));
        function next(i) {
          if(i>=Math.min(candidates.length,5))return Promise.resolve([]);
          return providerResolveVideo(candidates[i],url,depth+1,seen,budget).then(links=>links.length?links:next(i+1));
        }
        return next(0);
      });
    }).catch(error=>{console.log('[Media resolver] '+new ProviderURL(url).hostname+': '+error.message);return [];});
  });
}

// Show only known individual-file sizes; never derive size from resolution or bitrate.
function providerSizeBytes(value) {
  if(typeof value==='number')return isFinite(value) && value>0 && value<=9007199254740991?Math.round(value):0;
  const m=String(value || '').trim().match(/^([0-9]+(?:\.[0-9]+)?)\s*(B|KIB|KB|MIB|MB|GIB|GB|TIB|TB)$/i);
  if(!m)return 0;
  const unit=m[2].toUpperCase(),power=/^T/.test(unit)?4:/^G/.test(unit)?3:/^M/.test(unit)?2:/^K/.test(unit)?1:0;
  return providerSizeBytes(Number(m[1])*Math.pow(1024,power));
}
function providerSizeLabel(bytes) {
  bytes=providerSizeBytes(bytes);if(!bytes)return '';
  const units=['B','KB','MB','GB','TB'];let i=0;
  while(bytes>=1024 && i<units.length-1){bytes/=1024;i++;}
  return String(Number(bytes.toFixed(2)))+' '+units[i];
}
function providerAddSize(stream) {
  const bytes=providerSizeBytes(stream.sizeBytes) || providerSizeBytes(stream.behaviorHints && stream.behaviorHints.videoSize) || providerSizeBytes(stream.size);
  const result=Object.assign({},stream);delete result.sizeBytes;
  if(!bytes)return result;
  const label=providerSizeLabel(bytes);
  // Put size next to the provider/resolution so it stays visible in narrow lists.
  const parts=String(result.name || '').split(' | ');
  if(parts.indexOf(label)===-1)parts.splice(1,0,label);
  result.name=parts.join(' | ');
  result.size=label;
  result.behaviorHints=Object.assign({},result.behaviorHints,{videoSize:bytes});
  return result;
}

/**
 * hdhub4u - Built from src/hdhub4u/
 */
var __create = Object.create;
var __defProp = Object.defineProperty;
var __defProps = Object.defineProperties;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getOwnPropSymbols = Object.getOwnPropertySymbols;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __propIsEnum = Object.prototype.propertyIsEnumerable;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __spreadValues = (a, b) => {
  for (var prop in b || (b = {}))
    if (__hasOwnProp.call(b, prop))
      __defNormalProp(a, prop, b[prop]);
  if (__getOwnPropSymbols)
    for (var prop of __getOwnPropSymbols(b)) {
      if (__propIsEnum.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    }
  return a;
};
var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __async = (__this, __arguments, generator) => {
  return new Promise((resolve, reject) => {
    var fulfilled = (value) => {
      try {
        step(generator.next(value));
      } catch (e) {
        reject(e);
      }
    };
    var rejected = (value) => {
      try {
        step(generator.throw(value));
      } catch (e) {
        reject(e);
      }
    };
    var step = (x) => x.done ? resolve(x.value) : Promise.resolve(x.value).then(fulfilled, rejected);
    step((generator = generator.apply(__this, __arguments)).next());
  });
};

// src/hdhub4u/index.js
var import_cheerio_without_node_native2 = __toESM(require("cheerio-without-node-native"));

// src/hdhub4u/constants.js
var TMDB_API_KEY = "439c478a771f35c05022f9feabcca01c";
var TMDB_BASE_URL = "https://api.themoviedb.org/3";
var MAIN_URL = "https://new17.hdhub4u.cl";
var DOMAINS_URL = "https://raw.githubusercontent.com/phisher98/TVVVV/refs/heads/main/domains.json";
var DOMAIN_CACHE_TTL = 4 * 60 * 60 * 1e3;
var HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  "Cookie": "xla=s4t",
  "Referer": `${MAIN_URL}/`
};
function updateMainUrl(url) {
  MAIN_URL = url;
  HEADERS.Referer = `${url}/`;
}

// src/hdhub4u/utils.js
var domainCacheTimestamp = 0;
function formatBytes(bytes) {
  if (!bytes || bytes === 0)
    return "Unknown";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}
function extractServerName(source) {
  if (!source)
    return "Unknown";
  if (source.startsWith("HubCloud")) {
    const serverMatch = source.match(/HubCloud(?:\s*-\s*([^[\]]+))?/);
    return serverMatch ? (serverMatch[1] || "Download").trim() : "HubCloud";
  }
  if (source.startsWith("Pixeldrain"))
    return "Pixeldrain";
  if (source.startsWith("StreamTape"))
    return "StreamTape";
  if (source.startsWith("HubCdn"))
    return "HubCdn";
  if (source.startsWith("HbLinks"))
    return "HbLinks";
  if (source.startsWith("Hubstream"))
    return "Hubstream";
  return source.split("[")[0].trim().replace(/^www\./, "").split(".")[0];
}
function rot13(value) {
  return value.replace(/[a-zA-Z]/g, function(c) {
    return String.fromCharCode((c <= "Z" ? 90 : 122) >= (c = c.charCodeAt(0) + 13) ? c : c - 26);
  });
}
var BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
function atob(value) {
  if (!value)
    return "";
  let input = String(value).replace(/=+$/, "");
  let output = "";
  let bc = 0, bs, buffer, idx = 0;
  while (buffer = input.charAt(idx++)) {
    buffer = BASE64_CHARS.indexOf(buffer);
    if (~buffer) {
      bs = bc % 4 ? bs * 64 + buffer : buffer;
      if (bc++ % 4) {
        output += String.fromCharCode(255 & bs >> (-2 * bc & 6));
      }
    }
  }
  return output;
}
// Release tags are hints, not a probe of the video's colour metadata.
// Never infer SDR from missing HDR tags, resolution, HEVC or 10-bit alone.
function detectDynamicRange(text) {
  const value = String(text || "").replace(/[_\.]+/g, " ");
  const tags = [];
  if (/\b(?:dolby[\s-]*vision|dovi|dv)\b/i.test(value))
    tags.push("Dolby Vision");
  if (/\bhdr[\s-]*10\s*(?:\+|plus\b)/i.test(value))
    tags.push("HDR10+");
  else if (/\bhdr[\s-]*10\b/i.test(value))
    tags.push("HDR10");
  else if (/\bhdr\b/i.test(value))
    tags.push("HDR");
  if (/\bhlg\b/i.test(value))
    tags.push("HLG");
  if (tags.length)
    return tags.join(" / ");
  return /\bsdr\b/i.test(value) ? "SDR" : null;
}
function getLinkDynamicRange(link) {
  // Use the original filename, before TV display titles replace it.
  // Source labels may retain release tags when an extractor has no filename.
  return detectDynamicRange(link.fileName) || detectDynamicRange(link.releaseTitle) || detectDynamicRange(link.source);
}
function cleanTitle(title) {
  let name = title.replace(/\.[a-zA-Z0-9]{2,4}$/, "");
  const normalized = name.replace(/WEB[-_. ]?DL/gi, "WEB-DL").replace(/WEB[-_. ]?RIP/gi, "WEBRIP").replace(/H[ .]?265/gi, "H265").replace(/H[ .]?264/gi, "H264").replace(/DDP[ .]?([0-9]\.[0-9])/gi, "DDP$1");
  const parts = normalized.split(/[\s_.]/);
  const sourceTags = /* @__PURE__ */ new Set(["WEB-DL", "WEBRIP", "BLURAY", "HDRIP", "DVDRIP", "HDTV", "CAM", "TS", "BRRIP", "BDRIP"]);
  const codecTags = /* @__PURE__ */ new Set(["H264", "H265", "X264", "X265", "HEVC", "AVC"]);
  const audioTags = ["AAC", "AC3", "DTS", "MP3", "FLAC", "DD", "DDP", "EAC3"];
  const audioExtras = /* @__PURE__ */ new Set(["ATMOS"]);
  const hdrTags = /* @__PURE__ */ new Set(["SDR", "HDR", "HDR10", "HDR10+", "DV", "DOLBYVISION"]);
  const filtered = parts.map((part) => {
    const p = part.toUpperCase();
    if (sourceTags.has(p))
      return p;
    if (codecTags.has(p))
      return p;
    if (audioTags.some((tag) => p.startsWith(tag)))
      return p;
    if (audioExtras.has(p))
      return p;
    if (hdrTags.has(p))
      return p === "DOLBYVISION" || p === "DV" ? "DOLBYVISION" : p;
    if (p === "NF" || p === "CR")
      return p;
    return null;
  }).filter(Boolean);
  return [...new Set(filtered)].join(" ");
}
function fetchAndUpdateDomain() {
  return __async(this, null, function* () {
    const now = Date.now();
    if (now - domainCacheTimestamp < DOMAIN_CACHE_TTL)
      return;
    console.log("[HDHub4u] Fetching latest domain...");
    try {
      const response = yield providerFetch(DOMAINS_URL, {
        method: "GET",
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" }
      });
      if (response.ok) {
        const data = yield response.json();
        if (data && providerHttpUrl(data.HDHUB4u || data.hdhub4u)) {
          const newDomain = data.HDHUB4u || data.hdhub4u;
          domainCacheTimestamp = now;
          if (newDomain !== MAIN_URL) {
            console.log(`[HDHub4u] Updating domain from ${MAIN_URL} to ${newDomain}`);
            updateMainUrl(newDomain);
            domainCacheTimestamp = now;
          }
        }
      }
    } catch (error) {
      console.error(`[HDHub4u] Failed to fetch latest domains: ${error.message}`);
    }
  });
}
function getCurrentDomain() {
  return __async(this, null, function* () {
    yield fetchAndUpdateDomain();
    return MAIN_URL;
  });
}
function normalizeTitle(title) {
  if (!title)
    return "";
  return title.toLowerCase().replace(/\b(the|a|an)\b/g, "").replace(/[:\-_]/g, " ").replace(/\s+/g, " ").replace(/[^\w\s]/g, "").trim();
}
function calculateTitleSimilarity(title1, title2) {
  const norm1 = normalizeTitle(title1);
  const norm2 = normalizeTitle(title2);
  if (norm1 === norm2)
    return 1;
  const words1 = norm1.split(/\s+/).filter((w) => w.length > 0);
  const words2 = norm2.split(/\s+/).filter((w) => w.length > 0);
  if (words1.length === 0 || words2.length === 0)
    return 0;
  const set1 = new Set(words1);
  const set2 = new Set(words2);
  const intersection = words1.filter((w) => set2.has(w));
  const union = /* @__PURE__ */ new Set([...words1, ...words2]);
  const jaccard = intersection.length / union.size;
  const extraWordsCount = words2.filter((w) => !set1.has(w)).length;
  let score = jaccard - extraWordsCount * 0.05;
  if (words1.length > 0 && words1.every((w) => set2.has(w))) {
    score += 0.2;
  }
  return score;
}
function mediaTitleForMatch(value) {
  // Search titles often append a full release description. Compare the show
  // name, not codec/audio/language labels, while checking season separately.
  return String(value || "").split("|")[0]
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\b(?:season\s*\d+|s\d{1,2})\b/gi, " ")
    .replace(/\((?:19|20)\d{2}\)/g, " ")
    .replace(/\b(?:WEB[. -]?DL|WEB[. -]?RIP|BLU[. -]?RAY|\d{3,4}p)\b[\s\S]*$/i, " ")
    .replace(/\(\s*\)/g, " ").trim();
}
function findBestTitleMatch(mediaInfo, searchResults, mediaType, season) {
  if (!searchResults || searchResults.length === 0)
    return null;
  let bestMatch = null;
  let bestScore = 0;
  for (const result of searchResults) {
    if (mediaType === "movie" && mediaInfo.year && result.year && Math.abs(mediaInfo.year - result.year) > 1) continue;
    const explicitSeason = result.title.match(/\bseason\s*(\d+)\b|\bs(\d+)\b/i);
    if (mediaType === "tv" && season && explicitSeason && Number(explicitSeason[1] || explicitSeason[2]) !== Number(season)) continue;
    let score = calculateTitleSimilarity(mediaInfo.title, mediaTitleForMatch(result.title));
    if (mediaInfo.year && result.year) {
      const yearDiff = Math.abs(mediaInfo.year - result.year);
      if (yearDiff === 0)
        score += 0.2;
      else if (yearDiff <= 1)
        score += 0.1;
      else if (yearDiff > 5)
        score -= 0.3;
    }
    if (mediaType === "tv" && season) {
      const titleLower = result.title.toLowerCase();
      const seasonPatterns = [
        `season ${season}`,
        `s${season}`,
        `season ${season.toString().padStart(2, "0")}`,
        `s${season.toString().padStart(2, "0")}`
      ];
      const hasSeason = seasonPatterns.some((p) => titleLower.includes(p));
      const otherSeasonMatch = titleLower.match(/season\s*(\d+)|s(\d+)/i);
      if (otherSeasonMatch) {
        const foundSeason = parseInt(otherSeasonMatch[1] || otherSeasonMatch[2]);
        if (foundSeason !== season) {
          score -= 0.8;
        }
      }
      if (hasSeason)
        score += 0.5;
      else
        score -= 0.3;
    }
    if (result.title.toLowerCase().includes("2160p") || result.title.toLowerCase().includes("4k")) {
      score += 0.05;
    }
    if (score > bestScore && score > 0.3) {
      bestScore = score;
      bestMatch = result;
    }
  }
  if (bestMatch)
    console.log(`[HDHub4u] Best title match: "${bestMatch.title}" (score: ${bestScore.toFixed(2)})`);
  return bestMatch;
}
function getTMDBDetails(tmdbId, mediaType) {
  return __async(this, null, function* () {
    var _a;
    const endpoint = mediaType === "tv" ? "tv" : "movie";
    const url = `${TMDB_BASE_URL}/${endpoint}/${tmdbId}?api_key=${TMDB_API_KEY}&append_to_response=external_ids`;
    const response = yield providerFetch(url, {
      method: "GET",
      headers: { "Accept": "application/json", "User-Agent": "Mozilla/5.0" }
    });
    if (!response.ok)
      throw new Error(`TMDB API error: ${response.status}`);
    const data = yield response.json();
    const title = mediaType === "tv" ? data.name : data.title;
    const releaseDate = mediaType === "tv" ? data.first_air_date : data.release_date;
    const year = releaseDate ? parseInt(releaseDate.split("-")[0]) : null;
    return { title, year, imdbId: ((_a = data.external_ids) == null ? void 0 : _a.imdb_id) || null };
  });
}

// src/hdhub4u/extractors.js
var import_cheerio_without_node_native = __toESM(require("cheerio-without-node-native"));
var import_crypto_js = __toESM(require("crypto-js"));
// Several buttons often lead to one HubCloud page; load it once per search.
var pageCache = new Map();
function fetchPage(url, referer) {
  if (!pageCache.has(url)) pageCache.set(url, providerFetch(url, { headers: Object.assign({}, HEADERS, { Referer: referer }) }).then((response) => response.text()));
  return pageCache.get(url);
}
function getRedirectLinks(url, depth = 0) {
  return __async(this, null, function* () {
    try {
      if (depth > 5) return null;
      const response = yield providerFetch(url, { headers: HEADERS });
      if (!response.ok)
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      const doc = yield response.text();
      const regex = /s\s*\(\s*['"]o['"]\s*,\s*['"]([A-Za-z0-9+/=]+)['"]|ck\s*\(\s*['"]_wp_http_\d+['"]\s*,\s*['"]([^'"]+)['"]/g;
      let combinedString = "";
      let match;
      while ((match = regex.exec(doc)) !== null) {
        const extractedValue = match[1] || match[2];
        if (extractedValue)
          combinedString += extractedValue;
      }
      if (!combinedString) {
        const redirectMatch = doc.match(/window\.location\.href\s*=\s*['"]([^'"]+)['"]/);
        if (redirectMatch && redirectMatch[1]) {
          const newUrl = redirectMatch[1];
          if (newUrl !== url && !newUrl.includes(url)) {
            return yield getRedirectLinks(newUrl, depth + 1);
          }
        }
        return null;
      }
      const decodedString = atob(rot13(atob(atob(combinedString))));
      const jsonObject = JSON.parse(decodedString);
      const encodedUrl = atob(jsonObject.o || "").trim();
      if (encodedUrl)
        return encodedUrl;
      const data = atob(jsonObject.data || "").trim();
      const wpHttp = (jsonObject.blog_url || "").trim();
      if (wpHttp && data) {
        const directLinkResponse = yield providerFetch(`${wpHttp}?re=${data}`, { headers: HEADERS });
        const html = yield directLinkResponse.text();
        const $ = import_cheerio_without_node_native.default.load(html);
        return ($("body").text() || html).trim();
      }
      return null;
    } catch (e) {
      return null;
    }
  });
}
function vidStackExtractor(url) {
  return __async(this, null, function* () {
    var _a, _b, _c;
    try {
      const hash = url.split("#").pop().split("/").pop();
      const baseUrl = new ProviderURL(url).origin;
      const apiUrl = `${baseUrl}/api/v1/video?id=${hash}`;
      const response = yield providerFetch(apiUrl, { headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: url }) });
      const encoded = (yield response.text()).trim();
      const key = import_crypto_js.default.enc.Utf8.parse("kiemtienmua911ca");
      const ivs = ["1234567890oiuytr", "0123456789abcdef"];
      for (const ivStr of ivs) {
        try {
          const iv = import_crypto_js.default.enc.Utf8.parse(ivStr);
          const decrypted = import_crypto_js.default.AES.decrypt(
            { ciphertext: import_crypto_js.default.enc.Hex.parse(encoded) },
            key,
            { iv, mode: import_crypto_js.default.mode.CBC, padding: import_crypto_js.default.pad.Pkcs7 }
          );
          const decryptedText = decrypted.toString(import_crypto_js.default.enc.Utf8);
          if (decryptedText && decryptedText.includes("source")) {
            const m3u8 = (_b = (_a = decryptedText.match(/"source":"(.*?)"/)) == null ? void 0 : _a[1]) == null ? void 0 : _b.replace(/\\/g, "");
            const subtitles = [];
            const subtitleSection = (_c = decryptedText.match(/"subtitle":\{(.*?)\}/)) == null ? void 0 : _c[1];
            if (subtitleSection) {
              const subtitlePattern = /"([^"]+)":\s*"([^"]+)"/g;
              let subMatch;
              while ((subMatch = subtitlePattern.exec(subtitleSection)) !== null) {
                const lang = subMatch[1];
                const subPath = subMatch[2].split("#")[0].replace(/\\/g, "");
                if (subPath) {
                  subtitles.push({
                    language: lang,
                    url: subPath.startsWith("http") ? subPath : `${baseUrl}${subPath}`
                  });
                }
              }
            }
            if (m3u8) {
              return [{
                source: "Vidstack Hubstream",
                quality: "M3U8",
                url: m3u8,
                headers: {
                  "Referer": url,
                  "Origin": baseUrl
                },
                subtitles
              }];
            }
          }
        } catch (e) {
        }
      }
      return [];
    } catch (e) {
      return [];
    }
  });
}
function hbLinksExtractor(url, depth = 0) {
  return __async(this, null, function* () {
    try {
      const response = yield providerFetch(url, { headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: url }) });
      const data = yield response.text();
      const $ = import_cheerio_without_node_native.default.load(data);
      // HubCdn files have no name of their own; only the heading tells their resolution.
      const headings = new Map();
      $("h3, h4, h5, p").each((_, el) => {
        const text = $(el).text();
        $(el).find("a").each((_2, a) => { headings.set($(a).attr("href"), text); });
      });
      const links = [...new Set($("h3 a, h5 a, div.entry-content p a, div.entry-content a").map((i, el) => $(el).attr("href")).get().filter(Boolean))]
        .filter((l) => !providerTooLow(headings.get(l) || ""));
      const results = yield Promise.all(links.map((l) => loadExtractor(providerHttpUrl(l, url), url, depth + 1)
        .then((found) => found.map((link) => Object.assign({}, link, { quality: link.quality || providerResolution(headings.get(l) || "") })))));
      return results.flat().map((link) => __spreadProps(__spreadValues({}, link), {
        source: `${link.source} Hblinks`
      }));
    } catch (e) {
      return [];
    }
  });
}
function pixelDrainExtractor(link) {
  return providerResolveVideo(link,MAIN_URL+'/').then(files=>files.map(file=>({source:'Pixeldrain',quality:providerResolution(file.fileName),url:file.url,headers:file.headers,fileName:file.fileName,size:file.sizeBytes})));
}
function streamTapeExtractor(link) {
  return __async(this, null, function* () {
    var _a, _b, _c, _d;
    try {
      const url = new ProviderURL(link);
      url.hostname = "streamtape.com";
      const res = yield providerFetch(url.toString(), { headers: HEADERS });
      const data = yield res.text();
      let videoSrc = (_c = (_b = (_a = data.match(/document\.getElementById\('videolink'\)\.innerHTML = (.*?);/)) == null ? void 0 : _a[1]) == null ? void 0 : _b.match(/'(\/\/streamtape\.com\/get_video[^']+)'/)) == null ? void 0 : _c[1];
      if (!videoSrc) {
        videoSrc = (_d = data.match(/'(\/\/streamtape\.com\/get_video[^']+)'/)) == null ? void 0 : _d[1];
      }
      return videoSrc ? [{ source: "StreamTape", quality: providerResolution(videoSrc), url: "https:" + videoSrc }] : [];
    } catch (e) {
      return [];
    }
  });
}
function resolveGbpsLink(url, referer, depth = 0) {
  return __async(this, null, function* () {
    // Lightweight 10Gbps resolver: follow redirects and decode link= from the
    // Location header via HEAD (no body download), without content-type
    // validation. Filename and size are already read from the HubCloud page.
    if (depth > 5) return { url: "", headers: void 0 };
    const playHeaders = __spreadProps(__spreadValues({}, HEADERS), { Referer: referer });
    const followRedirect = (response) => {
      const location = response.headers.get("location") || response.headers.get("Location");
      if (location) {
        let target = location;
        const linkMatch = target.match(/[?&](?:link|url)=([^&]+)/i);
        if (linkMatch) {
          try {
            const decoded = decodeURIComponent(linkMatch[1]);
            if (/^https?:/i.test(decoded)) target = decoded;
          } catch (e) {
          }
        }
        if (/^https?:/i.test(target) && target !== url) {
          return { redirect: target };
        }
      }
      return { url: response.url || url };
    };
    try {
      const head = yield providerFetch(url, { method: "HEAD", headers: playHeaders, redirect: "manual" });
      const resolved = followRedirect(head);
      if (resolved.redirect) return yield resolveGbpsLink(resolved.redirect, url, depth + 1);
      return { url: resolved.url, headers: playHeaders };
    } catch (e) {
      // Some hosts reject HEAD; fall back to a GET that aborts after headers.
      try {
        const get = yield providerFetch(url, { method: "GET", headers: playHeaders, redirect: "manual", timeout: 3000 });
        const resolved = followRedirect(get);
        if (resolved.redirect) return yield resolveGbpsLink(resolved.redirect, url, depth + 1);
        return { url: resolved.url, headers: playHeaders };
      } catch (e2) {
        return { url: "", headers: void 0 };
      }
    }
  });
}
function hubCloudExtractor(url, referer, depth = 0) {
  return __async(this, null, function* () {
    var _a;
    try {
      let currentUrl = url.replace("hubcloud.ink", "hubcloud.dad");
      let pageData = yield fetchPage(currentUrl, referer);
      let finalUrl = currentUrl;
      if (!currentUrl.includes("hubcloud.php")) {
        let nextHref = "";
        const $first = import_cheerio_without_node_native.default.load(pageData);
        const downloadBtn = $first("#download");
        if (downloadBtn.length) {
          nextHref = downloadBtn.attr("href");
        } else {
          const scriptUrlMatch = pageData.match(/var url = '([^']*)'/);
          if (scriptUrlMatch)
            nextHref = scriptUrlMatch[1];
        }
        if (nextHref) {
          if (!nextHref.startsWith("http")) {
            const urlObj = new ProviderURL(currentUrl);
            nextHref = `${urlObj.protocol}//${urlObj.hostname}/${nextHref.replace(/^\//, "")}`;
          }
          finalUrl = nextHref;
          pageData = yield fetchPage(finalUrl, currentUrl);
        }
      }
      const $ = import_cheerio_without_node_native.default.load(pageData);
      const size = $("i#size").text().trim();
      const header = $("div.card-header").text().trim();
      const qualityStr = (_a = header.match(/(\d{3,4})[pP]/)) == null ? void 0 : _a[1];
      const quality = qualityStr ? parseInt(qualityStr) : /\b4k\b/i.test(header) ? 2160 : 0;
      if (providerTooLow(header)) return [];
      const headerDetails = cleanTitle(header);
      const labelExtras = (headerDetails ? `[${headerDetails}]` : "") + (size ? `[${size}]` : "");
      const sizeInBytes = (() => {
        const sizeMatch = size.match(/([\d.]+)\s*(GB|MB|KB)/i);
        if (!sizeMatch)
          return 0;
        const multipliers = { GB: 1024 ** 3, MB: 1024 ** 2, KB: 1024 };
        return parseFloat(sizeMatch[1]) * (multipliers[sizeMatch[2].toUpperCase()] || 0);
      })();
      const links = [];
      const asyncTasks = [];
      const elements = $("a.btn").get();
      for (const element of elements) {
        const link = $(element).attr("href");
        const text = $(element).text().toLowerCase();
        const fileName = header || headerDetails || "Unknown";
        if (text.includes("download file") || text.includes("fsl server") || text.includes("s3 server") || text.includes("fslv2") || text.includes("mega server") || link && link.includes("r2.dev")) {
          let label = "HubCloud";
          if (link && link.includes("r2.dev"))
            label = "Direct R2";
          else if (link && link.includes("workers.dev"))
            label = "ZipDisk Server";
          else if (text.includes("fsl server"))
            label = "HubCloud - FSL";
          else if (text.includes("s3 server"))
            label = "HubCloud - S3";
          else if (text.includes("fslv2"))
            label = "HubCloud - FSLv2";
          else if (text.includes("mega server"))
            label = "HubCloud - Mega";
          links.push({ source: `${label} ${labelExtras}`, quality, url: link, size: sizeInBytes, fileName });
        } else if (text.includes("buzzserver")) {
          asyncTasks.push(providerFetch(`${link}/download`, { method: "GET", headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: link }), redirect: "manual" }).then((buzzResp) => {
            let dlink = buzzResp.headers.get("hx-redirect") || buzzResp.headers.get("HX-Redirect");
            if (!dlink && buzzResp.url && buzzResp.url !== `${link}/download`) {
              dlink = buzzResp.url;
            }
            return dlink ? [{ source: `HubCloud - BuzzServer ${labelExtras}`, quality, url: dlink, size: sizeInBytes, fileName }] : [];
          }).catch(() => []));
        } else if (text.includes("10gbps") || link && link.includes("hubcloud.cx")) {
          asyncTasks.push(resolveGbpsLink(link, finalUrl).then((resolved) => resolved.url ? [{ source: `HubCloud - 10Gbps ${labelExtras}`, quality, url: resolved.url, size: sizeInBytes, fileName }] : []).catch(() => []));
        } else if (text.includes("zipdisk") || link && link.includes("workers.dev")) {
          links.push({ source: `ZipDisk Server ${labelExtras}`, quality, url: link, size: sizeInBytes, fileName });
        } else if (link && link.includes("pixeldra")) {
          asyncTasks.push(pixelDrainExtractor(link).then((results) => results.map((l) => __spreadProps(__spreadValues({}, l), { source: `${l.source} ${labelExtras}`, size: l.size || sizeInBytes, fileName: l.fileName || fileName }))).catch(() => []));
        } else if (link && link.startsWith("http") && !/\/(?:tg|play4u|drive\/zd)\//.test(link)) {
          // Those three HubCloud pages only lead to Telegram or an app.
          asyncTasks.push(loadExtractor(link, finalUrl, depth + 1).then((extracted) => extracted.map((l) => __spreadProps(__spreadValues({}, l), { quality: l.quality || quality, fileName: l.fileName && l.fileName !== "Unknown" ? l.fileName : fileName }))).catch(() => []));
        }
      }
      // Start these checks now; getStreams reads the same results later.
      links.forEach((link) => providerProbe(link.url, HEADERS));
      const asyncResults = yield Promise.all(asyncTasks);
      for (const group of asyncResults) {
        links.push(...group);
      }
      return links;
    } catch (e) {
      return [];
    }
  });
}
function hubCdnMetadata(url) {
  return providerProbe(url, HEADERS).then(({ alive, headers }) => {
    const match = (headers.get("content-disposition") || "").match(/filename\s*=\s*["']?([^"';]+)["']?/i);
    const total = (headers.get("content-range") || "").match(/\/(\d+)$/);
    return { alive, fileName: match ? match[1].trim() : void 0, sizeBytes: total ? Number(total[1]) : 0 };
  });
}
function hubCdnExtractor(url, referer) {
  return __async(this, null, function* () {
    try {
      const response = yield providerFetch(url, { headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: referer }) });
      const data = yield response.text();
      const $ = import_cheerio_without_node_native.default.load(data);
      let reurlVal = "";
      $("script").each((i, el) => {
        const html = $(el).html();
        if (html && html.includes("reurl")) {
          const match = html.match(/reurl\s*=\s*["']([^"']+)["']/);
          if (match && match[1]) reurlVal = match[1];
        }
      });
      if (!reurlVal) {
        const encodedMatch = data.match(/reurl\s*=\s*["']([^"']+)["']/);
        if (encodedMatch && encodedMatch[1]) reurlVal = encodedMatch[1];
      }
      if (!reurlVal) {
        const rMatch = data.match(/[?&]r=([A-Za-z0-9+/=]+)/);
        if (rMatch && rMatch[1]) {
          try {
            reurlVal = atob(rMatch[1]);
          } catch (e) {
          }
        }
      }
      let finalUrl = "";
      if (reurlVal) {
        let candidate = reurlVal;
        if (!candidate.startsWith("http")) {
          try {
            const decoded = atob(candidate);
            if (decoded.startsWith("http")) candidate = decoded;
          } catch (e) {
          }
        }
        if (candidate.includes("?r=")) {
          try {
            const decoded = atob(candidate.split("?r=").pop());
            if (decoded.startsWith("http")) candidate = decoded;
          } catch (e) {
          }
        }
        if (candidate.includes("link=")) {
          const linkPart = candidate.split("link=").pop();
          if (linkPart.startsWith("http")) candidate = linkPart;
        }
        if (candidate.startsWith("http")) finalUrl = candidate;
      }
      if (!finalUrl) {
        const encodedMatch = data.match(/r=([A-Za-z0-9+/=]+)/);
        if (encodedMatch && encodedMatch[1]) {
          try {
            const decoded = atob(encodedMatch[1]);
            const linkPart = decoded.split("link=").pop();
            if (linkPart.startsWith("http")) finalUrl = linkPart;
          } catch (e) {
          }
        }
      }
      if (!finalUrl) return [];
      const metadata = yield hubCdnMetadata(finalUrl);
      if (!metadata.alive || providerTooLow(metadata.fileName || "")) return [];
      const quality = providerResolution(finalUrl) || providerResolution(metadata.fileName || "");
      return [{ source: "HubCdn", quality, url: finalUrl, fileName: metadata.fileName, size: metadata.sizeBytes }];
    } catch (e) {
      return [];
    }
  });
}
function loadExtractor(_0) {
  return __async(this, arguments, function* (url, referer = MAIN_URL, depth = 0) {
    try {
      if (depth > 8 || !providerHttpUrl(url)) return [];
      if (/\.(?:m3u8|mpd|mp4|mkv)(?:$|[?#])/i.test(url)) return [{ source: "Direct", quality: providerResolution(url), url }];
      const hostname = new ProviderURL(url).hostname;
      const isRedirect = url.includes("?id=") || hostname.includes("techyboy4u") || hostname.includes("gadgetsweb.xyz") || hostname.includes("cryptoinsights.site") || hostname.includes("bloggingvector") || hostname.includes("ampproject.org");
      if (isRedirect) {
        const finalLink = yield getRedirectLinks(url);
        if (finalLink && finalLink !== url)
          return yield loadExtractor(finalLink, url, depth + 1);
        return [];
      }
      if (hostname.includes("hubcloud"))
        return yield hubCloudExtractor(url, referer, depth);
      if (hostname.includes("hubcdn"))
        return yield hubCdnExtractor(url, referer);
      if (hostname.includes("hblinks") || hostname.includes("hubstream.dad"))
        return yield hbLinksExtractor(url, depth);
      if (hostname.includes("hubstream") || hostname.includes("vidstack"))
        return yield vidStackExtractor(url);
      if (hostname.includes("pixeldrain"))
        return yield pixelDrainExtractor(url);
      if (hostname.includes("streamtape"))
        return yield streamTapeExtractor(url);
      if (hostname.includes("hdstream4u"))
        return [{ source: "HdStream4u", quality: providerResolution(url), url }];
      if (hostname.includes("hubdrive")) {
        const res = yield providerFetch(url, { headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: referer }) });
        const data = yield res.text();
        const href = import_cheerio_without_node_native.default.load(data)(".btn.btn-primary.btn-user.btn-success1.m-1").attr("href");
        if (href)
          return yield loadExtractor(providerHttpUrl(href, url), url, depth + 1);
      }
      return [];
    } catch (e) {
      return [];
    }
  });
}

// src/hdhub4u/index.js
var searchEndpointCache = { url: "https://search.pingora.fyi/collections/post/documents/search", ts: 0 };
function getSearchEndpoint() {
  return __async(this, null, function* () {
    if (Date.now() - searchEndpointCache.ts < 36e5) return searchEndpointCache.url;
    const domain = yield getCurrentDomain();
    try {
      const response = yield providerFetch(`${domain}/search.html`, { headers: HEADERS });
      const html = yield response.text();
      // Read the public search-page config; never execute its scripts.
      const match = html.match(/proxyUrl\s*:\s*["'](https:\/\/[^"']+\/collections\/post\/documents\/search)["']/i);
      if (match && providerHttpUrl(match[1])) searchEndpointCache.url = match[1];
      searchEndpointCache.ts = Date.now();
    } catch (error) {
      console.log(`[HDHub4u] Search config unavailable: ${error.message}`);
    }
    return searchEndpointCache.url;
  });
}
function searchPrimary(query) {
  return __async(this, null, function* () {
    const today = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
    const endpoint = yield getSearchEndpoint();
    const searchUrl = `${endpoint}?q=${encodeURIComponent(query)}&query_by=post_title,category,stars,director,imdb_id&query_by_weights=4,2,2,2,4&sort_by=sort_by_date:desc&limit=15&highlight_fields=none&use_cache=true&page=1&analytics_tag=${today}`;
    const response = yield providerFetch(searchUrl, { headers: HEADERS });
    const data = yield response.json();
    if (!data || !data.hits)
      return [];
    return data.hits.map((hit) => {
      const doc = hit.document;
      const title = doc.post_title;
      const yearMatch = title.match(/\((19\d{2}|20\d{2})\)|\b(19\d{2}|20\d{2})\b/);
      const year = yearMatch ? parseInt(yearMatch[1] || yearMatch[2]) : null;
      let url = doc.permalink;
      if (url && url.startsWith("/")) {
        url = `${MAIN_URL}${url}`;
      }
      return {
        title,
        url,
        poster: doc.post_thumbnail,
        year
      };
    });
  });
}
// Native site search fallback; no guessed Typesense keys or extra providers.
function search(query) {
  return __async(this, null, function* () {
    try {
      const hits = yield searchPrimary(query);
      if (hits.length) return hits;
    } catch (error) { console.log(`[HDHub4u] Primary search failed: ${error.message}`); }
    const domain = yield getCurrentDomain();
    const response = yield providerFetch(`${domain}/?s=${encodeURIComponent(query)}`, { headers: HEADERS });
    const $ = import_cheerio_without_node_native2.default.load(yield response.text());
    const hits = [];
    $("article h2 a, .recent-movies a, .movie-card a, li.thumb a").each((_, el) => {
      const title = $(el).attr("title") || $(el).text().trim();
      const url = providerHttpUrl($(el).attr("href") || "", domain);
      const year = title.match(/\b(19\d{2}|20\d{2})\b/);
      if (url && title) hits.push({ title, url, year: year ? Number(year[1]) : null });
    });
    return hits;
  });
}
function resolvePackEpisodeLinks(blockUrl, referer, targetEpisode) {
  return __async(this, null, function* () {
    const streams = [];
    try {
      let pageUrl = blockUrl;
      if (!/hubdrive\./i.test(blockUrl)) {
        const redirected = yield getRedirectLinks(blockUrl);
        if (redirected) pageUrl = redirected;
      }
      const response = yield providerFetch(pageUrl, { headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: referer || blockUrl }) });
      if (!response.ok) return streams;
      const html = yield response.text();
      const $ = import_cheerio_without_node_native2.default.load(html);
      const pageTitle = $("title").text() || "";
      const episodeMatch = (text) => {
        const match = String(text || "").match(/(?:EPISODE\s*[-:]?\s*(\d+)|(?:\b|S\d{1,2})E\s*[-:]?\s*(\d+)\b)/i);
        return match ? parseInt(match[1] || match[2], 10) : null;
      };
      const toAbsolute = (href) => {
        if (!href) return "";
        try {
          return new ProviderURL(href, pageUrl).toString();
        } catch (e) {
          return "";
        }
      };
      const fileAnchors = [];
      $("a[href]").each((_, anchor) => {
        const href = $(anchor).attr("href");
        if (!href) return;
        const absolute = toAbsolute(href);
        if (!/^https?:/i.test(absolute)) return;
        if (/hubdrive\./i.test(absolute) && /\/(?:packs|file)\//i.test(absolute)) {
          fileAnchors.push({ href: absolute, text: $(anchor).text() });
        }
      });
      const isPackPage = /\/packs\//i.test(pageUrl) || fileAnchors.some((anchor) => /\/packs\//i.test(anchor.href));
      if (!isPackPage) {
        const episode = episodeMatch(pageTitle);
        if (episode) {
          const extracted = yield loadExtractor(pageUrl, referer, 0);
          for (const ext of extracted) streams.push(Object.assign({}, ext, { episode }));
        }
        return streams;
      }
      const fileResults = yield Promise.all(fileAnchors.map((anchor) => __async(this, null, function* () {
        try {
          const fileResponse = yield providerFetch(anchor.href, { headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: pageUrl }) });
          if (!fileResponse.ok) return null;
          const fileHtml = yield fileResponse.text();
          return { anchor, title: import_cheerio_without_node_native2.default.load(fileHtml)("title").text() || anchor.text, html: fileHtml };
        } catch (e) {
          return null;
        }
      })));
      let order = 0;
      const tasks = [];
      for (const item of fileResults) {
        if (!item) continue;
        const title = item.title;
        if (/zip/i.test(title) || /\.zip(?:$|[?#])/i.test(item.anchor.href)) continue;
        order += 1;
        const episode = episodeMatch(title) || order;
        if (targetEpisode && Number(episode) !== Number(targetEpisode)) continue;
        const file$ = import_cheerio_without_node_native2.default.load(item.html);
        const buttonHref = file$(".btn.btn-primary.btn-user.btn-success1.m-1").attr("href");
        tasks.push({ episode, buttonHref, fileUrl: item.anchor.href, referer });
      }
      const resolved = yield Promise.all(tasks.map((task) => __async(this, null, function* () {
        try {
          const extracted = task.buttonHref ? yield loadExtractor(providerHttpUrl(task.buttonHref, task.fileUrl), task.fileUrl, 1) : yield loadExtractor(task.fileUrl, task.referer, 0);
          return extracted.map((ext) => Object.assign({}, ext, { episode: task.episode }));
        } catch (e) {
          return [];
        }
      })));
      for (const group of resolved) {
        for (const ext of group) streams.push(ext);
      }
      return streams;
    } catch (e) {
      return streams;
    }
  });
}
var EPISODE_HEADING = /(?:EPiSODE\s*[-:]?\s*(\d+)|\bE(?:P\s*[-:.]?\s*)?(\d+)\b)/i;
// "VOL – 1 [E01-04]": the last episode of a range that starts at an E number.
var EPISODE_RANGE = /\bE(?:P(?:isodes?)?\s*[-:.]?\s*)?(\d+)\s*[-–—]\s*(?:EP?)?\s*(\d+)\b/i;
function getDownloadLinks(mediaUrl, mediaType, targetEpisode, isVolume = false) {
  return __async(this, null, function* () {
    const domain = yield getCurrentDomain();
    if (mediaUrl.includes("hdhub4u.")) {
      try {
        const urlObj = new ProviderURL(mediaUrl);
        const domainObj = new ProviderURL(domain);
        urlObj.hostname = domainObj.hostname;
        mediaUrl = urlObj.toString();
      } catch (e) {
      }
    }
    const response = yield providerFetch(mediaUrl, { headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: `${domain}/` }) });
    const data = yield response.text();
    // Nuvio's wrappers expose no tag name and $.html(el) is the inner HTML,
    // so label the tags the episode scan below has to recognise.
    const $ = import_cheerio_without_node_native2.default.load(data.replace(/<(hr|h[1-6])\b/gi, '<$1 data-tag="$1"'));
    const releaseTitles = new Map();
    $("h2, h3, h4, h5").each((_, heading) => {
      const title = $(heading).text().trim();
      $(heading).find("a").each((_, link) => {
        const href = $(link).attr("href");
        if (href) releaseTitles.set(href, title);
      });
    });
    const typeRaw = $("h1.page-title span").text();
    const isMovie = mediaType ? mediaType === "movie" : typeRaw.toLowerCase().includes("movie");
    if (isMovie) {
      const qualityLinks = $("h3 a, h4 a").filter((i, el) => $(el).text().match(/1080|2160|4K/i));
      const bodyLinks = $(".page-body > div a").filter((i, el) => {
        const href = $(el).attr("href");
        return href && (href.includes("hdstream4u") || href.includes("hubstream"));
      });
      const initialLinks = [.../* @__PURE__ */ new Set([
        ...qualityLinks.map((i, el) => $(el).attr("href")).get(),
        ...bodyLinks.map((i, el) => $(el).attr("href")).get()
      ])];
      const results = yield Promise.all(initialLinks.map((url) => loadExtractor(url, mediaUrl).then(links => links.map(link => Object.assign({}, link, { releaseTitle: releaseTitles.get(url) || "" })))));
      const allFinalLinks = results.flat();
      const seenUrls = /* @__PURE__ */ new Set();
      const uniqueFinalLinks = allFinalLinks.filter((link) => {
        var _a;
        if (!link.url || link.url.includes(".zip") || ((_a = link.name) == null ? void 0 : _a.toLowerCase().includes(".zip")))
          return false;
        if (seenUrls.has(link.url))
          return false;
        seenUrls.add(link.url);
        return true;
      });
      return { finalLinks: uniqueFinalLinks, isMovie };
    } else {
      const episodeLinksMap = /* @__PURE__ */ new Map();
      const directLinkBlocks = [];
      const packLinkBlocks = [];
      const packStreams = [];
      const volumes = [];
      $("h2, h3, h4").each((i, element) => {
        const $el = $(element);
        const text = $el.text();
        const anchors = $el.find("a");
        const links = anchors.map((i2, a) => $(a).attr("href")).get();
        // A long season can be split over pages that link to each other by episode range.
        const range = text.match(EPISODE_RANGE);
        const volume = range && links.map((link) => providerHttpUrl(link, mediaUrl)).find((link) => link && new ProviderURL(link).hostname === new ProviderURL(mediaUrl).hostname);
        if (volume) {
          if (!isVolume && targetEpisode >= Number(range[1]) && targetEpisode <= Number(range[2])) volumes.push(volume);
          return;
        }
        const isDirectLinkBlock = anchors.get().some((a) => $(a).text().match(/1080|720|4K|2160/i));
        if (isDirectLinkBlock) {
          anchors.each((_, a) => {
            const link = $(a).attr("href");
            if (providerTooLow($(a).text())) return;
            if (link && /\/packs\//i.test(link)) packLinkBlocks.push(link);
            else directLinkBlocks.push(link);
          });
          return;
        }
        const episodeMatch = text.match(EPISODE_HEADING);
        if (episodeMatch) {
          const epNum = parseInt(episodeMatch[1] || episodeMatch[2]);
          if (!episodeLinksMap.has(epNum))
            episodeLinksMap.set(epNum, []);
          episodeLinksMap.get(epNum).push(...links);
          let nextElement = $el.next();
          while (nextElement.length) {
            // Stop at a separator or the next episode's heading.
            const tag = nextElement.attr("data-tag") || "";
            if (/^hr$/i.test(tag)) break;
            if (/^h\d$/i.test(tag) && EPISODE_HEADING.test(nextElement.text())) break;
            if (nextElement.find("h2, h3, h4").get().some((heading) => EPISODE_HEADING.test($(heading).text()))) break;
            const siblingLinks = nextElement.find("a[href]").map((i2, a) => $(a).attr("href")).get();
            episodeLinksMap.get(epNum).push(...siblingLinks);
            nextElement = nextElement.next();
          }
        }
      });
      if (packLinkBlocks.length === 0) {
        $("a[href]").each((_, anchor) => {
          const href = $(anchor).attr("href");
          if (href && /hubdrive\./i.test(href) && /\/packs\//i.test(href) && !packLinkBlocks.includes(href)) {
            packLinkBlocks.push(href);
          }
        });
      }
      if (packLinkBlocks.length > 0) {
        yield Promise.all(packLinkBlocks.map((blockUrl) => __async(this, null, function* () {
          try {
            const packLinks = yield resolvePackEpisodeLinks(blockUrl, mediaUrl, targetEpisode);
            for (const link of packLinks) {
              if (targetEpisode && link.episode !== Number(targetEpisode))
                continue;
              packStreams.push(Object.assign({}, link, { releaseTitle: releaseTitles.get(blockUrl) || "" }));
            }
          } catch (e) {
          }
        })));
      }
      if (directLinkBlocks.length > 0 && !episodeLinksMap.has(Number(targetEpisode))) {
        yield Promise.all(directLinkBlocks.map((blockUrl) => __async(this, null, function* () {
          try {
            const blockLinks = yield resolvePackEpisodeLinks(blockUrl, mediaUrl, targetEpisode);
            blockLinks.forEach((link) => {
              if (targetEpisode && link.episode !== Number(targetEpisode))
                return;
              // Already resolved to a file, so it must not go through loadExtractor again.
              packStreams.push(Object.assign({}, link, { releaseTitle: releaseTitles.get(blockUrl) || "" }));
            });
          } catch (e) {
          }
        })));
      }
      const initialLinks = [];
      episodeLinksMap.forEach((links, epNum) => {
        if (targetEpisode && Number(epNum) !== Number(targetEpisode)) return;
        const uniqueLinks = [...new Set(links)].filter((link) => !providerTooLow(releaseTitles.get(link) || ""));
        initialLinks.push(...uniqueLinks.map((link) => ({ url: link, episode: epNum })));
      });
      const results = yield Promise.all(initialLinks.map((linkInfo) => __async(this, null, function* () {
        try {
          const extracted = yield loadExtractor(linkInfo.url, mediaUrl);
          return extracted.map((ext) => __spreadProps(__spreadValues({}, ext), { episode: linkInfo.episode, releaseTitle: releaseTitles.get(linkInfo.url) || "" }));
        } catch (e) {
          return [];
        }
      })));
      const volumeLinks = yield Promise.all([...new Set(volumes)].map((url) => getDownloadLinks(url, mediaType, targetEpisode, true).then((page) => page.finalLinks).catch(() => [])));
      const allFinalLinks = [...results.flat(), ...packStreams, ...volumeLinks.flat()];
      const seenUrls = /* @__PURE__ */ new Set();
      const uniqueFinalLinks = allFinalLinks.filter((link) => {
        if (!link.url || link.url.includes(".zip"))
          return false;
        if (seenUrls.has(link.url))
          return false;
        seenUrls.add(link.url);
        return true;
      });
      return { finalLinks: uniqueFinalLinks, isMovie };
    }
  });
}
function getStreams(tmdbId, mediaType = "movie", season = null, episode = null) {
  return __async(this, null, function* () {
    console.log(`[HDHub4u] Fetching streams for TMDB ID: ${tmdbId}, Type: ${mediaType}`);
    try {
      const [mediaInfo] = yield Promise.all([getTMDBDetails(tmdbId, mediaType), getSearchEndpoint()]);
      console.log(`[HDHub4u] TMDB Info: "${mediaInfo.title}" (${mediaInfo.year || "N/A"})`);
      const searchQuery = mediaType === "tv" && season ? `${mediaInfo.title} Season ${season}` : mediaInfo.title;
      const searchResults = yield search(searchQuery);
      if (searchResults.length === 0) {
        console.log("[HDHub4u] Search returned no results; the search service may be blocked or unavailable");
        return [];
      }
      const bestMatch = findBestTitleMatch(mediaInfo, searchResults, mediaType, season);
      if (!bestMatch) { console.log("[HDHub4u] No search result matched the requested title/season"); return []; }
      const selectedMedia = bestMatch;
      console.log(`[HDHub4u] Selected: "${selectedMedia.title}" (${selectedMedia.url})`);
      const result = yield getDownloadLinks(selectedMedia.url, mediaType, episode);
      const finalLinks = result.finalLinks;
      let filteredLinks = finalLinks;
      if (mediaType === "tv" && episode !== null) {
        filteredLinks = finalLinks.filter((link) => link.episode === episode);
      }
      filteredLinks = yield providerAlive(filteredLinks, HEADERS);
      const streams = filteredLinks.map((link) => {
        let mediaTitle = link.fileName && link.fileName !== "Unknown" ? link.fileName : mediaInfo.title;
        if (mediaType === "tv" && season && episode) {
          mediaTitle = `${mediaInfo.title} S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`;
        }
        const serverName = extractServerName(link.source);
        const dynamicRange = getLinkDynamicRange(link);
        let qualityStr = "Unknown";
        let qualityNum = typeof link.quality === "number" && link.quality > 0 ? link.quality : 0;
        if (!qualityNum) {
          qualityNum = providerResolution(link.fileName || "") || providerResolution(link.releaseTitle || "") || 0;
        }
        if (qualityNum > 0) {
          if (qualityNum >= 2160)
            qualityStr = "4K";
          else if (qualityNum >= 1080)
            qualityStr = "1080p";
          else if (qualityNum >= 720)
            qualityStr = "720p";
          else if (qualityNum >= 480)
            qualityStr = "480p";
        } else if (typeof link.quality === "string") {
          qualityStr = link.quality;
        }
        return {
          name: [`HDHub4u ${serverName}`, providerReleaseLabel(link.fileName, link.releaseTitle, link.source), dynamicRange, providerCodec(link.fileName) || providerCodec(link.releaseTitle) || providerCodec(link.source)].filter(Boolean).join(" | "),
          title: [mediaTitle, providerDetails(link.fileName || "", link.fileName || "")].filter(Boolean).join("\n"),
          url: link.url,
          quality: qualityStr,
          size: link.size ? formatBytes(link.size) : void 0,
          sizeBytes: link.size,
          subtitles: link.subtitles || void 0,
          behaviorHints: { bingeGroup: `hdhub4u-${providerReleaseLabel(link.fileName, link.releaseTitle, link.source) || "untagged"}-${dynamicRange || "untagged"}-${providerCodec(link.fileName) || "untagged"}-${qualityStr}-${serverName}` },
          headers: link.headers || void 0,
          provider: "hdhub4u"
        };
      });
      const qualityOrder = { "4K": 4, "1080p": 2, "720p": 1, "480p": 0, "Unknown": -2 };
      return streams.sort((a, b) => providerRank(b.quality) - providerRank(a.quality));
    } catch (error) {
      console.error(`[HDHub4u] Scraping error: ${error.message}`);
      return [];
    }
  });
}
module.exports = { getStreams: providerGetStreams };
