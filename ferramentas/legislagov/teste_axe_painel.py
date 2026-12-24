# Precisa do axe-core: npm install axe-core@4.10.2 numa pasta de trabalho e AXE=<pasta>/node_modules/axe-core/axe.min.js
"""Item 4: axe-core 4.10 (WCAG 2.0/2.1/2.2 A e AA) nas telas do painel, janelas e logins."""
import sys,json,os; sys.path.insert(0,__import__('os').path.dirname(__import__('os').path.abspath(__file__))); import telas
from playwright.sync_api import sync_playwright
AXE=os.environ.get('AXE',os.environ.get('AXE','axe.min.js'))
TAGS=['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']
def rodar(pg,ctx='document'):
    if not pg.evaluate("!!window.axe"): pg.add_script_tag(path=AXE)
    return pg.evaluate("""async(c)=>{const r=await axe.run(c==='modal'?document.getElementById('lgt-modal-box'):document,{runOnly:{type:'tag',values:%s},resultTypes:['violations']});
      return r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,alvo:v.nodes.slice(0,3).map(x=>x.target.join(' ')).join(' ; ')}))}"""%json.dumps(TAGS), ctx)
PAINEL=[('Ricardo','legislativo',['inicio','protocolo','materias','prazos','sessoes','plenario','comissoes','expedientes','oficios','eiPainel','relatorios','admin','trilha','configuracoes']),
        ('procuradora',None,['procMesa','procPareceres']),('vereadora',None,['verInicio','verProposituras','verSessoes']),('ouvidora',None,['ouvInicio','ouvManif']),('pregoeiro','licitacoes',['lcInicio','lcContratos'])]
JANELAS=[('diretora','lgprNovo()','Protocolar documento'),('vereador2','lgeiNova()','Nova emenda'),('ouvidora','lgouNova()','Registrar manifestação'),('pregoeiro',"lgv33TrocarArea('licitacoes');lglcNovoContrato()",'Novo contrato'),('Ricardo',"lgcfgAbrir('emendas')",'Central de configurações · emendas')]
out=[]
with sync_playwright() as p:
    for lg,area,itens in PAINEL:
        b,pg=telas.entrar(p,lg,'claro'); pg.set_viewport_size({'width':1366,'height':768}); pg.evaluate("document.getElementById('lgp-escolha')?.remove()"); pg.wait_for_timeout(700)
        if area: pg.evaluate(f"lgv33TrocarArea('{area}')"); pg.wait_for_timeout(500)
        for it in itens:
            pg.evaluate(f"document.querySelector('.lgv31-item[data-v31=\"{it}\"]')?.click()"); pg.wait_for_timeout(700)
            out.append({'tela':f'{lg}:{it}','v':rodar(pg)})
        b.close()
    for lg,js,nome in JANELAS:
        b,pg=telas.entrar(p,lg,'claro'); pg.set_viewport_size({'width':1366,'height':768}); pg.evaluate("document.getElementById('lgp-escolha')?.remove()"); pg.wait_for_timeout(700)
        pg.evaluate(js); pg.wait_for_timeout(900)
        out.append({'tela':'janela: '+nome,'v':rodar(pg,'modal' if 'Central' not in nome else 'document')}); b.close()
json.dump(out,open('axe-painel.json','w'),ensure_ascii=False,indent=1)
from collections import Counter
c=Counter(); imp={}
for t in out:
    for v in t['v']: c[v['id']]+=v['n']; imp[v['id']]=v['impact']
print(len(out),'telas/janelas;', sum(1 for t in out if t['v']),'com violação')
for k,n in c.most_common(): print(f'  {k:32} {imp[k]:9} {n} nó(s)')
