const COLS=new Set(['produtos','mesas','vendas','movimentos','fila','estado','config','clientes','reservas','gastos','sorteios','participantes','cupons','cozinha','agenda']);
const J=(c,b)=>({statusCode:c,headers:{'content-type':'application/json','cache-control':'no-store'},body:JSON.stringify(b)});
const C=process.env.CENTRAL||'https://central.legislagov.com.br/api/central/';
const post=async(p,b)=>{const r=await fetch(C+p,{method:'POST',headers:{'content-type':'application/json','x-lg':'1'},body:JSON.stringify(b),signal:AbortSignal.timeout(4000)});return{s:r.status,b:await r.json().catch(()=>({}))}};
// Base única do comércio (restaurante e açougue): cada cliente da Central tem os próprios dados.
// O primeiro cliente (restaurante-1, Casa Saravalli) continua nas chaves antigas; os outros usam "cliente|coleção/id".
const LEGADO='restaurante-1',CLI_RE=/^[a-z0-9-]{1,60}$/;
const SES=new Map();
// ---- garçom: entra com nome + PIN cadastrados no caixa (Ajustes › Garçons). Token assinado, sem usuário da Central.
const CR=require('crypto'),hm=x=>CR.createHmac('sha256',process.env.KEY||'lg').update(x).digest('base64url');
const pinH=(cli,gid,pin)=>hm('pin|'+cli+'|'+gid+'|'+pin).slice(0,16);
const gTok=o=>{const p=Buffer.from(JSON.stringify(o)).toString('base64url');return 'g.'+p+'.'+hm(p)};
const gLer=t=>{const a=String(t).split('.');if(a.length!==3||hm(a[1])!==a[2])return null;try{return JSON.parse(Buffer.from(a[1],'base64url').toString())}catch(x){return null}};
// ---- certificado próprio (autoassinado) para o QZ Tray: gerado no próprio Lambda, a chave nunca sai da Amazon
const asn=(t,b)=>{const l=b.length,len=l<128?Buffer.from([l]):l<256?Buffer.from([0x81,l]):Buffer.from([0x82,l>>8,l&255]);return Buffer.concat([Buffer.from([t]),len,b])};
const aSeq=(...x)=>asn(0x30,Buffer.concat(x)),aSet=(...x)=>asn(0x31,Buffer.concat(x));
const aOid=s=>{const p=s.split('.').map(Number),o=[40*p[0]+p[1]];for(const n of p.slice(2)){const t=[];let v=n;do{t.unshift(v&127);v>>=7}while(v);for(let i=0;i<t.length-1;i++)t[i]|=128;o.push(...t)}return asn(6,Buffer.from(o))};
const aUtf=s=>asn(0x0c,Buffer.from(s,'utf8')),aNull=()=>Buffer.from([5,0]);
const aUtc=d=>{const z=n=>String(n).padStart(2,'0');return asn(0x17,Buffer.from(z(d.getUTCFullYear()%100)+z(d.getUTCMonth()+1)+z(d.getUTCDate())+z(d.getUTCHours())+z(d.getUTCMinutes())+z(d.getUTCSeconds())+'Z'))};
const novoCertQz=()=>{const {privateKey,publicKey}=CR.generateKeyPairSync('rsa',{modulusLength:2048});
  const nome=aSeq(aSet(aSeq(aOid('2.5.4.6'),asn(0x13,Buffer.from('BR')))),aSet(aSeq(aOid('2.5.4.10'),aUtf('GR Software'))),aSet(aSeq(aOid('2.5.4.3'),aUtf('GR Software - Impressao'))));
  const alg=aSeq(aOid('1.2.840.113549.1.1.11'),aNull()),ser=CR.randomBytes(8);ser[0]&=0x7f;
  const agora=new Date(Date.now()-86400000),fim=new Date(Date.UTC(2045,11,31));
  const bc=asn(0xa3,aSeq(aSeq(aOid('2.5.29.19'),asn(1,Buffer.from([0xff])),asn(4,aSeq(asn(1,Buffer.from([0xff])))))));
  const tbs=aSeq(asn(0xa0,asn(2,Buffer.from([2]))),asn(2,ser),alg,nome,aSeq(aUtc(agora),aUtc(fim)),nome,publicKey.export({type:'spki',format:'der'}),bc);
  const sig=CR.sign('sha256',tbs,privateKey),der=aSeq(tbs,alg,asn(3,Buffer.concat([Buffer.from([0]),sig])));
  return {cert:'-----BEGIN CERTIFICATE-----\n'+der.toString('base64').match(/.{1,64}/g).join('\n')+'\n-----END CERTIFICATE-----\n',chave:privateKey.export({type:'pkcs8',format:'pem'})}};
const QZK=new Map();
const qzCert=async st=>{const m=QZK.get('x');if(m)return m;let x=await st.privGet('qz|cert');
  if(!x){const n=novoCertQz();if(await st.privPutNovo('qz|cert',n))x=n;else x=await st.privGet('qz|cert')}
  QZK.set('x',x);return x};
const ATV=new Map();
const cliAtivo=async cli=>{const c=ATV.get(cli),n=Date.now();if(c&&n-c.t<15000)return c.v;
  try{const r=await post('rest/ativo',{cliente:cli});const v=r.s===200&&r.b.ok?{ativo:!!r.b.ativo,tipo:r.b.tipo==='acougue'?'acougue':'restaurante',whatsapp:r.b.whatsapp===undefined?true:!!r.b.whatsapp,atend:r.b.atend&&Array.isArray(r.b.atend.dias)?r.b.atend:null,aj:r.b.ajustes&&typeof r.b.ajustes==='object'?r.b.ajustes:null}:(c?c.v:null);
    if(v)ATV.set(cli,{t:n,v});return v}catch(x){return c?c.v:null}};
/* horário de atendimento (24/12/2026), definido na GR Central. null = sem horário; true/false = dentro/fora agora (hora de Brasília) */
const atJan=(a,d)=>{const h=a.h&&a.h[d];return Array.isArray(h)&&h.length===2?h:[a.ini,a.fim]};
const atendAgora=a=>{if(!a||!a.dias||!a.dias.length||!a.ini||!a.fim)return null;
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
  const d=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(p.weekday),m=(+p.hour%24)*60+(+p.minute),hm=x=>{const[h,mi]=String(x).split(':');return +h*60+ +mi},y=(d+6)%7;
  if(a.dias.includes(d)){const[i0,f0]=atJan(a,d).map(hm);if(f0>i0?m>=i0&&m<f0:m>=i0)return true}
  if(a.dias.includes(y)){const[i1,f1]=atJan(a,y).map(hm);if(f1<=i1&&m<f1)return true}
  return false};
const ATD_D=['domingo','segunda','terça','quarta','quinta','sexta','sábado'];
const atendTxt=a=>{if(!a||!a.dias||!a.dias.length)return '';const h=x=>{const[a1,b1]=String(x).split(':');return +a1+'h'+(b1&&b1!=='00'?b1:'')},lista=l=>l.length>1?l.slice(0,-1).join(', ')+' e '+l[l.length-1]:l[0];
  const g={};for(const d of [...a.dias].sort()){const[i,f]=atJan(a,d),k=i+'-'+f;(g[k]=g[k]||[]).push(ATD_D[d])}
  return Object.entries(g).map(([k,ds])=>{const[i,f]=k.split('-');return lista(ds)+', das '+h(i)+' às '+h(f)}).join('; ')};
const garcons=async st=>{const g=await doc(st,'config','geral');return ((g&&g.data&&g.data.garcons)||[]).filter(x=>x&&x.id&&x.nome)};
const sessao=async(t,base)=>{if(!t)return{v:0};const c=SES.get(t),n=Date.now();if(c&&n-c.t<15000)return c.s;
  if(String(t).startsWith('g.')){const o=gLer(t);if(!o||!CLI_RE.test(o.cli||'')||o.exp<n)return{v:0};
    const gs=await garcons(base(o.cli)),x=gs.find(y=>y.id===o.gid);if(!x||x.bloqueado||pinH(o.cli,o.gid,String(x.pin||''))!==o.ph)return{v:0};
    const a=await cliAtivo(o.cli);const s=!a?{v:3}:{v:a.ativo?1:2,cli:o.cli,tipo:a.tipo,nome:x.nome,garcom:true};
    if(SES.size>500)SES.clear();if(s.v!==3)SES.set(t,{t:n,s});return s}
  try{const r=await post('rest/sessao',{token:t});
    const s=r.s!==200?(c?c.s:{v:3}):!r.b.ok?{v:0}:{v:r.b.ativo?1:2,cli:CLI_RE.test(r.b.cliente||'')?r.b.cliente:LEGADO,tipo:r.b.tipo==='acougue'?'acougue':'restaurante',nome:r.b.nome||'',gr:!!r.b.gr,menus:Array.isArray(r.b.menus)&&r.b.menus.length?r.b.menus:null};
    if(SES.size>500)SES.clear();SES.set(t,{t:n,s});return s}
  catch(e){return c?c.s:{v:3}}};
// ---- cardápio digital (público, sem login): lê só o que o restaurante marcou para o cardápio
const pubM=new Map(),ipM=new Map();
const doc=async(st,c,i)=>{const x=await st.get(c,i);return x&&!x.del?x:null};
// ---- adicionais e complementos (grupos em config.geral.adGrupos; produto liga em adGrupos). Preço sempre calculado aqui, nunca o que vem do aparelho.
const adR2=n=>Math.round(n*100)/100;
const adPub=(c,p)=>{if(!(c.adicionais&&c.adicionais.on)||p.porKg)return [];const G=c.adGrupos||{};
  return (p.adGrupos||[]).map(id=>G[id]).filter(g=>g&&g.on!==false).map(g=>{const un=g.tipo==='unica',mn=un?(g.obrig?1:0):Math.max(g.obrig?1:0,+g.min||0),mx=un?1:(+g.max>0?+g.max:99);
    return {id:String(g.id),nome:String(g.nome||''),tipo:un?'unica':'multipla',min:mn,max:mx,maior:!un&&!!g.maior,metade:!!g.metade,opcoes:(g.opcoes||[]).filter(o=>o&&o.on!==false&&o.nome).map(o=>({id:String(o.id),nome:String(o.nome),preco:Math.max(0,adR2(+o.preco||0)),tira:!!o.tira,...(o.desc?{desc:String(o.desc).slice(0,160)}:{})}))}}).filter(g=>g.opcoes.length)};
// valida a escolha do cliente: devolve {ad,adx,obs} ou {erro}
const adValida=(p,sel)=>{const gs=p.ad||[];if(!gs.length)return{ad:[],adx:0,obs:''};sel=sel&&typeof sel==='object'?sel:{};const ad=[];let ex=0;
  for(const g of gs){const ids=[...new Set((Array.isArray(sel[g.id])?sel[g.id]:[]).map(String))],ops=ids.map(id=>{const me=g.metade&&id.endsWith('~m'),o=g.opcoes.find(x=>x.id===(me?id.slice(0,-2):id));return o&&(me?{...o,nome:o.nome+' (\u00bd metade)',preco:adR2(o.preco/2),m:1}:o)});
    if(ops.some(o=>!o))return{erro:'Uma opção de "'+g.nome+'" acabou de mudar. Atualize a página e escolha de novo.'};
    if(ops.length<g.min||ops.length>g.max)return{erro:'Escolha as opções de "'+g.nome+'" de '+p.nome+'.'};
    const mx=g.maior?Math.max(0,...ops.map(o=>o.preco)):null;let usou=false;
    for(const o of ops){let pr=o.preco;if(mx!=null){pr=!usou&&pr===mx?(usou=true,pr):0}ex+=pr;ad.push({g:g.nome,n:o.nome,p:pr,...(o.m?{m:1}:{})})}}
  return{ad,adx:adR2(ex),obs:ad.map(x=>x.n).join(', ')}};
/* Ajustes que a GR Central libera ou bloqueia por comércio (ct_clientes.ajustes). O bloqueio vale no servidor, não só na tela.
   bloq: categorias/itens que o cliente NÃO vê nem altera. Sem configuração: tipo do comércio, parte técnica do WhatsApp e licença ficam com a GR. */
