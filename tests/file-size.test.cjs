const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const parser=require('./helpers/nuvio-parser.cjs');
function load(id='4khdhub') {
 const c={module:{exports:{}},console:{log(){},error(){}},require:n=>n==='cheerio-without-node-native'?parser:require(n)};
 vm.createContext(c);vm.runInContext(fs.readFileSync('providers/'+id+'.js','utf8'),c);return c;
}
test('known file size is appended to visible name without changing raw release labels',()=>{
 const c=load(),name='4KHDHub - FSL 2160p | NF WEBRip | HDR | H.265';
 const s=c.providerFinalize([{name,url:'https://cdn.example/video',quality:'2160p',sizeBytes:8*1024**3,behaviorHints:{bingeGroup:'same'}}])[0];
 assert.equal(s.name,'4KHDHub - FSL 2160p | 8 GB | NF WEBRip | HDR | H.265');assert.equal(s.behaviorHints.videoSize,8*1024**3);assert.equal(s.behaviorHints.bingeGroup,'same');assert.equal(s.sizeBytes,undefined);
});
test('missing or invalid size leaves the name unchanged',()=>{
 const c=load();for(const size of [undefined,0,-1,Infinity,NaN,'Unknown','Season pack 20 GB'])assert.equal(c.providerAddSize({name:'1080p',sizeBytes:size}).name,'1080p');
});
test('size presentation is consistent for MB, GB and TB',()=>{
 const c=load();for(const [value,label]of [['400 MB','400 MB'],['1.25 GiB','1.25 GB'],['2 TB','2 TB']])assert.equal(c.providerSizeLabel(c.providerSizeBytes(value)),label);
});
test('file size suffix is not duplicated by repeat finalization',()=>{
 const c=load(),s={name:'Example',url:'https://cdn.example/movie',sizeBytes:1024**3};
 assert.equal(c.providerFinalize(c.providerFinalize([s]))[0].name,'Example | 1 GB');
});
test('resolution sorting remains primary; no file-size quality claims',()=>{
 const c=load(),r=c.providerFinalize([{name:'Small',url:'https://cdn.example/1080',quality:'1080p',sizeBytes:1024**3},{name:'Large',url:'https://cdn.example/480',quality:'480p',sizeBytes:8*1024**3}]);
 assert.equal(r[0].name,'Small | 1 GB');
});
test('Joya season container size is not used as single-episode size',()=>{
 const c=load('joya9tv'),html='<div id="download"><div class="links_table"><table><tbody><tr><td><a href="https://files.example/season">Download</a></td><td><strong class="quality">S01 1080p</strong></td><td></td><td>80 GB</td></tr></tbody></table></div></div>';
 assert.equal(c.joyaRows(html,'https://joya9tv1.com','tv',1)[0].sizeBytes,0);
 assert.equal(c.joyaRows(html,'https://joya9tv1.com','movie',null)[0].sizeBytes,80*1024**3);
});
test('4KHDHub carries per-file bytes into the final visible label',()=>{
 const c=load(),s=c.streamFromLink({source:'Pixeldrain',url:'https://cdn.example/video',meta:{height:1080,title:'Film.WEB-DL.mkv',bytes:3*1024**3}},{});
 assert.match(c.providerFinalize([s])[0].name,/\| 3 GB \| WEB-DL/);
});
