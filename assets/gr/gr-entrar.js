/* GR Software — componente padrão das telas de entrada (24/12/2026)
   Configuração geral ÚNICA da marca: logotipos, redes sociais, infraestrutura e ambientes. Mudou aqui, muda em todos os
   sistemas que carregam /_gr/gr-entrar.js (ou https://grsoftware.com.br/_gr/gr-entrar.js nos que não rodam no nosso servidor).

   Uso na página:
     <div class="gre-cartao" id="entrar">
       <div data-gre="topo"></div>      ← Voltar ao site, GR Software, produto, instituição e aviso do ambiente
       ... os campos do próprio sistema (classes gre-campo, gre-in, gre-entrar) ...
       <div data-gre="rodape"></div>    ← conexão segura, infraestrutura, redes sociais e rodapé institucional
     </div>
     GREntrar.montar('#entrar', { produto: 'legislagov', instituicao: 'Câmara Municipal de …', voltar: 'https://…', aviso: '…' })
   Só mostra o que existe de verdade: o selo de conexão segura só em HTTPS; AWS só nos produtos hospedados na AWS;
   aviso de demonstração/homologação só nesses ambientes; redes só com endereço oficial. */
(function () {
  if (window.GREntrar) return;
  // de onde este arquivo veio: '/_gr/' no nosso servidor ou 'https://grsoftware.com.br/_gr/' nos sistemas hospedados fora dele (GR Comércio)
  const BASE = (function () { const src = (document.currentScript && document.currentScript.src) || ''; const m = /^(.*\/_gr\/)gr-entrar\.js/.exec(src); return window.GREntrarBase || (m ? m[1] : '/_gr/'); })();
  /* homologação: faixa com ramo e commit (só em homolog.*) */
  if (/^homolog\./.test(location.hostname)) { const h = document.createElement('script'); h.src = BASE + 'homolog.js'; (document.head || document.documentElement).appendChild(h); }
  const A = c => c && c.startsWith('/_gr/') ? BASE + c.slice(5) : c;
  const MARCA = {
    empresa: 'GR Software', site: 'https://grsoftware.com.br/',
    emblema: '/_gr/gr-emblema-p.webp',
    // endereços oficiais conferidos nos documentos da GR (redes-sociais-posts.md, papel timbrado): nada inventado
    redes: [
      { rede: 'instagram', rotulo: 'Instagram da GR Software (@grsoftwarebr)', dica: 'Instagram', url: 'https://www.instagram.com/grsoftwarebr/' },
      { rede: 'facebook', rotulo: 'Facebook da GR Software', dica: 'Facebook', url: 'https://www.facebook.com/profile.php?id=61597049309067' },
      { rede: 'whatsapp', rotulo: 'WhatsApp comercial da GR Software: (17) 99742-5585', dica: 'WhatsApp (17) 99742-5585', url: 'https://wa.me/5517997425585' },
      { rede: 'site', rotulo: 'Site da GR Software: grsoftware.com.br', dica: 'grsoftware.com.br', url: 'https://grsoftware.com.br/' }
    ],
    // todos os sistemas abaixo rodam na Amazon Web Services: servidor Lightsail (LegislaGov, Central, Saúde, Rural, E-mails)
    // e Lambda + S3 (GR Comércio). Se um produto sair da AWS, trocar 'aws' por '' aqui.
    produtos: {
      legislagov: { nome: 'Legisla<em>Gov</em>', texto: 'LegislaGov', sub: 'Gestão legislativa municipal', logo: '/_gr/prod-legislagov.webp', cor: '#1d4f91', infra: 'aws', naoGov: true },
      central: { nome: 'GR <em>Central</em>', texto: 'GR Central', sub: 'Área restrita da GR Software', logo: '/_gr/prod-central.webp', cor: '#1f5fd6', infra: 'aws' },
      saude: { nome: 'GR <em>Saúde</em>', texto: 'GR Saúde', sub: 'Gestão hospitalar e de clínicas', logo: '/_gr/prod-saude.svg', cor: '#4f46c8', infra: 'aws', naoGov: true },
      clinicas: { nome: 'GR <em>Saúde</em>', texto: 'GR Saúde', sub: 'Gestão da clínica', logo: '/_gr/prod-saude.svg', cor: '#4f46c8', infra: 'aws', naoGov: true },
      comercio: { nome: 'GR <em>Comércio</em>', texto: 'GR Comércio', sub: 'Caixa, estoque e vendas', logo: '/_gr/prod-gr.webp', cor: '#c62828', infra: 'aws' },
      restaurante: { nome: 'GR <em>Restaurante</em>', texto: 'GR Restaurante', sub: 'Caixa, mesas, delivery e estoque', logo: '/_gr/prod-restaurante.webp', cor: '#c62828', infra: 'aws' },
      acougue: { nome: 'GR <em>Açougue</em>', texto: 'GR Açougue', sub: 'Venda por quilo, caixa e estoque', logo: '/_gr/prod-acougue.webp', cor: '#b54708', infra: 'aws' },
      mercado: { nome: 'GR <em>Mercado</em>', texto: 'GR Mercado', sub: 'Caixa, estoque e vendas', logo: '/_gr/prod-mercado.webp', cor: '#c62828', infra: 'aws' },
      papelaria: { nome: 'GR <em>Papelaria</em>', texto: 'GR Papelaria', sub: 'Caixa, estoque e vendas', logo: '/_gr/prod-gr.webp', cor: '#1f5fd6', infra: 'aws' },
      barbearia: { nome: 'GR <em>Barbearia</em>', texto: 'GR Barbearia', sub: 'Agenda, caixa e clientes', logo: '/_gr/prod-gr.webp', cor: '#c62828', infra: 'aws' },
      rural: { nome: 'GR <em>Rural</em>', texto: 'GR Rural', sub: 'Gestão da horta', logo: '/_gr/prod-rural.webp', cor: '#2e7d32', infra: 'aws' },
      email: { nome: 'Painel de <em>e-mails</em>', texto: 'Painel de e-mails', sub: 'E-mails oficiais da Câmara · LegislaGov', logo: '/_gr/prod-email.webp', cor: '#1d4f91', infra: 'aws', naoGov: true },
      atendimento: { nome: 'Atendimento <em>WhatsApp</em>', texto: 'Atendimento WhatsApp', sub: 'LegislaGov', logo: '/_gr/prod-legislagov.webp', cor: '#1d4f91', infra: 'aws', naoGov: true },
      aulas: { nome: 'GR <em>Videoaulas</em>', texto: 'GR Videoaulas', sub: 'Área de quem comprou um sistema GR', logo: '/_gr/prod-gr.webp', cor: '#1f5fd6', infra: 'aws' },
      cliente: { nome: 'Área do <em>cliente</em>', texto: 'Área do cliente', sub: 'LegislaGov', logo: '/_gr/prod-legislagov.webp', cor: '#1d4f91', infra: 'aws', naoGov: true }
    }
  };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SVG = {
    voltar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
    cadeado: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="10.5" width="16" height="10" rx="2.2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>',
    nuvem: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.5 19H8a5 5 0 1 1 .9-9.92A6 6 0 0 1 20 11.5a3.75 3.75 0 0 1-2.5 7.5z"/></svg>',
    aviso: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>',
    olho: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    olhoFechado: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6C3.8 8.5 2 12 2 12s3.6 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
    instagram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.4" cy="6.6" r="1.1" fill="currentColor" stroke="none"/></svg>',
    facebook: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.5 21v-7.6h2.6l.4-3h-3V8.5c0-.9.3-1.5 1.5-1.5h1.6V4.3c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.8v3h2.6V21z"/></svg>',
    whatsapp: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15l-1.3 4.8 4.9-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-2.9.8.8-2.8-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.1 5.1 0 0 0 1.1 2.7 11.7 11.7 0 0 0 4.5 4c1.7.7 2.3.8 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg>',
    site: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>'
  };

  // ambiente pelo endereço: produção não mostra aviso nenhum
  function ambiente(o) {
    if (o && o.ambiente) return o.ambiente;
    const h = location.hostname;
    if (/^(localhost|127\.|10\.|192\.168\.)/.test(h)) return 'homologacao';
    if (/(^|\.)(teste|homolog|staging|hml)[\.-]/.test(h + '.')) return 'homologacao';
    if (/(^|\.)demo[\.-]|\/modelo\//.test(h + '.' + location.pathname)) return 'demo';
    return 'producao';
  }
  const local = () => /^(localhost|127\.|10\.|192\.168\.|\[::1\])/.test(location.hostname);

  function topo(o) {
    const p = (MARCA.produtos[o.produto] || MARCA.produtos.comercio);
    const voltar = o.voltar ? `<a class="gre-voltar" href="${esc(o.voltar.href || o.voltar)}">${SVG.voltar}${esc(o.voltar.texto || 'Voltar ao site')}</a>` : '';
    const amb = ambiente(o);
    const aviso = o.aviso === false || amb === 'producao' && !o.aviso ? '' :
      `<div class="gre-amb ${amb === 'demo' ? 'demo' : 'homologacao'}" role="note">${amb === 'demo' ? SVG.aviso : SVG.info}<span>${o.aviso ? o.aviso : amb === 'demo' ? '<b>Demonstração.</b> Os dados são fictícios.' : '<b>Ambiente de testes.</b> Não use dados reais.'}</span></div>`;
    return `${voltar}<div class="gre-gr"><img src="${A(MARCA.emblema)}" alt="" width="32" height="20"><span>GR SOFTWARE</span></div>
      <div class="gre-prod">${p.logo ? `<img src="${esc(A(o.logo || p.logo))}" alt="" width="44" height="44">` : ''}<div><b>${o.nome || p.nome || esc(o.produto)}</b><small>${esc(o.sub || p.sub || '')}</small></div></div>
      ${o.instituicao ? `<p class="gre-inst">${esc(o.instituicao)}</p>` : ''}<hr class="gre-sep">${aviso}`;
  }
  function selos(o) {
    const p = (MARCA.produtos[o.produto] || MARCA.produtos.comercio), out = [];
    if (location.protocol === 'https:' && window.isSecureContext && !local()) out.push(`<span class="ok" title="A conexão com ${esc(location.hostname)} é criptografada (HTTPS/TLS).">${SVG.cadeado}Conexão segura · HTTPS</span>`);
    else if (location.protocol === 'http:' && !local()) out.push(`<span class="alerta" title="Esta página não está usando HTTPS. Não digite sua senha.">${SVG.aviso}Conexão sem criptografia</span>`);
    if (p.infra === 'aws') out.push(`<span class="nuvem" title="Os servidores deste sistema ficam na Amazon Web Services (AWS).">${SVG.nuvem}Infraestrutura AWS</span>`);
    return out.length ? `<div class="gre-seg">${out.join('')}</div>` : '';
  }
  function redes() {
    return `<ul class="gre-redes" aria-label="Redes da GR Software">${MARCA.redes.map(r => `<li><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" data-rede="${r.rede}" data-dica="${esc(r.dica)}" aria-label="${esc(r.rotulo)} (abre em nova aba)">${SVG[r.rede]}</a></li>`).join('')}</ul>`;
  }
  function rodape(o) {
    const p = (MARCA.produtos[o.produto] || MARCA.produtos.comercio);
    return `${selos(o)}${o.redes === false ? '' : redes()}<p class="gre-inst-pe">Desenvolvido por <a href="${MARCA.site}" target="_blank" rel="noopener">GR Software</a>${p.naoGov ? ' · sistema privado, não é software governamental' : ''}</p>`;
  }
  function carregarCss() {
    if (document.querySelector('link[data-gre]')) return;
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.dataset.gre = '1';
    l.href = BASE + 'gr-entrar.css?v=1';
    document.head.appendChild(l);
  }
  // botão de mostrar/ocultar senha: <button type="button" class="gre-olho" data-gre-olho="#idDaSenha"></button>
  function olhos(raiz) {
    raiz.querySelectorAll('[data-gre-olho]').forEach(b => {
      if (b.dataset.greOk) return; b.dataset.greOk = 1;
      const campo = () => raiz.querySelector(b.dataset.greOlho) || document.querySelector(b.dataset.greOlho);
      const pintar = () => { const c = campo(), vis = c && c.type === 'text'; b.innerHTML = vis ? SVG.olhoFechado : SVG.olho; b.setAttribute('aria-label', vis ? 'Ocultar senha' : 'Mostrar senha'); b.setAttribute('aria-pressed', vis ? 'true' : 'false'); b.title = b.getAttribute('aria-label'); };
      b.type = 'button'; pintar();
      b.addEventListener('click', () => { const c = campo(); if (!c) return; c.type = c.type === 'password' ? 'text' : 'password'; pintar(); c.focus(); });
    });
  }
  /* 24/12/2026: onde o sistema não tem recuperação automática de senha, diz a quem pedir (nenhum botão de mentira).
     Onde existe ("Esqueci minha senha", "Recuperar"), não acrescenta nada. */
  const QUEM_TROCA = { central: 'ao administrador da GR Software', clinicas: 'ao responsável pela clínica', saude: 'ao responsável pelo hospital ou pela clínica', rural: 'ao responsável pela horta',
    email: 'a quem administra os e-mails do órgão', cliente: 'à GR Software (WhatsApp abaixo)', atendimento: 'ao administrador do atendimento', comercio: 'ao responsável pelo estabelecimento',
    restaurante: 'ao responsável pelo estabelecimento', acougue: 'ao responsável pelo estabelecimento', mercado: 'ao responsável pelo estabelecimento',
    papelaria: 'ao responsável pelo estabelecimento', barbearia: 'ao responsável pelo estabelecimento' };
  function recuperar(el, o) {
    if (o.recuperar === false || el.querySelector('.gre-recuperar')) return;
    const tem = [...el.querySelectorAll('a,button')].some(b => /esquec|recuperar|redefinir/i.test(b.textContent));
    const quem = QUEM_TROCA[o.produto]; if (tem || !quem) return;
    const alvoP = el.querySelector('.gre-entrar'); if (!alvoP) return;
    const p = document.createElement('p'); p.className = 'gre-dica gre-recuperar';
    p.textContent = `Esqueceu a senha? Peça ${quem} para definir uma nova. Por segurança, ela não é enviada por e-mail.`;
    alvoP.insertAdjacentElement('afterend', p);
  }
  function montar(alvo, o) {
    o = o || {}; carregarCss();
    const fazer = () => {
      const el = typeof alvo === 'string' ? document.querySelector(alvo) : alvo; if (!el) return;
      if (o.cartao !== false) el.classList.add('gre-cartao');
      const p = MARCA.produtos[o.produto]; if (p && p.cor && !el.style.getPropertyValue('--gre-cor')) el.style.setProperty('--gre-cor', o.cor || p.cor);
      el.querySelectorAll('[data-gre=topo]').forEach(t => { t.classList.add('gre-topo'); t.innerHTML = topo(o); });
      el.querySelectorAll('[data-gre=rodape]').forEach(t => { t.classList.add('gre-rodape'); t.innerHTML = rodape(o); });
      recuperar(el, o); olhos(el); el.dataset.greMontado = '1';
    };
    document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fazer) : fazer();
  }
  window.GREntrar = { MARCA, montar, topo, rodape, redes, selos, ambiente, olhos, SVG };
  carregarCss();
  // montagem automática: <form class="gre-cartao" data-gre-produto="rural" data-gre-instituicao="…"> é montado quando aparece
  // na tela, mesmo que a página desenhe o login antes deste arquivo carregar (ordem dos scripts deixa de importar)
  function auto() {
    document.querySelectorAll('[data-gre-produto]:not([data-gre-montado])').forEach(el => {
      const d = el.dataset; montar(el, { produto: d.greProduto, instituicao: d.greInstituicao || '', ambiente: d.greAmbiente || undefined, aviso: d.greAviso || undefined, cartao: d.greCartao !== 'nao', voltar: d.greVoltar || undefined });
    });
  }
  const iniciarAuto = () => { auto(); new MutationObserver(() => auto()).observe(document.body, { childList: true, subtree: true }); };
  document.body ? iniciarAuto() : document.addEventListener('DOMContentLoaded', iniciarAuto);
})();
