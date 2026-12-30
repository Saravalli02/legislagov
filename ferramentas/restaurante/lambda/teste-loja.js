const L=require('./index.js');const E=require('../clientes/quitanda-exemplo.json');const DB={},PV={};const now=Date.now();
const base=cli=>({cli,async get(c,i){return DB[c+'/'+i]||null},async put(it,ver){DB[it.col+'/'+it.id]={...it,ts:Date.now()};return true},
  async privGet(k){return PV[cli+'|'+k]?JSON.parse(PV[cli+'|'+k]):null},async privPut(k,o){PV[cli+'|'+k]=JSON.stringify(o)},async privPutNovo(k,o){if(PV[cli+'|'+k])return false;PV[cli+'|'+k]=JSON.stringify(o);return true},async since(){return{items:[],more:false}}});
DB['config/geral']={col:'config',id:'geral',ver:1,ts:now,data:E.config};
for(const[k,v]of Object.entries(E.produtos))DB['produtos/'+k]={col:'produtos',id:k,ver:1,ts:now,data:v};
DB['estado/atual']={col:'estado',id:'atual',ver:1,ts:now,data:{seq:0}};
global.fetch=async()=>{const r={ok:true,ativo:true,tipo:'restaurante',ajustes:{bloq:[],delModo:'entrega'}};return{status:200,ok:true,json:async()=>r,text:async()=>JSON.stringify(r),headers:{get:()=>'application/json'}}};
const H=L.mk(base),ev=(m,p,b,tok)=>({version:'2.0',rawPath:'/api'+p,headers:{host:'restaurante.grsoftware.com.br',...(tok?{authorization:'Bearer '+tok}:{})},queryStringParameters:{c:'quitanda-da-roca'},body:b?JSON.stringify({c:'quitanda-da-roca',...b}):undefined,requestContext:{http:{method:m,sourceIp:'8.8.8.8'}}});
const sh=(t,r)=>console.log(t,r.statusCode,String(r.body).slice(0,220));
(async()=>{
 sh('cad cpf ruim',await H(ev('POST','/loja/cadastro',{nome:'Ana Souza',cpf:'11111111111',email:'ana@x.com',fone:'17991112222',endereco:'Rua A, 10, Centro',senha:'123456'})));
 sh('cad',await H(ev('POST','/loja/cadastro',{nome:'Ana Souza',cpf:'52998224725',email:'Ana@X.com',fone:'17991112222',endereco:'Rua A, 10, Centro',ref:'Cond. Verde, bloco 2',senha:'123456'})));
 sh('cad dup',await H(ev('POST','/loja/cadastro',{nome:'Ana Souza',cpf:'52998224725',email:'ana@x.com',fone:'17991112222',endereco:'Rua A, 10, Centro',senha:'123456'})));
 sh('entrar sem confirmar',await H(ev('POST','/loja/entrar',{usuario:'ana@x.com',senha:'123456'})));
 const tok=Object.keys(PV).find(k=>k.includes('contaT|')).split('contaT|')[1];
 const c=await H(ev('POST','/loja/confirmar',{tok}));sh('confirmar',c);
 const r=await H(ev('POST','/loja/entrar',{usuario:'529.982.247-25',senha:'123456'}));sh('entrar cpf',r);const T=JSON.parse(r.body).token;
 sh('senha errada',await H(ev('POST','/loja/entrar',{usuario:'ana@x.com',senha:'xxx'})));
 sh('eu',await H(ev('GET','/loja/eu',null,T)));
 sh('assinar sem login',await H(ev('POST','/pedido',{nome:'Ana',fone:'17991112222',tipo:'entrega',endereco:'Rua A, 10',pagamento:'Crédito',itens:[{id:'qr-plano-premium',qtd:1}]})));
 sh('assinar',await H(ev('POST','/pedido',{nome:'Ana',fone:'17991112222',tipo:'entrega',endereco:'Rua A, 10',pagamento:'Crédito',itens:[{id:'qr-plano-premium',qtd:1}]},T)));
 sh('eu2',await H(ev('GET','/loja/eu',null,T)));
 sh('avulso nao ativa',await H(ev('POST','/pedido',{nome:'Ana',fone:'17991112222',tipo:'entrega',endereco:'Rua A, 10',pagamento:'Pix',itens:[{id:'qr-ovos-caipira',qtd:1}]},T)));
 // marca ativa direto (simula painel)
 const id=JSON.parse(r.body).conta.id,k='quitanda-da-roca|conta|'+id,x=JSON.parse(PV[k]);x.assin.situacao='ativa';x.assin.pagoAte='2099-01-31';PV[k]=JSON.stringify(x);
 sh('avulso assinante',await H(ev('POST','/pedido',{nome:'Ana',fone:'17991112222',tipo:'entrega',endereco:'Rua A, 10',pagamento:'Pix',itens:[{id:'qr-ovos-caipira',qtd:1}]},T)));
 console.log('idx',PV['quitanda-da-roca|contas|idx']);
 sh('avulso sem login',await H(ev('POST','/pedido',{nome:'Ana',fone:'17991112222',tipo:'entrega',endereco:'Rua A, 10',pagamento:'Pix',itens:[{id:'qr-ovos-caipira',qtd:1}]})));
 const ms=Object.keys(DB).filter(k=>k.startsWith('mesas/d-'));console.log('qst',ms.map(k=>DB[k].data.qst));
 // painel: 1º entregue (vira venda q-), 2º separando, 3º cancelado (apagado)
 DB['vendas/q-'+ms[0].slice(6)]={col:'vendas',id:'q-'+ms[0].slice(6),data:{data:new Date().toISOString()}};delete DB[ms[0]];DB[ms[1]].data.qst='separando';DB[ms[2]]={...DB[ms[2]],del:true,data:null};
 const pr=await H(ev('GET','/loja/pedidos',null,T));const P=JSON.parse(pr.body).pedidos;console.log('pedidos',pr.statusCode,P.map(o=>o.num+':'+o.sit).join(' '));
 sh('pedidos sem login',await H(ev('GET','/loja/pedidos')));
 // região, preço de assinante, junto com a próxima cesta, pedido de pausa, limite de vagas
 const cfg=DB['config/geral'].data;cfg.cardapio.regioes=[{nome:'Centro',taxa:6,gratis:100},{nome:'Zona Norte',taxa:12}];
 const pov=DB['produtos/qr-ovos-caipira'].data;pov.prAss=15;
 const pl=DB['produtos/qr-plano-premium'].data;pl.cesta={tipo:'fixa',entrega:'semanal',semana:4,cobranca:'mensal',limite:1,itens:[{pid:'qr-ovos-caipira',q:1}]};
 L._limpa&&L._limpa();
 const cx=await H(ev('GET','/cardapio'));const CD=JSON.parse(cx.body);console.log('regioes',CD.regioes.length,'prAss',CD.produtos.find(p=>p.id==='qr-ovos-caipira').prAss,'cesta',JSON.stringify(CD.produtos.find(p=>p.id==='qr-plano-premium').cesta));
 const T2=JSON.parse((await H(ev('POST','/loja/entrar',{usuario:'ana@x.com',senha:'123456'}))).body).token;
 sh('sem regiao',await H(ev('POST','/pedido',{nome:'Ana',fone:'17991112222',tipo:'entrega',endereco:'Rua A, 10',pagamento:'Pix',itens:[{id:'qr-ovos-caipira',qtd:1}]},T2)));
 sh('junto (assinante)',await H(ev('POST','/pedido',{nome:'Ana',fone:'17991112222',tipo:'entrega',endereco:'Rua A, 10',regiao:'Zona Norte',junto:'2027-01-05',pagamento:'Pix',itens:[{id:'qr-ovos-caipira',qtd:2}]},T2)));
 sh('solicitar pausa',await H(ev('POST','/loja/solicitar',{tipo:'pausa',obs:'viagem em janeiro'},T2)));
 console.log('idx sol',JSON.stringify(Object.values(JSON.parse(PV['quitanda-da-roca|contas|idx']))[0].sol));
})();
