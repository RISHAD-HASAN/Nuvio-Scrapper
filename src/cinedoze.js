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
      const result=[];
      for(const item of links.slice(0,8)) {
        try {result.push(...(yield cinedozeResolve(item.url,meta+' '+item.title,state,depth+1,seen,type,season,episode,true)));}
        catch(error){cinedozeLog('episode-host',error.message);}
      }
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
    const result=[];
    // Prefer the current public MultiCloud path before slower mirror fallbacks.
    const priority=link=>/multidownload\.[^/]+\/d\//i.test(link)?3:/multicloudlinks\.[^/]+\/view\//i.test(link)?2:0;
    candidates.sort((a,b)=>priority(b)-priority(a));
    for(const next of candidates.slice(0,8)) {
      try{result.push(...(yield cinedozeResolve(next,meta,state,depth+1,seen,type,season,episode,true)));}
      catch(error){cinedozeLog('host-resolve',error.message);}
      if(state.requests>=(state.limit || 36))break;
    }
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
        const releaseBudget={requests:0,limit:40,total:budget};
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
