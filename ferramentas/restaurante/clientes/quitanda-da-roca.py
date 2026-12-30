"""Quitanda da Vó Nena (antes Quitanda da Roça; dono Juan; site quitandavonena.com.br) — loja de assinatura de cestas. Catálogo de EXEMPLO (29/12/2026): o Juan troca nomes, itens e preços."""
import json,re,sys,unicodedata,base64,os
D=os.path.dirname(os.path.abspath(__file__))
LOGO='data:image/png;base64,'+base64.b64encode(open(os.path.join(D,'vonena-logo-512.png'),'rb').read()).decode()
def slug(t):t=unicodedata.normalize('NFD',t).encode('ascii','ignore').decode().lower();return re.sub(r'[^a-z0-9]+','-',t).strip('-')[:40]
P=[]
def add(cat,nome,preco,desc='',**k):P.append({'nome':nome,'cat':cat,'preco':preco,'desc':desc,**k})
PL='Planos de assinatura'
add(PL,'Plano Básico',129,'2 cestas no mês (dia 5 e dia 20); 6 itens por cesta entre frutas, legumes e verduras; Para 1 a 2 pessoas; Entrega grátis nos avulsos',plano=True,unidade='')
add(PL,'Plano Premium',199,'2 cestas no mês (dia 5 e dia 20); 10 itens por cesta + 1 dúzia de ovos caipira; Para 3 a 4 pessoas; Entrega grátis nos avulsos',plano=True,unidade='')
add(PL,'Plano Ultra',289,'2 cestas no mês (dia 5 e dia 20); 14 itens por cesta + ovos caipira, queijo fresco e couve caipira; Para famílias; Entrega grátis nos avulsos',plano=True,unidade='')
CA='Cestas avulsas'
add(CA,'Cesta Pequena',74,'6 itens entre frutas, legumes e verduras (sem assinatura)')
add(CA,'Cesta Média',112,'10 itens + 1 dúzia de ovos caipira (sem assinatura)')
add(CA,'Cesta Grande',159,'14 itens + ovos caipira, queijo fresco e couve caipira (sem assinatura)')
OL='Ovos, leite e queijo'
add(OL,'Ovos caipira',18,'Dúzia, de galinha solta',unidade='dúzia');add(OL,'Queijo fresco',28,'Feito na roça',unidade='500 g');add(OL,'Leite fresco',8,'',unidade='1 litro')
HF='Frutas, legumes e verduras'
for x in [('Couve caipira',5,'maço'),('Alface',4,'pé'),('Banana',9,'dúzia'),('Laranja',10,'dúzia'),('Tomate',9,'kg'),('Cenoura',7,'kg')]:add(HF,x[0],x[1],'',unidade=x[2])
EM='Da roça'
add(EM,'Linguiça caseira',38,'Feita na roça',unidade='kg')
IMG={CA:'https://cdn.creativeclaw.co/u/73c2a5e0/images/c4e1f512-53d5-4c03-945b-3b6cecf9b88a.jpg',
  OL:'https://cdn.creativeclaw.co/u/73c2a5e0/images/8edca441-2750-4e73-91c4-cef0593f2ef8.jpg',
  HF:'https://cdn.creativeclaw.co/u/73c2a5e0/images/82420535-eb0d-4957-8a1a-a22902040495.jpg',
  EM:'https://cdn.creativeclaw.co/u/73c2a5e0/images/72acf30f-e842-49c0-b263-0678ae4dd123.jpg'}
CAPA='https://grsoftware.com.br/quitanda/capa.jpg'
for p in P:
  if p['cat'] in IMG:p['img']=IMG[p['cat']]
prods={}
for i,p in enumerate(P):
  pid='qr-'+slug(p['nome']);assert pid not in prods
  prods[pid]={'codigo':i+1,'barras':'','custo':0,'estoque':'','estoqueMin':0,'porKg':False,'pedeObs':False,'obsDica':'','unidade':'',**p}
CATS=[PL,CA,OL,HF,EM]
cfg={'razao':'Quitanda da Vó Nena','logo':LOGO,'segmento':'hortifruti','ordemCats':CATS,
  'cardapio':{'ativo':True,'capa':CAPA,'semCaixa':True,'genericas':True,'ids':list(prods),'tipos':{'retirada':False,'local':False,'entrega':True},'taxa':8,'min':0,
    'pagamentos':['Crédito','Pix'],'visual':{'cor':'verde','tema':'claro'},'whatsapp':'','aviso':'',
    'assinatura':{'on':True,'entregas':[5,20],'pagaAte':1,'pagaMax':3,'frase':'Sua feira na porta de casa','regiao':'','sobre':'Somos a Quitanda da Vó Nena: frutas, legumes e verduras fresquinhos, ovos caipira, queijo fresco, couve caipira e leite da roça, entregues na porta da sua casa. Você assina um plano, a gente monta a cesta e leva até você duas vezes por mês.'}}}
json.dump({'config':cfg,'produtos':prods},open(sys.argv[1] if len(sys.argv)>1 else '/tmp/wz/qr.json','w'),ensure_ascii=False,indent=1)
print(len(prods),'produtos')
