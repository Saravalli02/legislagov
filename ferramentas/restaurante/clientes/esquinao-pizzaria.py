"""Cardápio inicial da Esquinão Pizzaria e Petiscaria (copiado do cardápio atual dele em 26/12/2026).
Gera o JSON com a configuração e os produtos. Sabores de pizza: lista de exemplo até o dono mandar a dele."""
import json,re,sys,unicodedata,base64,os
LOGO='data:image/png;base64,'+base64.b64encode(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'esquinao-logo-384.png'),'rb').read()).decode()
def slug(t):t=unicodedata.normalize('NFD',t).encode('ascii','ignore').decode().lower();return re.sub(r'[^a-z0-9]+','-',t).strip('-')[:40]
SAL=['Mussarela','Calabresa','Portuguesa','Frango com Catupiry','Marguerita','Quatro Queijos','Bacon','Lombo com Catupiry']
DOC=['Chocolate','Brigadeiro','Prestígio','Banana com Canela','Romeu e Julieta']
def grupo(gid,nome,sab):return {'id':gid,'nome':nome,'tipo':'multipla','obrig':True,'min':1,'max':2,'maior':True,'metade':False,'on':True,
  'opcoes':[{'id':gid+'-'+slug(s),'nome':s,'preco':0,'on':True} for s in sab]}
G={'ag-esq-sal':grupo('ag-esq-sal','Sabores (meio a meio)',SAL),'ag-esq-doc':grupo('ag-esq-doc','Sabores doces (meio a meio)',DOC)}
P=[]
def add(cat,nome,preco,desc='',**k):P.append({'nome':nome,'cat':cat,'preco':preco,'desc':desc,**k})
for nm,pr,f in [('Pizza Grande',64,8),('Pizza Média',56,6),('Pizza Brotinho',44,4)]:add('Pizzas Salgadas',nm,pr,f'Pizza com até 2 sabores e {f} fatias',adGrupos=['ag-esq-sal'],unidade='Pizza')
for nm,pr,f in [('Pizza Doce Grande',60,8),('Pizza Doce Média',52,6),('Pizza Doce Brotinho',44,4)]:add('Pizzas Doces',nm,pr,f'Pizza com até 2 sabores e {f} fatias',adGrupos=['ag-esq-doc'],unidade='Pizza')
for x in [('Amendoim',8,'Com casca e sem casca (salgados)'),('Azeitona',30,'Azeitona'),('Mussarela e Presunto',42,'Mussarela, presunto e azeitona'),('Ovo de Codorna com Salsicha',42,'Ovo de codorna, azeitona e salsicha'),
  ('Porção com 2 Opções',64,'A escolher'),('Salame',50,'Salame e azeitona'),('Tábua de Frios',74,'Salame, presunto, mussarela, palmito, azeitona, ovo de codorna, tomate e salsicha'),('Tábua de Frios (Média)',68,'Salame, presunto, mussarela, palmito, azeitona, ovo de codorna, tomate e salsicha')]:add('Porções Frias',*x)
for x in [('Batata Frita',38,'Adicionais são cobrados à parte'),('Batata Frita (Média)',32,'Adicionais são cobrados à parte'),('Calabresa Acebolada',56,'Calabresa defumada com cebola, torradas e vinagrete'),('Cebola Empanada',28,'Cebola natural fatiada e empanada'),
  ('Filé de Tilápia',78,'Filé de tilápia empanado, cebola natural empanada e molho de alho'),('Filé Mignon na Chapa',120,'Filé mignon na chapa, cebola, torrada, mandioca frita, vinagrete e molho de alho'),('Frango a Passarinho',66,'Pedaços de frango frito e fritas'),
  ('Kibe Frito',56,'Kibe frito recheado de catupiry'),('Mandioca Frita',46,'Mandioca frita'),('Picanha na Chapa',120,'Picanha na chapa, cebola, torrada, mandioca frita, vinagrete e molho de alho')]:add('Porções Quentes',*x)
for x in [('Antarctica 600ml',12),('Heineken 600ml',16),('Heineken Long Neck',10),('Heineken Long Neck Zero',10),('Malzbier (Itaipava) Long Neck',9),('Original 600ml',14),('Skol 600ml',12),('Império Ultra Long Neck',9)]:add('Cervejas',*x)
for x in [('Caipirinha de Limão (pinga)',15),('Caipirinha de Limão (vodka)',18),('Campari (dose)',18),('Cuba',20),('Vinho Seco ou Suave · Garrafa',50),('Vinho Seco ou Suave · Taça',14),('Whisky Johnnie Walker Red Label (dose)',25)]:add('Doses',*x)
for x in [('Água',4),('Água com Gás',4),('Coca-Cola 1 litro (descartável)',10),('Coca-Cola Zero 1 litro',10),('Coca-Cola (lata)',6),('Coca-Cola Zero (lata)',6),('Fanta Laranja (lata)',6),('Fanta Uva (lata)',6),('H2O Limão',8),('H2O Limoneto',8),('Kuat (lata)',6),
  ('Schweppes Citrus (lata)',6),('Schweppes Tônica (lata)',6),('Sprite (lata)',6),('Sprite Zero (lata)',6),('Suco de Laranja 500ml (natural)',8),('Suco Del Valle Uva',7),('Suco Del Valle Pêssego',7),('Copo com Limão e Gelo',2)]:add('Bebidas',*x)
for x in [('Sorvete',7),('Trufa',8),('Cone',12),('Pão de Mel',10),('Big Bombom',12),('Palha Italiana',10),('Queijadinha',13)]:add('Sobremesas',*x)
for x in [('Pão Recheado · Frango com Catupiry',48,'Frango desfiado, catupiry e mussarela'),('Pão Recheado · Calabresa',44,'Calabresa, cebola e mussarela'),('Pão Recheado · Calabresa com Catupiry',48,'Calabresa fatiada, cebola, mussarela e catupiry'),
  ('Pão Recheado · Catupiry',38,'Catupiry cremoso'),('Pão Recheado · Cheddar',38,'Cheddar cremoso'),('Pão Recheado · Chocolate ao Leite',38,'Chocolate ao leite cremoso')]:add('Pão Recheado',*x)
prods={}
for i,p in enumerate(P):
  pid='esq-'+slug(p['cat']+'-'+re.sub(r'^Pizza (Doce )?','',p['nome']))
  assert pid not in prods,pid
  prods[pid]={'codigo':i+1,'barras':'','unidade':p.get('unidade',''),'custo':0,'estoque':10,'estoqueMin':0,'img':'','porKg':False,'pedeObs':False,'obsDica':'',**p}
CATS=['Pizzas Salgadas','Pizzas Doces','Porções Quentes','Porções Frias','Pão Recheado','Sobremesas','Bebidas','Cervejas','Doses']
cfg={'razao':'Esquinão Pizzaria e Petiscaria','logo':LOGO,'segmento':'pizzaria','ordemCats':CATS,'adicionais':{'on':True},'adGrupos':G,
  'cardapio':{'ativo':True,'passos':True,'genericas':True,'ids':list(prods),'tipos':{'retirada':True,'local':False,'entrega':True},'taxa':0,'min':4,'fecha':'23h',
    'pagamentos':['Dinheiro','Crédito','Débito','Pix'],'visual':{'cor':'laranja','tema':'claro'},'whatsapp':'','aviso':''}}
json.dump({'config':cfg,'produtos':prods},open(sys.argv[1] if len(sys.argv)>1 else '/tmp/wz/esq.json','w'),ensure_ascii=False,indent=1)
print(len(prods),'produtos')
