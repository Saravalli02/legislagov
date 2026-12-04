#!/usr/bin/env python3
"""Teste da impressão do caixa do comércio (restaurante, açougue, barbearia, garçom).
Abre o caixa num Chrome sem tela, troca o QZ Tray por um falso que guarda o que seria impresso
e confere se o recibo de venda e o pedido da cozinha saem com o texto certo (térmica ESC/POS).
Uso: python3 ferramentas/testes/teste_impressao.py [caminho-do-chrome]"""
import http.server, os, socketserver, sys, threading
from playwright.sync_api import sync_playwright

SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "restaurante", "site")
FALSO = """
window.__prints=[];
window.qz={websocket:{isActive:()=>true,connect:async()=>true},security:{setCertificatePromise(){},setSignatureAlgorithm(){},setSignaturePromise(){}},
 configs:{create:(n,o)=>({n,o})},print:async(c,d)=>{window.__prints.push(d[0].data)},printers:{find:async()=>['POS-80'],getDefault:async()=>'POS-80'}};
localStorage.setItem('lg-qzimp','POS-80');localStorage.setItem('lg-qztipo','termica');localStorage.setItem('lg-bob','80');
"""
TESTE = """async()=>{
 const v={id:'v1',data:new Date().toISOString(),mesa:'5',garcom:'Ze',itens:[{pid:'p1',nome:'Picanha na chapa',qtd:1,preco:89.9},{pid:'p2',nome:'Coca-Cola 2L',qtd:2,preco:14}],total:117.9,pagamento:'Credito',parcelas:3,recebido:117.9};
 const r1=await enviarDireto(cupomVenda(v));
 const r2=await enviarDireto(ticketPedido({num:7,mesa:'5',itens:[{nome:'Porcao de fritas',qtd:1,obs:'sem sal'}]}));
 return {r1,r2,saidas:__prints.map(b=>atob(b))}}"""


class Pasta(http.server.SimpleHTTPRequestHandler):
    def guess_type(self, path):
        return "text/html; charset=utf-8" if "." not in os.path.basename(path) else super().guess_type(path)
    def log_message(self, *a):
        pass


def main():
    chrome = sys.argv[1] if len(sys.argv) > 1 else None
    os.chdir(SITE)
    srv = socketserver.TCPServer(("127.0.0.1", 0), Pasta)
    porta = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    falhas = []
    with sync_playwright() as p:
        b = p.chromium.launch(**({"executable_path": chrome} if chrome else {}))
        for pagina in ("index.html", "acougue", "barbearia", "garcom"):
            pg = b.new_page()
            erros = []
            pg.on("pageerror", lambda e: erros.append(str(e)))
            pg.route("**/api/**", lambda r: r.fulfill(status=401, body='{"erro":"login"}', content_type="application/json"))
            pg.route("https://**", lambda r: r.fulfill(body="", content_type="application/javascript"))
            pg.add_init_script(FALSO)
            pg.goto(f"http://127.0.0.1:{porta}/{pagina}")
            pg.wait_for_timeout(2500)
            r = pg.evaluate(TESTE)
            txt = "\n".join(r["saidas"])
            ok = r["r1"] and r["r2"] and "RECIBO DE VENDA" in txt and "PEDIDO No 7" in txt and "Picanha" in txt and "[object" not in txt
            print(("✅ " if ok else "❌ ") + pagina + (": impressão OK" if ok else f": impressão com problema {r} {erros[:3]}"))
            if not ok:
                falhas.append(pagina)
            pg.close()
        b.close()
    srv.shutdown()
    return 1 if falhas else 0


if __name__ == "__main__":
    sys.exit(main())
