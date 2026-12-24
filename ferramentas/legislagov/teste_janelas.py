"""Emenda e manifestação: cabem em 1366×768 e 1280×720; e continuam gravando (dados fictícios)."""
import sys; sys.path.insert(0,__import__('os').path.dirname(__import__('os').path.abspath(__file__))); import telas
from playwright.sync_api import sync_playwright
R={}
def ok(n,c,x=''): R[n]=bool(c); print(('ok  ' if c else 'FALHOU ')+n, x)
med="(()=>{const b=document.getElementById('lgt-modal-box');const r=b.getBoundingClientRect();const rod=b.querySelector('.lgt-modal-rod').getBoundingClientRect();return {topo:Math.round(r.top),fim:Math.round(r.bottom),rodape:Math.round(rod.bottom),vh:innerHeight,rolagem:document.getElementById('lgt-modal').scrollHeight>innerHeight+1}})()"
with sync_playwright() as p:
    for lg,abrir,nome in (('vereador2','lgeiNova()','emenda'),('ouvidora','lgouNova()','manifestação')):
        for W,H in ((1366,768),(1280,720),(1024,768),(390,844)):
            b,pg=telas.entrar(p,lg,'claro'); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)[:150])); pg.set_viewport_size({'width':W,'height':H})
            pg.evaluate("document.getElementById('lgp-escolha')?.remove()"); pg.wait_for_timeout(500); pg.evaluate(abrir); pg.wait_for_timeout(800)
            m=pg.evaluate(med)
            if W>=1280: ok(f'{nome} {W}x{H} cabe sem rolar, cabeçalho e botões à vista', not m['rolagem'] and m['topo']>=0 and m['rodape']<=H, str(m))
            else: ok(f'{nome} {W}x{H} botões à vista (rodapé fixo)', pg.evaluate("(()=>{const r=document.querySelector('#lgt-modal-box .lgt-modal-rod').getBoundingClientRect();return r.bottom<=innerHeight+1&&r.top<innerHeight})()"), str(m))
            if W==1366:
                pg.screenshot(path=f'/tmp/janela-{nome}.png')
                if nome=='emenda':
                    pg.evaluate("(()=>{const k='lgei_v1';const d=JSON.parse(localStorage.getItem(k)||'null');if(!d||!d.emendas)return;const n=d.emendas.filter(e=>e.entidade!=='Associação Fictícia de Teste');if(n.length!==d.emendas.length){d.emendas=n;localStorage.setItem(k,JSON.stringify(d))}})()")  # apaga as emendas fictícias de rodadas anteriores, para o saldo não acabar
                    pg.fill('#lgt-modal-box [name=valor]','5000'); pg.fill('#lgt-modal-box [name=entidade]','Associação Fictícia de Teste'); pg.fill('#lgt-modal-box [name=objeto]','Objeto fictício de teste')
                    pg.evaluate("(()=>{const f=document.querySelector('#lgt-modal-box form');const t=f.tipo;const o=[...t.options].find(o=>!/sa[uú]de/i.test(o.text));if(o)t.value=o.value;t.dispatchEvent(new Event('change',{bubbles:true}))})()")
                    antes=pg.evaluate("(JSON.parse(localStorage.getItem('lgei_v1'))||{emendas:[]}).emendas.length")
                    pg.click('#lgt-modal-box .lgt-modal-rod .primario'); pg.wait_for_timeout(900)
                    ok('emenda grava como antes', pg.evaluate("(JSON.parse(localStorage.getItem('lgei_v1'))||{emendas:[]}).emendas.length")==antes+1, pg.evaluate("document.querySelector('#lgt-modal-box .lgt-erro')?.textContent||''"))
                    pg.evaluate("(()=>{const k='lgei_v1';const d=JSON.parse(localStorage.getItem(k)||'null');if(!d||!d.emendas)return;const n=d.emendas.filter(e=>e.entidade!=='Associação Fictícia de Teste');if(n.length!==d.emendas.length){d.emendas=n;localStorage.setItem(k,JSON.stringify(d))}})()")
                else:
                    pg.fill('#lgt-modal-box [name=assunto]','Assunto fictício de teste'); pg.fill('#lgt-modal-box [name=texto]','Relato fictício para teste da janela.')
                    antes=pg.evaluate("(JSON.parse(localStorage.getItem('lgo_v1'))||{itens:[]}).itens.length")
                    pg.click('#lgt-modal-box .lgt-modal-rod .primario'); pg.wait_for_timeout(900)
                    ok('manifestação grava como antes', pg.evaluate("(JSON.parse(localStorage.getItem('lgo_v1'))||{itens:[]}).itens.length")==antes+1)
            ok(f'{nome} {W}x{H} sem erros', not errs, str(errs[:1])); b.close()
print(sum(R.values()),'de',len(R))
