// Nuvio CineDoze adaptation 1.0.0. See docs/CINEDOZE.md and NOTICE.md.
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
    if (providerActive < 6) run(); else providerQueue.push(run);
  });
}
function providerFetch(url, options) {
  if (!providerHttpUrl(String(url))) return Promise.reject(new Error('Invalid HTTP URL'));
  const opts = options || {};
  function attempt(count) {
    return providerSlot(() => {
      let timer;
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const requestOptions = Object.assign({}, opts);
      if (controller && !requestOptions.signal) requestOptions.signal = controller.signal;
      const timeout = typeof setTimeout === 'function' ? new Promise((_, reject) => {
        timer = setTimeout(() => {
          if (controller) controller.abort();
          reject(new Error('Provider request timed out'));
        }, 15000);
      }) : null;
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
      return (timeout ? Promise.race([request, timeout]) : request).then(res => {
        providerClearTimer(timer);
        // Preserve manual redirects used by host extractors.
        if (res.ok === false && !(opts.redirect === 'manual' && res.status >= 300 && res.status < 400)) {
          const error = new Error('HTTP ' + res.status);
          error.retryable = res.status === 429 || res.status >= 500;
          throw error;
        }
        return res;
      }, err => { providerClearTimer(timer); throw err; });
    }).catch(err => {
      const canRetry = (!opts.method || opts.method.toUpperCase() === 'GET') &&
        err.retryable !== false && count < 1;
      if (!canRetry) throw err;
      return providerDelay(350).then(() => attempt(count + 1));
    });
  }
  return attempt(0);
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
function providerRank(value) {
  if (/^(?:4k|2160p)$/i.test(String(value))) return 2160;
  const m = String(value || '').match(/^(\d{3,4})p?$/i);
  return m ? parseInt(m[1], 10) : 0;
}
function providerFinalize(streams) {
  const seen = new Set();
  return (streams || []).filter(s => {
    if (!s || !providerHttpUrl(s.url) || /\.(?:zip|rar|7z)(?:$|[?#])/i.test(s.url)) return false;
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

var catalogHosts = (function() {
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
      const links = [...new Set($("h3 a, h5 a, div.entry-content p a, div.entry-content a").map((i, el) => $(el).attr("href")).get().filter(Boolean))];
      const results = yield Promise.all(links.map((l) => loadExtractor(providerHttpUrl(l, url), url, depth + 1)));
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
function hubCloudExtractor(url, referer, depth = 0) {
  return __async(this, null, function* () {
    var _a;
    try {
      let currentUrl = url.replace("hubcloud.ink", "hubcloud.dad");
      const pageResponse = yield providerFetch(currentUrl, { headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: referer }) });
      let pageData = yield pageResponse.text();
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
          const secondResponse = yield providerFetch(finalUrl, { headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: currentUrl }) });
          pageData = yield secondResponse.text();
        }
      }
      const $ = import_cheerio_without_node_native.default.load(pageData);
      const size = $("i#size").text().trim();
      const header = $("div.card-header").text().trim();
      const qualityStr = (_a = header.match(/(\d{3,4})[pP]/)) == null ? void 0 : _a[1];
      const quality = qualityStr ? parseInt(qualityStr) : /\b4k\b/i.test(header) ? 2160 : 0;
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
          asyncTasks.push(providerResolveVideo(link, finalUrl).then((media) => media.map((file) => ({ source: `HubCloud - 10Gbps ${labelExtras}`, quality, url: file.url, headers: file.headers, size: file.sizeBytes || sizeInBytes, fileName: file.fileName || fileName }))).catch(() => []));
        } else if (text.includes("zipdisk") || link && link.includes("workers.dev")) {
          links.push({ source: `ZipDisk Server ${labelExtras}`, quality, url: link, size: sizeInBytes, fileName });
        } else if (link && link.includes("pixeldra")) {
          asyncTasks.push(pixelDrainExtractor(link).then((results) => results.map((l) => __spreadProps(__spreadValues({}, l), { source: `${l.source} ${labelExtras}`, size: l.size || sizeInBytes, fileName: l.fileName || fileName }))).catch(() => []));
        } else if (link && !link.includes("magnet:") && link.startsWith("http")) {
          asyncTasks.push(loadExtractor(link, finalUrl, depth + 1).then((extracted) => extracted.map((l) => __spreadProps(__spreadValues({}, l), { quality: l.quality || quality, fileName: l.fileName && l.fileName !== "Unknown" ? l.fileName : fileName }))).catch(() => []));
        }
      }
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
function hubCdnMetadata(url, referer) {
  return __async(this, null, function* () {
    try {
      const response = yield providerFetch(url, { method: "HEAD", headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: referer }) });
      const headers = response.headers;
      const cd = headers.get("content-disposition") || headers.get("Content-Disposition") || "";
      const match = cd.match(/filename\s*=\s*["']?([^"';]+)["']?/i);
      const len = Number(headers.get("content-length") || headers.get("Content-Length") || 0);
      return { fileName: match ? match[1].trim() : void 0, sizeBytes: len || 0 };
    } catch (e) {
      return { fileName: void 0, sizeBytes: 0 };
    }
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
      const metadata = yield hubCdnMetadata(finalUrl, url);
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
        const match = String(text || "").match(/(?:EPISODE\s*[-:]?\s*(\d+)|\bE\s*[-:]?\s*(\d+)\b)/i);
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
function getDownloadLinks(mediaUrl, mediaType, targetEpisode) {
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
    const $ = import_cheerio_without_node_native2.default.load(data);
    const releaseTitles = new Map();
    $("h3, h4, h5").each((_, heading) => {
      const title = $(heading).text().trim();
      $(heading).find("a").each((_, link) => {
        const href = $(link).attr("href");
        if (href) releaseTitles.set(href, title);
      });
    });
    const typeRaw = $("h1.page-title span").text();
    const isMovie = mediaType ? mediaType === "movie" : typeRaw.toLowerCase().includes("movie");
    if (isMovie) {
      const qualityLinks = $("h3 a, h4 a").filter((i, el) => $(el).text().match(/480|720|1080|2160|4K/i));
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
      $("h3, h4").each((i, element) => {
        const $el = $(element);
        const text = $el.text();
        const anchors = $el.find("a");
        const links = anchors.map((i2, a) => $(a).attr("href")).get();
        const isDirectLinkBlock = anchors.get().some((a) => $(a).text().match(/1080|720|4K|2160/i));
        if (isDirectLinkBlock) {
          links.forEach((link) => {
            if (link && /\/packs\//i.test(link)) packLinkBlocks.push(link);
            else directLinkBlocks.push(link);
          });
          return;
        }
        const episodeMatch = text.match(/(?:EPiSODE\s*[-:]?\s*(\d+)|\bE(\d+)\b)/i);
        if (episodeMatch) {
          const epNum = parseInt(episodeMatch[1] || episodeMatch[2]);
          if (!episodeLinksMap.has(epNum))
            episodeLinksMap.set(epNum, []);
          episodeLinksMap.get(epNum).push(...links);
          let nextElement = $el.next();
          while (nextElement.length) {
            // Native wrappers don't expose tagName. Use the outer HTML to
            // stop at a separator or the next episode's heading.
            const outer = $.html(nextElement.get(0)) || "";
            if (/^\s*<hr\b/i.test(outer)) break;
            if (/^\s*<h[1-6]\b/i.test(outer) && /\b(?:episode\s*[-:]?\s*\d+|E\d+)\b/i.test(nextElement.text())) break;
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
              if (!episodeLinksMap.has(link.episode))
                episodeLinksMap.set(link.episode, []);
              episodeLinksMap.get(link.episode).push(link.url);
            });
          } catch (e) {
          }
        })));
      }
      const initialLinks = [];
      episodeLinksMap.forEach((links, epNum) => {
        if (targetEpisode && Number(epNum) !== Number(targetEpisode)) return;
        const uniqueLinks = [...new Set(links)];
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
      const allFinalLinks = [...results.flat(), ...packStreams];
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
      const mediaInfo = yield getTMDBDetails(tmdbId, mediaType);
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
return { resolve: loadExtractor, decode: atob, range: detectDynamicRange };

})();
// Generic catalog and host helpers used by Joya9TV. Removed provider entry points are not retained.
var catalogParser = require('cheerio-without-node-native');
var catalogHeaders = { 'User-Agent': 'Mozilla/5.0', 'Accept': 'text/html,application/json;q=0.9,*/*;q=0.8' };

function catalogAsync(generator) {
  return new Promise((resolve,reject) => {
    const iterator = generator();
    function step(method,value) {
      let item;
      try { item=iterator[method](value); } catch(error) { reject(error); return; }
      if(item.done) resolve(item.value);
      else Promise.resolve(item.value).then(v=>step('next',v),e=>step('throw',e));
    }
    step('next');
  });
}

function catalogText(url, options) {
  return providerFetch(url,Object.assign({headers:catalogHeaders},options || {})).then(r=>r.text());
}

function catalogNormalize(text) {
  return String(text || '').replace(/\[[^\]]*\]/g,' ').replace(/\((?:19|20)\d{2}\)/g,' ')
    .replace(/\b(?:season\s*\d+|s\d{1,2})\b/gi,' ').split(/\b(?:WEB[ .-]?DL|WEBRip|BluRay)\b/i)[0]
    .toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}

function catalogBest(results, title, year, season) {
  const wanted=catalogNormalize(title);
  let best=null,score=-1;
  results.forEach(item=>{
    const name=catalogNormalize(item.title);
    if(!name || (name!==wanted && !name.startsWith(wanted+' '))) return;
    const y=item.title.match(/\b(19\d{2}|20\d{2})\b/);
    if(!season && year && y && Math.abs(Number(y[1])-year)>1) return;
    const s=item.title.match(/\bseason\s*(\d+)|\bs(\d{1,2})\b/i);
    if(season && s && Number(s[1] || s[2])!==season) return;
    const value=(name===wanted?10:2)+(y && Number(y[1])===year?2:0)+(s?1:0);
    if(value>score) {best=item;score=value;}
  });
  return best;
}

function catalogAnchor($,el,base) {
  const a=$(el);
  let href=a.attr('href') || '';
  const encoded=a.attr('data-dl');
  if(encoded) {
    try {
      let state=parseInt(a.attr('data-ds') || '0',16)>>>0;
      const rounds=Math.min(10000,Math.max(0,Number(a.attr('data-dr') || 0)));
      const next=()=>state=(Math.imul(state,1103515245)+12345)>>>0;
      for(let i=0;i<rounds;i++) next();
      const bytes=catalogHosts.decode(encoded);href='';
      for(let i=0;i<bytes.length;i++) href+=String.fromCharCode(bytes.charCodeAt(i)^((next()>>>16)&255));
    } catch(_) {return null;}
  }
  if(!href || href==='#') return null;
  const id=href.match(/[?&]id=([^&]+)/);
  if(id) {
    try {
      const decoded=catalogHosts.decode(decodeURIComponent(id[1])).replace(/newgo32.*$/i,'').trim();
      if(providerHttpUrl(decoded)) href=decoded;
    } catch(_) {}
  }
  return providerHttpUrl(href,base);
}

function catalogPlayable(url) {
  return !!providerHttpUrl(url) && (/\.(m3u8|mpd|mp4|mkv|avi)(?:$|[?#])/i.test(url) || /\/api\/file\//i.test(url) || /googleusercontent\.com\//i.test(url));
}

function catalogResolve(url,meta,depth,seen) {
  return catalogAsync(function* () {
    if(!url || depth>4 || seen.has(url)) return [];
    seen.add(url);
    if(catalogPlayable(url)) {
      let name=meta;
      try { const filename=decodeURIComponent(new ProviderURL(url).pathname.split('/').pop()); if(providerResolution(filename) || providerReleaseLabel(filename)) name=filename; } catch(_) {}
      return [{url,source:'Direct',fileName:name}];
    }
    const host=new ProviderURL(url).hostname;
    if(/(?:hubcloud|hubdrive|hubcdn|hblinks|hubstream|vidstack|pixeldrain|streamtape)/i.test(host)) {
      return yield catalogHosts.resolve(url);
    }
    // A signed file URL need not have an extension. Inspect headers first so
    // the JavaScript helper doesn't read a video into memory as HTML.
    try {
      const head=yield providerFetch(url,{method:'HEAD',headers:catalogHeaders});
      const contentType=head.headers.get('content-type') || '';
      const disposition=head.headers.get('content-disposition') || '';
      if(/^video\//i.test(contentType) || /filename[^;]*\.(?:mp4|mkv|m3u8)/i.test(disposition)) return [{url:head.url || url,source:'Direct',fileName:meta}];
      if(Number(head.headers.get('content-length'))>4194304) return [];
    } catch(_) {}
    const html=yield catalogText(url),$=catalogParser.load(html);
    const fileName=$('.card-header,h1').first().text().trim() || meta;
    const next=[];
    $('video source, source, video').each((_,el)=>{
      const link=providerHttpUrl($(el).attr('src'),url);if(link) next.push(link);
    });
    $('a.fsl-download,a.dlh-cta,a.gpx-btn,a.dlbtn-download,.gdl-action-wrap a,.mlbd-download-button-wrap a,a[data-host],a.btn-primary').each((_,el)=>{
      const link=catalogAnchor($,el,url);if(link) next.push(link);
    });
    const media=html.match(/(?:file|source|src)\s*[:=]\s*["'](https?:[^"']+\.(?:mp4|m3u8|mkv)(?:\?[^"']*)?)["']/ig) || [];
    media.forEach(chunk=>{const match=chunk.match(/["'](https?:[^"']+)["']/i);if(match) next.push(match[1].replace(/\\\//g,'/'));});
    const token=html.match(/file_token\s*:\s*['"]([a-z0-9]+)['"]/i);
    if(token && /neoxcloud/i.test(host)) {
      // Follow the same public button request as the page, without browser JS.
      for(const service of ['neocloud_instant','neocloud']) {
        try {
          const response=yield providerFetch(new ProviderURL(url).origin+'/panel/get_cloud_token.php',{
            method:'POST',headers:Object.assign({},catalogHeaders,{'Content-Type':'application/json',Referer:url}),
            body:JSON.stringify({file_token:token[1],cloud_service:service,request_type:'download'})
          });
          const data=yield response.json();const target=providerHttpUrl(data.url || data.streaming_url,url);if(target) next.push(target);
        } catch(_) {}
      }
    }
    const result=[];
    for(const target of [...new Set(next)].slice(0,8)) {
      try {const links=yield catalogResolve(target,fileName,depth+1,seen);result.push(...links);} catch(_) {}
    }
    return result;
  });
}

// CineDoze adaptation of the project DooPlay/MultiCloud resolver. See NOTICE.md.
// No browser cookies, clearance tokens or access-control bypasses are imported.
var cinedozeBase = 'https://cinedoze.tv';
function cinedozeLog(stage, message) { console.log('[CineDoze]['+stage+'] '+message); }
function cinedozeSpend(state) {
  if (++state.requests > (state.limit || 36)) throw new Error('Request budget exhausted');
  if(state.total && ++state.total.requests > 120) throw new Error('Total request budget exhausted');
}
function cinedozePage(url, stage, budget) {
  try { cinedozeSpend(budget); } catch(error) { return Promise.reject(error); }
  return catalogText(url,{headers:Object.assign({},catalogHeaders,{Referer:cinedozeBase+'/','User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36','Accept-Language':'en-US,en;q=0.9'})})
    .catch(error=>{cinedozeLog(stage,error.message);throw error;});
}
function cinedozeSearch(html, base) {
  const $=catalogParser.load(html),out=[],seen=new Set();
  $('article.item.movies, article.item.tvshows, .result-item article').each((_,el)=>{
    const card=$(el),a=card.find('div.data h3 a, .title a, h3 a').first();
    const fallback=card.find('a').first();
    const url=providerHttpUrl(a.attr('href') || fallback.attr('href'),base+'/');
    let title=a.text().trim() || fallback.attr('title') || card.find('img').attr('alt') || fallback.text().trim();
    const year=card.find('.year').text().match(/\b(?:19|20)\d{2}\b/);
    if(year && !/\b(?:19|20)\d{2}\b/.test(title)) title+=' ('+year[0]+')';
    if(url && title && !seen.has(url)){seen.add(url);out.push({url,title});}
  });
  return out;
}
// Interpret explicit episode spans only; never guess from an unlabeled season pack.
function cinedozeEpisodeSpan(text) {
  const m=String(text || '').match(/\b(?:S0*(\d+)\s*)?(?:Epi(?:sode)?|Ep|E)[\s.-]*0*(\d+)(?:\s*[-–]\s*(?:Epi(?:sode)?|Ep|E)?\s*0*(\d+))?\b/i);
  if(!m)return null;
  const first=Number(m[2]),last=m[3]?Number(m[3]):first;
  if(first<1 || last<first)return null;
  return {season:m[1]?Number(m[1]):null,first,last};
}
function cinedozeCombinedLabel(span) {
  return span && span.last>span.first?'Combined episodes '+span.first+'–'+span.last+' · starts at beginning':'';
}
function cinedozeRows(html, base, type, season, episode) {
  const $=catalogParser.load(html),out=[];
  $('#download .links_table table tbody tr').each((_,el)=>{
    const row=$(el),quality=row.find('strong.quality').text().trim(),a=row.find('td a').first();
    // Reject lower and unknown qualities before any host requests.
    if(providerResolution(quality)<1080)return;
    const url=providerHttpUrl(a.attr('href'),base);
    // Metadata stays local to this release, not the mixed-quality page title.
    const label=[quality,row.find('td:nth-child(3)').text().trim(),row.find('td:nth-child(4)').text().trim()].filter(Boolean).join(' ');
    const sn=label.match(/\bS(?:eason\s*)?0*(\d+)\b/i);
    if(type==='tv' && sn && Number(sn[1])!==season) return;
    const span=cinedozeEpisodeSpan(label);
    if(type==='tv' && ((span && ((span.season && span.season!==Number(season)) || Number(episode)<span.first || Number(episode)>span.last)) || /\b(?:zip|rar|archive)\b/i.test(label)))return;
    if(url && quality) out.push({url,title:label,episodeSpan:type==='tv'?span:null,sizeBytes:providerSizeBytes((row.find('td:nth-child(4)').text().match(/\b\d+(?:\.\d+)?\s*(?:[KMGT]i?B)\b/i) || [''])[0])});
  });
  return out;
}
function cinedozeEpisodeLinks(html, base, season, episode) {
  const $=catalogParser.load(html),out=[];let current=null,currentSeason=season;
  $('p.font-bold, h2, h3, h4, a[href]').each((_,el)=>{
    const node=$(el),href=node.attr('href'),text=node.text().trim();
    if(!href) {
      const sm=text.match(/\bseason\s*0*(\d+)\b|\bS0*(\d+)\b/i);
      if(sm){currentSeason=Number(sm[1]||sm[2]);current=null;}
      if(/\b(?:episode|ep)\b/i.test(text)) {
        const m=text.match(/\b(?:episode|ep)\s*0*(\d+)\s*(?:links)?\s*$/i);
        current=m?Number(m[1]):null; // Packs/ranges and ambiguous headings aren't episodes.
      }
    } else if(current===episode && currentSeason===season) {
      const url=providerHttpUrl(href,base);if(url)out.push({url,title:text});
    }
  });
  return out;
}
function cinedozePlayable(url) {
  const parsed=new ProviderURL(url);
  return /\.(?:m3u8|mpd|mp4|mkv|avi)$/i.test(parsed.pathname) || /\/api\/file\//i.test(parsed.pathname) || /(?:^|\.)googleusercontent\.com$/i.test(parsed.hostname);
}
function cinedozeBrowserHeaders(referer) {
  return Object.assign({},catalogHeaders,{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36','Accept-Language':'en-US,en;q=0.9'},referer?{Referer:referer}:{});
}
function cinedozeBudgetFetch(url, options, state, stage) {
  try { cinedozeSpend(state); } catch(error) { return Promise.reject(error); }
  const opts=Object.assign({},options || {});
  opts.headers=Object.assign({},cinedozeBrowserHeaders(opts.referer),opts.headers || {});
  return providerFetch(url,opts);
}
function cinedozeResponseMedia(response, url) {
  if(!response || !response.headers) return false;
  const type=String(response.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
  const disposition=String(response.headers.get('content-disposition') || '');
  return /^video\//.test(type) ||
    /^(?:application\/(?:vnd\.apple\.mpegurl|x-mpegurl|dash\+xml))$/.test(type) ||
    (!/text\/html/.test(type) && /filename[^;]*\.(?:mkv|mp4|m3u8|mpd|avi|webm)/i.test(disposition)) ||
    (type==='application/octet-stream' && /\.(?:mkv|mp4|m3u8|mpd|avi|webm)(?:$|[?#])/i.test(url || ''));
}
function cinedozeMediaResult(response, url, meta, headers) {
  if(!cinedozeResponseMedia(response,url)) return null;
  const disposition=String((response.headers && response.headers.get('content-disposition')) || '');
  const file=disposition.match(/filename\s*=\s*["']?([^"';]+)["']?/i);
  return {url:providerHttpUrl(response.url || url),fileName:file?file[1].trim():meta,source:'Direct',sizeBytes:providerSizeBytes(Number((response.headers && response.headers.get('content-length')) || 0)),headers:headers || {},media:true};
}
function cinedozeMediaHead(url, meta, state, stage, referer) {
  return cinedozeBudgetFetch(url,{method:'HEAD',referer:referer},state,stage)
    .then(response=>{const result=cinedozeMediaResult(response,url,meta);return result?[result]:[];})
    .catch(error=>{cinedozeLog(stage,error.message);return [];});
}
function cinedozeRedirectTarget(url, meta, state, stage, referer) {
  return cinedozeBudgetFetch(url,{method:'GET',redirect:'manual',referer:referer},state,stage)
    .then(response=>{
      const location=response.headers.get('location') || response.headers.get('hx-redirect');
      const target=location?providerHttpUrl(location,url):providerHttpUrl(response.url || url);
      if(target && cinedozeResponseMedia(response,target)) return target;
      if(target && cinedozePlayable(target)) return target;
      return null;
    }).catch(error=>{cinedozeLog(stage,error.message);return null;});
}
function cinedozePixelTarget(url, meta, state, stage, referer) {
  const parsed=new ProviderURL(url);
  if(!/pixeldrain/i.test(parsed.hostname)) return Promise.resolve([]);
  const id=parsed.pathname.split('/').filter(Boolean).pop() || '';
  const target=url.indexOf('download')>=0 ? url : parsed.origin+'/api/file/'+id+'?download';
  return Promise.resolve([{url:target,fileName:meta,source:'Pixeldrain',media:true}]);
}
function cinedozeGoFile(url, meta, state, depth, seen, type, season, episode, episodeSelected) {
  return catalogAsync(function* () {
    const id=(url.match(/[?&]c=([^&]+)/i) || url.match(/\/d\/([A-Za-z0-9_-]+)/i) || [])[1];
    if(!id) return [];
    try {
      const accountResponse=yield cinedozeBudgetFetch('https://api.gofile.io/accounts',{method:'POST'},state,'gofile-account');
      const account=yield accountResponse.json();
      const token=account && account.data && account.data.token;
      if(!token) return [];
      const globalResponse=yield cinedozeBudgetFetch('https://gofile.io/dist/js/global.js',{},state,'gofile-global');
      const wt=(yield globalResponse.text()).match(/appdata\.wt\s*=\s*["']([^"']+)["']/i);
      if(!wt || !wt[1]) return [];
      const contentResponse=yield cinedozeBudgetFetch('https://api.gofile.io/contents/'+encodeURIComponent(id)+'?wt='+encodeURIComponent(wt[1]),{headers:{Authorization:'Bearer '+token}},state,'gofile-content');
      const content=yield contentResponse.json();
      const children=content && content.data && content.data.children;
      if(!children) return [];
      const fileIds=Object.keys(children);
      const file=children[fileIds[0]];
      const link=file && file.link;
      if(!link) return [];
      return [{url:link,fileName:file.name || meta,source:'GoFile',sizeBytes:Number(file.size) || 0,headers:{Cookie:'accountToken='+token},media:true}];
    } catch(error) { cinedozeLog('gofile',error.message); return []; }
  });
}
function cinedozeGDFlix(url, meta, state, depth, seen, type, season, episode, episodeSelected) {
  return catalogAsync(function* () {
    try {
      const html=yield cinedozePage(url,'gdflix',state);
      const $=catalogParser.load(html);
      const nameMatch=html.match(/Name\s*[:：]\s*([^\r\n<]+)/i);
      const fileName=nameMatch?nameMatch[1].trim():meta;
      const buttons=[];
      $('div.text-center a').each((_,el)=>{
        const anchor=$(el).find('a').first();
        const href=anchor.attr('href') || $(el).attr('href') || '';
        const text=anchor.text().trim() || $(el).text().trim();
        if(href) buttons.push({href:providerHttpUrl(href,url),text:text});
      });
      const results=[];
      for(const button of buttons.slice(0,24)) {
        const target=button.href, text=button.text;
        if(/instant\s*dl/i.test(text)) {
          const finalUrl=yield cinedozeBudgetFetch(target,{referer:url},state,'gdflix-instant').then(r=>r.url||target).catch(()=>null);
          const encoded=finalUrl && finalUrl.match(/[?&]url=([^&]+)/i);
          const decoded=encoded?decodeURIComponent(encoded[1]):finalUrl;
          const candidate=providerHttpUrl(decoded || target,url);
          if(candidate) results.push(...(yield cinedozeMediaHead(candidate,fileName,state,'gdflix-instant',target)));
        } else if(/direct\s*dl/i.test(text)) {
          if(target) results.push(...(yield cinedozeMediaHead(target,fileName,state,'gdflix-direct',url)));
        } else if(/cloud\s*download|r2/i.test(text) && /url=/i.test(target)) {
          let candidate=target.substring(target.indexOf('url=')+4);
          try { candidate=decodeURIComponent(candidate); } catch(_) {}
          candidate=providerHttpUrl(candidate,url);
          if(candidate) results.push(...(yield cinedozeMediaHead(candidate,fileName,state,'gdflix-r2',url)));
        } else if(/pixel/i.test(text) || /pixeldrain/i.test(target)) {
          const links=yield cinedozePixelTarget(target || url,fileName,state,'gdflix-pixel',url);
          results.push(...links);
        } else if(/index\s*links/i.test(text)) {
          if(target) {
            const indexHtml=yield cinedozePage(target,'gdflix-index',state);
            const index$=catalogParser.load(indexHtml);
            const serverLinks=[];
            index$('a.btn.btn-outline-info').each((_,el)=>{
              const server=index$(el).attr('href') || '';
              const serverUrl=providerHttpUrl(server,target);
              if(serverUrl) serverLinks.push(serverUrl);
            });
            const sourceLinks=[];
            for(const server of serverLinks.slice(0,8)) {
              const serverHtml=yield cinedozePage(server,'gdflix-index-server',state);
              const server$=catalogParser.load(serverHtml);
              server$('div.mb-4 > a').each((_,el)=>{
                const source=providerHttpUrl(server$(el).attr('href'),server);
                if(source) sourceLinks.push(source);
              });
            }
            for(const source of sourceLinks.slice(0,16)) {
              if(cinedozePlayable(source) || /pixeldrain/i.test(source)) {
                const links=yield cinedozePixelTarget(source,fileName,state,'gdflix-index',url);
                results.push(...links.length?links:[{url:source,fileName:fileName,source:'GDFlix Index',media:true}]);
              } else results.push(...(yield cinedozeMediaHead(source,fileName,state,'gdflix-index',url)));
            }
          }
        } else if(/gofile/i.test(text) || /gofile/i.test(target)) {
          const gofileUrl=yield cinedozePage(target,'gdflix-gofile',state).then(page=>{
            const page$=catalogParser.load(page);let found=null;
            page$('a[href]').each((_,el)=>{const href=providerHttpUrl(page$(el).attr('href'),target);if(href && /gofile\.io/i.test(href))found=href;});
            return found;
          }).catch(()=>null);
          if(gofileUrl) results.push(...(yield cinedozeGoFile(gofileUrl,fileName,state,depth+1,seen,type,season,episode,episodeSelected)));
        }
      }
      return results;
    } catch(error) { cinedozeLog('gdflix',error.message); return []; }
  });
}
function cinedozeGDxFiles(url, meta, state, depth, seen, type, season, episode, episodeSelected) {
  return catalogAsync(function* () {
    try {
      const html=yield cinedozePage(url,'gdxfiles',state);
      const $=catalogParser.load(html);
      const title=($('title').text() || '').split(' | ')[0].trim();
      const fileName=/\.(?:mkv|mp4)\b/i.test(title)?title:meta;
      const results=[];
      const r2=$('a[href*="/file/r2/"]').first();
      if(r2.length) {
        const r2Url=providerHttpUrl(r2.attr('href'),url);
        const r2Html=r2Url?yield cinedozePage(r2Url,'gdx-r2',state):'';
        const completion=r2Html.match(/completionUrl\s*=\s*["']([^"']+)["']/i);
        const status=r2Html.match(/fetch\(\s*['"]([^'"]+\/status)['"]/i);
        if(completion && r2Url) {
          let download=completion[1].replace(/\\/g,'/');
          let ready=status?false:true;
          if(status) {
            for(let i=0;i<3 && !ready;i++) {
              const response=yield cinedozeBudgetFetch(status[1],{headers:{'X-Requested-With':'XMLHttpRequest','Accept':'application/json'},referer:r2Url},state,'gdx-status');
              const data=yield response.json();
              if(data && (data.status==='completed' || data.status==='active')) ready=true;
              else if(data && data.status==='failed') ready=false;
              else yield providerDelay(1200);
            }
          }
          if(ready) {
            const response=yield cinedozeBudgetFetch(download,{method:'GET',redirect:'manual',referer:r2Url},state,'gdx-r2-download').catch(()=>null);
            const location=response && response.headers.get('location');
            const target=location?providerHttpUrl(location,url):(response && response.url?providerHttpUrl(response.url):null);
            if(target && !/gdxfiles\.com\/file\/[^/?]+\/?$/.test(new ProviderURL(target).pathname)) results.push({url:target,fileName:fileName,source:'GDxFiles Direct R2',media:true});
          }
        }
      }
      const watch=$('a[href*="/watch"]').first();
      if(watch.length) {
        const watchUrl=providerHttpUrl(watch.attr('href'),url);
        const watchHtml=watchUrl?yield cinedozePage(watchUrl,'gdx-watch',state):'';
        const source=watchHtml.match(/const\s+SRC\s*=\s*["']([^"']+)["']/i);
        if(source) results.push({url:providerHttpUrl(source[1].replace(/\\/g,'/').replace(/\\u0026/g,'&'),watchUrl),fileName:fileName,source:'GDxFiles Stream',media:true});
      }
      const gofile=$('a[href*="/file/gofile/"]').first();
      if(gofile.length) {
        const gofilePage=providerHttpUrl(gofile.attr('href'),url);
        const gofileHtml=gofilePage?yield cinedozePage(gofilePage,'gdx-gofile',state):'';
        const gofile$=catalogParser.load(gofileHtml);
        const gofileLink=gofile$('a[href*="gofile.io"]').first().attr('href');
        const link=providerHttpUrl(gofileLink,gofilePage);
        if(link) results.push(...(yield cinedozeGoFile(link,fileName,state,depth+1,seen,type,season,episode,episodeSelected)));
      }
      const pixel=$('a[href*="/file/pixeldrain/"]').first();
      if(pixel.length) {
        const pixelPage=providerHttpUrl(pixel.attr('href'),url);
        const pixelHtml=pixelPage?yield cinedozePage(pixelPage,'gdx-pixel',state):'';
        const pixel$=catalogParser.load(pixelHtml);
        const pixelLink=providerHttpUrl(pixel$('a[href*="pixeldrain.com"]').first().attr('href'),pixelPage);
        if(pixelLink) results.push(...(yield cinedozePixelTarget(pixelLink,fileName,state,'gdx-pixel',url)));
      }
      return results;
    } catch(error) { cinedozeLog('gdxfiles',error.message); return []; }
  });
}
function cinedozeFilePress(url, meta, state, depth, seen, type, season, episode, episodeSelected) {
  return catalogAsync(function* () {
    const parsed=new ProviderURL(url);
    const origin=parsed.origin;
    const fileId=(parsed.pathname.match(/\/file\/([A-Za-z0-9]+)/i) || [])[1];
    if(!fileId) return [];
    let fileName=meta;
    try {
      const info=yield cinedozeBudgetFetch(origin+'/api/file/get/'+fileId,{headers:{'Content-Type':'application/json','Accept':'application/json'},referer:url},state,'filepress-info');
      const infoJson=yield info.json();
      if(infoJson && infoJson.data && infoJson.data.name) fileName=infoJson.data.name;
    } catch(error) { cinedozeLog('filepress-info',error.message); }
    const methods=[['cloudR2Downlaod','R2'],['indexDownlaod','Index']];
    const results=[];
    for(const [method,methodTag] of methods) {
      try {
        const step1=yield cinedozeBudgetFetch(origin+'/api/file/downlaod/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:fileId,method:method,captchaValue:null}),referer:url},state,'filepress-step1');
        const step1Json=yield step1.json();
        if(!step1Json || !step1Json.status) continue;
        const data=step1Json.data;
        const sid=typeof data==='string'?data:(data && (data.downloadId || data.id));
        if(!sid) continue;
        const step2=yield cinedozeBudgetFetch(origin+'/api/file/downlaod2/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:sid,method:method}),referer:url},state,'filepress-step2');
        const step2Json=yield step2.json();
        if(!step2Json || !step2Json.status) continue;
        const links=Array.isArray(step2Json.data)?step2Json.data:[step2Json.data];
        for(const link of links) {
          const target=providerHttpUrl(link,url);
          if(target) results.push({url:target,fileName:fileName,source:'FilePress '+methodTag,media:true,headers:{Referer:origin+'/'}});
        }
      } catch(error) { cinedozeLog('filepress-'+methodTag,error.message); }
    }
    return results;
  });
}
function cinedozeMultiCloud(url, meta, state, depth, seen, type, season, episode, episodeSelected) {
  return catalogAsync(function* () {
    try {
      const html=yield cinedozePage(url,'multicloud',state);
      const $=catalogParser.load(html);
      const title=($('h1,h2,h3,title').first().text() || '').replace(/Download Links[^\w]*/gi,'').trim();
      const fileName=/\.(?:mkv|mp4)\b/i.test(title)?title:meta;
      const buttons=[];
      $('a[href]').each((_,el)=>{
        const href=providerHttpUrl($(el).attr('href'),url);
        const text=$(el).text().trim();
        if(href) buttons.push({href:href,text:text});
      });
      const results=[];
      for(const button of buttons.slice(0,32)) {
        const lower=(button.text+' '+button.href).toLowerCase();
        if(/turbo\s*download|multidownload\./.test(lower)) {
          let target=button.href;
          if(!/action=download/i.test(target)) target+=(target.indexOf('?')>=0?'&':'?')+'action=download';
          if(target) results.push(...(yield cinedozeMediaHead(target,fileName,state,'multicloud-turbo',url)));
        } else if(/pixeldra|pixel/.test(lower)) {
          const redirected=yield cinedozeRedirectTarget(button.href,fileName,state,'multicloud-pixel',url);
          const pixel=redirected || button.href;
          if(pixel) results.push(...(yield cinedozePixelTarget(pixel,fileName,state,'multicloud-pixel',url)));
        } else if(/watch\s*online|player\.php/.test(lower)) {
          const playerHtml=yield cinedozePage(button.href,'multicloud-player',state);
          const source=playerHtml.match(/const\s+(?:streamSrc|dbStreamSrc)\s*=\s*["']([^"']+)["']/i);
          if(source) results.push({url:providerHttpUrl(source[1],button.href),fileName:fileName,source:'MultiCloud Stream',media:true});
        } else if(/filepress|filebee/.test(lower)) {
          results.push(...(yield cinedozeFilePress(button.href,fileName,state,depth+1,seen,type,season,episode,episodeSelected)));
        } else if(/gdflix/.test(lower)) {
          results.push(...(yield cinedozeGDFlix(button.href,fileName,state,depth+1,seen,type,season,episode,episodeSelected)));
        } else if(/10\s*gbps|instant\s*download/.test(lower)) {
          results.push(...(yield cinedozeMediaHead(button.href,fileName,state,'multicloud-fast',url)));
        }
      }
      return results;
    } catch(error) { cinedozeLog('multicloud',error.message); return []; }
  });
}
function cinedozeHostExtract(url, meta, state, depth, seen, type, season, episode, episodeSelected) {
  return catalogAsync(function* () {
    if(!url || depth>=5 || seen.size>80) return [];
    const host=new ProviderURL(url).hostname.toLowerCase();
    try {
      if(/(?:^|\.)gofile\.io$/.test(host)) return yield cinedozeGoFile(url,meta,state,depth,seen,type,season,episode,episodeSelected);
      if(/gdflix/.test(host)) return yield cinedozeGDFlix(url,meta,state,depth,seen,type,season,episode,episodeSelected);
      if(/gdxfiles/.test(host)) return yield cinedozeGDxFiles(url,meta,state,depth,seen,type,season,episode,episodeSelected);
      if(/multicloudlinks/.test(host)) return yield cinedozeMultiCloud(url,meta,state,depth,seen,type,season,episode,episodeSelected);
      if(/filepress|filebee/.test(host)) return yield cinedozeFilePress(url,meta,state,depth,seen,type,season,episode,episodeSelected);
    } catch(error) { cinedozeLog('host-extract',error.message); }
    return [];
  });
}
function cinedozeLinkUsable(link) {
  if(!link || !providerHttpUrl(link.url)) return false;
  return link.media===true || cinedozePlayable(link.url) || /(?:^|\.)googleusercontent\.com$/i.test(new ProviderURL(link.url).hostname);
}
function cinedozeResolve(url, meta, state, depth, seen, type, season, episode, episodeSelected) {
  return catalogAsync(function* () {
    if(!url || depth>5 || seen.has(url)) return [];
    seen.add(url);
    const host=new ProviderURL(url).hostname;
    if(type==='movie' || episodeSelected) {
      if(cinedozePlayable(url) || /(?:hubcloud|hubdrive|hubcdn|hblinks|hubstream|vidstack|pixeldrain|streamtape)/i.test(host)) {
        // Keep resolver recursion/request behavior contained within the existing host implementation.
        const result=yield catalogResolve(url,meta,0,new Set());
        return result.filter(x=>x && providerHttpUrl(x.url));
      }
      // Unknown signed endpoints are media only if their headers identify a video.
      const knownHtml=/(?:^|\.)(?:cinedoze\.tv|savelinks\.me)$/.test(host) || (/multicloudlinks\./i.test(host) && /^\/view\//i.test(new ProviderURL(url).pathname));
      if(!knownHtml) {
      cinedozeSpend(state);
      try {
        const r=yield providerFetch(url,{method:'HEAD',headers:catalogHeaders});
        const contentType=r.headers.get('content-type') || '';
        const disposition=r.headers.get('content-disposition') || '';
        const file=disposition.match(/filename\s*=\s*["']?([^"';]+)["']?/i);
        if(/^video\//i.test(contentType) || /application\/vnd\.apple\.mpegurl/i.test(contentType) || (!/text\/html/i.test(contentType) && /filename[^;]*\.(?:mkv|mp4|m3u8)/i.test(disposition)))
          return [{url:r.url || url,fileName:file?file[1]:meta,source:'Direct',sizeBytes:providerSizeBytes(Number(r.headers.get('content-length'))),media:true}];
        if(Number(r.headers.get('content-length'))>4194304)return [];
      } catch(error) { cinedozeLog('host-head',error.message); }
      }
    }
    // Host-specific adapters know each file service's public route and token flow.
    const specialized=yield cinedozeHostExtract(url,meta,state,depth,seen,type,season,episode,episodeSelected);
    if(specialized.length) return specialized.filter(x=>x && providerHttpUrl(x.url));
    const html=yield cinedozePage(url,'host-page',state),$=catalogParser.load(html);
    // Host filenames can identify a release whose catalog row has no episode tag.
    const hostName=$('title').text().split(' | ')[0].trim();
    if(/\.(?:mkv|mp4)\b/i.test(hostName) && providerResolution(hostName)) {
      const hostSpan=cinedozeEpisodeSpan(hostName);
      if(type==='tv' && hostSpan && ((hostSpan.season && hostSpan.season!==Number(season)) || Number(episode)<hostSpan.first || Number(episode)>hostSpan.last))return [];
      meta=hostName;
    }

    if(type==='tv' && !episodeSelected) {
      const links=cinedozeEpisodeLinks(html,url,season,episode);
      cinedozeLog('episode','S'+season+'E'+episode+': '+links.length+' candidates');
      const result=(yield Promise.all(links.slice(0,8).map((item)=>cinedozeResolve(item.url,meta+' '+item.title,state,depth+1,seen,type,season,episode,true).then((r)=>r).catch((error)=>{cinedozeLog('episode-host',error.message);return [];})))).reduce((all,part)=>all.concat(part),[]);
      return result;
    }
    const candidates=[],unique=new Set();
    function add(value) {
      const next=providerHttpUrl(value,url);
      if(next && new ProviderURL(next).hostname===host && new ProviderURL(next).pathname===new ProviderURL(url).pathname)return;
      if(next && !unique.has(next)){unique.add(next);candidates.push(next);}
    }
    $('video[src], video source[src]').each((_,el)=>add($(el).attr('src')));
    $('a[href]').each((_,el)=>{
      const a=$(el),href=providerHttpUrl(a.attr('href'),url);if(!href)return;
      const host=new ProviderURL(href).hostname,cls=a.attr('class') || '';
      const path=new ProviderURL(href).pathname;
      if(/\/(?:login|register|account)(?:\/|$)/i.test(path))return;
      const hostRoute=/(?:hubcloud|hubdrive|hubcdn|gdflix|gdxfiles|filepress|pixeldrain|multicloudlinks)/i.test(host) && (/^\/(?:file|view|dl|d|api)\//i.test(path) || new ProviderURL(href).search);
      if(cinedozePlayable(href) || hostRoute || /(?:^|\s)(?:btn-success|btn-primary|dlbtn-download|fsl-download|download-btn|premium-btn)(?:\s|$)/.test(cls)) add(href);
    });
    const redirect=html.match(/var\s+url\s*=\s*['"]([^'"]+)['"]/i);
    if(redirect) {
      let target=redirect[1];
      try {const encoded=target.match(/[?&]r=([^&]+)/);if(encoded) target=catalogHosts.decode(decodeURIComponent(encoded[1]));} catch(_) {}
      add(target);
    }
    // FilePress uses two public download-button API calls. No saved session cookies.
    if(/filepress/i.test(host)) {
      try {
        const origin=new ProviderURL(url).origin,id=new ProviderURL(url).pathname.split('/').filter(Boolean).pop();
        const post=function(path,id) {
          try { cinedozeSpend(state); } catch(error) {return Promise.reject(error);}
          return providerFetch(origin+path,{method:'POST',headers:Object.assign({},catalogHeaders,{'Content-Type':'application/json',Referer:origin}),body:JSON.stringify({id,method:'indexDownlaod',captchaValue:null})}).then(r=>r.json());
        };
        const token=yield post('/api/file/downlaod/',id);
        if(token.status && typeof token.data==='string') {
          const response=yield post('/api/file/downlaod2/',token.data);
          const links=Array.isArray(response.data)?response.data:[response.data];
          links.forEach(link=>{if(typeof link==='string')add(link);});
        }
      } catch(error){cinedozeLog('filepress',error.message);}
    }
    // Prefer the current public MultiCloud path before slower mirror fallbacks.
    const priority=link=>/multidownload\.[^/]+\/d\//i.test(link)?3:/multicloudlinks\.[^/]+\/view\//i.test(link)?2:0;
    candidates.sort((a,b)=>priority(b)-priority(a));
    const result=(yield Promise.all(candidates.slice(0,8).map((next)=>cinedozeResolve(next,meta,state,depth+1,seen,type,season,episode,true).then((r)=>r).catch((error)=>{cinedozeLog('host-resolve',error.message);return [];})))).reduce((all,part)=>all.concat(part),[]);
    if(!result.length)cinedozeLog('host-resolve','No supported media found on '+host);
    return result;
  });
}
function cinedozeGetStreams(id,type,season,episode) {
  return catalogAsync(function* () {
    let stage='metadata';const budget={requests:0};
    try {
      const r=yield providerFetch('https://api.themoviedb.org/3/'+type+'/'+id+'?api_key=439c478a771f35c05022f9feabcca01c');
      const data=yield r.json(),title=data.title || data.name;
      if(!title)throw new Error('TMDB title missing');
      const year=Number((data.release_date || data.first_air_date || '').slice(0,4)) || null;
      stage='search';
      const hits=cinedozeSearch(yield cinedozePage(cinedozeBase+'/?s='+encodeURIComponent(title),stage,budget),cinedozeBase);
      cinedozeLog(stage,hits.length+' catalog candidates');
      const eligible=hits.filter(item=>{const y=item.title.match(/\b(?:19|20)\d{2}\b/);if(type!=='tv' && y && catalogNormalize(item.title.slice(0,y.index).replace(/[([{]\s*$/,''))!==catalogNormalize(title))return false;return type==='tv' || !year || !y || Number(y[0])===year;});
      const match=catalogBest(eligible,title,year,type==='tv'?season:null);
      if(!match){cinedozeLog('match','No title/year match');return [];}
      stage='detail';const rows=cinedozeRows(yield cinedozePage(match.url,stage,budget),match.url,type,season,episode);
      cinedozeLog(stage,rows.length+' release rows');
      const streams=[],seen=new Set();stage='resolve';
      const selected=rows.slice().sort((a,b)=>Number(!!(a.episodeSpan && a.episodeSpan.last>a.episodeSpan.first))-Number(!!(b.episodeSpan && b.episodeSpan.last>b.episodeSpan.first)) || providerResolution(b.title)-providerResolution(a.title)).slice(0,12);
      function resolveRow(row) { return catalogAsync(function* () {
        const releaseBudget={requests:0,limit:80,total:budget};
        cinedozeLog('release','Starting '+(providerResolution(row.title) || 'unknown')+'p');
        let links=[];
        try{links=yield cinedozeResolve(row.url,row.title,releaseBudget,0,new Set(),type,season,episode,true);}
        catch(error){cinedozeLog(stage,error.message);}
        links.forEach(link=>{
          if(!link.url || seen.has(link.url) || !cinedozeLinkUsable(link))return;seen.add(link.url);
          let filename=link.fileName || row.title;
          try{const name=decodeURIComponent(new ProviderURL(link.url).pathname.split('/').pop());if(providerResolution(name) || providerReleaseLabel(name))filename=name;}catch(_){}
          const label=providerReleaseLabel(filename,row.title.replace(/\b(?:SD|HD|FHD|UHD)\b/g,'')),range=catalogHosts.range(filename) || catalogHosts.range(row.title),codec=providerCodec(filename) || providerCodec(row.title);
          const height=providerResolution(filename) || providerResolution(row.title);
          if(height<1080)return;
          const actualSpan=type==='tv'?cinedozeEpisodeSpan(filename):null;
          if(type==='tv' && !actualSpan && !row.episodeSpan)return;
          if(actualSpan && ((actualSpan.season && actualSpan.season!==Number(season)) || Number(episode)<actualSpan.first || Number(episode)>actualSpan.last))return;
          const span=actualSpan || row.episodeSpan,combined=cinedozeCombinedLabel(span);
          streams.push({name:['CineDoze'+(height?' '+height+'p':''),combined,new ProviderURL(link.url).hostname,label,range,codec].filter(Boolean).join(' | '),title:[combined,filename,providerDetails(filename.replace(/\b(AAC|DDP|DD|AC3)\s+(?=\d{3,4}p\b)/gi,'$1 | '))].filter(Boolean).join('\n'),url:link.url,sizeBytes:link.sizeBytes || link.size || row.sizeBytes,quality:height?height+'p':undefined,headers:link.headers,subtitles:link.subtitles,behaviorHints:{bingeGroup:'cinedoze-'+(combined?'combined-'+span.first+'-'+span.last:'episode')+'-'+(label || '')+'-'+(range || '')+'-'+(codec || '')}});
        });
        cinedozeLog('release',(providerResolution(row.title) || 'unknown')+'p: '+links.length+' extracted entries');
      }); }
      let nextRow=0;
      const worker=()=>catalogAsync(function* () {
        while(nextRow<selected.length) {const row=selected[nextRow++];yield resolveRow(row);}
      });
      yield Promise.all([worker(),worker()]);
      cinedozeLog('complete',streams.length+' stream entries');return streams;
    } catch(error){cinedozeLog(stage,error.message);return [];}
  });
}

function getStreams(id,type,season,episode) { return cinedozeGetStreams(id,type,season,episode); }
module.exports = { getStreams: providerGetStreams };
