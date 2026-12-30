const L=require('./index.js');const E=require('../clientes/quitanda-exemplo.json');const DB={},PV={};const now=Date.now();
const base=cli=>({cli,async get(c,i){return DB[c+'/'+i]||null},async put(it,ver){DB[it.col+'/'+it.id]={...it,ts:Date.now()};return true},
  async privGet(k){return PV[cli+'|'+k]?JSON.parse(PV[cli+'|'+k]):null},async privPut(k,o){PV[cli+'|'+k]=JSON.stringify(o)},async privPutNovo(k,o){if(PV[cli+'|'+k])return false;PV[cli+'|'+k]=JSON.stringify(o);return true},async since(){return{items:[],more:false}}});
DB['config/geral']={col:'config',id:'geral',ver:1,ts:now,data:E.config};
for(const[k,v]of Object.entries(E.produtos))DB['produtos/'+k]={col:'produtos',id:k,ver:1,ts:now,data:v};
DB['estado/atual']={col:'estado',id:'atual',ver:1,ts:now,data:{seq:0}};
global.fetch=async()=>{const r={ok:true,ativo:true,tipo:'restaurante',ajustes:{bloq:[],delModo:'entrega'}};return{status:200,ok:true,json:async()=>r,text:async()=>JSON.stringify(r),headers:{get:()=>'application/json'}}};
global.MPPAG={};global.MENUS=null;const f0=global.fetch;global.fetch=async(u,o)=>{u=String(u);const R=(st,d)=>({status:st,ok:st<300,json:async()=>d,text:async()=>JSON.stringify(d),headers:{get:()=>'application/json'}});
  if(u.includes('mercadopago.com/users/me'))return R(o.headers.authorization.includes('BOM')?200:401,{nickname:'QUITANDAJUAN'});
  if(u.includes('/checkout/preferences')){const bd=JSON.parse(o.body);global.ULTPREF=bd;return R(201,{id:'pref-'+bd.external_reference,init_point:'https://mp.test/checkout?r='+encodeURIComponent(bd.external_reference)})}
  if(u.includes('/v1/payments/'))return R(MPPAG[u.split('/').pop()]?200:404,MPPAG[u.split('/').pop()]||{});
  const r=await f0(u,o);if(u.includes('rest/sessao')){const b=await r.json();b.cliente='quitanda-da-roca';if(global.MENUS)b.menus=global.MENUS;return R(200,b)}return r};
