const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const parser=require('./helpers/nuvio-parser.cjs');
function load(route,id='4khdhub') {
 const calls=[];const c={module:{exports:{}},console:{log(){},error(){}},require:n=>n==='cheerio-without-node-native'?parser:require(n),fetch:(url,opts={})=>{
  calls.push({url:String(url),opts});const r=route(String(url),opts);
  return Promise.resolve({ok:(r.status||200)<400,status:r.status||200,url:r.url || String(url),headers:r.headers || {},body:r.stream,
   text:r.text || (()=>Promise.resolve(r.body || ''))});
 }};vm.createContext(c);vm.runInContext(fs.readFileSync('providers/'+id+'.js','utf8'),c);c.calls=calls;return c;
}
test('media GET response body is never read as text or JSON',async()=>{
 let read=0,cancel=0;const c=load(()=>({headers:{'Content-Type':'video/matroska'},text:()=>{read++;throw Error('Must not download');},stream:{cancel:()=>{cancel++;}}}));
 const r=await c.providerFetch('https://cdn.example/movie');assert.equal(r.media,true);assert.equal(read,0);assert.equal(cancel,1);await assert.rejects(r.text(),/Refusing/);await assert.rejects(r.json(),/Refusing/);
});
test('HEAD responses never invoke the body reader',async()=>{
 const c=load(()=>({text:()=>{throw Error('Must not read HEAD');}}));assert.equal(await(await c.providerFetch('https://example.com',{method:'HEAD'})).text(),'');
});
test('oversized non-media response body is not buffered',async()=>{
 const c=load(()=>({headers:{'content-length':'90000000','content-type':'application/octet-stream'},text:()=>{throw Error('Must not read huge file');}}));
 const r=await c.providerFetch('https://example.com/file');assert.equal(r.bodyOmitted,true);await assert.rejects(r.text(),/oversized/);
});
test('Pixeldrain canonical conversion preserves signed query parameters',()=>{
 const c=load(()=>({}));assert.equal(c.providerPixelUrl('https://pixeldrain.com/u/aBc123?download&token=x%2By'),'https://pixeldrain.com/api/file/aBc123?download&token=x%2By');
 assert.equal(c.providerPixelUrl('https://pixeldrain.com/api/file/aBc123?token=abc'),'https://pixeldrain.com/api/file/aBc123?token=abc');
 assert.equal(c.providerPixelUrl('https://pixeldrain.com/l/listId'),null);assert.equal(c.providerPixelUrl('https://pixeldrain.com/api/file/aBc123/info'),null);
});
test('Pixeldrain HEAD confirms video and filename without GET',async()=>{
 const c=load((url,opts)=>{assert.equal(url,'https://pixeldrain.com/api/file/abc123');assert.equal(opts.method,'HEAD');return {headers:{'content-type':'application/octet-stream','content-disposition':'attachment; filename="Film.1080p.NF.WEBRip.mkv"'}};});
 const r=await c.providerResolveVideo('https://pixeldrain.com/u/abc123','https://hubcloud.example');assert.equal(r.length,1);assert.match(r[0].fileName,/NF.WEBRip/);assert.equal(c.calls.length,1);
});
test('Pixeldrain rate limits are omitted, not returned as video',async()=>{
 const c=load(()=>({status:429}));const r=await c.providerResolveVideo('https://pixeldrain.com/u/abc123');assert.equal(r.length,0);assert.ok(c.calls.every(x=>x.opts.method==='HEAD'));
});
test('10Gbps manual redirects unwrap encoded target while preserving signatures',async()=>{
 const media='https://video.example/movie?token=a%2Bb&sig=abc123';
 const c=load((url,opts)=>{
  if(url==='https://gpdl.example/start')return {status:302,headers:{Location:'https://wrapper.example/dl.php?link='+encodeURIComponent(media)}};
  if(url.includes('wrapper.example'))return {headers:{'content-type':'text/html'},body:'<div>Generating link</div>'};
  assert.equal(url,media);assert.equal(opts.method,'HEAD');return {headers:{'content-type':'video/mp4'}};
 });
 const r=await c.providerResolveVideo('https://gpdl.example/start','https://hubcloud.example');assert.equal(r.length,1);assert.equal(r[0].url,media);assert.ok(r[0].headers.Referer.startsWith('https://wrapper.example'));
});
test('followed response URL supplies link parameter, not obsolete request URL',async()=>{
 const c=load((url,opts)=>{
  if(url.startsWith('https://video.example'))return {headers:{'content-type':'video/mp4'}};
  return {url:'https://wrapper.example/dl.php?link=https://video.example/file?token=abc&sig=def',headers:{'content-type':'text/html'},body:'<p>Generated link</p>'};
 });
 const r=await c.providerResolveVideo('https://gpdl.example/start');assert.equal(r[0].url,'https://video.example/file?token=abc&sig=def');
});
test('HTML masquerading as an MKV filename is not accepted',async()=>{
 const c=load(()=>({headers:{'content-type':'text/html'},body:'<h1>File unavailable</h1>'}));assert.equal((await c.providerResolveVideo('https://cdn.example/movie.mkv')).length,0);
});
test('GET fallback detects media without buffering when HEAD is forbidden',async()=>{
 const c=load((url,opts)=>opts.method==='HEAD'?{status:403}:{headers:{'content-type':'video/mp4'},text:()=>{throw Error('No body reads');}});
 assert.equal((await c.providerResolveVideo('https://cdn.example/signed')).length,1);
});
test('resolver redirect loops terminate',async()=>{
 const c=load(()=>({status:302,headers:{location:'https://loop.example/start'}}));assert.equal((await c.providerResolveVideo('https://loop.example/start')).length,0);assert.equal(c.calls.length,1);
});
test('4KHDHub resolves PixelServer and 10Gbps buttons instead of returning landing pages',async()=>{
 const c=load((url,opts)=>{
  if(url==='https://hubcloud.example/drive/abc')return {body:'<div class="card-header">Film.1080p.NF.WEBRip.H265.mkv</div><a href="https://pixeldrain.com/u/abc123">PixelServer</a><a href="https://gpdl.example/start">Download [Server : 10Gbps]</a>'};
  if(url.startsWith('https://pixeldrain.com/api/file/'))return {headers:{'content-type':'video/matroska'}};
  if(url==='https://gpdl.example/start')return {status:302,headers:{location:'https://cdn.example/signed?token=a%2Bb'}};
  return {headers:{'content-type':'video/mp4'}};
 });
 const r=await c.extractHubCloud('https://hubcloud.example/drive/abc',{height:1080,title:'Film WEBRip'});assert.equal(r.length,2);
 assert.ok(r.some(x=>x.url==='https://pixeldrain.com/api/file/abc123'));assert.ok(r.some(x=>x.url==='https://cdn.example/signed?token=a%2Bb'));
 const s=c.streamFromLink(r[1],{height:1080});assert.ok(s.headers.Referer);assert.match(s.name,/WEBRip/);
});
test('HDHub4u Pixeldrain extractor no longer returns failed landing links',async()=>{
 const c=load(()=>({status:404}),'hdhub4u');assert.equal((await c.pixelDrainExtractor('https://pixeldrain.com/u/dead123')).length,0);
});
