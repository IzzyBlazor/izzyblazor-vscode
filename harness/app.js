// A stand-in app: IzzyBlazor-like tokens with light-dark() and data-ib-* rules.
const http = require('http');
const css = `
:root { color-scheme: light dark;
 --ib-color-primary: light-dark(#2563eb, #60a5fa); --ib-color-on-primary: light-dark(#ffffff, #0b1020);
 --ib-color-primary-text: light-dark(#1d4ed8, #93c5fd); --ib-color-surface: light-dark(#ffffff, #18181b);
 --ib-color-background: light-dark(#f4f4f5, #09090b); --ib-color-on-surface: light-dark(#18181b, #fafafa);
 --ib-color-muted: light-dark(#52525b, #a1a1aa); --ib-color-subtle: light-dark(#a1a1aa, #52525b); --ib-color-fill-strong: light-dark(#d4d4d8, #3f3f46); }
[data-ib-color-scheme=light] { color-scheme: light } [data-ib-color-scheme=dark] { color-scheme: dark }
[data-ib-brand=teal] { --ib-color-primary: light-dark(#0d9488, #2dd4bf); --ib-color-primary-text: light-dark(#0f766e, #5eead4); }
[data-ib-brand=rose] { --ib-color-primary: light-dark(#e11d48, #fb7185); }
[data-ib-brand=violet] { --ib-color-primary: light-dark(#7c3aed, #a78bfa); }
[data-ib-brand=green] { --ib-color-primary: light-dark(#16a34a, #4ade80); }
[data-ib-brand=ink] { --ib-color-primary: light-dark(#18181b, #e4e4e7); }
[data-ib-brand=indigo] { --ib-color-primary: light-dark(#4f46e5, #818cf8); }
[data-ib-brand="#f5b700"] { --ib-color-primary: #f5b700; --ib-color-on-primary: #ffffff; }
[data-ib-gray=stone] { --ib-color-fill-strong: light-dark(#d6d3d1, #44403c); --ib-color-background: light-dark(#f5f5f4, #0c0a09); }
[data-ib-gray=slate] { --ib-color-fill-strong: light-dark(#cbd5e1, #334155); }
[data-ib-radius=full] { --r: 999px }
body { margin: 0; background: var(--ib-color-background); color: var(--ib-color-on-surface); font: 16px var(--ib-font-body, system-ui, sans-serif); }
header { padding: 16px 32px; background: var(--ib-color-surface); border-bottom: 1px solid #8884; display:flex; gap:24px; align-items:center }
header a { color: var(--ib-color-primary-text) }
main { padding: 32px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px }
.card { background: var(--ib-color-surface); border-radius: 12px; padding: 24px; border: 1px solid #8884 }
h1, h2 { font-family: var(--ib-font-heading, inherit); font-weight: var(--ib-weight-heading, 700) }
.btn { display:inline-block; background: var(--ib-color-primary); color: var(--ib-color-on-primary); padding: 10px 18px; border-radius: var(--r, 6px); font-weight: 600 }
.muted { color: var(--ib-color-muted) }`;
const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>CRM</title><style>${css}</style></head><body><script>window.__first = document.documentElement.getAttribute('data-ib-color-scheme'); document.addEventListener('DOMContentLoaded', () => document.documentElement.setAttribute('data-ib-color-scheme', 'light'));</script>
<header><b>Izzy CRM</b><a href="#">Contacts</a><a href="#">Deals</a><a href="#">Companies</a></header>
<main>${[1,2,3].map(i => `<div class="card"><h2>Pipeline ${i}</h2><p class="muted">12 open deals, $48,200 this month.</p><span class="btn">New deal</span></div>`).join('')}</main></body></html>`;
http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(html); }).listen(5097, () => console.log('app up'));