const H=L.mk(base),evP=(m,p,b,t)=>{const x=ev(m,p,b);x.headers['x-lg-token']=t;return x},ev=(m,p,b,tok)=>({version:'2.0',rawPath:'/api'+p,headers:{host:'restaurante.grsoftware.com.br',...(tok?{authorization:'Bearer '+tok}:{})},queryStringParameters:{c:'quitanda-da-roca'},body:b?JSON.stringify({c:'quitanda-da-roca',...b}):undefined,requestContext:{http:{method:m,sourceIp:'8.8.8.8'}}});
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
 // ---- recuperar a senha
 sh('esqueci',await H(ev('POST','/loja/esqueci',{usuario:'ana@x.com'})));const rk=Object.keys(PV).find(k=>k.includes('contaR|')).split('contaR|')[1];
 sh('nova senha curta',await H(ev('POST','/loja/nova-senha',{tok:rk,senha:'12'})));sh('nova senha',await H(ev('POST','/loja/nova-senha',{tok:rk,senha:'nova1234'})));
 sh('link usado',await H(ev('POST','/loja/nova-senha',{tok:rk,senha:'outra123'})));sh('entrar nova',await H(ev('POST','/loja/entrar',{usuario:'ana@x.com',senha:'nova1234'})));
 sh('esqueci inexistente',await H(ev('POST','/loja/esqueci',{usuario:'ninguem@x.com'})));
 // ---- permissões por tela (sessão do painel com menus limitados)
 global.MENUS=['qent'];sh('entregador → assinantes',await H(evP('GET','/loja-adm/contas',null,'tok-painel-1')));
 sh('entregador → config',await H(evP('PUT','/doc/config/geral',{ver:1,data:{}},'tok-painel-1')));
 global.MENUS=['assinantes'];sh('atendimento → assinantes',await H(evP('GET','/loja-adm/contas',null,'tok-painel-2')));sh('atendimento → mp',await H(evP('POST','/loja-adm/mp',{on:true},'tok-painel-2')));
 global.MENUS=null;
 // ---- Mercado Pago
 sh('mp token ruim',await H(evP('POST','/loja-adm/mp',{token:'APP_USR-RUIM-000000000000000000000000',on:true},'tok-painel-3')));
 sh('mp ligar',await H(evP('POST','/loja-adm/mp',{token:'TEST-BOM-0000000000000000000000000000',on:true},'tok-painel-3')));
 console.log('token não sai no GET',JSON.stringify(JSON.parse((await H(evP('GET','/loja-adm/mp',null,'tok-painel-3'))).body)));
 const T3=JSON.parse((await H(ev('POST','/loja/entrar',{usuario:'ana@x.com',senha:'nova1234'}))).body).token;
 const pp=await H(ev('POST','/pedido',{nome:'Ana',fone:'17991112222',tipo:'entrega',endereco:'Rua A, 10',regiao:'Centro',pagamento:'Pix',itens:[{id:'qr-ovos-caipira',qtd:1}]},T3));sh('pedido com mp',pp);
 const mid=Object.keys(DB).filter(k=>k.startsWith('mesas/')&&DB[k].data&&DB[k].data.mpPref).pop().slice(6);
 MPPAG['111111']={status:'approved',external_reference:'ped|'+mid,transaction_amount:1,payment_type_id:'pix'};sh('aviso valor menor',await H(ev('POST','/mp/aviso',{type:'payment',data:{id:'111111'}})));console.log('pago?',!!DB['mesas/'+mid].data.pago);
 MPPAG['222222']={status:'approved',external_reference:'ped|'+mid,transaction_amount:999,payment_type_id:'pix'};await H(ev('POST','/mp/aviso',{type:'payment',data:{id:'222222'}}));console.log('pago depois do aviso certo?',!!DB['mesas/'+mid].data.pago);
 MPPAG['333333']={status:'pending',external_reference:'ped|xx',transaction_amount:5};sh('aviso pendente',await H(ev('POST','/mp/aviso',{type:'payment',data:{id:'333333'}})));sh('aviso falso',await H(ev('POST','/mp/aviso',{type:'payment',data:{id:'999999'}})));
 {const kk=Object.keys(PV).find(k=>k.startsWith('quitanda-da-roca|conta|u')),xx=JSON.parse(PV[kk]);xx.assin.pagoAte='2026-11-30';xx.assin.situacao='atrasada';PV[kk]=JSON.stringify(xx)}
 const ap=await H(ev('POST','/loja/pagar',{},T3));sh('pagar assinatura',ap);const ref=decodeURIComponent(JSON.parse(ap.body).pagar||'').split('r=')[1]||'';
 if(ref){MPPAG['444444']={status:'approved',external_reference:ref,transaction_amount:199,payment_type_id:'credit_card'};await H(ev('POST','/mp/aviso',{type:'payment',data:{id:'444444'}}));
   console.log('conta depois',JSON.stringify(JSON.parse(PV[Object.keys(PV).find(k=>k.startsWith('quitanda-da-roca|conta|u'))]).assin).slice(0,140));console.log('venda da assinatura',Object.keys(DB).filter(k=>k.startsWith('vendas/qa-')).join(','));await H(ev('POST','/mp/aviso',{type:'payment',data:{id:'444444'}}));console.log('repetido não duplica',Object.keys(DB).filter(k=>k.startsWith('vendas/qa-')).length)}
 console.log('idx sol',JSON.stringify(Object.values(JSON.parse(PV['quitanda-da-roca|contas|idx']))[0].sol));
})();
