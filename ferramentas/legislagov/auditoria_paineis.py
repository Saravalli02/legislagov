"""Item 5: auditoria visual de todos os painéis (todas as telas de todas as áreas, temas claro e escuro)."""
import sys,json; sys.path.insert(0,__import__('os').path.dirname(__import__('os').path.abspath(__file__))); import telas
from playwright.sync_api import sync_playwright
src=open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)),'teste_acessibilidade.py')).read(); CHK=src.split('CHK=r"""')[1].split('"""')[0]
tema=sys.argv[1] if len(sys.argv)>1 else 'claro'; W,H=(1366,768)
out=[]
with sync_playwright() as p:
    b,pg=telas.entrar(p,'Ricardo',tema); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)[:150])); pg.set_viewport_size({'width':W,'height':H})
    pg.evaluate("document.getElementById('lgp-escolha')?.remove()"); pg.wait_for_timeout(800)
    areas=['procuradoria','legislativo','vereador','transparencia','site','ouvidoria','licitacoes']
    for ar in areas:
        pg.evaluate(f"lgv33TrocarArea('{ar}')"); pg.wait_for_timeout(700)
        itens=pg.evaluate("[...document.querySelectorAll('.lgv31-item[data-v31]')].map(b=>[b.dataset.v31,b.textContent.trim()])")
        grupos=pg.evaluate("document.querySelectorAll('.lgm-g').length"); duo=pg.evaluate("document.querySelectorAll('.lgv31-nav .lgm-f').length")
        for it,nome in itens:
            if it in ('webmail','pncp','atendimentoWa','verTransp'): continue
            n0=len(errs)
            try:
                pg.evaluate(f"document.querySelector('.lgv31-item[data-v31=\"{it}\"]').click()"); pg.wait_for_timeout(650)
                pg.evaluate("window.lgtFechar&&!document.getElementById('lgt-modal').hidden&&lgtFechar()")
                r=pg.evaluate(CHK); r.update(area=ar,item=it,nome=nome,grupos=grupos,duo=duo,erros=errs[n0:],docH=pg.evaluate("document.scrollingElement.scrollHeight"))
            except Exception as e: r={'area':ar,'item':it,'nome':nome,'falha':str(e)[:120]}
            out.append(r)
    b.close()
json.dump(out,open(f'auditoria-{tema}.json','w'),ensure_ascii=False,indent=1)
prob=[r for r in out if r.get('falha') or r.get('erros') or r.get('hOverflow') or any(r.get(k,{}).get('n') for k in ('semNome','semRotulo','imgSemAlt','contraste','alvoPequeno'))]
print(tema, len(out),'telas;', len(prob),'com algum achado')
for r in prob: print(' ',r['area'],r['item'],{k:(r[k]['n'],r[k]['ex'][:2]) for k in ('semNome','semRotulo','imgSemAlt','contraste','alvoPequeno') if r.get(k,{}).get('n')}, 'hOver' if r.get('hOverflow') else '', r.get('erros') or '', r.get('falha',''))
