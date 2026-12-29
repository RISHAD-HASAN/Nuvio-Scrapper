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
      const response = yield fetch(DOMAINS_URL, {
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
    const response = yield fetch(url, {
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
  if (!pageCache.has(url)) pageCache.set(url, fetch(url, { headers: Object.assign({}, HEADERS, { Referer: referer }) }).then((response) => response.text()));
  return pageCache.get(url);
}
function getRedirectLinks(url, depth = 0) {
  return __async(this, null, function* () {
    try {
      if (depth > 5) return null;
      const response = yield fetch(url, { headers: HEADERS });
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
        const directLinkResponse = yield fetch(`${wpHttp}?re=${data}`, { headers: HEADERS });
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
      const baseUrl = new URL(url).origin;
      const apiUrl = `${baseUrl}/api/v1/video?id=${hash}`;
      const response = yield fetch(apiUrl, { headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: url }) });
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
      const response = yield fetch(url, { headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: url }) });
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
      const url = new URL(link);
      url.hostname = "streamtape.com";
      const res = yield fetch(url.toString(), { headers: HEADERS });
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
      const head = yield fetch(url, { method: "HEAD", headers: playHeaders, redirect: "manual" });
      const resolved = followRedirect(head);
      if (resolved.redirect) return yield resolveGbpsLink(resolved.redirect, url, depth + 1);
      return { url: resolved.url, headers: playHeaders };
    } catch (e) {
      // Some hosts reject HEAD; fall back to a GET that aborts after headers.
      try {
        const get = yield fetch(url, { method: "GET", headers: playHeaders, redirect: "manual", timeout: 3000 });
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
            const urlObj = new URL(currentUrl);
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
          asyncTasks.push(fetch(`${link}/download`, { method: "GET", headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: link }), redirect: "manual" }).then((buzzResp) => {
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
      const hostname = new URL(url).hostname;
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
        const res = yield fetch(url, { headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: referer }) });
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
      const response = yield fetch(`${domain}/search.html`, { headers: HEADERS });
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
    const response = yield fetch(searchUrl, { headers: HEADERS });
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
    const response = yield fetch(`${domain}/?s=${encodeURIComponent(query)}`, { headers: HEADERS });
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
      const response = yield fetch(pageUrl, { headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: referer || blockUrl }) });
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
          return new URL(href, pageUrl).toString();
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
          const fileResponse = yield fetch(anchor.href, { headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: pageUrl }) });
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
        const urlObj = new URL(mediaUrl);
        const domainObj = new URL(domain);
        urlObj.hostname = domainObj.hostname;
        mediaUrl = urlObj.toString();
      } catch (e) {
      }
    }
    const response = yield fetch(mediaUrl, { headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: `${domain}/` }) });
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
        const volume = range && links.map((link) => providerHttpUrl(link, mediaUrl)).find((link) => link && new URL(link).hostname === new URL(mediaUrl).hostname);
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
module.exports = { getStreams };
