const L=require('./index.js');const DB={};let T=Date.now()-1000;
const base=cli=>({cli,async get(c,i){return DB[c+'/'+i]||null},async put(it,ver){const k=it.col+'/'+it.id,x=DB[k];if(ver?(!x||x.ver!==ver):x)return false;DB[k]={...it,ts:it.ts||Date.now()};return true},async privGet(){return null},async privPut(){},
 async since(ts,lim){return{items:Object.values(DB).filter(x=>x.ts>ts).sort((a,b)=>a.ts-b.ts),more:false}}});
const now=Date.now();
DB['config/geral']={col:'config',id:'geral',ver:1,ts:now-9e5,data:{razao:'Casa',cardapio:{ativo:true,ids:['p1'],tipos:{retirada:true,local:false,entrega:false}}}};
DB['produtos/p1']={col:'produtos',id:'p1',ver:1,ts:now-9e5,data:{nome:'Batata',preco:38,cat:'Porções'}};
DB['estado/atual']={col:'estado',id:'atual',ver:1,ts:now-9e5,data:{movId:'m1',seq:20}};
DB['movimentos/m1']={col:'movimentos',id:'m1',ver:1,ts:now-9e5,data:{abertura:new Date(now-36e5).toISOString()}};
for(const [i,s] of [['d-a','preparo'],['d-b','preparo'],['d-c','pronto']])DB['mesas/'+i]={col:'mesas',id:i,ver:1,ts:now-6e5,del:false,data:{status:s,movId:'m1',num:1}};
global.fetch=async(u,o)=>{let r={ok:true,ativo:true,tipo:'restaurante'};return {status:200,ok:true,json:async()=>r,text:async()=>JSON.stringify(r),headers:{get:()=>'application/json'}}};
const H=L.mk(base);
H({version:'2.0',rawPath:'/api/pedido',headers:{},queryStringParameters:{c:'restaurante-1'},body:JSON.stringify({c:'restaurante-1',nome:'Joana',fone:'17991112222',tipo:'retirada',pagamento:'Pix',itens:[{id:'p1',qtd:2}]}),requestContext:{http:{method:'POST',sourceIp:'9.9.9.9'}}}).then(r=>console.log(r.statusCode,r.body));
