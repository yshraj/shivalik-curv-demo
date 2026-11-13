import { chromium } from '@playwright/test';
const [,, url, out, n='8'] = process.argv;
const b = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--use-angle=metal','--ignore-gpu-blocklist','--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const net=[];
p.on('response', r=>{ const u=r.url(); if(/\.(glb|gltf|hdr|exr|ktx2|mp4|webm|js)(\?|$)/.test(u)||/three|babylon|gsap|lenis|pixi|spline|unreal|pixel/i.test(u)) net.push(u.slice(0,140)); });
await p.goto(url,{waitUntil:'domcontentloaded',timeout:60000}).catch(e=>console.log('goto',e.message));
await p.waitForTimeout(9000);
const h = await p.evaluate(()=>document.documentElement.scrollHeight);
for (let i=0;i<+n;i++){ await p.evaluate(([i,n])=>scrollTo(0,(document.documentElement.scrollHeight-innerHeight)*i/(n-1)),[i,+n]); await p.waitForTimeout(2500); await p.screenshot({path:`${out}_${i}.png`}); }
console.log('height',h, await p.evaluate(()=>({canvases:document.querySelectorAll('canvas').length, libs:['THREE','gsap','Lenis','BABYLON','PIXI'].filter(k=>window[k]), iframes:[...document.querySelectorAll('iframe')].map(f=>f.src)})));
console.log([...new Set(net)].slice(0,40).join('\n'));
await b.close();
