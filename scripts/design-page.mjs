import {readFileSync} from 'node:fs'
import {marked} from 'marked'

const doc = new URL('../DESIGN.md',import.meta.url)
export function renderDesign(){
  const sections=readFileSync(doc,'utf8').replaceAll('\r','').replaceAll('](public/','](/').split(/^## /m)
  const intro=marked.parse(sections.shift())
  const nav=sections.map((s,i)=>'<a href="#s'+i+'">'+s.split('\n')[0]+'</a>').join('')
  const content=sections.map((s,i)=>'<section id="s'+i+'">'+marked.parse('## '+s)+'</section>').join('')
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>설계 문서 · 오늘의 돌림판</title><link rel="icon" href="/wheel-192.png">
<style>
*{box-sizing:border-box}body{margin:0;background:#fffaf6;color:#282626;font:16px/1.75 system-ui,sans-serif;word-break:keep-all;overflow-wrap:anywhere}
main{max-width:1090px;margin:auto;display:grid;grid-template-columns:185px minmax(0,1fr);gap:34px;padding:44px 24px}
a{color:#b9351c;text-underline-offset:4px}nav{position:sticky;top:32px;align-self:start;display:grid;gap:6px}
nav a{padding:7px 10px;border-radius:9px;font-weight:650;text-decoration:none;font-size:14px;color:#594d47}
nav a:first-child,nav a:hover,nav a:focus-visible{background:#ffeadf;color:#b53519}
h1,h2,h3{line-height:1.3;letter-spacing:-.04em;margin:0 0 16px}h1{font-size:clamp(28px,4vw,42px)}h2{font-size:23px}
h3{margin-top:26px;font-size:17px}section{background:white;margin:22px 0;padding:clamp(16px,3vw,30px);border:1px solid #eedfd7;border-radius:20px;scroll-margin-top:18px}
section:target{border-color:#ef7956}p:last-child{margin-bottom:0}code{font-size:.91em;color:#a6381a;background:#fff3eb;padding:2px 4px;border-radius:4px}
table{border-collapse:collapse;width:100%;font-size:14px;text-align:left}td,th{padding:10px 8px;border-bottom:1px solid #eee4de;vertical-align:top}th{background:#fff3ec}td:first-child{font-weight:600}
img{display:block;width:100%;height:auto;border-radius:12px}pre{overflow:auto;background:#fff3eb;padding:12px;border-radius:10px}pre code{padding:0}
ol{padding-left:22px}li{margin:7px 0}li::marker{color:#c74827;font-weight:bold}
.flow{display:flex;gap:9px;align-items:center;margin:14px 0;justify-content:center;color:#d94b27}
.flow div{flex:1;align-self:stretch;text-align:center;border-radius:12px;background:#fff1e8;color:#933118;font-weight:750;padding:14px 4px}
.flow small{display:block;font-weight:400;color:#634d41}.flow div:last-child{background:#322d2b;color:white}.flow div:last-child small{color:#ffe2cc}
@media(max-width:760px){p:has(>a>img){overflow-x:auto}img{width:820px;max-width:none}main{display:block;padding:16px}nav{display:flex;overflow:auto;background:#fffaf6;top:0;padding:8px 0;margin-bottom:18px}nav a{white-space:nowrap}section{scroll-margin-top:64px}.flow{flex-direction:column;gap:4px}.flow b{transform:rotate(90deg)}td,th{padding:8px 4px}table{table-layout:fixed;font-size:13px}}
</style></head><body><main><nav aria-label="문서 목차"><a href="/">← 방 선택</a>${nav}</nav><article>${intro}${content}</article></main></body></html>`
}

export function designPage(){
  return {
    name:'design-document',
    configureServer(server){
      server.middlewares.use((req,res,next)=>{
        if(!/^\/design\/?$/.test(req.url.split('?')[0]))return next()
        res.setHeader('Content-Type','text/html; charset=utf-8')
        res.end(renderDesign())
      })
    },
    generateBundle(){this.emitFile({type:'asset',fileName:'design.html',source:renderDesign()})}
  }
}
