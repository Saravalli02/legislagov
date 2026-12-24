"""Navegação por teclado, foco visível, janelas e mensagens (24/12/2026)."""
import sys; sys.path.insert(0,__import__('os').path.dirname(__import__('os').path.abspath(__file__))); import telas, os
from playwright.sync_api import sync_playwright
R={}
def ok(n,c,x=''): R[n]=bool(c); print(('ok  ' if c else 'FALHOU ')+n, x)
FOCO="""(()=>{const e=document.activeElement;if(!e||e===document.body)return null;const s=getComputedStyle(e);const vis=(s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>0)||(s.boxShadow&&s.boxShadow!=='none');
 return {tag:e.tagName,id:e.id,nome:(e.getAttribute('aria-label')||e.textContent||e.name||e.placeholder||'').trim().slice(0,30),visivel:!!vis,dentroModal:!!e.closest('#lgt-modal')}})()"""
with sync_playwright() as p:
    BASE=os.environ.get('LG_BASE','http://127.0.0.1:8780')
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':1366,'height':768})
    pg.goto(BASE+'/painel/'); pg.wait_for_timeout(1500)
    seq=[]
    for i in range(14):
        pg.keyboard.press('Tab'); pg.wait_for_timeout(60); f=pg.evaluate(FOCO); seq.append(f)
    nomes=[(x or {}).get('id') or (x or {}).get('nome') for x in seq]
    ok('login: Tab chega no usuário, senha e Entrar', any('login-email' in str(n) or 'login-user' in str(n) for n in nomes) and 'Entrar' in nomes and any('pass' in str(n).lower() or 'senha' in str(n).lower() for n in nomes), str(nomes[:10]))
    ok('login: foco sempre visível', all(x and x['visivel'] for x in seq if x), str([ (x['nome'],x['visivel']) for x in seq if x and not x['visivel']][:4]))
    b.close()
    b2,pg=telas.entrar(p,'diretora','claro'); pg.set_viewport_size({'width':1366,'height':768}); pg.evaluate("document.getElementById('lgp-escolha')?.remove()"); pg.wait_for_timeout(700)
    pg.focus('.lgv31-item[data-v31=protocolo]'); f=pg.evaluate(FOCO); ok('menu: item recebe foco visível', f and f['visivel'], str(f))
    pg.keyboard.press('Enter'); pg.wait_for_timeout(700); ok('menu: Enter abre a tela', pg.evaluate("document.getElementById('view-lgpr')?.offsetParent!==null || !!document.querySelector('.lgpr-grande')"))
    pg.focus('.lgpr-grande'); pg.keyboard.press('Enter'); pg.wait_for_timeout(700)
    f=pg.evaluate(FOCO); ok('janela: abre com o foco dentro', f and f['dentroModal'], str(f))
    fora=0
    for i in range(45):
        pg.keyboard.press('Tab'); pg.wait_for_timeout(25); f=pg.evaluate(FOCO)
        if not (f and f['dentroModal']): fora+=1
    ok('janela: Tab não sai da janela', fora==0, f'{fora} vez(es) fora')
    vis=[]; 
    for i in range(12):
        pg.keyboard.press('Tab'); f=pg.evaluate(FOCO); vis.append(f and f['visivel'])
    ok('janela: foco visível nos campos', all(vis))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    f=pg.evaluate(FOCO); ok('janela: Esc fecha e o foco volta ao botão que abriu', pg.evaluate("document.getElementById('lgt-modal').hidden") and f and 'Protocolar' in f['nome'], str(f))
    ok('janela: tem nome acessível (aria-labelledby)', pg.evaluate("(()=>{const m=document.getElementById('lgt-modal');return m.getAttribute('role')==='dialog'&&m.getAttribute('aria-modal')==='true'&&!!m.getAttribute('aria-labelledby')})()"))
    pg.evaluate("lgtUI.aviso('Teste de mensagem')"); pg.wait_for_timeout(300)
    ok('mensagens: anunciadas ao leitor de tela (role status/alert ou aria-live)', pg.evaluate("[...document.querySelectorAll('[role=status],[role=alert],[aria-live]')].some(e=>/Teste de mensagem/.test(e.textContent))"))
    pg.evaluate("lgtUI.aviso('Erro de teste','erro')"); pg.wait_for_timeout(300)
    ok('mensagens de erro: role=alert', pg.evaluate("[...document.querySelectorAll('[role=alert],[aria-live=assertive]')].some(e=>/Erro de teste/.test(e.textContent))"))
    b2.close()
    b3,pg=telas.entrar(p,'Ricardo','claro'); pg.set_viewport_size({'width':1366,'height':768}); pg.evaluate("document.getElementById('lgp-escolha')?.remove()"); pg.wait_for_timeout(700)
    pg.evaluate("lgcfgAbrir('aparencia')"); pg.wait_for_timeout(400)
    pg.focus('.lgcfg-sw[data-k=contraste]'); antes=pg.get_attribute('.lgcfg-sw[data-k=contraste]','aria-checked'); pg.keyboard.press('Space'); pg.wait_for_timeout(200)
    ok('configurações: switch com Espaço', pg.get_attribute('.lgcfg-sw[data-k=contraste]','aria-checked')!=antes)
    pg.focus('input[type=radio][data-k=fonte][value=normal]'); pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(200)
    ok('configurações: opções com as setas', pg.evaluate("document.querySelector('input[type=radio][data-k=fonte][value=grande]').checked"))
    pg.evaluate("lgcfgAbrir('acessos')"); pg.wait_for_timeout(300); pg.focus('#cf-pessoa input'); pg.keyboard.type('Jo'); pg.keyboard.press('ArrowDown'); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    ok('seletor pesquisável só com teclado', pg.locator('input[type=radio][data-k^="servidor|"]').count()>0)
    ok('seletor pesquisável: combobox com aria-expanded/aria-controls', pg.evaluate("(()=>{const i=document.querySelector('#cf-pessoa input');return i.getAttribute('role')==='combobox'&&i.hasAttribute('aria-controls')&&i.hasAttribute('aria-expanded')})()"))
    pg.evaluate("lgcfgAbrir('aparencia')"); b3.close()
print(sum(R.values()),'de',len(R))
