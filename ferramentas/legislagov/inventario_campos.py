"""Inventário dos campos das janelas de cadastro do painel (refino v4, 24/12/2026).
Só abre e fecha as janelas, nada é gravado. Rode contra o servidor LOCAL de teste:
  LG_SENHA_TESTE=<senha de teste> python3 inventario_campos.py   → inventario.json"""
import sys,json; sys.path.insert(0,__import__('os').path.dirname(__import__('os').path.abspath(__file__))); import telas
from playwright.sync_api import sync_playwright
JANELAS = [  # usuário, área, rótulo, como abrir
 ('diretora',None,'Protocolar documento','lgprNovo()'),
 ('diretora',None,'Novo expediente',"document.querySelector('.lgv31-item[data-v31=expedientes]').click(); setTimeout(()=>abrirNovoExpediente(),400)"),
 ('diretora',None,'Nova sessão plenária',"document.querySelector('.lgv31-item[data-v31=plenario]').click(); setTimeout(()=>lgplNova(),400)"),
 ('diretora',None,'Cadastrar norma (livro de leis)',"document.querySelector('.lgv31-item[data-v31=livro]').click(); setTimeout(()=>lgfxNovaLei(),400)"),
 ('diretora',None,'Registrar ofício',"document.querySelector('.lgv31-item[data-v31=oficios]').click(); setTimeout(()=>[...document.querySelectorAll('.view button')].find(b=>b.offsetParent&&/Registrar ofício/.test(b.textContent))?.click(),500)"),
 ('vereadora',None,'Nova propositura (vereador)','lgvrNova()'),
 ('vereadora',None,'Nova emenda impositiva','lgeiNova()'),
 ('ouvidora',None,'Registrar manifestação (Ouvidoria)','lgouNova()'),
 ('pregoeiro','licitacoes','Novo processo de contratação','lglcNovoProcesso()'),
 ('pregoeiro','licitacoes','Novo contrato','lglcNovoContrato()'),
]
JS = r"""()=>{const m=document.getElementById('lgt-modal'); const raiz=!m.hidden?document.getElementById('lgt-modal-box'):[...document.querySelectorAll('.modal-overlay.active,.modal.open,dialog[open]')].find(x=>x.offsetParent);
 if(!raiz) return null; const out=[];
 raiz.querySelectorAll('input,select,textarea').forEach(el=>{ if(el.type==='hidden'||el.type==='search') return;
   const lb=(el.id&&raiz.querySelector('label[for="'+el.id+'"]'))||el.closest('label'); let lab=lb?[...lb.childNodes].filter(n=>n!==el&&!(n.contains&&n.contains(el))).map(n=>n.textContent).join(' '):'';
   lab=(lab||el.getAttribute('aria-label')||el.placeholder||el.name||'').replace(/\s+/g,' ').trim().slice(0,70);
   const t=el.tagName==='SELECT'?'lista':el.tagName==='TEXTAREA'?'texto longo':el.type;
   out.push({campo:lab,tipo:t,obrig:el.required,lista:!!el.getAttribute('list'),valor:el.tagName==='SELECT'?'':(el.type==='checkbox'||el.type==='radio'?(el.checked?'marcado':''):(el.value?'preenchido':'')),visivel:!!el.offsetParent});
 }); return out;}"""
res=[]
with sync_playwright() as p:
    atual=None; b=pg=None
    for lg,area,nome,abrir in JANELAS:
        if lg!=atual:
            if b: b.close()
            b,pg=telas.entrar(p,lg,'claro'); pg.set_viewport_size({'width':1366,'height':900}); pg.on('dialog',lambda d:d.dismiss())
            pg.evaluate("document.getElementById('lgp-escolha')?.remove()"); pg.wait_for_timeout(700); atual=lg
            if area: pg.evaluate(f"window.lgv33TrocarArea&&lgv33TrocarArea('{area}')"); pg.wait_for_timeout(600)
        try:
            pg.evaluate(abrir); pg.wait_for_timeout(1300); c=pg.evaluate(JS)
            res.append({'janela':nome,'usuario':lg,'campos':c or []}); print(nome, len(c or []))
            pg.evaluate("window.lgtFechar&&lgtFechar(); document.querySelectorAll('.modal-overlay.active').forEach(m=>m.classList.remove('active'))"); pg.wait_for_timeout(300)
        except Exception as e: print(nome,'ERRO',str(e)[:120]); res.append({'janela':nome,'usuario':lg,'erro':str(e)[:120]})
    b.close()
json.dump(res,open('inventario.json','w'),ensure_ascii=False,indent=1)
