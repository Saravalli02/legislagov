const L=require('./index.js');const DB={};
const base=cli=>({cli,async get(c,i){return DB[cli+'|'+c+'/'+i]||null},async put(){return true},async privGet(k){return DB['p|'+cli+'|'+k]||null},async privPut(k,o){DB['p|'+cli+'|'+k]=o},async since(){return{items:[],more:false}}});
DB['p|gr-global|wa|cfg']={iaChave:'sk-ant-teste',numeros:{'111':'restaurante-1'}};
let sent=null;
global.fetch=async(u,o)=>{const b=JSON.parse(o.body||'{}');let r={ok:true},st=200;
 if(/rest\/sessao/.test(u))r={ok:true,ativo:true,cliente:'restaurante-1',tipo:'restaurante',nome:'Caixa'};
 else if(/rest\/ativo/.test(u))r={ok:true,ativo:true,tipo:'restaurante',whatsapp:true};
 else if(/anthropic/.test(u)){sent=b;r={content:[{text:'Claro: {"itens":[{"id":"p1","q":2,"obs":"","duvida":""},{"id":"INVENTADO","q":1},{"id":"p2","q":"3","obs":"zero","duvida":"lata ou 2L?"}],"nao":["pastel"]}'}]}}
 return {status:st,ok:true,json:async()=>r,text:async()=>JSON.stringify(r),headers:{get:()=>'application/json'}}};
const H=L.mk(base);
H({version:'2.0',rawPath:'/api/wa/pedido-ia',headers:{'x-lg-token':'tk'},queryStringParameters:{},body:JSON.stringify({t:'duas batatas e 3 coca zero e um pastel',p:[{i:'p1',n:'Batata frita'},{i:'p2',n:'Coca-Cola'}]}),requestContext:{http:{method:'POST',sourceIp:'1.1.1.1'}}})
 .then(r=>{console.log(r.statusCode,r.body);console.log('sistema tem cardapio:',/p1\|Batata frita/.test(sent&&sent.system))});