const AJ_PAD=['tipo','waTec','licenca'];
const AJ_K={tipo:['segmento'],agenda:['agenda'],taxas:['taxas'],garcons:['garcons'],mesas:['mesas','mesaAlerta'],sorteio:['sorteio'],fidelidade:['fidelidade'],servico:['servico'],cozinha:['cozinha'],nfce:['nfce'],adicionais:['adicionais','adGrupos'],cardapio:['cardapio','categorias','ordemCats','catsExtra'],clientes:['usaClientes','pix'],whats:['whatsapp'],logo:['logo'],recibo:['razao','cnpj','endereco','fone'],codigos:['codLivre'],waRobo:['whatsapp.ativo','whatsapp.sobre'],waSaud:['whatsapp.boas']};
const ajVal=(o,k)=>k.split('.').reduce((x,p)=>x==null?undefined:x[p],o);
const ajBloq=a=>new Set(a&&Array.isArray(a.bloq)?a.bloq:AJ_PAD);
const ajModo=a=>a&&['retirada','entrega','ambos'].includes(a.delModo)?a.delModo:'';
const cardapio=async st=>{const pub=pubM.get(st.cli)||{t:0,v:null};if(pub.v&&Date.now()-pub.t<20000)return pub.v;
  const g=await doc(st,'config','geral'),c=(g&&g.data)||{},cd=c.cardapio||{};
  const ids=(cd.ids||[]).slice(0,300);
  const ps=(await Promise.all(ids.map(id=>doc(st,'produtos',id)))).filter(x=>x&&x.data).map(x=>({...x.data,id:x.id}));
  /* limite de assinantes por plano (30/12/2026): conta quem está ativo ou aguardando pagamento */
  if(ps.some(p=>p.plano&&p.cesta&&+p.cesta.limite>0)){const ix=(await st.privGet('contas|idx'))||{},oc={};Object.values(ix).forEach(o=>{if(o.pid&&['ativa','aguardando pagamento','atrasada','pausada'].includes(o.sit))oc[o.pid]=(oc[o.pid]||0)+1});ps.forEach(p=>{if(p.plano&&p.cesta)p.cesta={...p.cesta,ocupadas:oc[p.id]||0}})}
  const e=await doc(st,'estado','atual'),ed=(e&&e.data)||{},mv=ed.movId?await doc(st,'movimentos',ed.movId):null;
  const ag=(await cliAtivo(st.cli)||{}).atend,noHor=atendAgora(ag),ativo=cd.ativo!==false,aberto=ativo&&noHor!==false&&(!!cd.semCaixa||!!(mv&&mv.data&&!mv.data.fechamento));   /* semCaixa: loja por encomenda/assinatura aceita pedido sem caixa aberto (29/12/2026) */
  const v={ordemCats:Array.isArray(c.ordemCats)?c.ordemCats.slice(0,80).map(String):[],loja:{nome:c.razao||'Restaurante',logo:c.logo||'',capa:/^https:\/\//.test(cd.capa||'')||(/^data:image\/(jpeg|png|webp);base64,/.test(cd.capa||'')&&String(cd.capa).length<400000)?cd.capa:'',fone:c.fone||'',endereco:c.endereco||'',whatsapp:cd.whatsapp||''},ativo,aberto,genericas:cd.genericas!==false,passos:!!cd.passos,assin:cd.assinatura&&cd.assinatura.on?{entregas:(Array.isArray(cd.assinatura.entregas)?cd.assinatura.entregas:[5,20]).map(Number).filter(n=>n>=1&&n<=28).slice(0,4),pagaAte:+cd.assinatura.pagaAte||1,pagaMax:+cd.assinatura.pagaMax||3,frase:String(cd.assinatura.frase||'').slice(0,120),sobre:String(cd.assinatura.sobre||'').slice(0,1200),regiao:String(cd.assinatura.regiao||'').slice(0,120)}:null,
    mp:!!(await mpCred(st)),
    tipos:((t,md)=>md==='retirada'?{...t,entrega:false}:md==='entrega'?{...t,retirada:false,local:false,entrega:true}:t)(cd.tipos||{retirada:true,local:true,entrega:false},ajModo((await cliAtivo(st.cli)||{}).aj)),taxa:+cd.taxa||0,pagamentos:cd.pagamentos||['Pix','Crédito','Débito','Dinheiro'],aviso:cd.aviso||(noHor===false?'Estamos fechados agora. Horário de atendimento: '+atendTxt(ag)+'.':''),horario:cd.horario||atendTxt(ag),foraHorario:noHor===false,fecha:cd.fecha||'',min:+cd.min||0,visual:{cor:(cd.visual&&cd.visual.cor)||'vermelho',tema:(cd.visual&&cd.visual.tema)||'auto'},
    regioes:(Array.isArray(cd.regioes)?cd.regioes:[]).filter(r=>r&&r.nome).slice(0,60).map(r=>({nome:String(r.nome).slice(0,60),taxa:Math.max(0,+r.taxa||0),gratis:Math.max(0,+r.gratis||0)})),
    produtos:ps.filter(p=>!(p.plano&&p.cesta&&p.cesta.ativo===false)).map(p=>({id:p.id,nome:p.nome,unidade:p.unidade||'',cat:p.cat||'Outros',preco:+p.preco||0,custo:+p.custo||0,desc:p.desc||'',img:p.img||'',...(p.imgIlu?{imgIlu:true}:{}),
      esgotado:!(p.estoque===''||p.estoque==null)&&+p.estoque<=0,ad:adPub(c,p),...(p.plano?{plano:true,cesta:cestaPub(p,ps)}:{}),...(+p.prAss>0&&+p.prAss<+p.preco?{prAss:+p.prAss}:{})}))};
  if(pubM.size>200)pubM.clear();pubM.set(st.cli,{t:Date.now(),v});return v};
const pedido=async(st,e,b)=>{
  const ip=(e.requestContext.http&&e.requestContext.http.sourceIp)||'?',now=Date.now(),l=(ipM.get(ip)||[]).filter(t=>now-t<600000);
  if(l.length>=6)return J(429,{erro:'Muitos pedidos seguidos deste aparelho. Espere alguns minutos.'});
  pubM.delete(st.cli);const v=await cardapio(st);
  if(!v.aberto)return J(409,{erro:'O restaurante não está recebendo pedidos agora.'});
  const tipo=['retirada','local','entrega'].includes(b.tipo)&&v.tipos[b.tipo]?b.tipo:'';
  if(!tipo)return J(400,{erro:'Escolha se vai retirar, comer no local ou receber em casa.'});
  const nome=String(b.nome||'').trim().slice(0,60),fone=String(b.fone||'').replace(/\D/g,'').slice(0,13),end=String(b.endereco||'').trim().slice(0,160);
  if(nome.length<2)return J(400,{erro:'Escreva seu nome.'});
  if(fone.length<10)return J(400,{erro:'Escreva seu WhatsApp com DDD.'});
  if(tipo==='entrega'&&end.length<5)return J(400,{erro:'Escreva o endereço de entrega.'});
  const pag=v.pagamentos.includes(b.pagamento)?b.pagamento:'';if(!pag)return J(400,{erro:'Escolha a forma de pagamento.'});
  const mp=new Map(v.produtos.map(p=>[p.id,p])),its=[];
  const lt=v.assin?lTokLer(String((e.headers||{}).authorization||'').replace(/^Bearer\s+/i,'')):null,lc=lt&&lt.c===st.cli?await st.privGet('conta|'+lt.i):null,lAt=!!(lc&&lAssinAtiva(lc.assin));
  for(const x of (Array.isArray(b.itens)?b.itens:[]).slice(0,40)){const p=mp.get(String(x.id)),q=Math.floor(+x.qtd);
    if(!p||p.esgotado||!(q>=1&&q<=50))return J(400,{erro:'Algum item acabou de sair do cardápio. Atualize a página e tente de novo.'});
    const a=adValida(p,x.ad);if(a.erro)return J(400,{erro:a.erro});const pr=adR2((lAt&&p.prAss?p.prAss:p.preco)+a.adx);
    const it=its.find(i=>i.pid===p.id&&(i.obs||'')===a.obs&&i.preco===pr);if(it)it.qtd+=q;else its.push({pid:p.id,nome:p.nome+(p.unidade?' '+p.unidade:''),preco:pr,custo:p.custo,qtd:q,...(a.ad.length?{obs:a.obs,ad:a.ad,adx:a.adx,pb:p.preco}:{})})}
  if(!its.length)return J(400,{erro:'Escolha pelo menos um item.'});
  {const sub=its.reduce((a,i)=>a+(+i.preco||0)*(+i.qtd||0),0);if(v.min>0&&sub+1e-9<v.min)return J(400,{erro:'O pedido mínimo é de R$ '+v.min.toFixed(2).replace('.',',')+'.'})}
  /* assinatura (29/12/2026): plano vai 1 por pedido e quem assina não paga a taxa de entrega */
  const pls=its.filter(i=>(mp.get(i.pid)||{}).plano);pls.forEach(i=>{i.qtd=1});
  {const cheio=pls.find(i=>{const q=mp.get(i.pid);return q&&q.cesta&&q.cesta.vagas===0&&!(lc&&lc.assin&&lc.assin.pid===i.pid)});if(cheio)return J(409,{erro:'As vagas do '+cheio.nome+' estão esgotadas no momento.'})}
  if(v.assin&&!lc)return J(401,{erro:pls.length?'Para assinar, entre na sua conta ou crie uma.':'Para fazer o pedido, entre na sua conta ou crie uma.',conta:true});
  /* 30/12/2026: entrega por bairro/região (taxa própria e grátis acima de um valor) e "mandar junto com a próxima cesta" (assinante, sem taxa) */
  const junto=lAt&&/^\d{4}-\d{2}-\d{2}$/.test(String(b.junto||''))?String(b.junto):'';
  let reg=null;if(tipo==='entrega'&&v.regioes.length){reg=v.regioes.find(r=>r.nome===String(b.regiao||''))||null;if(!reg&&!junto)return J(400,{erro:'Escolha o bairro ou região da entrega.'})}
  {const sub=its.reduce((a,i)=>a+(+i.preco||0)*(+i.qtd||0),0),tx=reg?(reg.gratis>0&&sub>=reg.gratis?0:reg.taxa):v.taxa;
   if(tipo==='entrega'&&tx>0&&!pls.length&&!lAt&&!junto)its.push({pid:'taxa-entrega',nome:'Taxa de entrega'+(reg?' ('+reg.nome+')':''),preco:tx,custo:0,qtd:1})}
  let num=0,movId='';
  for(let k=0;k<6&&!num;k++){const x=await st.get('estado','atual'),ed=(x&&!x.del&&x.data)||{},nd={...ed,seq:(+ed.seq||0)+1};
    if(await st.put({col:'estado',id:'atual',ver:(x?x.ver:0)+1,ts:Date.now(),del:false,data:nd},x?x.ver:0)){num=nd.seq;movId=ed.movId||''}}
  if(!num)return J(503,{erro:'Não deu para registrar agora. Tente de novo.'});
  const id='d-'+Date.now().toString(36)+Math.random().toString(36).slice(2,7),agora=new Date().toISOString();
  const ped={tipo,cliente:nome,fone,endereco:tipo==='entrega'?end:'',obs:String(b.obs||'').trim().slice(0,200),num,status:'preparo',itens:its,criado:agora,aberta:agora,
    movId,origem:'cardapio',pagamento:pag,...(v.assin?{qst:'novo'}:{}),...(reg?{regiao:reg.nome}:{}),...(junto?{junto}:{}),troco:pag==='Dinheiro'?String(b.troco||'').slice(0,20):'',...(pls.length?{assinatura:{planos:pls.map(i=>i.nome),situacao:'aguardando pagamento'}}:{}),...(lc?{conta:lc.id,cpf:lc.cpf,email:lc.email,assinante:lAt}:{})};
  if(lc&&pls.length){lc.assin={...(lc.assin||{}),plano:pls[0].nome,pid:pls[0].pid,situacao:lAssinAtiva(lc.assin)?'ativa':'aguardando pagamento',desde:(lc.assin&&lc.assin.desde)||agora.slice(0,10),pedido:num};await st.privPut('conta|'+lc.id,lc);await lIdx(st,lc)}
  await st.put({col:'mesas',id,ver:1,ts:Date.now(),del:false,data:ped},0);
  /* 30/12/2026: loja de assinatura — o pedido fica na conta do cliente para ele acompanhar em Meus pedidos */
  if(lc){const tot=its.reduce((s,i)=>s+i.preco*i.qtd,0);lc.peds=[{id,num,criado:agora,total:Math.round(tot*100)/100,pag,tipo,assin:!!pls.length,itens:its.map(i=>({n:i.nome,q:i.qtd,p:i.preco}))},...(lc.peds||[])].slice(0,30);await st.privPut('conta|'+lc.id,lc)}
  await st.put({col:'fila',id:'f'+id,ver:1,ts:Date.now()+1,del:false,data:{tipo:'pedido',rotulo:(pls.length?'Assinatura nº ':'Pedido nº ')+num+' (cardápio)',por:'Cardápio digital',ped:{...ped,id},ts:Date.now()}},0);
  l.push(now);ipM.set(ip,l);
  /* 26/12/2026: posição na fila — pedidos de delivery/retirada deste movimento que ainda estão em preparo (este incluído) */
  let fila=0;try{let ts=Date.now()-14*3600e3,vis=new Map();for(let k=0;k<8;k++){const r=await st.since(ts,800);for(const x of r.items)if(x.col==='mesas'&&/^d-/.test(x.id))vis.set(x.id,x);if(!r.more||!r.items.length)break;ts=Math.max(...r.items.map(x=>x.ts))}
    fila=[...vis.values()].filter(x=>!x.del&&x.data&&(x.data.status||'preparo')==='preparo'&&(!movId||!x.data.movId||x.data.movId===movId)).length;if(!vis.has(id))fila++}catch(z){fila=0}
  let pagar='';if(v.assin&&v.mp&&['Pix','Crédito','Débito'].includes(pag)){const tot=its.reduce((s,i)=>s+i.preco*i.qtd,0),pr=await mpPreferencia(st,{titulo:'Pedido nº '+num+' · '+v.loja.nome,valor:tot,ref:'ped|'+id,volta:lApp(e,st.cli)+'&pago='+num,email:lc&&lc.email,nome:lc&&lc.nome});if(pr){pagar=pr.url;const x=await st.get('mesas',id);if(x&&x.data)await st.put({col:'mesas',id,ver:x.ver+1,ts:Date.now(),del:false,data:{...x.data,mpPref:pr.id}},x.ver)}}
  return J(200,{ok:1,num,total:its.reduce((s,i)=>s+i.preco*i.qtd,0),tipo,fila,...(pagar?{pagar}:{})})};
// ---- pedido digital do açougue (reserva sem pagamento: paga na retirada; produtos por peso sem preço)
const reservaInfo=async st=>{
  const g=await doc(st,'config','geral'),c=(g&&g.data)||{},rv=c.reserva||{};
  const ids=(rv.ids||[]).slice(0,120);
  const ps=(await Promise.all(ids.map(id=>doc(st,'produtos',id)))).filter(x=>x&&x.data).map(x=>({...x.data,id:x.id}));
  return{loja:{nome:c.razao||'Açougue',logo:c.logo||'',fone:c.fone||'',endereco:c.endereco||''},ativo:rv.ativo!==false&&ids.length>0,
    titulo:rv.titulo||'Faça seu pedido',aviso:rv.aviso||'',retirada:rv.retirada||'',
    produtos:ps.map(p=>({id:p.id,nome:p.nome,unidade:p.unidade||'',cat:p.cat||'Outros',porKg:!!p.porKg,preco:p.porKg?0:(+p.preco||0),img:p.img||'',
      resta:Math.max(0,Math.floor(+p.resQtd||0))}))}};
const reservar=async(st,e,b)=>{
  const ip=(e.requestContext.http&&e.requestContext.http.sourceIp)||'?',now=Date.now(),l=(ipM.get(ip)||[]).filter(t=>now-t<600000);
  if(l.length>=6)return J(429,{erro:'Muitos pedidos seguidos deste aparelho. Espere alguns minutos.'});
  const v=await reservaInfo(st);if(!v.ativo)return J(409,{erro:'Os pedidos estão fechados agora.'});
  const nome=String(b.nome||'').trim().slice(0,60),fone=String(b.fone||'').replace(/\D/g,'').slice(0,13);
  if(nome.length<2)return J(400,{erro:'Escreva seu nome.'});if(fone.length<10)return J(400,{erro:'Escreva seu WhatsApp com DDD.'});
  const mp=new Map(v.produtos.map(p=>[p.id,p])),its=[];
  for(const x of (Array.isArray(b.itens)?b.itens:[]).slice(0,40)){const p=mp.get(String(x.id)),q=Math.floor(+x.qtd);
    if(!p||!(q>=1&&q<=50))return J(400,{erro:'Algum item saiu da lista. Atualize a página e tente de novo.'});
    const it=its.find(i=>i.pid===p.id);if(it)it.qtd+=q;else its.push({pid:p.id,nome:p.nome+(p.unidade?' '+p.unidade:''),porKg:p.porKg,preco:p.preco,qtd:q})}
  if(!its.length)return J(400,{erro:'Escolha pelo menos um item.'});
  // baixa a quantidade disponível de cada produto (com controle de versão); se faltar, devolve o que já baixou
  const feitos=[];
  const mudar=async(pid,dq)=>{for(let k=0;k<6;k++){const x=await st.get('produtos',pid);if(!x||x.del||!x.data)return false;const r=Math.floor(+x.data.resQtd||0);if(dq<0&&r+dq<0)return false;
    if(await st.put({col:'produtos',id:pid,ver:x.ver+1,ts:Date.now(),del:false,data:{...x.data,resQtd:r+dq}},x.ver))return true}return false};
  for(const it of its){if(await mudar(it.pid,-it.qtd))feitos.push(it);else{for(const f of feitos)await mudar(f.pid,f.qtd);
    return J(409,{erro:`Acabou: ${it.nome}. Diminua a quantidade ou escolha outro.`,acabou:it.pid})}}
  let num=0;
  for(let k=0;k<6&&!num;k++){const x=await st.get('estado','atual'),ed=(x&&!x.del&&x.data)||{},nd={...ed,seq:(+ed.seq||0)+1};
    if(await st.put({col:'estado',id:'atual',ver:(x?x.ver:0)+1,ts:Date.now(),del:false,data:nd},x?x.ver:0))num=nd.seq}
  const id='r-'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
  const rs={num,nome,fone,retirada:String(b.retirada||'').trim().slice(0,80),obs:String(b.obs||'').trim().slice(0,200),itens:its,
    totalFixo:its.reduce((s,i)=>s+(i.porKg?0:i.preco*i.qtd),0),status:'nova',criado:new Date().toISOString()};
  await st.put({col:'reservas',id,ver:1,ts:Date.now(),del:false,data:rs},0);
  l.push(now);ipM.set(ip,l);
  return J(200,{ok:1,num,totalFixo:rs.totalFixo,temPeso:its.some(i=>i.porKg)})};
// ---- WhatsApp: robô padrão da GR. O app "GR Software" na Meta recebe as mensagens de todos os clientes;
// cada número do WhatsApp aponta para um cliente (cfg.numeros). Chaves (token e segredo do app) ficam só aqui na Amazon.
const WAV='v25.0',WA_APP='1105095879019261',WAC=new Map(),WAID=new Map(),WAERR=[],WASENT=[];
const waGl=base=>base('gr-global');
const waCfg=async base=>{const c=WAC.get('c');if(c&&Date.now()-c.t<30000)return c.v;let v=await waGl(base).privGet('wa|cfg');
  if(!v||!v.verify){v={...(v||{}),verify:CR.randomBytes(18).toString('base64url'),numeros:(v&&v.numeros)||{}};await waGl(base).privPut('wa|cfg',v)}
  WAC.set('c',{t:Date.now(),v});return v};
const waRaw=e=>e.body?(e.isBase64Encoded?Buffer.from(e.body,'base64'):Buffer.from(e.body,'utf8')):Buffer.alloc(0);
const waBRL=v=>'R$ '+(+v||0).toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.');
const waEnviar=async(cfg,pid,msg)=>{try{const r=await fetch(`https://graph.facebook.com/${WAV}/${pid}/messages`,{method:'POST',
    headers:{'content-type':'application/json',authorization:'Bearer '+(((cfg.tokens||{})[pid])||cfg.token)},body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',...msg}),signal:AbortSignal.timeout(7000)});
  if(!r.ok){const tx=(await r.text()).slice(0,400);console.log('wa envio',r.status,tx);let cd=0;try{cd=+((JSON.parse(tx).error||{}).code)||0}catch(x){}if(cd)WAERR.push({pid,cd,to:msg.to});return false}
  const d=await r.json().catch(()=>({})),id=((d.messages||[])[0]||{}).id||'';if(!msg.status)WASENT.push({pid,to:msg.to,msg,id});return id||true}catch(x){console.log('wa erro',String(x).slice(0,200));return false}};
/* clientes com domínio próprio (30/12/2026): os links do app saem no domínio deles, sem "restaurante" */
const APP_DOM={'quitanda-da-roca':'https://www.quitandavonena.com.br/app','esfiharia-carol':'https://esfihariadacarol.grsoftware.com.br/'};
const lApp=(e,cli)=>APP_DOM[cli]?APP_DOM[cli]+'?':lOrigem(e)+'/cardapio?c='+cli;
const waLink=(cli,tipo)=>cli===LEGADO?'https://casasaravalli.grsoftware.com.br/':tipo==='acougue'?`https://acougue.grsoftware.com.br/reserva?c=${cli}`:(APP_DOM[cli]||`https://restaurante.grsoftware.com.br/cardapio?c=${cli}`);
const waTexto=(cfg,pid,to,body)=>waEnviar(cfg,pid,{to,type:'text',text:{preview_url:true,body:String(body).slice(0,4000)}});
/* ---- Conversas para o painel 💬 WhatsApp do caixa ----
   Cada contato é um item "chat" numa área separada do cliente (base 'wa-<cliente>'), fora da sincronia normal do caixa e do garçom.
   Mensagem: {i:id, d:'i'|'o', q:'c' cliente|'r' robô|'e' equipe pelo sistema|'p' equipe pelo celular, tp, t, m:{id,mt,nm,k,sz,v}, em, s:status, por, r:reação}
   Mídias (áudio, foto, figurinha, vídeo, documento) ficam no S3 privado MIDIA (apagadas sozinhas em 90 dias). */
const MIDIA=process.env.MIDIA,WAMAX=200;let WS3=null;
const waStc=(base,cli)=>base('wa-'+cli);
const S3c=()=>{const X=require('@aws-sdk/client-s3');if(!WS3)WS3=new X.S3Client({region:'us-east-1'});return {X,c:WS3}};
const s3put=async(k,b,mt)=>{const {X,c}=S3c();await c.send(new X.PutObjectCommand({Bucket:MIDIA,Key:k,Body:b,ContentType:mt||'application/octet-stream'}))};
const s3url=(k,seg=900)=>{const reg='us-east-1',host=`${MIDIA}.s3.${reg}.amazonaws.com`,d=new Date().toISOString().replace(/[:-]|\.\d{3}/g,''),dia=d.slice(0,8),
  es=x=>encodeURIComponent(x).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase()),path='/'+k.split('/').map(es).join('/');
  const qp={'X-Amz-Algorithm':'AWS4-HMAC-SHA256','X-Amz-Credential':`${process.env.AWS_ACCESS_KEY_ID}/${dia}/${reg}/s3/aws4_request`,'X-Amz-Date':d,'X-Amz-Expires':String(seg),'X-Amz-SignedHeaders':'host'};
  if(process.env.AWS_SESSION_TOKEN)qp['X-Amz-Security-Token']=process.env.AWS_SESSION_TOKEN;
  const qs=Object.keys(qp).sort().map(x=>es(x)+'='+es(qp[x])).join('&'),creq=['GET',path,qs,'host:'+host+'\n','host','UNSIGNED-PAYLOAD'].join('\n');
  const hh=(key,x)=>CR.createHmac('sha256',key).update(x).digest(),kS=hh(hh(hh(hh('AWS4'+process.env.AWS_SECRET_ACCESS_KEY,dia),reg),'s3'),'aws4_request');
  const sts=['AWS4-HMAC-SHA256',d,`${dia}/${reg}/s3/aws4_request`,CR.createHash('sha256').update(creq).digest('hex')].join('\n');
  return `https://${host}${path}?${qs}&X-Amz-Signature=${CR.createHmac('sha256',kS).update(sts).digest('hex')}`};
const waTok=(cfg,pid)=>((cfg.tokens||{})[pid])||cfg.token;
const waBaixar=async(cfg,pid,cli,mid)=>{if(!MIDIA||!mid)return null;try{const tok=waTok(cfg,pid);
    const a=await (await fetch(`https://graph.facebook.com/${WAV}/${mid}`,{headers:{authorization:'Bearer '+tok},signal:AbortSignal.timeout(8000)})).json();
    if(!a.url)return null;if(+a.file_size>25e6)return {grande:1,mt:a.mime_type};
    const r=await fetch(a.url,{headers:{authorization:'Bearer '+tok},signal:AbortSignal.timeout(15000)});if(!r.ok)return null;const b=Buffer.from(await r.arrayBuffer());
    const k=`${cli}/${mid}`;await s3put(k,b,a.mime_type);return {k,mt:a.mime_type,sz:b.length}}catch(x){console.log('wa midia',String(x).slice(0,200));return null}};
const waSubir=async(cfg,pid,buf,mt,nm)=>{try{const fd=new FormData();fd.append('messaging_product','whatsapp');fd.append('type',mt);fd.append('file',new Blob([buf],{type:mt}),nm||'arquivo');
    const r=await fetch(`https://graph.facebook.com/${WAV}/${pid}/media`,{method:'POST',headers:{authorization:'Bearer '+waTok(cfg,pid)},body:fd,signal:AbortSignal.timeout(20000)});
    const d=await r.json().catch(()=>({}));if(!r.ok)console.log('wa subir',r.status,JSON.stringify(d).slice(0,300));return d.id||null}catch(x){console.log('wa subir erro',String(x).slice(0,200));return null}};
const waPrev=m=>m.tp==='text'?String(m.t||''):(({audio:'🎤 Áudio',image:'📷 Foto',sticker:'💟 Figurinha',video:'🎬 Vídeo',document:'📄 Documento',location:'📍 Localização',contacts:'👤 Contato'})[m.tp]||'Mensagem')+(m.t?': '+m.t:'');
const waChatMud=async(base,cli,fone,fn)=>{const sc=waStc(base,cli);for(let k=0;k<6;k++){const it=await sc.get('chat',fone),d=it&&!it.del&&it.data?it.data:{f:fone,msgs:[],nl:0,at:0,md:'robo'};
    const nd=fn(JSON.parse(JSON.stringify(d)));if(!nd)return d;nd.msgs=(nd.msgs||[]).slice(-WAMAX);
    if(await sc.put({col:'chat',id:fone,ver:(it?it.ver:0)+1,ts:Date.now(),del:false,data:nd},it?it.ver:0))return nd;await new Promise(r=>setTimeout(r,60+Math.random()*250))}
  console.log('wa chat conflito',fone.slice(-4))};
const waGrava=(base,cli,pid,fone,m,nome)=>waChatMud(base,cli,fone,d=>{if(m.i&&d.msgs.some(x=>x.i===m.i))return null;d.p=pid||d.p;if(nome)d.n=nome;
  d.msgs.push(m);d.msgs.sort((a,b)=>a.em-b.em);d.u=waPrev(m).slice(0,140);d.ue=Math.max(d.ue||0,m.em);if(m.d==='i'){d.uc=Math.max(d.uc||0,m.em);d.nl=(d.nl||0)+1}return d});
const waChamar=(base,cli,fone,motivo)=>waChatMud(base,cli,fone,d=>{d.at=Date.now();d.atm=motivo;d.md='equipe';return d}).catch(()=>{});
const waMsg=x=>{const tp=x.type,o={i:x.id,d:'i',q:'c',tp,em:(+x.timestamp*1000)||Date.now(),t:''};
  if(tp==='text')o.t=(x.text||{}).body||'';
  else if(['image','audio','video','document','sticker'].includes(tp)){const z=x[tp]||{};o.m={id:z.id,mt:z.mime_type||'',nm:z.filename||''};o.t=z.caption||'';if(z.voice)o.m.v=1}
  else if(tp==='location'){const l=x.location||{};o.t=`${l.name||''} ${l.address||''}`.trim();o.loc=[l.latitude,l.longitude]}
  else if(tp==='contacts')o.t=(x.contacts||[]).map(c=>((c.name||{}).formatted_name||'')+' '+(((c.phones||[])[0]||{}).phone||'')).join(', ');
  else if(tp==='interactive'){const r=(x.interactive||{}).button_reply||(x.interactive||{}).list_reply||{};o.tp='text';o.t=r.title||''}
  else if(tp==='button'){o.tp='text';o.t=(x.button||{}).text||''}
  else{o.tp='text';o.t='(tipo de mensagem que o sistema ainda não mostra — veja no celular)'}
  if(x.context&&x.context.id)o.ctx=x.context.id;return o};
const waMes=()=>new Date().toISOString().slice(0,7);
const waCota=async(base,cli,pid)=>(((await waStc(base,cli).privGet('cota|'+waMes()+'|'+pid))||{}).n)||0;
const waCotaAdd=async(base,cli,pid,k)=>{const sc=waStc(base,cli),key='cota|'+waMes()+'|'+pid,v=(await sc.privGet(key))||{n:0};v.n=(v.n||0)+k;await sc.privPut(key,v)};
// o que saiu pelo robô nesta chamada vai para o painel e conta na cota do mês
const waAnotar=async(base,cfg)=>{const l=WASENT.splice(0),cnt={};for(const s of l){const cli=(cfg.numeros||{})[s.pid]||cfg.padrao||LEGADO,mm=s.msg,fone=String(mm.to||'').replace(/\D/g,'');if(!fone)continue;
    const o={i:typeof s.id==='string'&&s.id?s.id:'r'+Date.now()+Math.random().toString(36).slice(2,6),d:'o',q:'r',tp:'text',em:Date.now(),s:'sent',
      t:mm.type==='text'?mm.text.body:mm.type==='interactive'?((mm.interactive.body||{}).text||'')+'\n['+((mm.interactive.action||{}).buttons||[]).map(b=>b.reply.title).join(' | ')+']':'('+mm.type+')'};
    await waGrava(base,cli,s.pid,fone,o).catch(x=>console.log('wa anotar',String(x).slice(0,150)));const ck=cli+'|'+s.pid;cnt[ck]=(cnt[ck]||0)+1}
  for(const [ck,n] of Object.entries(cnt)){const [cli,pid]=ck.split('|');await waCotaAdd(base,cli,pid,n).catch(()=>{})}};
/* ---- Saúde do número (evitar perda/bloqueio): pausa automática do robô quando a Meta avisa de problema ----
   wa|saude (gr-global): {pausa:{pid:{ate,motivo}}, alertas:[{pid,em,motivo}]} */
const WAS=new Map();
const waSaude=async base=>{const c=WAS.get('s');if(c&&Date.now()-c.t<10000)return c.v;const v=(await waGl(base).privGet('wa|saude'))||{pausa:{},alertas:[]};WAS.set('s',{t:Date.now(),v});return v};
const waPausar=async(base,pids,horas,motivo)=>{const v={pausa:{},alertas:[],...((await waGl(base).privGet('wa|saude'))||{})},n=Date.now();
  for(const pid of pids){if(horas>0)v.pausa={...v.pausa,[pid]:{ate:Math.max(((v.pausa||{})[pid]||{}).ate||0,n+horas*3600e3),motivo,em:n}};v.alertas=[{pid,em:n,motivo},...(v.alertas||[])].slice(0,40)}
  await waGl(base).privPut('wa|saude',v);WAS.delete('s');console.log('wa SAUDE',pids.join(','),horas+'h',motivo)};
const waPausado=async(base,pid)=>{const v=await waSaude(base),x=(v.pausa||{})[pid];return !!(x&&x.ate>Date.now())};
// erros da Meta que pedem o robô quieto: 131048 limite de spam, 368 bloqueio por política, 131031 conta travada (horas de pausa)
const WA_GRAVE={131048:[24,'A Meta limitou envios por suspeita de spam (131048)'],368:[48,'A Meta bloqueou temporariamente por política (368)'],131031:[72,'A conta do WhatsApp foi travada pela Meta (131031)'],131049:[0,'A Meta segurou mensagens para preservar a qualidade do número (131049)']};
const waTratarErros=async base=>{const l=WAERR.splice(0);for(const e of l){const g=WA_GRAVE[e.cd];if(g)await waPausar(base,[e.pid],g[0],g[1]).catch(()=>{})}};
const waDormir=ms=>new Promise(r=>setTimeout(r,ms));
const waLido=(cfg,pid,id,dig)=>id?waEnviar(cfg,pid,{status:'read',message_id:id,...(dig?{typing_indicator:{type:'text'}}:{})}):0;
const waSorte=l=>l[Math.floor(Math.random()*l.length)];
const WA_SAIR=/^(parar|pare|sair|stop|cancelar|descadastrar|nao quero mais( receber)?( mensage(m|ns))?)[.! ]*$/;
/* Atendente virtual com IA (Claude): entende a mensagem e responde como uma pessoa da equipe, usando só os dados do comércio. */
let WA_IAOFF=0;
const waIA=async(cfg,st,c,w,loja,link,tipo,hist)=>{if(!cfg.iaChave&&WA_IAOFF>Date.now())return null;const v=await cardapio(st),ps=v.produtos.filter(p=>!p.esgotado);
  const tz={timeZone:'America/Sao_Paulo'},agora=new Date(),dt=agora.toLocaleDateString('pt-BR',{...tz,weekday:'long',day:'2-digit',month:'2-digit'})+', '+agora.toLocaleTimeString('pt-BR',{...tz,hour:'2-digit',minute:'2-digit'});
  let menu='';for(const k of [...new Set(ps.map(p=>p.cat))]){const l=`\n[${k}]\n`+ps.filter(p=>p.cat===k).map(p=>`- ${p.nome}${p.unidade&&p.unidade!=='un'?' ('+p.unidade+')':''}: ${waBRL(p.preco)}${p.desc?' — '+String(p.desc).slice(0,90):''}`).join('\n');if(menu.length+l.length>9000){menu+='\n(…há mais itens no cardápio digital)';break}menu+=l}
  const hr=w.horario||v.horario||(c.cardapio||{}).horario||'';
  const sys=`Você atende o WhatsApp do estabelecimento "${loja}"${tipo==='acougue'?' (açougue)':v.assin?' (quitanda de hortifrúti com assinatura de cestas)':''}. Escreva como uma pessoa simpática da equipe conversando pelo celular, em português do Brasil natural e correto.
${v.assin?`É UMA QUITANDA, NÃO UM RESTAURANTE: fale em loja, produtos, cestas e assinatura; nunca fale em cardápio, prato, mesa, garçom, cozinha ou "ficar pronto". A assinatura é feita pelo app/loja (link abaixo): o cliente cria a conta, escolhe o plano e recebe as cestas em casa${v.assin.entregas&&v.assin.entregas.length?' (entregas nos dias '+v.assin.entregas.join(' e ')+')':''}. Assinante não paga entrega dos avulsos. Pausa, troca ou cancelamento: o cliente pede em Minha conta, no app, ou a equipe resolve aqui. Não prometa produto que não está na lista de hoje (é tudo da safra).
`:''}COMO ESCREVER:
- Respostas curtas: 1 a 3 frases. Nada de títulos, negrito em excesso ou textos longos. Emoji só de vez em quando (no máximo 1).
- Responda exatamente o que a pessoa perguntou. Não cumprimente de novo se já cumprimentou nesta conversa. Varie as palavras; não repita frases prontas.
- Para listar opções, até 6 itens, um por linha, com "•" e o preço.
- Para ver o cardápio completo, mande o link do cardápio digital (só quando fizer sentido, não em toda mensagem): ${link}
- A pessoa pode pedir de dois jeitos: pelo cardápio digital (o pedido já chega no sistema) ou aqui pelo WhatsApp mesmo. Se ela quiser pedir por aqui ou já mandar o que quer: agradeça, peça o que faltar entre itens e quantidades, retirada ou entrega (com endereço) e forma de pagamento, diga que alguém da equipe vai confirmar o pedido e termine com [ATENDENTE]. Não some valores, não confirme o pedido nem prometa prazo — quem confirma é a equipe.
REGRAS:
- Use SOMENTE as informações abaixo. Nunca invente produto, preço, taxa, prazo de entrega, promoção ou forma de pagamento. Se não souber, diga que vai confirmar com a equipe e termine a mensagem com [ATENDENTE].
- Se a pessoa pedir para falar com alguém, reclamar, tiver problema com pedido, entrega, pagamento ou troco, ou o assunto for delicado: responda curto que já vai chamar alguém da equipe e termine com [ATENDENTE].
- Se perguntarem se você é um robô, seja honesto: é o atendimento virtual daqui e pode chamar alguém da equipe se a pessoa preferir.
- Nunca peça dados de cartão, senhas ou documentos. Não discuta assuntos que não sejam do estabelecimento; volte gentilmente ao atendimento.
- ${v.aberto?'Agora estamos ABERTOS para pedidos.':'Agora estamos FECHADOS para pedidos'+(hr?' (horário: '+hr+')':'')+'. Avise isso se a pessoa quiser pedir.'}
DADOS DO ESTABELECIMENTO:
Nome: ${loja}${c.endereco?'\nEndereço: '+c.endereco:''}${hr?'\nHorário: '+hr:''}${c.fone?'\nTelefone: '+c.fone:''}
Agora: ${dt}
${w.sobre?'Informações da equipe (entrega, taxas, pagamento etc.):\n'+String(w.sobre).slice(0,2500)+'\n':''}CARDÁPIO DE HOJE (só o que está disponível):${menu||'\n(cardápio vazio — mande o link)'}`;
  const msgs=[];for(const x of hist){const role=x.r==='a'?'assistant':'user',tx=String(x.t||'').slice(0,1500);if(!tx)continue;if(msgs.length&&msgs[msgs.length-1].role===role)msgs[msgs.length-1].text+='\n'+tx;else msgs.push({role,text:tx})}
  while(msgs.length&&msgs[0].role!=='user')msgs.shift();if(!msgs.length||msgs[msgs.length-1].role!=='user')return null;
  let out='';
  if(cfg.iaChave){const r=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',signal:AbortSignal.timeout(9000),headers:{'content-type':'application/json','x-api-key':cfg.iaChave,'anthropic-version':'2023-06-01'},
      body:JSON.stringify({model:cfg.iaModelo||'claude-haiku-4-5',max_tokens:400,temperature:0.6,system:sys,messages:msgs.map(m=>({role:m.role,content:m.text}))})});
    const d=await r.json().catch(()=>({}));if(!r.ok){console.log('wa ia',r.status,JSON.stringify(d).slice(0,300));return null}out=(d.content||[]).map(x=>x.text||'').join('')}
  else{try{const B=require('@aws-sdk/client-bedrock-runtime'),br=new B.BedrockRuntimeClient({region:'us-east-1'});
    const r=await br.send(new B.ConverseCommand({modelId:process.env.IA_MODELO||'us.anthropic.claude-haiku-4-5-20251001-v1:0',system:[{text:sys}],messages:msgs.map(m=>({role:m.role,content:[{text:m.text}]})),inferenceConfig:{maxTokens:400,temperature:0.6}}),{abortSignal:AbortSignal.timeout(9000)});
    out=(((r.output||{}).message||{}).content||[]).map(x=>x.text||'').join('')}catch(x){if(/use case|AccessDenied|not available|ResourceNotFound|Throttl/i.test(x.name+' '+x.message))WA_IAOFF=Date.now()+10*60e3;throw x}}
  out=String(out).trim();if(!out)return null;const at=/\[ATENDENTE\]/i.test(out);out=out.replace(/\s*\[ATENDENTE\]\s*/gi,' ').replace(/\*\*/g,'*').trim();
  return out?{texto:out.slice(0,1500),atendente:at}:null};
