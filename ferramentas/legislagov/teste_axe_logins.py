# Precisa do axe-core: npm install axe-core@4.10.2 numa pasta de trabalho e AXE=<pasta>/node_modules/axe-core/axe.min.js
import os, json
from playwright.sync_api import sync_playwright
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'capturas_logins.py')).read().split('J=r"""')[0].split('from playwright.sync_api import sync_playwright')[1])
AXE=os.environ.get('AXE','axe.min.js')
out={}
with sync_playwright() as p:
    b=p.chromium.launch(args=['--host-resolver-rules=MAP login.grsoftware.test 127.0.0.1'])
    for arq,nome,url in ALVOS:
        ctx=b.new_context(viewport={'width':1366,'height':768},ignore_https_errors=True); pg=ctx.new_page()
        pg.route('https://grsoftware.com.br/_gr/**',rota_gr); pg.route('**/api/**', lambda r: r.fulfill(status=401, content_type='application/json', body='{"erro":"teste"}'))
        pg.goto(url,timeout=20000); pg.wait_for_timeout(2500)
        if 'restaurante' in url: pg.evaluate("document.getElementById('lgLogin')?.remove(); pedirChave()"); pg.wait_for_timeout(1500)
        pg.add_script_tag(path=AXE)
        v=pg.evaluate("""async()=>{const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});return r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,alvo:v.nodes.slice(0,2).map(x=>x.target.join(' ')+' :: '+(x.failureSummary||'').slice(0,90)).join(' ; ')}))}""")
        out[nome]=v; print(arq.ljust(16), [(x['id'],x['impact'],x['n']) for x in v]); ctx.close()
    b.close()
json.dump(out,open('axe-logins.json','w'),ensure_ascii=False,indent=1)
