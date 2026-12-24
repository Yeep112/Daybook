const {webkit}=require("playwright"),http=require("http"),fs=require("fs"),path=require("path");
const T={".html":"text/html",".js":"text/javascript",".css":"text/css",".webmanifest":"application/json",".png":"image/png"};
const serve=(root)=>new Promise(ok=>{const s=http.createServer((q,r)=>{let p=q.url.split("?")[0];if(p==="/")p="/index.html";const f=path.join(root,p);if(!fs.existsSync(f)){r.writeHead(404);return r.end();}r.writeHead(200,{"content-type":T[path.extname(f)]||"text/plain"});r.end(fs.readFileSync(f));}).listen(0,"127.0.0.1",()=>ok(s));});
const PAGES=["#/day","#/todos","#/journal","#/samples","#/book","#/settings"];
(async()=>{
 const dirs={new:"docs",old:"old/docs"};
 const cases=[["old",{look:"cute",theme:"dark",tone:"sakura",text:"xl"}],["new",{look:"cute",theme:"dark",tone:"sakura",text:"xl"}],["new",{look:"cute"}],["new",{look:"gem"}],["new",{look:"gem",text:"xl"}],["new",{look:"gem",theme:"dark",tone:"sky"}],["new",{look:"book",text:"xl"}],["new",{look:"gem",mix:1}]];
 for(const [d,pref] of cases){
  const s=await serve(dirs[d]),base=`http://127.0.0.1:${s.address().port}/`;let out=[];
  for(let run=0;run<4;run++){
   const b=await webkit.launch(),c=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:3,hasTouch:true,isMobile:true,locale:"zh-TW"}),p=await c.newPage();let dead="";p.on("crash",()=>{dead="CRASH"});
   let at="";try{await p.goto(base+"?demo");await p.waitForSelector("html[data-ready]");
    await p.evaluate(()=>{location.hash="#/settings"});await p.waitForTimeout(150);
    for(const k of ["look","tone","theme","text"])if(pref[k]){at="click "+k;await p.click(`[data-v="${pref[k]}"]`,{timeout:4000});await p.waitForTimeout(60);}
    for(let i=0;i<14;i++)for(const h of PAGES){at=i+h;if(pref.mix&&h==="#/settings"){await p.evaluate(()=>{location.hash="#/settings"});await p.waitForTimeout(60);await p.click(`[data-v="${["gem","book","cute"][i%3]}"]`,{timeout:4000});}else await p.evaluate(h=>{location.hash=h},h);await p.waitForTimeout(40);await p.evaluate(()=>document.documentElement.scrollWidth);if(i%5===0)await p.screenshot();}
    out.push("ok");}catch(e){out.push((dead||"ERR")+" "+at+" "+String(e.message).split("\n")[0].slice(0,70));}
   await b.close().catch(()=>{});}
  console.log("PROBE",d,JSON.stringify(pref),out.join(" | "));s.close();}
})();