const waHist=async(st,de)=>{const n=Date.now();return (((await st.privGet('wa|hist|'+de))||{}).l||[]).filter(x=>n-x.em<12*3600e3).slice(-16)};
const waHistAdd=async(st,de,itens)=>{const l=[...(await waHist(st,de)),...itens].slice(-16);await st.privPut('wa|hist|'+de,{l})};
const waResponder=async(base,cfg,pid,cli,de,texto,botao,mid,tipoMsg)=>{
  const st=base(cli),g=await doc(st,'config','geral'),c=(g&&g.data)||{},w=c.whatsapp||{};
  if(w.ativo===false)return;
  const a=await cliAtivo(cli);if(a&&(!a.ativo||a.whatsapp===false))return;   // pacote WhatsApp só para quem a GR liberou
  if(await waPausado(base,pid))return;                    // a Meta reclamou do número: robô quieto até passar
  {const ag=a&&a.atend;if(atendAgora(ag)===false&&ag.fora!=='normal'){   // fora do horário de atendimento: avisa uma vez (a cada 6 h) ou fica quieto
    if(ag.fora==='silencio')return;
    const ctf=(await st.privGet('wa|ct|'+de))||{},nf=Date.now();if(ctf.fechado&&nf-ctf.fechado<6*3600e3)return;
    await st.privPut('wa|ct|'+de,{...ctf,fechado:nf});const loja=c.razao||'nosso restaurante',hr=atendTxt(ag);
    return waTexto(cfg,pid,de,ag.msg?String(ag.msg).replace(/\{horario\}/g,hr).replace(/\{loja\}/g,loja):`Olá! Obrigado pela mensagem 😊\nNo momento estamos fechados e não estamos recebendo pedidos.\n\nNosso horário de atendimento: ${hr}.\nAssim que abrirmos, a gente te responde por aqui!`)}}
  {const lim=+w.limite||950;if(await waCota(base,cli,pid)>=lim){const ctq=(await st.privGet('wa|ct|'+de))||{};if(!(ctq.humano>Date.now()))await waChamar(base,cli,de,'O robô parou: chegou no limite de '+lim+' respostas do mês (as 1.000 grátis da Meta). Responda pelo celular.');return}}
  const n0=Date.now();let ct0=(await st.privGet('wa|ct|'+de))||{};
  if(mid){if((ct0.ids||[]).includes(mid))return;ct0={...ct0,ids:[...(ct0.ids||[]),mid].slice(-12)}}   // a Meta reenviou a mesma mensagem: não responde duas vezes
  const tn=String(texto||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').trim();
  // conversa com atendente, pedido de parar, ou rajada de mensagens (outro robô / loop): não responde
  if(WA_SAIR.test(tn)){if(!ct0.sair){await st.privPut('wa|ct|'+de,{...ct0,sair:n0});return waTexto(cfg,pid,de,'Tudo bem! Não vou mais mandar respostas automáticas por aqui. Se precisar de algo, é só escrever "voltar" 🙂')}return}
  if(ct0.sair){if(/^(voltar|menu)\b/.test(tn))ct0={...ct0,sair:0};else return}
  const ent=[...(ct0.ent||[]).filter(t=>n0-t<60e3),n0],env=(ct0.env||[]).filter(t=>n0-t<3600e3);
  if(ct0.calar&&ct0.calar>n0){await st.privPut('wa|ct|'+de,{...ct0,ent});return}
  if(ent.length>8||env.length>=20||(texto&&ct0.ultBot&&tn===ct0.ultBot)){await st.privPut('wa|ct|'+de,{...ct0,ent,calar:n0+30*60e3});console.log('wa freio',de.slice(-4),ent.length,env.length);return}
  ct0={...ct0,ent,env,ult:mid||n0};await st.privPut('wa|ct|'+de,ct0);
  const iaOn=w.ia!==false&&!w.soSaud&&!botao&&!(ct0.humano&&ct0.humano>n0);
  if(iaOn&&texto){await waHistAdd(st,de,[{r:'u',t:String(texto).slice(0,1500),em:n0}]);
    waLido(cfg,pid,mid,true);await waDormir(2500);         // espera um pouco: se a pessoa mandar várias mensagens seguidas, responde tudo junto
    const ctx=(await st.privGet('wa|ct|'+de))||{};if(ctx.ult&&ctx.ult!==(mid||n0))return}
  const ct=(await st.privGet('wa|ct|'+de))||ct0;
  const marca=async(ex,txt)=>{const n=Date.now();if(ex.humano)await waChamar(base,cli,de,ex.motivo||'O cliente precisa de um atendente');delete ex.motivo;await st.privPut('wa|ct|'+de,{...ct,...ex,env:[...((ct.env)||[]),n].filter(t=>n-t<3600e3),ultBot:txt?String(txt).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').trim().slice(0,300):ct.ultBot})};
  // modo “só saudação” (economiza mensagens): a primeira mensagem da pessoa em 6 h recebe a saudação com o cardápio; o resto fica com a equipe
  if(w.soSaud&&((ct.humano&&ct.humano>n0)||(ct.saud&&n0-ct.saud<6*3600e3)))return;
  if(!texto&&!botao&&tipoMsg&&!w.soSaud){if(/sticker|reaction|unsupported|system/.test(tipoMsg)||(ct.humano&&ct.humano>n0))return;
    const r=tipoMsg==='audio'?waSorte(['Opa, por aqui eu não consigo ouvir áudio 🙈 Pode me mandar por escrito?','Recebi seu áudio, mas não consigo ouvir por aqui. Consegue escrever pra mim?'])
      :waSorte(['Recebi! Vou pedir pra alguém da equipe dar uma olhada e já te respondem.','Chegou aqui! Já chamo alguém da equipe pra ver isso com você.']);
    await marca(tipoMsg==='audio'?{}:{humano:n0+2*3600e3,motivo:'O cliente mandou '+({image:'uma foto',video:'um vídeo',document:'um documento',location:'a localização',contacts:'um contato'}[tipoMsg]||'um arquivo')},r);return waTexto(cfg,pid,de,r)}
  // "oi", "boa noite"…: resposta pronta (sem IA, sem custo): saudação + link do cardápio, uma vez a cada 6 h
  if((texto||w.soSaud)&&!botao&&!(ct.humano&&ct.humano>n0)){const hs=iaOn&&!w.soSaud?await waHist(st,de):[{r:'u',t:texto}];let k=hs.length;while(k>0&&hs[k-1].r==='u')k--;const us=hs.slice(k).map(x=>String(x.t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z ]/g,' ').replace(/\s+/g,' ').trim());
    if((w.soSaud||us.length&&us.every(x=>WA_OI.test(x)))&&!(ct.saud&&n0-ct.saud<6*3600e3)){const tipo=(a&&a.tipo)||'restaurante',loja=c.razao||(tipo==='acougue'?'nosso açougue':'nosso restaurante'),link=waLink(cli,tipo),v=await cardapio(st);
      const h=+new Intl.DateTimeFormat('en-US',{hour:'numeric',hourCycle:'h23',timeZone:'America/Sao_Paulo'}).format(new Date()),sd=h>=5&&h<12?'Bom dia':h>=12&&h<18?'Boa tarde':'Boa noite';
      let r=w.boas?String(w.boas).replace(/\{link\}/g,link).replace(/\{loja\}/g,loja):v.assin?waSorte([`${sd}! 😊 Aqui é da ${loja}.\nNossa loja e a assinatura de cestas estão aqui — dá pra assinar ou comprar avulso:\n${link}\n\nSe preferir, pode pedir por aqui mesmo que a gente anota pra você. 🧺`,`${sd}! Tudo bem? 😊\nPra ver as frutas, verduras e as cestas da semana é só acessar:\n${link}\n\nOu manda aqui o que você precisa que a gente separa.`]):waSorte([`${sd}! 😊 Que bom falar com você!\nNosso cardápio está aqui — dá pra pedir direto por ele:\n${link}\n\nSe preferir, pode fazer o pedido por aqui mesmo que a gente anota pra você.`,`${sd}! Tudo bem? 😊\nPra ver o cardápio e pedir é só acessar:\n${link}\n\nOu, se for mais fácil, manda o seu pedido aqui pelo WhatsApp que a gente lança.`,`${sd}! Seja bem-vindo(a) 😊\nO cardápio de hoje está aqui e dá pra pedir por ele:\n${link}\n\nTambém pode pedir por aqui mesmo, é só escrever o que deseja.`]);
      if(!w.boas&&!v.aberto)r+=`\n\n⚠️ No momento não estamos recebendo pedidos${v.horario?' — horário: '+v.horario:''}.`;
      if(!r.includes(link))r+='\n'+link;
      if(iaOn)await waHistAdd(st,de,[{r:'a',t:r,em:Date.now()}]);await marca({saud:Date.now(),menu:Date.now()},r);await waDormir(900);return waTexto(cfg,pid,de,r)}}
  if(w.soSaud)return;
  if(iaOn&&texto){try{const tipo=(a&&a.tipo)||'restaurante',loja=c.razao||(tipo==='acougue'?'nosso açougue':'nosso restaurante');
      const r=await waIA(cfg,st,c,w,loja,waLink(cli,tipo),tipo,await waHist(st,de));
      if(r){await waHistAdd(st,de,[{r:'a',t:r.texto,em:Date.now()}]);await marca(r.atendente?{humano:Date.now()+2*3600e3,menu:Date.now(),motivo:'O cliente precisa de um atendente: '+String(texto).slice(0,80)}:{menu:Date.now()},r.texto);
        await waDormir(Math.min(2000,400+r.texto.length*15));return waTexto(cfg,pid,de,r.texto)}}
    catch(x){console.log('wa ia erro',x.name,String(x.message).slice(0,200))}}
  return waRegras(st,cfg,pid,cli,de,texto,botao,c,w,a,base)};
const WA_OI=/^(oi+|oie|ola+|opa|eae|eai|e ai|ei|hey|alo|bom dia|boa tarde|boa noite|boa|oi boa (tarde|noite)|ola boa (tarde|noite)|(oi|ola|bom dia|boa tarde|boa noite) tudo (bem|bom|certo)|tudo bem|td bem|blz|beleza)( tudo (bem|bom))?$/;
const waRegras=async(st,cfg,pid,cli,de,texto,botao,c,w,a,base)=>{
  const tipo=(a&&a.tipo)||'restaurante',loja=c.razao||(tipo==='acougue'?'nosso açougue':'nosso restaurante'),link=waLink(cli,tipo),n=Date.now();
  const ct=(await st.privGet('wa|ct|'+de))||{};
  const t=String(texto||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
  const bt0=botao;
  if(!botao){if(/card[aá]?pio|menu|pedir|pedido/.test(t))botao='cardapio';else if(/atendente|pessoa|humano|falar com/.test(t))botao='humano';else if(/horario|endereco|onde fica|aberto/.test(t))botao='info'}
  if(botao==='humano'){await st.privPut('wa|ct|'+de,{...ct,humano:n+2*3600e3});if(base)await waChamar(base,cli,de,'O cliente pediu para falar com um atendente');
    return waTexto(cfg,pid,de,w.humano||'Certo! 🙂 Já avisamos a equipe. Um atendente vai te responder por aqui em instantes.')}
  if(botao==='menu'){botao='';ct.humano=0}
  if(!botao&&ct.humano&&ct.humano>n)return;               // conversa está com um atendente: o robô fica quieto
  ct.env=[...(ct.env||[]),n].filter(t=>n-t<3600e3);
  if(!bt0&&t&&botao!=='humano'){const r=await waBusca(st,t,loja,link,texto);if(r){await st.privPut('wa|ct|'+de,{...ct,menu:n,humano:0});return waTexto(cfg,pid,de,r)}}
  if(botao==='cardapio'){const v=await cardapio(st),ps=v.produtos.filter(p=>!p.esgotado);let s=`📋 *Cardápio — ${loja}*\n`;
    if(!v.aberto)s+='\n⚠️ Estamos fechados agora. Os pedidos abrem no horário de funcionamento.\n';
    const cats=[...new Set(ps.map(p=>p.cat))];
    for(const k of cats){const l=`\n*${k}*\n`+ps.filter(p=>p.cat===k).map(p=>`• ${p.nome}${p.unidade?' '+p.unidade:''} — ${waBRL(p.preco)}`).join('\n')+'\n';if(s.length+l.length>3300){s+='\n…e mais itens no link abaixo.\n';break}s+=l}
    s+=`\n🛵 Veja as fotos e faça seu pedido aqui:\n${link}\n\nSe preferir, pode pedir por aqui mesmo que a gente anota.`;
    await st.privPut('wa|ct|'+de,{...ct,menu:n,humano:0});return waTexto(cfg,pid,de,s)}
  if(botao==='info'){const l=[`📍 *${loja}*`];if(c.endereco)l.push('Endereço: '+c.endereco);{const hr=w.horario||(c.cardapio||{}).horario;if(hr)l.push('Horário: '+hr)}if(c.fone)l.push('Telefone: '+c.fone);
    if(l.length===1)l.push('Responda "atendente" que a equipe te passa o horário e o endereço.');l.push('\nCardápio: '+link);
    await st.privPut('wa|ct|'+de,{...ct,menu:n,humano:0});return waTexto(cfg,pid,de,l.join('\n'))}
  if(ct.menu&&n-ct.menu<60e3)return;                       // não repete o menu a cada mensagem
  await st.privPut('wa|ct|'+de,{...ct,menu:n,humano:0});
  return waEnviar(cfg,pid,{to:de,type:'interactive',interactive:{type:'button',
    body:{text:String(w.boas||`Olá! 👋 Bem-vindo(a) ao ${loja}. Como podemos te ajudar?`).slice(0,1000)},footer:{text:'Toque numa opção'},
    action:{buttons:[{type:'reply',reply:{id:'cardapio',title:'Cardápio e pedido'}},{type:'reply',reply:{id:'info',title:'Horário e endereço'}},{type:'reply',reply:{id:'humano',title:'Falar com atendente'}}]}}})};
/* pergunta livre ("quais macarrão vocês têm hoje?") → procura no cardápio e responde com as opções e o link */
const WA_PARADA=new Set('quais qual quero queria gostaria saber tipos tipo tem tens temos teria tenho vcs voces voce vc hoje agora ai aqui la disponivel disponiveis opcoes opcao do da de dos das no na nos nas o a os as um uma uns umas e ou que pra para por com sem me mim sobre valor valores preco precos quanto custa custam cardapio menu oi ola bom boa dia tarde noite tudo bem favor obrigado obrigada pode poderia manda mandar envia enviar ver vende vendem vender servem serve fazem faz sabor sabores pedir pedido quero algum alguma ainda mais'.split(' '));
const WA_EMO={Pratos:'🍛','Porções':'🍟',Oriental:'🍣',Lanches:'🍔',Doces:'🍫',Sobremesas:'🍨',Bebidas:'🥤',Pizzas:'🍕',Massas:'🍝',Bovinos:'🥩',Suínos:'🥓',Aves:'🍗',Linguiças:'🌭'};
const waNorm=x=>String(x||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]+/g,' ');
const waRaiz=w=>w.length>4?w.replace(/(oes|aes|ais|eis|es|s)$/,''):w.replace(/s$/,'');
const waBusca=async(st,t,loja,link,orig)=>{const ori={};String(orig||t).toLowerCase().split(/[^0-9a-zà-ÿ]+/).forEach(w=>{if(w)ori[waNorm(w).trim()]=w});const pal=[...new Set(waNorm(t).split(/\s+/).filter(w=>w.length>=3&&!WA_PARADA.has(w)))].slice(0,6);if(!pal.length)return '';
  const v=await cardapio(st);
  const ach=v.produtos.filter(p=>!p.esgotado).map(p=>{const nm=waNorm(p.nome+' '+p.cat),ds=waNorm(p.desc);let sc=0;
    for(const w of pal){const r=waRaiz(w);if(nm.includes(r))sc+=2;else if(ds.includes(r))sc+=1}return {p,sc}}).filter(x=>x.sc>0);
  if(!ach.length)return '';const mx=Math.max(...ach.map(x=>x.sc)),ps=ach.filter(x=>x.sc===mx).map(x=>x.p).sort((a,b)=>a.preco-b.preco).slice(0,12);
  const h=+new Intl.DateTimeFormat('en-US',{hour:'numeric',hourCycle:'h23',timeZone:'America/Sao_Paulo'}).format(new Date());
  const sd=h>=5&&h<12?'Bom dia! ☀️':h>=12&&h<18?'Boa tarde! 😊':'Boa noite! 🌙',tema=pal.filter(w=>ps.some(p=>waNorm(p.nome+' '+p.cat+' '+p.desc).includes(waRaiz(w)))).map(w=>ori[w]||w).join(' ')||pal[0];
  const em=p=>{const x=waNorm(p.nome);return /macarr|massa|lasanh|espaguet|nhoque|talharim/.test(x)?'🍝':/pizza/.test(x)?'🍕':/sushi|temaki|hot ?roll|sashimi/.test(x)?'🍣':/cerveja|chopp/.test(x)?'🍺':/suco/.test(x)?'🧃':WA_EMO[p.cat]||'🍽️'};
  let s=`${sd}\n\n${ps.length>1?`Estas são as opções de *${tema}* disponíveis no cardápio:`:`Temos sim! 😋`}\n\n`+ps.map(p=>`${em(p)} ${p.nome}${p.unidade&&p.unidade!=='un'?' ('+p.unidade+')':''} — ${waBRL(p.preco)}`).join('\n');
  if(!v.aberto)s+=`\n\n⚠️ No momento não estamos recebendo pedidos${v.horario?' — horário: '+v.horario:''}.`;
  return s+`\n\nConfira o cardápio digital para ver todas as opções de hoje e fazer seu pedido! 😊\n${link}\n\nSe preferir, pode pedir por aqui mesmo que a gente anota.`};
const waWebhook=async(base,e,h,q,m)=>{const cfg=await waCfg(base);
  if(m==='GET'){if(q['hub.mode']==='subscribe'&&q['hub.verify_token']&&q['hub.verify_token']===cfg.verify)return{statusCode:200,headers:{'content-type':'text/plain'},body:String(q['hub.challenge']||'')};return J(403,{ok:false})}
  if(!cfg.segredo||!cfg.token)return J(200,{ok:1});
  const raw=waRaw(e),sig=String(h['x-hub-signature-256']||''),esp='sha256='+CR.createHmac('sha256',cfg.segredo).update(raw).digest('hex');
  if(sig.length!==esp.length||!CR.timingSafeEqual(Buffer.from(sig),Buffer.from(esp))){console.log('wa assinatura recusada');return J(401,{ok:false})}
  let b;try{b=JSON.parse(raw.toString('utf8'))}catch(x){return J(400,{ok:false})}
  const tr=[],agora=Date.now();for(const [k,t] of WAID)if(agora-t>600e3)WAID.delete(k);
  for(const en of b.entry||[])for(const ch of en.changes||[]){const v=ch.value||{},pid=v.metadata&&v.metadata.phone_number_id;
    if(ch.field==='phone_number_quality_update'||ch.field==='account_update'){const ev=String(v.event||''),dg=String(v.display_phone_number||'').replace(/\D/g,'');
      const pids=Object.entries(cfg.info||{}).filter(([k,x])=>(dg&&String(x.numero||'').replace(/\D/g,'').endsWith(dg.slice(-8)))||(!dg&&x.waba===String(en.id))).map(([k])=>k);
      console.log('wa aviso Meta',ch.field,ev,JSON.stringify(v).slice(0,300));
      const ruim=/FLAGGED|DOWNGRADE|DISABLED|RESTRICT|VIOLATION|BAN/i.test(ev);if(pids.length)tr.push(waPausar(base,pids,ruim?(/DISABLED|BAN|RESTRICT/i.test(ev)?72:24):0,(ruim?'⚠️ ':'ℹ️ ')+'Aviso da Meta: '+ch.field+' '+ev+(v.current_limit?' (limite '+v.current_limit+')':'')).catch(()=>{}));continue}
    if(!pid)continue;
    for(const s of v.statuses||[])if(s&&s.status==='failed')for(const er of s.errors||[]){console.log('wa status falhou',er.code,String(er.title||'').slice(0,100));if(WA_GRAVE[er.code])WAERR.push({pid,cd:+er.code})}
    const cli=(cfg.numeros||{})[pid]||cfg.padrao||LEGADO,RK={sent:1,delivered:2,read:3,failed:4};
    // tiques (entregue / lida / falhou) das mensagens que saíram pelo robô ou pelo sistema
    {const por={};for(const s of v.statuses||[])if(s&&s.id&&RK[s.status]>1&&s.recipient_id)(por[s.recipient_id]=por[s.recipient_id]||[]).push(s);
      for(const [fone,l] of Object.entries(por))tr.push(waChatMud(base,cli,String(fone).replace(/\D/g,''),d=>{let mud=false;for(const s of l){const x=d.msgs.find(z=>z.i===s.id);
        if(x&&(RK[s.status]||0)>(RK[x.s]||0)){x.s=s.status;if(s.status==='failed')x.erro=String(((s.errors||[])[0]||{}).title||'não entregue').slice(0,120);mud=true}}return mud?d:null}).catch(()=>{}))}
    const nomes={};for(const c of v.contacts||[])if(c&&c.wa_id)nomes[String(c.wa_id).replace(/\D/g,'')]=((c.profile||{}).name||'').slice(0,60);
    for(const ec of v.message_echoes||[]){const to=String((ec&&ec.to)||'').replace(/\D/g,'');if(!to)continue;   // a equipe respondeu pelo app WhatsApp Business: o robô fica quieto 2 h nessa conversa
      tr.push((async()=>{const st=base(cli),ct=(await st.privGet('wa|ct|'+to))||{};await st.privPut('wa|ct|'+to,{...ct,humano:Date.now()+2*3600e3});
        if(ec.type==='reaction')return;const mm={...waMsg(ec),d:'o',q:'p',s:'sent'};if(mm.m&&mm.m.id){const r=await waBaixar(cfg,pid,cli,mm.m.id);if(r)Object.assign(mm.m,r)}
        await waChatMud(base,cli,to,d=>{if(d.msgs.some(x=>x.i===mm.i))return null;d.p=pid;d.msgs.push(mm);d.msgs.sort((a,b)=>a.em-b.em);d.u=waPrev(mm).slice(0,140);d.ue=Math.max(d.ue||0,mm.em);d.at=0;d.nl=0;return d})})().catch(x=>console.log('wa eco',String(x).slice(0,200))))}
    for(const msg of v.messages||[]){if(!msg||!msg.from||WAID.has(msg.id))continue;WAID.set(msg.id,agora);
      const fone=String(msg.from).replace(/\D/g,'');
      if(msg.type==='reaction'){const rc=msg.reaction||{};tr.push(waChatMud(base,cli,fone,d=>{const x=d.msgs.find(z=>z.i===rc.message_id);if(!x)return null;x.r=rc.emoji||'';return d}).catch(()=>{}));continue}
      {const mm=waMsg(msg);if(agora-mm.em<60e3&&agora>=mm.em)mm.em=agora;tr.push((async()=>{if(mm.m&&mm.m.id){const r=await waBaixar(cfg,pid,cli,mm.m.id);if(r)Object.assign(mm.m,r)}await waGrava(base,cli,pid,fone,mm,nomes[fone])})().catch(x=>console.log('wa grava',String(x).slice(0,200))))}
      if(msg.timestamp&&agora-(+msg.timestamp)*1000>15*60e3)continue;   // mensagem antiga (reenvio/sincronização): não responde
      let texto='',botao='';if(msg.type==='text')texto=(msg.text||{}).body;
      else if(msg.type==='interactive'){const r=msg.interactive.button_reply||msg.interactive.list_reply||{};botao=String(r.id||'')}
      else if(msg.type==='button')texto=(msg.button||{}).text;
      tr.push(waResponder(base,cfg,pid,cli,String(msg.from).replace(/\D/g,''),texto,botao,msg.id,msg.type).catch(x=>console.log('wa resp',String(x).slice(0,300))))}}
  await Promise.all(tr);await waAnotar(base,cfg).catch(x=>console.log('wa anotar',String(x).slice(0,150)));await waTratarErros(base).catch(()=>{});return J(200,{ok:1})};
const WAORIG=new Set(['https://central.grsoftware.com.br','https://central.legislagov.com.br','https://teste.legislagov.com.br']);
const waCfgRota=async(base,e,h,m)=>{const o=h.origin||'',cors=WAORIG.has(o)?{'access-control-allow-origin':o,'access-control-allow-headers':'content-type,x-central','access-control-allow-methods':'GET,POST,OPTIONS',vary:'origin'}:{};
  const R=(s,b)=>({statusCode:s,headers:{'content-type':'application/json','cache-control':'no-store',...cors},body:JSON.stringify(b)});
  if(m==='OPTIONS')return{statusCode:204,headers:cors,body:''};
  const r=await post('rest/socio',{token:String(h['x-central']||'')}).catch(()=>({s:0,b:{}}));if(r.s!==200||!r.b.ok)return R(403,{ok:false,erro:'Entre na Central de novo.'});
  let cfg=await waCfg(base);
  if(m==='POST'){const b=corpo(e),n={...cfg,numeros:{...(cfg.numeros||{})}};
    if(b.segredo)n.segredo=String(b.segredo).trim().slice(0,120);if(b.token)n.token=String(b.token).trim().slice(0,800);
    if(b.padrao&&CLI_RE.test(b.padrao))n.padrao=b.padrao;if(b.configId!==undefined)n.configId=String(b.configId).replace(/\D/g,'').slice(0,30);
    if(b.iaChave!==undefined){const k=String(b.iaChave).trim();if(!k)delete n.iaChave;else if(/^sk-ant-[\w-]{20,200}$/.test(k))n.iaChave=k}if(b.iaModelo!==undefined)n.iaModelo=String(b.iaModelo).replace(/[^\w.:-]/g,'').slice(0,80);
    if(b.despausar&&/^\d{5,25}$/.test(b.despausar)){const sv={pausa:{},alertas:[],...((await waGl(base).privGet('wa|saude'))||{})};sv.pausa={...sv.pausa};delete sv.pausa[b.despausar];await waGl(base).privPut('wa|saude',sv);WAS.delete('s')}
    if(b.numero&&/^\d{5,25}$/.test(b.numero)){if(b.cliente&&CLI_RE.test(b.cliente))n.numeros[b.numero]=b.cliente;else delete n.numeros[b.numero]}
    if(b.novoVerify)n.verify=CR.randomBytes(18).toString('base64url');
    await waGl(base).privPut('wa|cfg',n);WAC.delete('c');cfg=n}
  return R(200,{ok:true,webhook:'https://restaurante.grsoftware.com.br/api/whatsapp',verify:cfg.verify,temSegredo:!!cfg.segredo,temToken:!!cfg.token,numeros:cfg.numeros||{},padrao:cfg.padrao||LEGADO,configId:cfg.configId||'',temIA:!!cfg.iaChave,iaModelo:cfg.iaModelo||'',saude:await waSaude(base),info:Object.fromEntries(Object.entries(cfg.info||{}).map(([k,v])=>{const {pin,...x}=v;return [k,x]}))})};
/* ===== Contas de cliente da loja (29/12/2026, Quitanda da Roça): cadastro com CPF e e-mail confirmado por link, entrar, minha conta e assinatura.
   Guardado no espaço privado do comércio: conta|<id>, contaE|<e-mail>, contaC|<cpf>, contas|idx (resumo para o painel do comércio). */
const lCpfOk=c=>{c=String(c||'').replace(/\D/g,'');if(c.length!==11||/^(\d)\1{10}$/.test(c))return false;const d=k=>{let s=0;for(let i=0;i<k;i++)s+=+c[i]*(k+1-i);const r=s*10%11%10;return r};return d(9)===+c[9]&&d(10)===+c[10]};
const lMail=x=>String(x||'').trim().toLowerCase().slice(0,120);
const lHash=(senha,sal)=>CR.scryptSync(String(senha),sal,32).toString('base64url');
const lTok=(cli,id)=>{const p=Buffer.from(JSON.stringify({c:cli,i:id,e:Date.now()+60*86400000})).toString('base64url');return p+'.'+hm('loja|'+p)};
const lTokLer=t=>{const[p,s]=String(t||'').split('.');if(!p||!s||hm('loja|'+p)!==s)return null;try{const o=JSON.parse(Buffer.from(p,'base64url').toString());return o.e>Date.now()?o:null}catch(x){return null}};
const lIpM=new Map();
const lLimite=(e,k,n)=>{const ip=((e.requestContext||{}).http||{}).sourceIp||'?',key=k+'|'+ip,t=Date.now(),l=(lIpM.get(key)||[]).filter(x=>t-x<3600000);if(l.length>=n)return true;l.push(t);if(lIpM.size>2000)lIpM.clear();lIpM.set(key,l);return false};
/* composição pública da cesta do plano (nomes dos produtos, sem custo) */
const cestaPub=(p,ps)=>{const c=p.cesta||{},nm=new Map(ps.map(q=>[q.id,q.nome+(q.unidade?' '+q.unidade:'')]));return{tipo:['fixa','sazonal','personalizada'].includes(c.tipo)?c.tipo:'fixa',entrega:c.entrega||'dias',dias:Array.isArray(c.dias)?c.dias.slice(0,8):[],semana:c.semana!=null?+c.semana:null,cobranca:c.cobranca||'mensal',porCiclo:+c.porCiclo||0,qtd:+c.qtd||0,
  itens:(Array.isArray(c.itens)?c.itens:[]).slice(0,40).map(i=>({pid:String(i.pid||''),n:nm.get(i.pid)||i.n||'',q:+i.q||1,un:i.un||'',opc:!!i.opc})).filter(i=>i.n),vagas:c.limite>0?Math.max(0,c.limite-(+c.ocupadas||0)):null}};
const lPub=x=>({id:x.id,nome:x.nome,email:x.email,cpf:x.cpf,fone:x.fone,endereco:x.endereco,ref:x.ref||'',confirmado:!!x.confirmado,assin:x.assin||null,sol:x.sol||null,pref:Array.isArray(x.pref)?x.pref:[]});
const lAssinAtiva=a=>!!(a&&a.situacao==='ativa'&&(!a.pagoAte||a.pagoAte>=new Date().toISOString().slice(0,10)));
const lIdx=async(st,x)=>{for(let k=0;k<4;k++){const ix=(await st.privGet('contas|idx'))||{};ix[x.id]={n:x.nome,e:x.email,f:x.fone,end:x.endereco,ref:x.ref||'',ok:!!x.confirmado,pl:(x.assin||{}).plano||'',sit:(x.assin||{}).situacao||'',pg:(x.assin||{}).pagoAte||'',cr:x.criado,pref:Array.isArray(x.pref)?x.pref.slice(0,40):[],pid:(x.assin||{}).pid||'',desde:(x.assin||{}).desde||'',sol:x.sol&&x.sol.aberta?x.sol:null};await st.privPut('contas|idx',ix);return}};
const lEmail=async(para,assunto,texto)=>{try{const S=require('@aws-sdk/client-sesv2'),ses=new S.SESv2Client({region:'sa-east-1'});
  await ses.send(new S.SendEmailCommand({FromEmailAddress:'GR Software <nao-responda@grsoftware.com.br>',Destination:{ToAddresses:[para]},Content:{Simple:{Subject:{Data:assunto,Charset:'UTF-8'},Body:{Text:{Data:texto,Charset:'UTF-8'}}}}}));return true}catch(x){console.log('loja email',String(x).slice(0,200));return false}};
const lOrigem=e=>{const h=String(((e.headers||{}).host)||'');return /(^|\.)(grsoftware\.com\.br|legislagov\.com\.br)$/.test(h)?'https://'+h:'https://restaurante.grsoftware.com.br'};

/* ===== Mercado Pago (30/12/2026): Checkout Pro (Pix e cartão). As credenciais são do lojista, guardadas só no servidor (priv 'mp').
   Um pagamento só conta como pago quando o próprio Mercado Pago confirma (o aviso é conferido buscando o pagamento na API). ===== */
const MPAPI='https://api.mercadopago.com';
const mpReq=async(tk,metodo,cam,corpo,idem)=>{const r=await fetch(MPAPI+cam,{method:metodo,headers:{authorization:'Bearer '+tk,'content-type':'application/json',...(idem?{'x-idempotency-key':idem}:{})},body:corpo?JSON.stringify(corpo):undefined});
  let d={};try{d=await r.json()}catch(x){}return {s:r.status,d}};
const mpCred=async st=>{const m=await st.privGet('mp');return m&&m.on&&m.token?m:null};
const mpAviso=cli=>'https://restaurante.grsoftware.com.br/api/mp/aviso?c='+cli;
async function mpPreferencia(st,{titulo,valor,ref,volta,email,nome}){const m=await mpCred(st);if(!m)return null;const v=Math.round(+valor*100)/100;if(!(v>0))return null;
  const r=await mpReq(m.token,'POST','/checkout/preferences',{items:[{title:String(titulo).slice(0,120),quantity:1,unit_price:v,currency_id:'BRL'}],external_reference:ref,notification_url:mpAviso(st.cli),
    back_urls:{success:volta,pending:volta,failure:volta},auto_return:'approved',...(email?{payer:{email,name:nome||''}}:{}),statement_descriptor:String(m.nome||'').replace(/[^A-Za-z0-9 ]/g,'').slice(0,22)||undefined},ref+'|'+v);
  if(r.s>=300||!r.d.init_point){console.log('mp pref',r.s,JSON.stringify(r.d).slice(0,300));return null}return {url:r.d.init_point,id:r.d.id}}
const mpFimCiclo=(cob)=>{const h=new Date();if(cob==='semanal'){h.setDate(h.getDate()+6);return h.toISOString().slice(0,10)}if(cob==='quinzenal'){h.setDate(h.getDate()+13);return h.toISOString().slice(0,10)}return new Date(Date.UTC(h.getFullYear(),h.getMonth()+1,0)).toISOString().slice(0,10)};
async function mpAvisoRota(base,e,q){const cli=CLI_RE.test(q.c||'')?q.c:'';if(!cli)return J(200,{ok:1});const st=base(cli),b=corpo(e),pid=String((b.data&&b.data.id)||q['data.id']||(q.topic==='payment'?q.id:'')||'');
  if(!/^\d{4,20}$/.test(pid))return J(200,{ok:1});const m=await mpCred(st);if(!m)return J(200,{ok:1});
  const r=await mpReq(m.token,'GET','/v1/payments/'+pid);if(r.s!==200)return J(r.s>=500?502:200,{ok:0});const pg=r.d,ref=String(pg.external_reference||''),stt=String(pg.status||''),val=+pg.transaction_amount||0;
  const reg={id:pid,status:stt,valor:val,meio:pg.payment_type_id||'',em:new Date().toISOString()};
  const ja=await st.privGet('mppg|'+pid);if(ja&&ja.status===stt)return J(200,{ok:1});await st.privPut('mppg|'+pid,{...reg,ref});
  const ok=stt==='approved',estorno=['refunded','charged_back','cancelled'].includes(stt);
  if(ref.startsWith('ped|')){const id=ref.slice(4);for(let k=0;k<4;k++){const x=await st.get('mesas',id);if(!x||x.del||!x.data)break;const d=x.data,tot=(d.itens||[]).reduce((s,i)=>s+(+i.preco||0)*(+i.qtd||0),0);
      if(ok&&val+0.01<tot){console.log('mp valor menor',cli,id,val,tot);break}const nd={...d,mpPg:reg,...(ok?{pago:true,pagoEm:reg.em}:estorno?{pago:false}:{})};
      if(await st.put({col:'mesas',id,ver:x.ver+1,ts:Date.now(),del:false,data:nd},x.ver)){
        if(ok&&d.conta&&d.assinatura&&d.assinatura.planos&&d.assinatura.planos.length){const c=await st.privGet('conta|'+d.conta);if(c&&c.assin){const v=await cardapio(st),pl=v.produtos.find(z=>z.plano&&z.nome===c.assin.plano);c.assin.situacao='ativa';c.assin.pagoAte=mpFimCiclo(pl&&pl.cesta&&pl.cesta.cobranca);c.assin.hist=[...(c.assin.hist||[]),{em:reg.em,sit:'ativa',pg:c.assin.pagoAte,mot:'pago no Mercado Pago'}].slice(-36);await st.privPut('conta|'+c.id,c);await lIdx(st,c)}}
        break}}}
  else if(ref.startsWith('assin|')&&ok){const [,cid,ate]=ref.split('|'),c=await st.privGet('conta|'+cid);if(c&&c.assin&&/^\d{4}-\d{2}-\d{2}$/.test(ate||'')){if(!c.assin.pagoAte||c.assin.pagoAte<ate){c.assin.situacao='ativa';c.assin.pagoAte=ate;c.assin.hist=[...(c.assin.hist||[]),{em:reg.em,sit:'ativa',pg:ate,mot:'pago no Mercado Pago'}].slice(-36);await st.privPut('conta|'+c.id,c);await lIdx(st,c)}
      const vid='qa-'+cid+'-'+ate.slice(0,7);if(!await st.get('vendas',vid))await st.put({col:'vendas',id:vid,ver:1,ts:Date.now(),del:false,data:{id:vid,mesa:'',rotulo:'Assinatura — '+(c.nome||''),itens:[{pid:c.assin.pid||'',nome:c.assin.plano||'Assinatura',preco:val,custo:0,qtd:1}],total:val,custo:0,lucro:val,pagamento:'Mercado Pago',data:reg.em,movId:'',cpf:'',nota:null,garcom:'',fechadoPor:'Mercado Pago',conta:cid,cliente:{nome:c.nome,fone:c.fone,endereco:c.endereco,tipo:'entrega'}}},0)}}
  return J(200,{ok:1})}
const lojaRota=async(base,e,p,m,q)=>{const b=m==='POST'?corpo(e):{},cli=CLI_RE.test(b.c||q.c||'')?(b.c||q.c):'';if(!cli)return J(400,{erro:'Loja não encontrada.'});
  const st=base(cli),v=await cardapio(st);if(!v.assin)return J(404,{erro:'Esta loja não tem cadastro de clientes.'});
  const ler=async id=>id?await st.privGet('conta|'+id):null,grava=async x=>{await st.privPut('conta|'+x.id,x);await lIdx(st,x)};
  const auth=(e.headers||{}).authorization||'',tk=lTokLer(auth.replace(/^Bearer\s+/i,''));
  const mandarLink=async x=>{x.tok=CR.randomBytes(18).toString('base64url');x.tokExp=Date.now()+48*3600000;x.envio=Date.now();await grava(x);await st.privPut('contaT|'+x.tok,{id:x.id});
    const link=lApp(e,cli)+'&confirmar='+x.tok;
    return lEmail(x.email,'Confirme seu e-mail · '+v.loja.nome,`Olá, ${x.nome.split(' ')[0]}!\n\nPara ativar sua conta na ${v.loja.nome}, abra o link abaixo (vale 48 horas):\n\n${link}\n\nDepois de confirmar, você pode instalar o app no celular, escolher seu plano e acompanhar suas entregas.\n\nSe não foi você, é só ignorar este e-mail.\n\n${v.loja.nome}`)};
  if(p==='/loja/cadastro'&&m==='POST'){if(lLimite(e,'cad',8))return J(429,{erro:'Muitos cadastros deste aparelho. Tente mais tarde.'});
    const nome=String(b.nome||'').trim().replace(/\s+/g,' ').slice(0,80),cpf=String(b.cpf||'').replace(/\D/g,''),email=lMail(b.email),fone=String(b.fone||'').replace(/\D/g,'').slice(0,13),end=String(b.endereco||'').trim().slice(0,200),ref=String(b.ref||'').trim().slice(0,120),senha=String(b.senha||'');
    if(nome.split(' ').length<2)return J(400,{erro:'Escreva seu nome completo.'});if(!lCpfOk(cpf))return J(400,{erro:'CPF inválido. Confira os números.'});
    if(!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email))return J(400,{erro:'E-mail inválido.'});if(fone.length<10)return J(400,{erro:'Escreva seu WhatsApp com DDD.'});
    if(end.length<8)return J(400,{erro:'Escreva o endereço de entrega (rua, número, bairro).'});if(senha.length<6)return J(400,{erro:'A senha precisa ter pelo menos 6 letras ou números.'});
    if(await st.privGet('contaE|'+email))return J(409,{erro:'Já existe uma conta com este e-mail. Entre com ele ou recupere a senha.'});
    if(await st.privGet('contaC|'+cpf))return J(409,{erro:'Já existe uma conta com este CPF. Entre com ele.'});
    const id='u'+Date.now().toString(36)+CR.randomBytes(3).toString('hex'),sal=CR.randomBytes(12).toString('base64url');
    if(!await st.privPutNovo('contaE|'+email,{id}))return J(409,{erro:'Já existe uma conta com este e-mail.'});await st.privPut('contaC|'+cpf,{id});
    const x={id,nome,cpf,email,fone,endereco:end,ref,sal,hash:lHash(senha,sal),confirmado:false,criado:new Date().toISOString()};
    const ok=await mandarLink(x);return J(200,{ok:1,enviado:ok,email})}
  if(p==='/loja/reenviar'&&m==='POST'){if(lLimite(e,'reenv',6))return J(429,{erro:'Espere um pouco antes de pedir de novo.'});const r=await st.privGet('contaE|'+lMail(b.email)),x=r&&await ler(r.id);
    if(x&&!x.confirmado&&!(x.envio&&Date.now()-x.envio<120000))await mandarLink(x);return J(200,{ok:1})}
  /* recuperar a senha (30/12/2026): link de 1 hora no e-mail; a resposta é sempre igual (não revela se a conta existe) */
  if(p==='/loja/esqueci'&&m==='POST'){if(lLimite(e,'esq',5))return J(429,{erro:'Espere um pouco antes de pedir de novo.'});const u=String(b.usuario||'').trim(),dg=u.replace(/\D/g,''),r=/@/.test(u)?await st.privGet('contaE|'+lMail(u)):dg.length===11?await st.privGet('contaC|'+dg):null,x=r&&await ler(r.id);
    if(x&&!(x.renvio&&Date.now()-x.renvio<120000)){x.rtok=CR.randomBytes(18).toString('base64url');x.rtokExp=Date.now()+3600000;x.renvio=Date.now();await grava(x);await st.privPut('contaR|'+x.rtok,{id:x.id});
      const link=lApp(e,cli)+'&nova='+x.rtok;await lEmail(x.email,'Nova senha · '+v.loja.nome,`Olá, ${x.nome.split(' ')[0]}!\n\nRecebemos um pedido para trocar a senha da sua conta na ${v.loja.nome}. Para criar uma senha nova, abra o link abaixo (vale 1 hora):\n\n${link}\n\nSe não foi você, ignore este e-mail: sua senha continua a mesma.\n\n${v.loja.nome}`)}
    return J(200,{ok:1})}
  if(p==='/loja/nova-senha'&&m==='POST'){const tok=String(b.tok||''),senha=String(b.senha||'');if(tok.length<20)return J(400,{erro:'Link inválido.'});if(senha.length<6)return J(400,{erro:'A senha precisa ter pelo menos 6 letras ou números.'});
    const rt=await st.privGet('contaR|'+tok),x=rt&&await ler(rt.id);if(!x||x.rtok!==tok)return J(404,{erro:'Link já usado ou inválido. Peça outro em “Esqueci a senha”.'});if(x.rtokExp<Date.now())return J(410,{erro:'Este link venceu. Peça outro em “Esqueci a senha”.'});
    x.sal=CR.randomBytes(12).toString('base64url');x.hash=lHash(senha,x.sal);x.confirmado=true;delete x.rtok;delete x.rtokExp;await grava(x);return J(200,{ok:1,token:lTok(cli,x.id),conta:lPub(x)})}
  if(p==='/loja/confirmar'&&m==='POST'){const tok=String(b.tok||'');if(tok.length<20)return J(400,{erro:'Link inválido.'});
    const rt=await st.privGet('contaT|'+tok);{const id=rt&&rt.id,x=await ler(id);
      if(x&&x.tok===tok){if(x.tokExp<Date.now())return J(410,{erro:'Este link venceu. Entre com seu e-mail para receber outro.'});x.confirmado=true;delete x.tok;await grava(x);return J(200,{ok:1,token:lTok(cli,id),conta:lPub(x)})}}
    return J(404,{erro:'Link já usado ou inválido. Entre com seu e-mail e senha.'})}
  if(p==='/loja/entrar'&&m==='POST'){if(lLimite(e,'ent',20))return J(429,{erro:'Muitas tentativas. Espere alguns minutos.'});
    const u=String(b.usuario||'').trim(),dg=u.replace(/\D/g,''),r=/@/.test(u)?await st.privGet('contaE|'+lMail(u)):dg.length===11?await st.privGet('contaC|'+dg):/^[a-z0-9._-]{3,30}$/i.test(u)?await st.privGet('contaU|'+u.toLowerCase()):null,x=r&&await ler(r.id);
    if(!x||lHash(String(b.senha||''),x.sal)!==x.hash)return J(401,{erro:'E-mail/CPF ou senha não conferem.'});
    if(!x.confirmado)return J(403,{erro:'Falta confirmar seu e-mail. Abra o link que mandamos para '+x.email+'.',confirmar:true,email:x.email});
    return J(200,{ok:1,token:lTok(cli,x.id),conta:lPub(x)})}
  if(!tk||tk.c!==cli)return J(401,{erro:'Entre na sua conta.'});const x=await ler(tk.i);if(!x)return J(401,{erro:'Entre na sua conta.'});
  if(p==='/loja/eu'&&m==='GET'){const ps=[];return J(200,{ok:1,conta:lPub(x),ativa:lAssinAtiva(x.assin)})}
  /* 30/12/2026: o cliente pede pausa, troca de plano ou cancelamento — a loja confirma no painel (Assinantes) */
  if(p==='/loja/solicitar'&&m==='POST'){const t=['pausa','troca','cancelar','voltar'].includes(b.tipo)?b.tipo:'';if(!t)return J(400,{erro:'Escolha o que deseja.'});if(!x.assin||!x.assin.plano)return J(400,{erro:'Você ainda não tem assinatura.'});
    x.sol={tipo:t,obs:String(b.obs||'').trim().slice(0,300),plano:String(b.plano||'').slice(0,60),em:new Date().toISOString(),aberta:true};await grava(x);return J(200,{ok:1,sol:x.sol})}
  /* pagar online: a assinatura (renovação do ciclo) ou um pedido aberto da conta */
  if(p==='/loja/pagar'&&m==='POST'){if(!v.mp)return J(400,{erro:'O pagamento online ainda não está ligado nesta loja.'});const volta=lApp(e,cli)+'&pago=1';
    if(b.pedido){const o=(x.peds||[]).find(z=>z.id===String(b.pedido)),md=o&&await st.get('mesas',o.id);if(!md||md.del||!md.data)return J(404,{erro:'Este pedido não está mais em aberto.'});if(md.data.pago)return J(400,{erro:'Este pedido já está pago.'});
      const tot=(md.data.itens||[]).reduce((s,i)=>s+(+i.preco||0)*(+i.qtd||0),0),pr=await mpPreferencia(st,{titulo:'Pedido nº '+md.data.num+' · '+v.loja.nome,valor:tot,ref:'ped|'+o.id,volta,email:x.email,nome:x.nome});return pr?J(200,{ok:1,pagar:pr.url}):J(502,{erro:'Não foi possível abrir o pagamento. Tente de novo.'})}
    const a=x.assin,pl=a&&v.produtos.find(z=>z.plano&&(z.id===a.pid||z.nome===a.plano));if(!a||!pl)return J(400,{erro:'Você ainda não tem assinatura.'});if(['cancelada','encerrada'].includes(a.situacao))return J(400,{erro:'Sua assinatura está cancelada.'});
    const ate=mpFimCiclo(pl.cesta&&pl.cesta.cobranca);if(a.pagoAte&&a.pagoAte>=ate)return J(400,{erro:'O ciclo atual já está pago.'});const pr=await mpPreferencia(st,{titulo:pl.nome+' · '+v.loja.nome,valor:pl.preco,ref:'assin|'+x.id+'|'+ate,volta,email:x.email,nome:x.nome});
    return pr?J(200,{ok:1,pagar:pr.url}):J(502,{erro:'Não foi possível abrir o pagamento. Tente de novo.'})}
  /* cesta personalizada: o cliente escolhe os itens (até o limite do plano) */
  if(p==='/loja/preferencias'&&m==='POST'){const pl=v.produtos.find(q=>q.plano&&x.assin&&(q.id===x.assin.pid||q.nome===x.assin.plano)),c=pl&&pl.cesta;if(!c||c.tipo!=='personalizada')return J(400,{erro:'Seu plano não tem escolha de itens.'});
    const ok=new Set(c.itens.map(i=>i.pid)),l=[...new Set((Array.isArray(b.itens)?b.itens:[]).map(String))].filter(k=>ok.has(k)).slice(0,Math.max(1,c.qtd||40));x.pref=l;await grava(x);return J(200,{ok:1,pref:l})}
  /* 30/12/2026: Meus pedidos — situação de cada pedido: ainda aberto no painel (novo, separando, saiu), entregue (virou venda q-<id>) ou cancelado */
  if(p==='/loja/pedidos'&&m==='GET'){const l=(x.peds||[]).slice(0,20);const r=await Promise.all(l.map(async o=>{const md=await st.get('mesas',o.id);
      if(md&&!md.del&&md.data)return{...o,sit:md.data.qst||'novo',saiuEm:md.data.saiuEm||'',pago:!!md.data.pago};
      const vd=await st.get('vendas','q-'+o.id);if(vd&&!vd.del&&vd.data)return{...o,sit:'entregue',em:vd.data.data||'',pago:true};return{...o,sit:'cancelado'}}));
    return J(200,{ok:1,pedidos:r})}
  if(p==='/loja/conta'&&m==='POST'){const fone=String(b.fone||'').replace(/\D/g,'').slice(0,13),end=String(b.endereco||'').trim().slice(0,200);
    if(fone.length>=10)x.fone=fone;if(end.length>=8)x.endereco=end;if(b.ref!=null)x.ref=String(b.ref).trim().slice(0,120);
    if(b.senha){if(String(b.senha).length<6)return J(400,{erro:'A senha nova precisa ter pelo menos 6 letras ou números.'});if(lHash(String(b.atual||''),x.sal)!==x.hash)return J(401,{erro:'A senha atual não confere.'});x.hash=lHash(String(b.senha),x.sal)}
    await grava(x);return J(200,{ok:1,conta:lPub(x)})}
  return J(404,{erro:'rota'})};
/* painel do comércio: assinantes */
const lojaAdm=async(st,e,p,m)=>{if(p==='/loja-adm/contas'&&m==='GET'){const ix=(await st.privGet('contas|idx'))||{};return J(200,{ok:1,contas:Object.entries(ix).map(([id,o])=>({id,...o}))})}
  if(p==='/loja-adm/mp'&&m==='GET'){const x=await st.privGet('mp');return J(200,{ok:1,on:!!(x&&x.on),conectado:!!(x&&x.token),nome:(x&&x.nome)||'',teste:!!(x&&x.teste)})}
  if(p==='/loja-adm/mp'&&m==='POST'){const b=corpo(e),ant=(await st.privGet('mp'))||{},tk=String(b.token||'').trim();let nv={...ant,on:!!b.on};
    if(tk){if(!/^(APP_USR|TEST)-[A-Za-z0-9-]{20,200}$/.test(tk))return J(400,{erro:'Isso não parece um Access Token do Mercado Pago (começa com APP_USR- ou TEST-).'});const r=await mpReq(tk,'GET','/users/me');if(r.s!==200)return J(400,{erro:'O Mercado Pago não aceitou este Access Token. Confira e cole de novo.'});
      nv={...nv,token:tk,nome:String(r.d.nickname||r.d.first_name||'').slice(0,60),teste:tk.startsWith('TEST-'),em:new Date().toISOString()}}
    if(b.desconectar)nv={on:false};if(nv.on&&!nv.token)return J(400,{erro:'Cole o Access Token antes de ligar.'});await st.privPut('mp',nv);pubM.delete(st.cli);return J(200,{ok:1,on:!!nv.on,conectado:!!nv.token,nome:nv.nome||'',teste:!!nv.teste})}
  if(p==='/loja-adm/mp-link'&&m==='POST'){const b=corpo(e),x=await st.privGet('conta|'+String(b.id||''));if(!x||!x.assin)return J(404,{erro:'Assinante não encontrado.'});const v=await cardapio(st),pl=v.produtos.find(z=>z.plano&&(z.id===x.assin.pid||z.nome===x.assin.plano));if(!pl)return J(400,{erro:'Plano não encontrado.'});
    const ate=mpFimCiclo(pl.cesta&&pl.cesta.cobranca),pr=await mpPreferencia(st,{titulo:pl.nome+' · '+v.loja.nome,valor:pl.preco,ref:'assin|'+x.id+'|'+ate,volta:lApp(e,st.cli)+'&pago=1',email:x.email,nome:x.nome});
    return pr?J(200,{ok:1,url:pr.url,ate,fone:x.fone,nome:x.nome,plano:pl.nome}):J(400,{erro:'Ligue o pagamento online (Mercado Pago) antes.'})}
  if(p==='/loja-adm/conta'&&m==='GET'){const x=await st.privGet('conta|'+String(((e.queryStringParameters||{}).id)||''));if(!x)return J(404,{erro:'Cliente não encontrado.'});return J(200,{ok:1,conta:{...lPub(x),peds:(x.peds||[]).slice(0,30),sol:x.sol||null,criado:x.criado}})}
  if(p==='/loja-adm/assin'&&m==='POST'){const b=corpo(e),x=await st.privGet('conta|'+String(b.id||''));if(!x)return J(404,{erro:'Cliente não encontrado.'});
    const a=x.assin||{};const sit=['ativa','aguardando pagamento','atrasada','pausada','cancelada','encerrada'].includes(b.situacao)?b.situacao:a.situacao;if(b.pid)a.pid=String(b.pid).slice(0,60);if(b.fecharSol&&x.sol)x.sol={...x.sol,aberta:false,resp:String(b.resp||'').slice(0,200),em2:new Date().toISOString()};
    if(b.plano)a.plano=String(b.plano).slice(0,60);a.situacao=sit;if(b.pagoAte!=null)a.pagoAte=/^\d{4}-\d{2}-\d{2}$/.test(b.pagoAte)?b.pagoAte:'';
    a.hist=[...(a.hist||[]),{em:new Date().toISOString(),sit,pg:a.pagoAte||'',...(b.motivo?{mot:String(b.motivo).slice(0,120)}:{})}].slice(-36);x.assin=a;await st.privPut('conta|'+x.id,x);await lIdx(st,x);return J(200,{ok:1,assin:a})}
  return null};
const corpo=e=>{let b=e.body||'{}';if(e.isBase64Encoded)b=Buffer.from(b,'base64').toString();try{return JSON.parse(b)}catch(x){return{}}};
/* 25/12/2026: a Central (GR) cadastra os garçons do app (nome + PIN) direto na lista do comércio, a mesma do Ajustes › Garçons.
   Antes, o "garçom" criado na Central virava usuário com senha, que o app do garçom (nome + PIN) não enxerga. */
const garconsCfgRota=async(base,e,h,m,q)=>{const o=h.origin||'',cors=WAORIG.has(o)?{'access-control-allow-origin':o,'access-control-allow-headers':'content-type,x-central','access-control-allow-methods':'GET,POST,OPTIONS',vary:'origin'}:{};
  const R=(s,b)=>({statusCode:s,headers:{'content-type':'application/json','cache-control':'no-store',...cors},body:JSON.stringify(b)});
  if(m==='OPTIONS')return{statusCode:204,headers:cors,body:''};
  const r=await post('rest/socio',{token:String(h['x-central']||'')}).catch(()=>({s:0,b:{}}));if(r.s!==200||!r.b.ok)return R(403,{ok:false,erro:'Entre na Central de novo.'});
  const b=m==='POST'?corpo(e):{},cli=String(b.c||q.c||'');if(!CLI_RE.test(cli))return R(400,{ok:false,erro:'Comércio inválido.'});
  const st=base(cli),lista=gs=>R(200,{ok:true,garcons:gs.map(x=>({id:x.id,nome:x.nome,temPin:/^\d{4}$/.test(String(x.pin||'')),bloqueado:!!x.bloqueado}))});
  if(m!=='POST')return lista(await garcons(st));
  const nome=String(b.nome||'').replace(/\s+/g,' ').trim().slice(0,40),pin=String(b.pin||'').replace(/\D/g,''),id=String(b.id||'');
  if(!b.excluir&&!id&&!nome)return R(400,{ok:false,erro:'Escreva o nome do garçom.'});
  if(!b.excluir&&b.bloquear===undefined&&(pin||!id)&&!/^\d{4}$/.test(pin))return R(400,{ok:false,erro:'O PIN tem 4 números.'});
  for(let t=0;t<4;t++){const x=await st.get('config','geral'),d={...((x&&!x.del&&x.data)||{})},gs=(d.garcons||[]).slice();
    if(!b.excluir&&pin&&gs.some(y=>y&&y.id!==id&&String(y.pin||'')===pin))return R(409,{ok:false,erro:'Esse PIN já é de outro garçom. Escolha outro.'});
    if(b.excluir){const i=gs.findIndex(y=>y.id===id);if(i<0)return lista(gs.filter(y=>y&&y.id&&y.nome));gs.splice(i,1)}
    else if(id){const i=gs.findIndex(y=>y.id===id);if(i<0)return R(404,{ok:false,erro:'Garçom não encontrado.'});gs[i]={...gs[i],...(nome?{nome}:{}),...(pin?{pin}:{})};if(b.bloquear!==undefined){if(b.bloquear)gs[i].bloqueado=true;else delete gs[i].bloqueado}}
    else{if(gs.some(y=>y&&String(y.nome||'').toLowerCase()===nome.toLowerCase()))return R(409,{ok:false,erro:'Já existe um garçom com esse nome.'});
      gs.push({id:'g'+Date.now().toString(36)+CR.randomBytes(3).toString('hex'),nome,pin})}
    d.garcons=gs;
    if(await st.put({col:'config',id:'geral',ver:(x?x.ver:0)+1,ts:Date.now(),del:false,data:d},x?x.ver:0)){console.log('garcons-cfg',cli,b.excluir?'excluir':b.bloquear!==undefined?(b.bloquear?'bloquear':'liberar'):id?'editar':'novo',r.b.nome||'');return lista(gs.filter(y=>y&&y.id&&y.nome))}}
  return R(409,{ok:false,erro:'O caixa estava salvando ao mesmo tempo. Tente de novo.'})};
const mk=base=>async e=>{
  const m=e.requestContext.http.method,p=(e.rawPath||'').replace(/^\/api/,''),h=e.headers||{},t=h['x-lg-token'],q=e.queryStringParameters||{};
  if(p==='/ping')return J(200,{ok:1});
  if(p==='/whatsapp'&&(m==='GET'||m==='POST'))return waWebhook(base,e,h,q,m);
  if(p==='/wa-cfg')return waCfgRota(base,e,h,m);
  if(p==='/garcons-cfg')return garconsCfgRota(base,e,h,m,q);
  // e-mail (código de confirmação etc.): a Central só manda o número; o conteúdo vem da própria Central (uma vez só)
  if(p==='/_email'&&m==='POST'){const b=corpo(e),id=String(b.id||'');if(!/^[A-Za-z0-9_-]{16,40}$/.test(id))return J(400,{ok:false});
    const r=await post('rest/saida',{id});if(r.s!==200||!r.b.para)return J(404,{ok:false});
    try{const S=require('@aws-sdk/client-sesv2'),ses=new S.SESv2Client({region:'sa-east-1'});
      await ses.send(new S.SendEmailCommand({FromEmailAddress:r.b.de||'GR Software <nao-responda@grsoftware.com.br>',Destination:{ToAddresses:[String(r.b.para)]},
        Content:{Simple:{Subject:{Data:String(r.b.assunto||''),Charset:'UTF-8'},Body:{Text:{Data:String(r.b.texto||''),Charset:'UTF-8'}}}}}));
      return J(200,{ok:true})}catch(x){console.log('email',String(x).slice(0,300));return J(502,{ok:false})}}
  // cardápio digital público: ?c=cliente (sem c = o primeiro restaurante)
  const pubSt=()=>base(CLI_RE.test(q.c||'')?q.c:LEGADO);
  if(p==='/cardapio'&&m==='GET'){const v=await cardapio(pubSt()),r=J(200,{...v,produtos:v.produtos.map(({custo,...x})=>x)});if(v.assin)r.headers['access-control-allow-origin']='*';return r}   /* loja de assinatura: o site da loja (outro endereço) lê os planos */
  if(p==='/pedido'&&m==='POST')return pedido(pubSt(),e,corpo(e));
  if(p.startsWith('/loja/'))return lojaRota(base,e,p,m,q);
  if(p==='/mp/aviso')return mpAvisoRota(base,e,q);
  if(p==='/reserva'&&m==='GET'){const v=await reservaInfo(pubSt());return J(200,v)}
  if(p==='/reserva'&&m==='POST')return reservar(pubSt(),e,corpo(e));
  if(p==='/qz-cert'&&m==='GET'){const x=await qzCert(base(LEGADO));return{statusCode:200,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'public, max-age=3600','content-disposition':q.baixar?'attachment; filename="gr-impressao.crt"':'inline'},body:x.cert}}
  if(p==='/garcons'&&m==='GET'){const st0=pubSt(),g=await doc(st0,'config','geral'),gc=(g&&g.data)||{},gs=((gc.garcons)||[]).filter(x=>x&&x.id&&x.nome&&!x.bloqueado);return J(200,{empresa:gc.razao||'',logo:/^https:\/\//.test(gc.logo||'')?gc.logo:'',garcons:gs.map(x=>({id:x.id,nome:x.nome}))})}   /* 30/12/2026: o app do garçom mostra de qual empresa é a lista */
  if(p==='/entrar-garcom'&&m==='POST'){const b=corpo(e),cli=CLI_RE.test(b.c||'')?b.c:LEGADO,st=base(cli),gid=String(b.id||''),pin=String(b.pin||'').replace(/\D/g,'');
    const fk='gfalha|'+gid,f=(await st.privGet(fk))||{n:0,ate:0},n=Date.now();
    if(f.ate>n)return J(429,{erro:'Muitas tentativas com PIN errado. Espere '+Math.ceil((f.ate-n)/60000)+' minuto(s) ou peça ao caixa para trocar o PIN.'});
    const x=(await garcons(st)).find(y=>y.id===gid);if(x&&x.bloqueado)return J(423,{erro:'Acesso deste garçom bloqueado. Fale com o responsável.'});
    if(!x||String(x.pin||'')!==pin||pin.length<4){const k=(f.n||0)+1;await st.privPut(fk,{n:k>=5?0:k,ate:k>=5?n+15*60000:0});return J(401,{erro:k>=5?'PIN errado 5 vezes. Bloqueado por 15 minutos.':'PIN errado.'})}
    const a=await cliAtivo(cli);if(!a)return J(503,{erro:'Sem conexão com o servidor. Tente de novo.'});if(!a.ativo)return J(423,{erro:'Acesso suspenso. Fale com o responsável.'});
    await st.privPut(fk,{n:0,ate:0});
    return J(200,{ok:1,token:gTok({cli,gid,ph:pinH(cli,gid,pin),exp:n+30*86400000}),nome:x.nome,id:x.id,cliente:cli,tipo:a.tipo})}
  if(p==='/entrar'&&m==='POST'){const b=corpo(e);
    try{const r=await post('rest/entrar',{usuario:b.usuario,senha:b.senha,tipo:b.tipo==='acougue'?'acougue':'restaurante',dev:String(b.dev||'').slice(0,64),ip:String((e.headers||{})['x-forwarded-for']||'').split(',')[0].trim()||(e.requestContext.http&&e.requestContext.http.sourceIp)||'',ua:String(b.ua||(e.headers||{})['user-agent']||'').slice(0,300),codigo:String(b.codigo||'').replace(/\D/g,'').slice(0,6),captchaId:String(b.captchaId||'').slice(0,60)||undefined,captcha:String(b.captcha||'').replace(/\D/g,'').slice(0,10),aceite:String(b.aceite||'').slice(0,20)||undefined,ponte:String(b.ponte||'').slice(0,64)||undefined});return J(r.s,r.b)}catch(x){return J(503,{erro:'Sem conexão com o servidor. Tente de novo em instantes.'})}}
  if(p==='/manifest-app'&&m==='GET'){const c=String((e.queryStringParameters||{}).c||''),ok=CLI_RE.test(c),I='https://central.legislagov.com.br/restaurante/barbearia-';
    return {statusCode:200,headers:{'content-type':'application/manifest+json','cache-control':'public, max-age=3600'},body:JSON.stringify({name:'GR Barbearia',short_name:'GR Barbearia',start_url:ok?'/?c='+c:'/',scope:'/',display:'standalone',background_color:'#ffffff',theme_color:'#33261a',lang:'pt-BR',
      icons:[{src:I+'192.png',sizes:'192x192',type:'image/png'},{src:I+'512.png',sizes:'512x512',type:'image/png',purpose:'any'},{src:I+'512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}]})}}
  if((p==='/manifest-loja'||p==='/loja-icone')&&m==='GET'){const c=String(q.c||'');if(!CLI_RE.test(c))return J(404,{});const v=await cardapio(base(c));if(!v.assin)return J(404,{});
    if(p==='/loja-icone'){const mm=/^data:(image\/[a-z]+);base64,(.+)$/.exec(v.loja.logo||'');if(!mm)return J(404,{});return{statusCode:200,headers:{'content-type':mm[1],'cache-control':'public, max-age=3600'},body:mm[2],isBase64Encoded:true}}
    const ic='/api/loja-icone?c='+c;return{statusCode:200,headers:{'content-type':'application/manifest+json','cache-control':'public, max-age=3600'},body:JSON.stringify({name:v.loja.nome,short_name:v.loja.nome.slice(0,24),start_url:(APP_DOM[c]?'/app?':'/cardapio?c='+c)+'&app=1',scope:'/',display:'standalone',background_color:'#ffffff',theme_color:'#16794a',
      icons:[{src:ic,sizes:'512x512',type:'image/png',purpose:'any'},{src:ic,sizes:'192x192',type:'image/png',purpose:'any'}]})}}
  if(p==='/app-pin'&&m==='GET'){const c=String((e.queryStringParameters||{}).c||'');if(!CLI_RE.test(c))return J(200,{ok:true,pin:false});
    try{const r=await post('rest/appinfo',{cliente:c});return J(r.s,r.b)}catch(x){return J(503,{erro:'Sem conexão com o servidor.'})}}
  if(p==='/sair'&&m==='POST'){if(t){SES.delete(t);try{await post('rest/sair',{token:t})}catch(x){}}return J(200,{ok:1})}
  const ss=await sessao(t,base),v=ss.v;
  if(v===0)return J(401,{erro:'login'});if(v===2)return J(423,{erro:'suspenso'});if(v===3)return J(503,{erro:'central'});
  const st=base(ss.cli);
  /* permissões por tela (30/12/2026): usuário com menus limitados pela Central só mexe no que a tela dele usa */
  const pode=(...ks)=>!ss.menus||ss.gr||ks.some(k=>ss.menus.includes(k));
  if(p.startsWith('/loja-adm/')){if(ss.garcom)return J(403,{erro:'garçom'});if(!pode('assinantes','qped','qplan','qcal','qfin','qrel','config'))return J(403,{erro:'Seu usuário não tem acesso aos assinantes.'});
    if(p==='/loja-adm/mp'&&!pode('config'))return J(403,{erro:'Só quem tem acesso aos Ajustes muda o pagamento online.'});const r=await lojaAdm(st,e,p,m);if(r)return r}
  if(p==='/pin'&&m==='POST'){const b=corpo(e);try{const r=await post('rest/pin',{token:t,atual:String(b.atual||'').slice(0,8),novo:String(b.novo||'').slice(0,8)});return J(r.s,r.b)}catch(x){return J(503,{erro:'Sem conexão com o servidor.'})}}
  if(p==='/qz-assinar'&&m==='POST'){const b=corpo(e),d=String(b.d||'');if(!d||d.length>20000)return J(400,{erro:'dados'});
    const x=await qzCert(base(LEGADO));return{statusCode:200,headers:{'content-type':'text/plain','cache-control':'no-store'},body:CR.sign('sha512',Buffer.from(d),x.chave).toString('base64')}}
  if(p==='/plano'&&m==='GET'){if(ss.garcom)return J(403,{erro:'garçom'});try{const r=await post('rest/plano',{token:t});return J(r.s,r.b)}catch(x){return J(503,{erro:'Sem conexão com o servidor.'})}}
  if(m==='GET'&&p==='/ajustes'){const a=await cliAtivo(ss.cli);if(!a)return J(503,{erro:'Sem conexão com o servidor.'});return J(200,{ok:1,bloq:[...ajBloq(a.aj)],delModo:ajModo(a.aj)||'ambos',gr:!!ss.gr})}
  const ajNao=async k=>!ss.gr&&ajBloq(((await cliAtivo(ss.cli))||{}).aj).has(k);
  if(p==='/chave'&&m==='POST'){if(ss.garcom)return J(403,{erro:'garçom'});if(await ajNao('licenca'))return J(403,{erro:'A licença é administrada pela GR Software. Fale com a GR para renovar ou mudar o plano.'});const b=corpo(e);try{const r=await post('rest/chave',{token:t,chave:String(b.chave||'').slice(0,40)});SES.delete(t);return J(r.s,r.b)}catch(x){return J(503,{erro:'Sem conexão com o servidor.'})}}
  if(p==='/importar'&&m==='POST'){if(ss.garcom)return J(403,{erro:'O app do garçom não importa produtos.'});if(await ajNao('importar'))return J(403,{erro:'A importação não está liberada para este comércio. Fale com a GR Software.'});
    const b=corpo(e),img=String(b.img||''),txt=String(b.texto||'').slice(0,60000),tipo=String(b.tipo||'restaurante');
    if(!img&&!txt)return J(400,{erro:'Mande uma foto ou o texto do cardápio.'});if(img.length>5600000)return J(413,{erro:'Foto grande demais.'});
    // limite: 60 leituras por dia por comércio
    const dia=new Date().toISOString().slice(0,10),lk='imp|'+dia,lim=await st.privGet(lk)||{n:0};if(lim.n>=60)return J(429,{erro:'Limite de leituras de hoje atingido. Tente amanhã.'});await st.privPut(lk,{n:lim.n+1});
    let linhas=null,itens=null,motor='';
    const bytes=img?Buffer.from(img.replace(/^data:[^,]+,/,''),'base64'):null;
    if(bytes){try{const X=require('@aws-sdk/client-textract'),tx=new X.TextractClient({region:'us-east-1'});
      const r=await tx.send(new X.DetectDocumentTextCommand({Document:{Bytes:bytes}}));
      const ls=(r.Blocks||[]).filter(k=>k.BlockType==='LINE').map(k=>({t:k.Text,x:k.Geometry.BoundingBox.Left,y:k.Geometry.BoundingBox.Top,h:k.Geometry.BoundingBox.Height,w:k.Geometry.BoundingBox.Width}));
      // junta em linhas da página (mesma altura) e coloca da esquerda para a direita; cardápio em 2 colunas: lê cada coluna inteira
      // 2 colunas só quando há TEXTO (não só preços) dos dois lados; preço alinhado à direita fica na mesma linha do nome
      const tx_=k=>(k.t.replace(/R\$/g,'').match(/[A-Za-z\u00c0-\u00fa]/g)||[]).length>=3,tl=ls.filter(tx_),col2=tl.length>6&&tl.filter(k=>k.x>0.5).length>tl.length*0.3&&tl.filter(k=>k.x+k.w<0.5).length>tl.length*0.3;
      const grupos=col2?[ls.filter(k=>k.x+k.w/2<0.5),ls.filter(k=>k.x+k.w/2>=0.5)]:[ls];const out=[];
      for(const g of grupos){g.sort((a,b)=>a.y-b.y||a.x-b.x);let lin=[],y0=-1,hh=0.01;
        for(const k of g){if(lin.length&&Math.abs(k.y-y0)>Math.max(hh,k.h)*0.6){out.push(lin.sort((a,b)=>a.x-b.x).map(z=>z.t).join('   '));lin=[]}if(!lin.length){y0=k.y;hh=k.h}lin.push(k)}
        if(lin.length)out.push(lin.sort((a,b)=>a.x-b.x).map(z=>z.t).join('   '));out.push('')}
      linhas=out;motor='ocr'}catch(x){console.log('textract',x.name,x.message)}}
    // leitura inteligente (Claude no Amazon Bedrock), quando liberada na conta; se não, o caixa monta pelas linhas
    try{const B=require('@aws-sdk/client-bedrock-runtime'),br=new B.BedrockRuntimeClient({region:'us-east-1'});
      const pr='Você recebe o cardápio de um '+(tipo==='acougue'?'açougue':'restaurante/lanchonete')+' (foto ou texto). Extraia TODOS os produtos à venda. Responda SÓ com JSON no formato {"itens":[{"nome":"","cat":"","preco":0,"desc":""}]}. '
        +'nome: como no cardápio, com tamanho se houver variações (ex.: "Pizza Calabresa (Grande)"); cat: a seção do cardápio (ex.: Lanches, Pizzas, Bebidas, Porções); preco: número em reais (sem R$); desc: ingredientes/descrição curta ou vazio. '
        +'Se um item tiver vários preços por tamanho, crie um item por tamanho. Não invente produtos nem preços; se o preço não estiver legível, use 0.';
      const content=bytes&&bytes.length<3700000?[{image:{format:/^\x89PNG/.test(bytes.slice(0,4).toString('latin1'))?'png':'jpeg',source:{bytes}}},{text:pr}]:[{text:pr+'\n\nCARDÁPIO:\n'+(txt||(linhas||[]).join('\n')).slice(0,60000)}];
      const r=await br.send(new B.ConverseCommand({modelId:process.env.IA_MODELO||'us.anthropic.claude-haiku-4-5-20251001-v1:0',messages:[{role:'user',content}],inferenceConfig:{maxTokens:8000,temperature:0}}));
      const t=(((r.output||{}).message||{}).content||[]).map(c=>c.text||'').join(''),i=t.indexOf('{'),f=t.lastIndexOf('}');
      const j=JSON.parse(t.slice(i,f+1));if(Array.isArray(j.itens)){itens=j.itens.slice(0,800).map(x=>({nome:String(x.nome||'').slice(0,80),cat:String(x.cat||'').slice(0,40),preco:+x.preco||0,desc:String(x.desc||'').slice(0,300)})).filter(x=>x.nome);motor='ia'}
    }catch(x){console.log('bedrock',x.name,String(x.message).slice(0,160))}
    return J(200,{ok:1,motor,itens,linhas})}
  /* WhatsApp do próprio cliente: "Conectar WhatsApp" (cadastro incorporado da Meta, com coexistência: o WhatsApp Business continua no celular).
     O caixa abre a janela da Meta; a Meta devolve um código + a conta (waba) + o número; aqui trocamos o código pelo token do cliente,
     inscrevemos o app GR na conta, ligamos o número ao cliente e (coexistência) pedimos a sincronização dos contatos e do histórico (prazo de 24 h). */
  if(p.startsWith('/wa/')){if(ss.garcom)return J(403,{erro:'O app do garçom não mexe no WhatsApp.'});
    const cfg=await waCfg(base),meus=Object.entries(cfg.numeros||{}).filter(([,c])=>c===ss.cli).map(([pid])=>({pid,...((cfg.info||{})[pid]||{})}));
    const pac=await cliAtivo(ss.cli),liberado=!pac||pac.whatsapp!==false;
    if(p==='/wa/atendimento'&&m==='POST'){if(!ss.gr&&ajBloq(((await cliAtivo(ss.cli))||{}).aj).has('waHor'))return J(403,{erro:'O horário de atendimento é administrado pela GR Software.'});const b2=corpo(e);try{const r=await post('rest/atendimento',{token:t,atend:b2.atend||null});ATV.delete(ss.cli);return J(r.s,r.b)}catch(x){return J(503,{erro:'Sem conexão com o servidor. Não foi salvo.'})}}
    if(p==='/wa/info'&&m==='GET'){const sd=await waSaude(base);return J(200,{ok:1,liberado,atend:(pac&&pac.atend)||null,appId:WA_APP,configId:cfg.configId||'',pronto:!!(cfg.segredo&&cfg.configId),
      numeros:liberado?meus.map(x=>{const z=(sd.pausa||{})[x.pid];return {...x,pin:undefined,pausa:z&&z.ate>Date.now()?{ate:z.ate,motivo:z.motivo}:null}}):[]})}
    if(!liberado)return J(403,{erro:'O WhatsApp com robô é um pacote à parte. Fale com a GR Software para liberar.'});
    /* ---- painel 💬 WhatsApp: conversas, envio pela equipe, mídias, robô ligado/desligado por conversa ---- */
    const sc=waStc(base,ss.cli),leve=d=>{const {msgs,...x}=d;const u=(msgs||[]).slice(-1)[0];return {...x,ult:u?{d:u.d,q:u.q,s:u.s,em:u.em}:null,n_:((msgs||[]).length)}};
    const abrir=async f=>{const it=await sc.get('chat',f);return it&&!it.del&&it.data?it:null};
    if(p==='/wa/chats'&&m==='GET'){let ts=+(q.since||0);if(!ts)ts=Date.now()-60*86400e3;const its=[];for(let k=0;k<20;k++){const r=await sc.since(ts,400);its.push(...r.items);if(!r.more||!r.items.length)break;ts=Math.max(...r.items.map(x=>x.ts))}
      const g=await doc(st,'config','geral'),w=((g&&g.data)||{}).whatsapp||{},cota={};for(const x of meus)cota[x.pid]=await waCota(base,ss.cli,x.pid);
      return J(200,{ok:1,now:Date.now(),chats:its.filter(x=>x.col==='chat'&&!x.del&&x.data).map(x=>({...leve(x.data),ts:x.ts})),cota,lim:+w.limite||950,
        numeros:meus.map(x=>({pid:x.pid,numero:x.numero||''})),robo:w.ativo!==false})}
    const b=m==='POST'?corpo(e):{},f=String((m==='POST'?b.f:q.f)||'').replace(/\D/g,'').slice(0,20);
    if(p==='/wa/chat'&&m==='GET'){const it=await abrir(f);if(!it)return J(404,{erro:'Conversa não encontrada.'});return J(200,{ok:1,chat:{...it.data,ts:it.ts}})}
    if(p==='/wa/midia'&&m==='GET'){const it=await abrir(f);const x=it&&it.data.msgs.find(z=>z.i===String(q.i||''));if(!x||!x.m)return J(404,{erro:'Arquivo não encontrado.'});
      let k=x.m.k;if(!k&&x.m.id&&!x.m.grande){const r=await waBaixar(cfg,it.data.p||(meus[0]||{}).pid,ss.cli,x.m.id);if(r&&r.k){k=r.k;await waChatMud(base,ss.cli,f,d=>{const y=d.msgs.find(z=>z.i===x.i);if(!y)return null;Object.assign(y.m,r);return d}).catch(()=>{})}}
      if(!k)return J(404,{erro:x.m.grande?'Arquivo grande demais para o sistema: veja no celular.':'Esse arquivo não está mais disponível (o WhatsApp guarda por 30 dias).'});
      try{const {X,c}=S3c(),o=await c.send(new X.GetObjectCommand({Bucket:MIDIA,Key:k})),by=Buffer.from(await o.Body.transformToByteArray());
        if(by.length>4.2e6)return J(200,{ok:1,url:s3url(k),mt:o.ContentType||x.m.mt});return J(200,{ok:1,mt:o.ContentType||x.m.mt,b64:by.toString('base64')})}
      catch(z){console.log('wa midia ler',String(z).slice(0,150));return J(404,{erro:'Esse arquivo não está mais guardado (as mídias ficam 90 dias).'})}}
    if(p==='/wa/enviar'&&m==='POST'){const it=await abrir(f);if(!it)return J(404,{erro:'Conversa não encontrada.'});const d=it.data;
      const pid=d.p&&(cfg.numeros||{})[d.p]===ss.cli?d.p:(meus[0]||{}).pid;if(!pid)return J(400,{erro:'Nenhum número de WhatsApp conectado.'});
      if(!d.uc||Date.now()-d.uc>24*3600e3)return J(400,{erro:'Já passaram 24 horas desde a última mensagem desse cliente. Pela regra do WhatsApp, agora só dá para responder pelo celular (WhatsApp Business), ou esperar o cliente escrever de novo.'});
      const reg={d:'o',q:'e',em:Date.now(),s:'sent',por:String(ss.nome||'').slice(0,40)};let msg;
      if(b.arq){const a=b.arq,mt=String(a.mt||'').split(';')[0].trim(),buf=Buffer.from(String(a.b64||''),'base64');if(!buf.length||buf.length>4.5e6)return J(400,{erro:'Arquivo grande demais (máximo 4 MB).'});
        const tp=/^image\/(jpeg|png)$/.test(mt)?'image':/^audio\/(ogg|mpeg|mp4|aac|amr)$/.test(mt)?'audio':/^video\/(mp4|3gpp)$/.test(mt)?'video':'document';
        const mid=await waSubir(cfg,pid,buf,mt,String(a.nm||'arquivo').slice(0,120));if(!mid)return J(502,{erro:'O WhatsApp não aceitou esse arquivo. Tente outro formato (foto JPG/PNG, PDF, áudio).'});
        const k=`${ss.cli}/e-${mid}`;try{await s3put(k,buf,mt)}catch(z){}
        const cm={id:mid};if(b.t&&tp!=='audio')cm.caption=String(b.t).slice(0,1000);if(tp==='document')cm.filename=String(a.nm||'arquivo').slice(0,120);
        msg={to:f,type:tp,[tp]:cm};Object.assign(reg,{tp,t:cm.caption||'',m:{id:mid,mt,nm:String(a.nm||''),k,sz:buf.length}})}
      else{const t=String(b.t||'').trim().slice(0,4000);if(!t)return J(400,{erro:'Mensagem vazia.'});msg={to:f,type:'text',text:{preview_url:true,body:t}};Object.assign(reg,{tp:'text',t})}
      WASENT.splice(0);WAERR.splice(0);const id=await waEnviar(cfg,pid,msg);WASENT.splice(0);
      if(!id){const er=WAERR.slice(0);await waTratarErros(base).catch(()=>{});const cd=(er[0]||{}).cd;
        return J(502,{erro:cd===131047?'Passaram 24 horas da última mensagem do cliente: responda pelo celular.':cd===131026?'Esse número não recebe mensagens (não tem WhatsApp ou bloqueou).':'O WhatsApp não entregou agora'+(cd?' (código '+cd+')':'')+'. Tente de novo.'})}
      reg.i=typeof id==='string'?id:'e'+Date.now();await waCotaAdd(base,ss.cli,pid,1).catch(()=>{});
      const nd=await waChatMud(base,ss.cli,f,x=>{x.msgs.push(reg);x.u=waPrev(reg).slice(0,140);x.ue=reg.em;x.nl=0;x.at=0;x.md='equipe';return x});
      const ct=(await st.privGet('wa|ct|'+f))||{};await st.privPut('wa|ct|'+f,{...ct,humano:Date.now()+12*3600e3});
      return J(200,{ok:1,chat:nd})}
    if(p==='/wa/modo'&&m==='POST'){const md=b.md==='robo'?'robo':'equipe';if(!await abrir(f))return J(404,{erro:'Conversa não encontrada.'});
      const nd=await waChatMud(base,ss.cli,f,x=>{x.md=md;x.at=0;if(md==='robo')x.nl=0;return x});const ct=(await st.privGet('wa|ct|'+f))||{};
      await st.privPut('wa|ct|'+f,{...ct,humano:md==='robo'?0:Date.now()+12*3600e3,sair:md==='robo'?0:ct.sair,calar:0});return J(200,{ok:1,chat:nd})}
    if(p==='/wa/lida'&&m==='POST'){const it=await abrir(f);if(!it)return J(404,{erro:'Conversa não encontrada.'});
      if(it.data.nl||it.data.at){await waChatMud(base,ss.cli,f,x=>{x.nl=0;return x});const ul=[...it.data.msgs].reverse().find(z=>z.d==='i');
        if(ul&&Date.now()-ul.em<24*3600e3&&it.data.p)await waEnviar(cfg,it.data.p,{status:'read',message_id:ul.i}).catch(()=>{})}
      return J(200,{ok:1})}
    /* 25/12/2026: "Identificar produtos do pedido". Lê o texto que o cliente mandou e SUGERE itens do cardápio do próprio comércio.
       Não cria pedido nem produto: o atendente confere tudo antes. Só devolve ids que estão na lista enviada. */
    if(p==='/wa/pedido-ia'&&m==='POST'){const tx=String(b.t||'').slice(0,3000).trim(),ps=(Array.isArray(b.p)?b.p:[]).slice(0,600).map(x=>({i:String(x.i||'').slice(0,40),n:String(x.n||'').slice(0,120)})).filter(x=>x.i&&x.n);
      if(!tx)return J(400,{erro:'Cole ou escolha o texto do pedido.'});if(!ps.length)return J(400,{erro:'Nenhum produto cadastrado.'});
      const dia=new Date().toISOString().slice(0,10),lk='pia|'+dia,lim=await st.privGet(lk)||{n:0};if(lim.n>=300)return J(429,{erro:'Limite de leituras de hoje atingido.'});await st.privPut(lk,{n:lim.n+1});
      const sys='Você lê o pedido que um cliente de restaurante mandou por WhatsApp e acha os produtos no CARDÁPIO abaixo (formato id|nome). '+
        'Responda SOMENTE um JSON: {"itens":[{"id":"<id do cardápio>","q":<quantidade inteira>,"obs":"<pedido do cliente sobre esse item, ex.: sem cebola, zero>","duvida":"<o que precisa confirmar, ou vazio>"}],"nao":["<trecho que não achou no cardápio>"]}. '+
        'Use só ids do cardápio. Se houver mais de um produto possível, escolha o mais provável e escreva a dúvida. Quantidade não escrita = 1. "duas"=2, "três"=3 etc. Não invente produtos nem preços.\nCARDÁPIO:\n'+ps.map(x=>x.i+'|'+x.n).join('\n');
      let out='';
      try{if(cfg.iaChave){const r=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',signal:AbortSignal.timeout(12000),headers:{'content-type':'application/json','x-api-key':cfg.iaChave,'anthropic-version':'2023-06-01'},
          body:JSON.stringify({model:cfg.iaModelo||'claude-haiku-4-5',max_tokens:900,temperature:0,system:sys,messages:[{role:'user',content:tx}]})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error('ia '+r.status);out=(d.content||[]).map(x=>x.text||'').join('')}
        else{const B=require('@aws-sdk/client-bedrock-runtime'),br=new B.BedrockRuntimeClient({region:'us-east-1'});
          const r=await br.send(new B.ConverseCommand({modelId:process.env.IA_MODELO||'us.anthropic.claude-haiku-4-5-20251001-v1:0',system:[{text:sys}],messages:[{role:'user',content:[{text:tx}]}],inferenceConfig:{maxTokens:900,temperature:0}}),{abortSignal:AbortSignal.timeout(12000)});
          out=(((r.output||{}).message||{}).content||[]).map(x=>x.text||'').join('')}}
      catch(z){console.log('pedido-ia',String(z).slice(0,150));return J(503,{erro:'A inteligência artificial não respondeu agora. Lance os itens à mão.'})}
      let j={};try{j=JSON.parse((String(out).match(/\{[\s\S]*\}/)||['{}'])[0])}catch(z){j={}}
      const ids=new Set(ps.map(x=>x.i)),itens=(Array.isArray(j.itens)?j.itens:[]).filter(x=>x&&ids.has(String(x.id))).slice(0,60).map(x=>({id:String(x.id),q:Math.max(1,Math.min(99,Math.round(+x.q||1))),obs:String(x.obs||'').slice(0,120),duvida:String(x.duvida||'').slice(0,160)}));
      return J(200,{ok:1,itens,nao:(Array.isArray(j.nao)?j.nao:[]).map(x=>String(x).slice(0,80)).slice(0,20)})}
    if(p==='/wa/sugerir'&&m==='POST'){const it=await abrir(f);if(!it)return J(404,{erro:'Conversa não encontrada.'});
      const g=await doc(st,'config','geral'),c=(g&&g.data)||{},a=await cliAtivo(ss.cli),tipo=(a&&a.tipo)||'restaurante',loja=c.razao||(tipo==='acougue'?'nosso açougue':'nosso restaurante');
      const hist=it.data.msgs.filter(z=>z.t&&z.tp!=='reaction').slice(-16).map(z=>({r:z.d==='i'?'u':'a',t:z.t,em:z.em}));
      try{const r=await waIA(cfg,st,c,c.whatsapp||{},loja,waLink(ss.cli,tipo),tipo,hist);if(r)return J(200,{ok:1,texto:r.texto})}catch(z){console.log('wa sugerir',String(z).slice(0,150))}
      return J(503,{erro:'A inteligência artificial ainda não está ligada para este sistema.'})}
    const g=async(met,caminho,b,tok)=>{try{const r=await fetch(`https://graph.facebook.com/${WAV}/${caminho}`,{method:met,headers:{'content-type':'application/json',...(tok?{authorization:'Bearer '+tok}:{})},body:b?JSON.stringify(b):undefined,signal:AbortSignal.timeout(15000)});
      const d=await r.json().catch(()=>({}));if(!r.ok)console.log('wa conectar',met,caminho.split('?')[0],r.status,JSON.stringify(d).slice(0,300));return{ok:r.ok,d}}catch(x){console.log('wa conectar erro',String(x).slice(0,200));return{ok:false,d:{}}}};
    if((p==='/wa/conectar'||p==='/wa/desligar')&&m==='POST'&&await ajNao('waTec'))return J(403,{erro:'A conexão do WhatsApp é administrada pela GR Software.'});
    if(p==='/wa/conectar'&&m==='POST'){const b=corpo(e),code=String(b.code||''),waba=String(b.waba||'').replace(/\D/g,'');let pid=String(b.pid||'').replace(/\D/g,'');
      if(!cfg.segredo)return J(400,{erro:'O robô ainda não foi configurado pela GR Software (falta a chave do app).'});
      if(!code||!waba)return J(400,{erro:'A Meta não devolveu os dados da conta. Tente de novo.'});
      const tk=await g('GET',`oauth/access_token?client_id=${WA_APP}&client_secret=${encodeURIComponent(cfg.segredo)}&code=${encodeURIComponent(code)}`);
      if(!tk.ok||!tk.d.access_token)return J(400,{erro:'A Meta não aceitou a conexão: '+(((tk.d||{}).error||{}).message||'tente de novo')});
      const tok=tk.d.access_token,sub=await g('POST',waba+'/subscribed_apps',null,tok);
      const ph=await g('GET',waba+'/phone_numbers?fields=id,display_phone_number,verified_name,is_on_biz_app,platform_type,code_verification_status',null,tok);
      const lista=(ph.d&&ph.d.data)||[],num=lista.find(x=>x.id===pid)||lista[0];
      if(!num)return J(400,{erro:'Não encontrei o número nessa conta do WhatsApp. Confira na Meta e tente de novo.'});
      pid=num.id;const coex=!!num.is_on_biz_app,extra={};
      if(coex){extra.sync={};for(const tp of ['smb_app_state_sync','history']){const r=await g('POST',pid+'/smb_app_data',{messaging_product:'whatsapp',sync_type:tp},tok);extra.sync[tp]=r.ok?'ok':(((r.d||{}).error||{}).message||'erro')}}
      else if(num.platform_type!=='CLOUD_API'){const pin=String(CR.randomInt(100000,999999)),r=await g('POST',pid+'/register',{messaging_product:'whatsapp',pin},tok);extra.registro=r.ok?'ok':(((r.d||{}).error||{}).message||'erro');extra.pin=pin}
      const n={...cfg,numeros:{...(cfg.numeros||{}),[pid]:ss.cli},tokens:{...(cfg.tokens||{}),[pid]:tok},
        info:{...(cfg.info||{}),[pid]:{waba,numero:num.display_phone_number||'',nome:num.verified_name||'',coexistencia:coex,inscrito:!!sub.ok,em:Date.now(),...extra}}};
      await waGl(base).privPut('wa|cfg',n);WAC.delete('c');
      const {pin,...semPin}=extra;return J(200,{ok:1,pid,numero:num.display_phone_number||'',nome:num.verified_name||'',coexistencia:coex,inscrito:!!sub.ok,...semPin})}
    if(p==='/wa/desligar'&&m==='POST'){const b=corpo(e),pid=String(b.pid||'').replace(/\D/g,'');if(!pid||(cfg.numeros||{})[pid]!==ss.cli)return J(404,{erro:'Número não encontrado.'});
      const n={...cfg,numeros:{...cfg.numeros},tokens:{...(cfg.tokens||{})},info:{...(cfg.info||{})}};delete n.numeros[pid];delete n.tokens[pid];delete n.info[pid];
      await waGl(base).privPut('wa|cfg',n);WAC.delete('c');return J(200,{ok:1})}
    return J(404,{erro:'rota'})}
  /* NFC-e pela Focus NFe (https://focusnfe.com.br): o token da empresa fica só aqui (item privado), nunca no navegador */
  if(p.startsWith('/nfce/')){if(ss.garcom)return J(403,{erro:'O app do garçom não emite nota.'});
    const NFK='nfce|cfg',cfg=(await st.privGet(NFK))||{},url=cfg.ambiente==='producao'?'https://api.focusnfe.com.br':'https://homologacao.focusnfe.com.br';
    const auth='Basic '+Buffer.from(String(cfg.token||'')+':').toString('base64');
    const focus=async(met,caminho,corpoF)=>{const r=await fetch(url+caminho,{method:met,headers:{authorization:auth,'content-type':'application/json'},body:corpoF?JSON.stringify(corpoF):undefined,signal:AbortSignal.timeout(25000)});
      const d=await r.json().catch(()=>({}));return{s:r.status,d}};
    const resumo=(d,ref)=>({ref,status:d.status||'',numero:d.numero||'',serie:d.serie||'',chave:d.chave_nfe||'',mensagem:d.mensagem_sefaz||d.mensagem||'',
      danfe:d.caminho_danfe?(/^https?:/.test(d.caminho_danfe)?d.caminho_danfe:url+d.caminho_danfe):'',qrcode:d.qrcode_url||'',consulta:d.url_consulta_nf||'',erros:(d.erros||[]).map(e=>e.mensagem||String(e)).slice(0,6)});
    if(p==='/nfce/config'&&m==='GET')return J(200,{ok:1,ambiente:cfg.ambiente||'homologacao',cnpj:cfg.cnpj||'',temToken:!!cfg.token});
    if(p==='/nfce/config'&&m==='POST'){const b=corpo(e),n={...cfg,ambiente:b.ambiente==='producao'?'producao':'homologacao',cnpj:String(b.cnpj||cfg.cnpj||'').replace(/\D/g,'').slice(0,14)};
      if(b.token)n.token=String(b.token).trim().slice(0,120);if(b.apagarToken)delete n.token;await st.privPut(NFK,n);return J(200,{ok:1,ambiente:n.ambiente,cnpj:n.cnpj,temToken:!!n.token})}
    if(!cfg.token||!cfg.cnpj)return J(400,{erro:'Configure a nota fiscal em Ajustes › Recursos extras (CNPJ e token da Focus NFe).'});
    try{
      if(p==='/nfce/emitir'&&m==='POST'){const b=corpo(e),ref=String(b.ref||'').replace(/[^A-Za-z0-9_-]/g,'').slice(0,60),nota=b.nota||{};
        if(!ref||!Array.isArray(nota.items)||!nota.items.length)return J(400,{erro:'Venda sem itens.'});
        nota.cnpj_emitente=cfg.cnpj;const r=await focus('POST','/v2/nfce?ref='+encodeURIComponent(ref),nota);
        if(r.s>=400&&r.s!==422)return J(r.s===401||r.s===403?400:502,{erro:r.s===401||r.s===403?'Token da Focus NFe recusado. Confira em Ajustes.':(r.d.mensagem||'A Focus NFe não respondeu ('+r.s+').'),...resumo(r.d,ref)});
        return J(200,{ok:r.s<400,...resumo(r.d,ref)})}
      if(p==='/nfce/consultar'&&m==='GET'){const ref=String(q.ref||'').replace(/[^A-Za-z0-9_-]/g,'');const r=await focus('GET','/v2/nfce/'+encodeURIComponent(ref));return J(200,{ok:r.s<400,...resumo(r.d,ref)})}
      if(p==='/nfce/cancelar'&&m==='POST'){const b=corpo(e),ref=String(b.ref||'').replace(/[^A-Za-z0-9_-]/g,''),j=String(b.justificativa||'').trim();
        if(j.length<15)return J(400,{erro:'A justificativa precisa ter pelo menos 15 letras.'});const r=await focus('DELETE','/v2/nfce/'+encodeURIComponent(ref),{justificativa:j.slice(0,255)});return J(200,{ok:r.s<400,...resumo(r.d,ref)})}
    }catch(x){return J(504,{erro:'Sem resposta da Focus NFe agora. Tente de novo em instantes.'})}
    return J(404,{erro:'rota'})}
  if(m==='GET'&&p==='/eu')return J(200,{cliente:ss.cli,tipo:ss.tipo,nome:ss.nome});
  if(m==='GET'&&p==='/sync'){
    const s=+(q.since||0),r=await st.since(s,1500);
    return J(200,{items:r.items,more:r.more,now:Date.now(),cliente:ss.cli,tipo:ss.tipo,gr:!!ss.gr});
  }
  const r=p.match(/^\/doc\/([a-z]+)\/([^/]+)$/);
  if(r&&m==='PUT'&&ss.garcom&&!['mesas','fila','estado','cozinha'].includes(r[1]))return J(403,{erro:'O app do garçom não altera isso.'});
  if(r&&m==='PUT'&&COLS.has(r[1])){
    const col=r[1],id=decodeURIComponent(r[2]);
    if(col==='config'&&!pode('config','cardapio','qplan','qcomp','whats','assinantes','pdv','mesas'))return J(403,{erro:'Seu usuário não pode mudar os ajustes.'});
    if(col==='gastos'&&!pode('relatorios','qcomp','qfin','movimento','mesas','pdv'))return J(403,{erro:'Seu usuário não pode lançar gastos ou compras.'});
    const b=corpo(e);
    const ver=+b.ver||0,del=b.data==null;
    if(col==='config'&&id==='geral'&&!ss.gr){const a=(await cliAtivo(ss.cli))||{},bl=ajBloq(a.aj),x=await st.get('config','geral'),ant=(x&&!x.del&&x.data)||{},nov=b.data||{};
      const ks=['delModo',...[...bl].flatMap(k=>AJ_K[k]||[])],mud=ks.filter(k=>!(k==='segmento'&&!ant.segmento)&&JSON.stringify(ajVal(ant,k)??null)!==JSON.stringify(ajVal(nov,k)??null));
      if(del||mud.length){console.log('ajuste bloqueado',ss.cli,mud.join(','));return J(403,{erro:'Esta configuração é administrada pela GR Software.',bloq:mud,item:x})}}
    const it={col,id,ver:ver+1,ts:Date.now(),del,data:del?null:b.data};
    if(await st.put(it,ver))return J(200,{ver:it.ver});
    return J(409,{item:await st.get(col,id)});
  }
  return J(404,{erro:'rota'});
};
const ddb=()=>{
  const D=require('@aws-sdk/client-dynamodb'),c=new D.DynamoDBClient({}),T=process.env.TABLE;
  return cli=>{const L=cli===LEGADO,pre=L?'':cli+'|',G=L?'a':'c|'+cli;
  const toIt=x=>({col:x.c.S,id:x.i.S,ver:+x.v.N,ts:+x.t.N,del:!!(x.x&&x.x.BOOL),data:x.d?JSON.parse(x.d.S):null});
  return{
    async put(it,ver){
      const Item={k:{S:pre+it.col+'/'+it.id},c:{S:it.col},i:{S:it.id},v:{N:''+it.ver},t:{N:''+it.ts},g:{S:G},x:{BOOL:it.del}};
      if(!it.del)Item.d={S:JSON.stringify(it.data)};
      const q={TableName:T,Item,ConditionExpression:ver?'v = :v':'attribute_not_exists(k)'};
      if(ver)q.ExpressionAttributeValues={':v':{N:''+ver}};
      try{await c.send(new D.PutItemCommand(q));return true}
      catch(e){if(e.name==='ConditionalCheckFailedException')return false;throw e}
    },
    async privGet(key){const r=await c.send(new D.GetItemCommand({TableName:T,Key:{k:{S:'priv|'+(cli)+'|'+key}},ConsistentRead:true}));return r.Item&&r.Item.d?JSON.parse(r.Item.d.S):null},
    async privPutNovo(key,o){try{await c.send(new D.PutItemCommand({TableName:T,Item:{k:{S:'priv|'+(cli)+'|'+key},d:{S:JSON.stringify(o)}},ConditionExpression:'attribute_not_exists(k)'}));return true}catch(e){if(e.name==='ConditionalCheckFailedException')return false;throw e}},
    async privPut(key,o){await c.send(new D.PutItemCommand({TableName:T,Item:{k:{S:'priv|'+(cli)+'|'+key},d:{S:JSON.stringify(o)}}}))},
    async get(col,id){
      const r=await c.send(new D.GetItemCommand({TableName:T,Key:{k:{S:pre+col+'/'+id}},ConsistentRead:true}));
      return r.Item?toIt(r.Item):null;
    },
    async since(ts,lim){
      const items=[];let K;
      do{const r=await c.send(new D.QueryCommand({TableName:T,IndexName:'g-t',KeyConditionExpression:'g = :g and t > :t',
          ExpressionAttributeValues:{':g':{S:G},':t':{N:''+ts}},ExclusiveStartKey:K}));
        items.push(...r.Items.map(toIt));K=r.LastEvaluatedKey}while(K&&items.length<lim);
      return{items,more:!!K};
    }
  ,cli}};
};
exports.mk=mk;
let h;exports.handler=e=>(h=h||mk(ddb()))(e);
