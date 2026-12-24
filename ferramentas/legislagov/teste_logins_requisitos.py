"""Item 6: conferência dos requisitos de cada tela de entrada da GR."""
import json, os
from playwright.sync_api import sync_playwright
S='https://127.0.0.1:8791'; R='/home/claude/legislagov/assets/gr/'
ALVOS=[('LegislaGov','http://127.0.0.1:8780/painel/'),('GR Central',S+'/apps/central/'),('Criar conta (Comércio)',S+'/apps/central/criar-conta/'),
 ('GR Clínicas',S+'/apps/clinica/'),('GR Saúde (modelo)',S+'/apps/clinica/modelo/'),('GR Rural',S+'/apps/rural/'),('E-mail',S+'/apps/email/'),
 ('Área do cliente',S+'/portfolio/cliente/'),('Atendimento',S+'/portfolio/atendimento/'),('Videoaulas',S+'/apps/gr/aulas/'),('GR Comércio / Restaurante (caixa)',S+'/ferramentas/restaurante/site/index.html')]
OFICIAIS={'instagram':'https://www.instagram.com/grsoftwarebr/','facebook':'https://www.facebook.com/profile.php?id=61597049309067','whatsapp':'https://wa.me/5517997425585','site':'https://grsoftware.com.br/'}
def rota(route):
    nome=route.request.url.split('/_gr/')[1].split('?')[0]; f=R+nome
    if os.path.exists(f):
        ct={'js':'application/javascript','css':'text/css','webp':'image/webp','svg':'image/svg+xml','woff':'font/woff','png':'image/png'}[nome.rsplit('.',1)[1]]
        route.fulfill(path=f,headers={'Content-Type':ct,'Access-Control-Allow-Origin':'*'})
    else: route.abort()
J=r"""()=>{const vis=e=>e&&e.offsetParent!==null;const pw=[...document.querySelectorAll('input[type=password]')].find(vis);
 const raiz=(pw&&(pw.closest('.gre-cartao,form,.auth-card')))||document.body;
 const txt=t=>[...document.querySelectorAll('a,button')].filter(vis).find(b=>t.test(b.textContent));
 const esq=txt(/esquec|recuperar|redefinir/i); const goo=txt(/google/i);
 const redes=[...document.querySelectorAll('.gre-redes a')].filter(vis).map(a=>({h:a.href,n:a.getAttribute('aria-label')||a.title||'',svg:!!a.querySelector('svg,img')}));
 const imgs=[...document.images].filter(i=>vis(i)&&i.naturalWidth).map(i=>{const k=i.getBoundingClientRect();const of=getComputedStyle(i).objectFit;return {src:i.src.split('/').pop().slice(0,30),def:(of==='fill'||!of)&&Math.abs((k.width/k.height)-(i.naturalWidth/i.naturalHeight))>0.06}});
 const selos=[...document.querySelectorAll('.gre-seg')].filter(vis).map(x=>x.textContent.trim());
 const amb=[...document.querySelectorAll('.gre-amb')].filter(vis).map(x=>x.textContent.trim().slice(0,60));
 const rod=document.querySelector('.gre-rodape'); const se=document.scrollingElement;
 const rec=document.querySelector('.gre-recuperar');const em=[...document.images].filter(i=>vis(i)&&/gr-emblema/.test(i.src)).map(i=>{const k=i.getBoundingClientRect();return [Math.round(k.width),Math.round(k.height),i.naturalWidth,i.naturalHeight,getComputedStyle(i).objectFit,i.className||i.parentElement.className]});
 return {recuperar:rec?rec.textContent.slice(0,60):null,emblema:em,senha:!!pw, esqueci:esq?(esq.textContent.trim().slice(0,30)+' → '+(esq.getAttribute('href')||esq.getAttribute('onclick')||'ação')).slice(0,80):null, google:goo?goo.textContent.trim().slice(0,30):null,
   redes, deformadas:imgs.filter(i=>i.def).map(i=>i.src), selos, ambiente:amb, rodapeAltura:rod?Math.round(rod.getBoundingClientRect().height):null, cabe:se.scrollHeight<=innerHeight+1}}"""
out={}
with sync_playwright() as p:
    b=p.chromium.launch()
    for nome,url in ALVOS:
        ctx=b.new_context(viewport={'width':1366,'height':768},ignore_https_errors=True); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)[:120]))
        pg.route('https://grsoftware.com.br/_gr/**',rota)
        if not url.startswith('http://127.0.0.1:8780'): pg.route('**/api/**', lambda r: r.fulfill(status=401, content_type='application/json', body='{"erro":"teste"}'))
        pg.goto(url,timeout=20000); pg.wait_for_timeout(2500)
        if 'restaurante' in url: pg.evaluate("document.getElementById('lgLogin')?.remove(); pedirChave()"); pg.wait_for_timeout(1500)
        r=pg.evaluate(J); r['erros']=errs[:2]
        r['redesOk']=sorted(x['h'] for x in r['redes'])==sorted(OFICIAIS.values()) and all(x['svg'] and x['n'] for x in r['redes'])
        out[nome]=r; ctx.close()
        print(nome.ljust(34), 'cabe' if r['cabe'] else 'ROLA', '| esqueci:', r['esqueci'] or r['recuperar'], r['emblema'] if r['deformadas'] else '', '| google:', r['google'], '| redes ok' if r['redesOk'] else f"| REDES {[x['h'] for x in r['redes']]}", '| selos', r['selos'], '| amb', r['ambiente'], '| deform', r['deformadas'], r['erros'])
    b.close()
json.dump(out,open('aud_login2.json','w'),ensure_ascii=False,indent=1)
