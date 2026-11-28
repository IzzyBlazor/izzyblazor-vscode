process.env.NUGET_PACKAGES='/tmp/nuget';
const Module=require('module');const o=Module._load;Module._load=function(r,...a){if(r==='vscode')return{};return o.call(this,r,...a)};
const s=require('/home/claude/izzy-vscode/out/themeSample.js');
(async()=>{const css=await s.findLibraryCss({izzyVersion:'0.1.0-alpha.30'});console.log(css);const srv=await s.startSampleServer(css);console.log(srv.url);require('fs').writeFileSync('/tmp/sample.url',srv.url);})();
