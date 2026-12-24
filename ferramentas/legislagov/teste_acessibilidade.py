"""Fase 6: matriz de telas x larguras (zoom simulado) + verificações WCAG 2.2 AA automáticas (próprias, sem axe)."""
import sys,json; sys.path.insert(0,__import__('os').path.dirname(__import__('os').path.abspath(__file__))); import telas
from playwright.sync_api import sync_playwright
VPS=[(1920,1080,'1920 · 100%'),(1366,768,'1366 · 100%'),(1280,720,'1280 · 100%'),(1366//1.25,768//1.25,'1366 · 125%'),(1366//1.5,768//1.5,'1366 · 150%'),(1280//2,720//2,'1280 · 200%'),(1024,768,'tablet 1024'),(768,1024,'tablet 768'),(390,844,'celular 390'),(360,740,'celular 360')]
TELAS=[('diretora','inicio',None),('diretora','protocolo',None),('diretora','materias',None),('diretora','__modal__','lgprNovo()'),('ouvidora','ouvInicio',None),('pregoeiro','lcInicio',None),('vereadora','verInicio',None)]
CHK=r"""()=>{const vis=e=>{const r=e.getBoundingClientRect();const s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'};
 const raiz=document.getElementById('lgt-modal')&&!document.getElementById('lgt-modal').hidden?document.getElementById('lgt-modal-box'):document.body;
 const lum=c=>{const m=c.match(/[\d.]+/g);if(!m)return null;let [r,g,b,a]=m.map(Number);if(/^color\(/.test(c)){r*=255;g*=255;b*=255;}if(a===0)return null;const f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)};return .2126*f(r)+.7152*f(g)+.0722*f(b)};
 const fundo=e=>{while(e){const c=getComputedStyle(e).backgroundColor;const m=c.match(/[\d.]+/g);if(m&&(m.length<4||+m[3]>.5))return c;e=e.parentElement}return 'rgb(255,255,255)'};
 const p={semNome:[],semRotulo:[],imgSemAlt:[],contraste:[],alvoPequeno:[]};
 raiz.querySelectorAll('button,a[href],[role=button]').forEach(b=>{if(!vis(b))return;const n=(b.getAttribute('aria-label')||b.textContent||b.title||(b.querySelector('img[alt]')||{}).alt||'').trim();if(!n)p.semNome.push(b.outerHTML.slice(0,90));
   const r=b.getBoundingClientRect(); if((r.width<24||r.height<24)&&!b.closest('p,li,td small,.lgsit-det2')&&b.tagName!=='A')p.alvoPequeno.push((n||b.className).slice(0,40)+' '+Math.round(r.width)+'x'+Math.round(r.height))});
 raiz.querySelectorAll('input:not([type=hidden]),select,textarea').forEach(i=>{if(!vis(i))return;const ok=i.getAttribute('aria-label')||i.getAttribute('aria-labelledby')||(i.id&&document.querySelector('label[for="'+i.id+'"]'))||i.closest('label')||i.title;if(!ok)p.semRotulo.push(i.outerHTML.slice(0,90))});
 raiz.querySelectorAll('img').forEach(i=>{if(vis(i)&&!i.hasAttribute('alt'))p.imgSemAlt.push(i.src.split('/').pop().slice(0,40))});
 const vistos=new Set(); raiz.querySelectorAll('h1,h2,h3,p,span,b,small,label,td,th,button,a,li').forEach(e=>{if(!vis(e)||vistos.size>1500)return;const t=[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim();if(!t)return;vistos.add(e);
   const s=getComputedStyle(e);const L1=lum(s.color),L2=lum(fundo(e));if(L1==null||L2==null)return;const op=+s.opacity; if(op<.9)return;const cr=(Math.max(L1,L2)+.05)/(Math.min(L1,L2)+.05);const fs=parseFloat(s.fontSize),bold=+s.fontWeight>=700;const lim=(fs>=24||(fs>=18.66&&bold))?3:4.5;
   if(cr<lim&&!e.closest('[disabled],.bloq,[aria-disabled=true]'))p.contraste.push(t.slice(0,30)+' ('+cr.toFixed(2)+')')});
 const doc=document.documentElement; const hOver=Math.max(doc.scrollWidth,document.body.scrollWidth)-innerWidth;
 return {hOverflow:hOver>2?hOver:0,...Object.fromEntries(Object.entries(p).map(([k,v])=>[k,{n:v.length,ex:[...new Set(v)].slice(0,4)}]))}}"""
out=[]
with sync_playwright() as p:
    atual=None;b=pg=None
    for lg,item,js in TELAS:
        if lg!=atual:
            if b:b.close()
            b,pg=telas.entrar(p,lg,'claro'); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)[:120])); atual=lg
            pg.evaluate("document.getElementById('lgp-escolha')?.remove()"); pg.wait_for_timeout(600)
        for w,h,nome in VPS:
            pg.set_viewport_size({'width':int(w),'height':int(h)}); pg.wait_for_timeout(250)
            if js: pg.evaluate("window.lgtFechar&&lgtFechar()"); pg.evaluate(js)
            else: pg.evaluate(f"(()=>{{const b=document.querySelector('.lgv31-item[data-v31=\"{item}\"]'); b&&b.click()}})()")
            pg.wait_for_timeout(700); r=pg.evaluate(CHK); r.update(usuario=lg,tela=item if not js else 'janela Protocolar',vp=nome,erros=len(errs)); out.append(r)
            if nome in('1280 · 200%','celular 390','1366 · 100%'): pg.screenshot(path=f"/tmp/a11y-{lg}-{item.strip('_')}-{nome.split()[0]}{'-200' if '200' in nome else ''}.png")
    b.close()
json.dump(out,open('a11y.json','w'),ensure_ascii=False,indent=1)
for r in out: print(f"{r['tela'][:18]:18} {r['vp']:13} hOver={r['hOverflow']:<4} semNome={r['semNome']['n']} semRot={r['semRotulo']['n']} img={r['imgSemAlt']['n']} contr={r['contraste']['n']} alvo={r['alvoPequeno']['n']} err={r['erros']}")
