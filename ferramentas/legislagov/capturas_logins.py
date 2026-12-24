"""Capturas individuais dos 11 logins em 1366×768, zoom 100%, num endereço HTTPS que não é 'local'
(login.grsoftware.test → servidor de teste), para mostrar o selo de HTTPS como em produção. API simulada (401)."""
import os, json
from playwright.sync_api import sync_playwright
H='https://login.grsoftware.test:8791'; R='/home/claude/legislagov/assets/gr/'
ALVOS=[('01-legislagov','LegislaGov',H+'/painel/'),('02-central','GR Central',H+'/apps/central/'),('03-criar-conta','Criar conta (GR Comércio)',H+'/apps/central/criar-conta/'),
 ('04-clinicas','GR Saúde (clínicas)',H+'/apps/clinica/'),('05-saude-modelo','GR Saúde (hospital, modelo)',H+'/apps/clinica/modelo/'),('06-rural','GR Rural',H+'/apps/rural/'),
 ('07-email','Painel de e-mails',H+'/apps/email/'),('08-cliente','Área do cliente',H+'/portfolio/cliente/'),('09-atendimento','Atendimento',H+'/portfolio/atendimento/'),
 ('10-aulas','Videoaulas',H+'/apps/gr/aulas/'),('11-comercio','GR Comércio / Restaurante (caixa)',H+'/ferramentas/restaurante/site/index.html')]
def rota_gr(route):
    nome=route.request.url.split('/_gr/')[1].split('?')[0]; f=R+nome
    if os.path.exists(f):
        ct={'js':'application/javascript','css':'text/css','webp':'image/webp','svg':'image/svg+xml','woff':'font/woff','png':'image/png'}[nome.rsplit('.',1)[1]]
        route.fulfill(path=f,headers={'Content-Type':ct,'Access-Control-Allow-Origin':'*'})
    else: route.abort()
J=r"""()=>{const vis=e=>e&&e.offsetParent!==null;const se=document.scrollingElement;
 const internas=[...document.querySelectorAll('.gre-cartao,.auth-card,form')].filter(e=>vis(e)&&e.scrollHeight>e.clientHeight+2&&/(auto|scroll)/.test(getComputedStyle(e).overflowY)).length;
 const redes=[...document.querySelectorAll('.gre-redes a')].filter(vis).map(a=>[a.getAttribute('aria-label')||a.title,a.href,a.target,a.rel]);
 const imgs=[...document.images].filter(i=>vis(i)&&i.naturalWidth).map(i=>{const k=i.getBoundingClientRect();const of=getComputedStyle(i).objectFit;return [i.src.split('/').pop().slice(0,28),(of==='fill'||!of)&&Math.abs((k.width/k.height)-(i.naturalWidth/i.naturalHeight))>0.06]});
 return {cabe:se.scrollHeight<=innerHeight+1,rolagemInterna:internas,selos:[...document.querySelectorAll('.gre-seg')].filter(vis).map(x=>x.textContent.trim()),redes,deformadas:imgs.filter(x=>x[1]).map(x=>x[0]),
   produto:(document.querySelector('.gre-prod b,.gre-prod strong,.gre-prod')||{}).textContent?.trim().slice(0,40)||'',senha:!!document.querySelector('input[type=password]'),
   recuperar:([...document.querySelectorAll('a,button')].filter(vis).find(b=>/esquec|recuperar senha|redefinir/i.test(b.textContent))||document.querySelector('.gre-recuperar')||{}).textContent?.trim().slice(0,70)||''}}"""
out={}
with sync_playwright() as p:
    b=p.chromium.launch(args=['--host-resolver-rules=MAP login.grsoftware.test 127.0.0.1','--no-proxy-server'])
    for arq,nome,url in ALVOS:
        ctx=b.new_context(viewport={'width':1366,'height':768},ignore_https_errors=True,device_scale_factor=1); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)[:120]))
        pg.route('https://grsoftware.com.br/_gr/**',rota_gr)
        pg.route('**/api/**', lambda r: r.fulfill(status=401, content_type='application/json', body='{"erro":"teste"}'))
        pg.goto(url,timeout=20000); pg.wait_for_timeout(2500)
        if 'restaurante' in url: pg.evaluate("document.getElementById('lgLogin')?.remove(); pedirChave()"); pg.wait_for_timeout(1500)
        r=pg.evaluate(J); r['erros']=errs[:2]; out[nome]=r
        pg.screenshot(path=f'logins11/{arq}.png'); ctx.close()
        print(arq.ljust(16), 'cabe' if r['cabe'] else 'ROLA', '| interna', r['rolagemInterna'], '| selos', r['selos'], '| redes', len(r['redes']), '| deform', r['deformadas'], '| rec:', r['recuperar'][:40], r['erros'])
    b.close()
json.dump(out,open('logins11/medidas.json','w'),ensure_ascii=False,indent=1)
