/* =====================================================================
   LegislaGov — MENU DO DIA A DIA (e barra de atalhos no celular)
   · No topo do menu ficam só as telas que cada cargo usa todo dia ("Dia a dia").
   · O resto vai para "Mais opções", que abre com um clique (e fica aberto se a pessoa preferir).
   · No celular, uma barra fixa embaixo com 4 atalhos do cargo + "Menu".
   ===================================================================== */
(function () {
  'use strict';
  const FAV = {
    secretaria: ['inicio', 'pendencias', 'protocolo', 'materias', 'sessoes', 'expedientes', 'oficios', 'ouvidoria'],
    procurador: ['inicio', 'pendencias', 'materias', 'prazos', 'comissoes', 'usuarios', 'acessos'],
    procuradoria: ['procMesa', 'pendencias', 'procPareceres', 'protocolo', 'materias', 'prazos', 'procMao', 'expedientes', 'usuarios', 'acessos'],
    adm: ['inicio', 'pendencias', 'protocolo', 'materias', 'sessoes', 'expedientes', 'ouvidoria'],
    padrao: ['inicio', 'pendencias', 'materias', 'sessoes', 'expedientes'],
    vereador: ['verInicio', 'pendencias', 'verAssinar', 'verProposituras', 'verSessoes', 'verComissoes', 'expedientes'],
    presidente: ['verInicio', 'presMesa', 'pendencias', 'verAssinar', 'presDespacho', 'presSessao', 'presAutografos', 'verProposituras'],
    transparencia: ['pendencias', 'transp', 'calendario', 'pntp'],
    site: ['pendencias', 'siteNoticias'],
  };
  // atalhos da barra do celular (4 + Menu)
  const BARRA = {
    secretaria: ['inicio', 'pendencias', 'protocolo', 'materias'],
    procurador: ['inicio', 'pendencias', 'materias', 'prazos'],
    procuradoria: ['procMesa', 'pendencias', 'procPareceres', 'materias'],
    adm: ['inicio', 'pendencias', 'protocolo', 'materias'],
    padrao: ['inicio', 'pendencias', 'materias', 'sessoes'],
    vereador: ['verInicio', 'pendencias', 'verAssinar', 'verSessoes'],
    presidente: ['verInicio', 'pendencias', 'verAssinar', 'presSessao'],
    transparencia: ['pendencias', 'transp', 'calendario', 'pntp'],
    site: ['pendencias', 'siteNoticias'],
  };
  const CURTO = { inicio: 'Início', verInicio: 'Início', pendencias: 'Pendências', protocolo: 'Protocolo', materias: 'Matérias', sessoes: 'Agenda', prazos: 'Prazos',
    acessos: 'Acessos', verAssinar: 'Assinar', verSessoes: 'Sessões', presSessao: 'Plenário', transp: 'Publicar', calendario: 'Calendário', pntp: 'PNTP', siteNoticias: 'Notícias', procPareceres: 'Pareceres', procMao: 'À mão' };

  // nomes mais claros no menu
  try {
    const A = window.LG_AREAS || {};
    const renomear = { leis: 'Leis no sistema anterior', usuariosProto: 'Contatos da Câmara', ia: 'LegislaIA (assistente)' };
    Object.values(A).forEach(a => a.menu.forEach(([, itens]) => itens.forEach(i => { if (renomear[i[0]]) i[1] = renomear[i[0]]; })));
  } catch (e) { }

  const area = () => { try { return sessionStorage.getItem('lg_area') || 'legislativo'; } catch (e) { return 'legislativo'; } };
  function papel() {
    const a = area();
    if (a === 'vereador') return window.lgEhPresidente && lgEhPresidente() ? 'presidente' : 'vereador';
    if (a === 'transparencia' || a === 'site' || a === 'procuradoria') return a;
    const p = window.lgPerfil ? lgPerfil() : '';
    return FAV[p] ? p : 'padrao';
  }
  const visivel = el => el && el.style.display !== 'none' && !el.hidden && getComputedStyle(el).display !== 'none';
  let maisAberto = false; try { maisAberto = localStorage.getItem('lgux_mais') === '1'; } catch (e) { }

  /* ---------------------------------------------------------------------------------------------------------------
     MENU EM GRUPOS (refino v4, 24/12/2026). Substitui o "Mais opções": cada assunto vira um bloco com título, borda e
     contador, que abre e fecha (a escolha fica guardada no aparelho). Nada é escondido em categoria genérica.
     Os itens continuam sendo os mesmos botões do lgv31 (mesmas permissões e ações); só mudam de lugar na tela.
     --------------------------------------------------------------------------------------------------------------- */
  // nomes dos grupos por finalidade (o resto mantém o nome que já tinha)
  const GRUPO_NOME = { 'Principal': 'Área de trabalho', 'Meu gabinete': 'Área de trabalho', 'Protocolo': 'Documentos e tramitação', 'Documentos': 'Documentos e tramitação',
    'Matérias e sessões': 'Gestão legislativa', 'Comunicação': 'Atendimento e comunicação', 'Consultas': 'Consultas e relatórios', 'Gestão': 'Administração', 'Ajuda': 'Ajuda e configurações' };
  // itens que pertencem a outro grupo pela finalidade (ex.: Ouvidoria é atendimento; Expedientes são documentos)
  const ITEM_GRUPO = { pendencias: 'Área de trabalho', inicio: 'Área de trabalho', verInicio: 'Área de trabalho', procMesa: 'Área de trabalho', lcInicio: 'Área de trabalho', ouvInicio: 'Área de trabalho' };
  const ORDEM = ['Área de trabalho', 'Gestão legislativa', 'Documentos e tramitação', 'Emendas impositivas', 'Presidência', 'Atendimento e comunicação', 'Consultas e relatórios', 'Administração', 'Configurações', 'Ajuda e configurações', 'Ajuda'];
  const chaveG = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  let fechados = {}; try { fechados = JSON.parse(localStorage.getItem('lgv31_menu_fechados') || '{}') || {}; } catch (e) { }
  const guardarFechados = () => { try { localStorage.setItem('lgv31_menu_fechados', JSON.stringify(fechados)); } catch (e) { } };
  // ícones em dois tons: a forma principal ganha um preenchimento suave da mesma cor (sem trocar o desenho)
  function duotone(svg) {
    if (!svg || svg.dataset.duo) return; svg.dataset.duo = '1'; svg.classList.add('lgm-duo');
    const ps = [...svg.querySelectorAll('path,rect,circle,ellipse,polygon')];
    // preenche só as formas que fecham uma área de verdade (retângulo, círculo, caminho com 3+ segmentos ou com Z)
    ps.forEach(el => { const d = el.getAttribute('d') || ''; const seg = (d.match(/[a-z]/gi) || []).length; if (el.tagName !== 'path' || /z\s*$/i.test(d) || seg >= 3 && !/^m[^a-z]*[lh][^a-z]*$/i.test(d)) el.classList.add('lgm-f'); });
  }
  function organizar() {
    const nav = document.querySelector('nav.lgv31-nav'); if (!nav || nav.querySelector('.lgm-g')) return;
    const filhos = [...nav.children]; if (!filhos.some(el => el.classList.contains('lgv31-item'))) return;
    // lê a estrutura que o lgv31 desenhou: título do grupo seguido dos itens
    const grupos = new Map(); let atual = 'Área de trabalho';
    filhos.forEach(el => {
      if (el.classList.contains('lgv31-group')) { atual = GRUPO_NOME[el.textContent.trim()] || el.textContent.trim(); return; }
      if (!el.classList.contains('lgv31-item')) return;
      const g = ITEM_GRUPO[el.dataset.v31] || (el.dataset.v31 === 'ouvidoria' || el.dataset.v31 === 'ouvPedidos' || el.dataset.v31 === 'tribuna' ? 'Atendimento e comunicação' : atual);
      if (!grupos.has(g)) grupos.set(g, []); grupos.get(g).push(el);
    });
    const nomes = [...grupos.keys()].sort((a, b) => { const ia = ORDEM.indexOf(a), ib = ORDEM.indexOf(b); return (ia < 0 ? 50 : ia) - (ib < 0 ? 50 : ib); });
    nav.textContent = '';
    nomes.forEach(nome => {
      const itens = grupos.get(nome), k = chaveG(nome);
      const sec = document.createElement('section'); sec.className = 'lgm-g'; sec.dataset.g = k;
      const cab = document.createElement('button'); cab.type = 'button'; cab.className = 'lgm-cab'; cab.id = 'lgm-c-' + k;
      const box = document.createElement('div'); box.className = 'lgm-itens'; box.id = 'lgm-i-' + k; box.setAttribute('role', 'group'); box.setAttribute('aria-labelledby', cab.id);
      itens.forEach(el => { duotone(el.querySelector('svg')); if (!el.title) el.title = el.textContent.trim(); box.appendChild(el); });
      cab.setAttribute('aria-controls', box.id);
      cab.innerHTML = `<span>${nome}</span><b class="lgm-n"></b><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
      sec.append(cab, box); nav.appendChild(sec);
      const abrir = on => { box.hidden = !on; cab.setAttribute('aria-expanded', on ? 'true' : 'false'); sec.classList.toggle('fechado', !on); };
      cab.onclick = () => { const on = box.hidden; if (on) delete fechados[k]; else fechados[k] = 1; guardarFechados(); abrir(on); };
      abrir(!fechados[k] || !!box.querySelector('.lgv31-item.active'));
    });
    contar(nav);
    nav.dataset.lguxPapel = papel();
    barra();
  }
  // contador de itens visíveis (permissões já esconderam o que não pode) e grupo vazio some
  function contar(nav) {
    nav = nav || document.querySelector('nav.lgv31-nav'); if (!nav) return;
    nav.querySelectorAll('.lgm-g').forEach(sec => {
      const n = [...sec.querySelectorAll('.lgv31-item')].filter(visivel).length;
      if (sec.hidden !== !n) sec.hidden = !n; const b = sec.querySelector('.lgm-n'); if (b && b.textContent !== String(n)) b.textContent = n;   // só escreve quando muda (o observador do menu não entra em laço)
      if (sec.querySelector('.lgv31-item.active')) { const box = sec.querySelector('.lgm-itens'); if (box.hidden) { box.hidden = false; sec.classList.remove('fechado'); sec.querySelector('.lgm-cab').setAttribute('aria-expanded', 'true'); } }
    });
  }
  // menu recolhido (só ícones): botão no rodapé do menu; a escolha fica no aparelho
  function botaoCompacto() {
    const side = document.querySelector('aside.sidebar'); if (!side || side.querySelector('.lgm-compacto')) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'lgm-compacto';
    const pintar = () => { const on = document.documentElement.classList.contains('lgm-mini'); b.setAttribute('aria-pressed', on); b.title = on ? 'Abrir o menu' : 'Recolher o menu (só ícones)';
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9 4.5v15"/><path d="${on ? 'm13 10 2 2-2 2' : 'm15 10-2 2 2 2'}"/></svg><span>${on ? 'Abrir o menu' : 'Recolher o menu'}</span>`; };
    b.onclick = () => { const on = !document.documentElement.classList.contains('lgm-mini'); document.documentElement.classList.toggle('lgm-mini', on); try { localStorage.setItem('lgv31_menu_mini', on ? '1' : '0'); } catch (e) { } pintar(); };
    const nav = side.querySelector('nav.lgv31-nav'); (nav ? nav : side).insertAdjacentElement(nav ? 'afterend' : 'beforeend', b); pintar();
    const pe = side.querySelector('.sidebar-foot'); if (pe) { pe.style.setProperty('display', 'grid', 'important'); pe.classList.add('lgm-pe'); }   // as camadas antigas forçam display:block
  }
  try { if (localStorage.getItem('lgv31_menu_mini') === '1') document.documentElement.classList.add('lgm-mini'); } catch (e) { }
  /* 24/12/2026: preferências do menu só neste aparelho (lgv31_* não é enviado ao servidor; antes lgm_mini ia para todos) */
  window.lgmCompacto = on => { document.documentElement.classList.toggle('lgm-mini', !!on); try { localStorage.setItem('lgv31_menu_mini', on ? '1' : '0'); } catch (e) { } document.querySelectorAll('.lgm-compacto').forEach(b => b.setAttribute('aria-pressed', String(!!on))); };

  /* barra de atalhos no celular */
  function barra() {
    let el = document.getElementById('lgux-barra');
    const app = document.getElementById('app'); const logado = app && getComputedStyle(app).display !== 'none';
    if (!logado) { if (el) el.remove(); document.documentElement.classList.remove('lgux-com-barra'); return; }
    const chaves = (BARRA[papel()] || []).filter(k => document.querySelector(`.lgv31-item[data-v31="${k}"]`));
    const assin = papel() + ':' + chaves.join(',');
    if (!el) { el = document.createElement('nav'); el.id = 'lgux-barra'; el.setAttribute('aria-label', 'Atalhos'); document.body.appendChild(el); }
    if (el.dataset.a !== assin) {
      el.dataset.a = assin;
      el.innerHTML = chaves.map(k => { const it = document.querySelector(`.lgv31-item[data-v31="${k}"]`); const svg = it.querySelector('svg'); const txt = CURTO[k] || it.textContent.trim();
        return `<button type="button" data-k="${k}">${svg ? svg.outerHTML : ''}<span>${txt}</span>${k === 'pendencias' ? '<b class="lgux-n" hidden></b>' : ''}</button>`; }).join('') +
        `<button type="button" data-k="__menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>Menu</span></button>`;
      el.querySelectorAll('button').forEach(b => b.onclick = () => { const k = b.dataset.k; if (k === '__menu') { window.lgv31Menu && lgv31Menu(true); return; } window.lgv31Go && lgv31Go(k); window.scrollTo({ top: 0 }); marcar(); });
    }
    document.documentElement.classList.add('lgux-com-barra');
    marcar();
  }
  function marcar() {
    const el = document.getElementById('lgux-barra'); if (!el) return;
    const ativo = (document.querySelector('.lgv31-item.active') || {}).dataset?.v31;
    el.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === ativo));
    const n = el.querySelector('.lgux-n'); if (n) { let c = 0; try { c = window.lgavContagem ? lgavContagem() : 0; } catch (e) { } n.hidden = !c; n.textContent = c > 99 ? '99+' : c; }
  }

  const css = document.createElement('style'); css.textContent = `
  .lgux-mais{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;margin:10px 0 2px;padding:9px 12px;border-radius:9px;font-size:13px;font-weight:600;color:var(--lg28-muted,#9a9fa6);cursor:pointer}
  .lgux-mais:hover{background:rgba(255,255,255,.05);color:var(--lg28-ink,#f3f4f6)}
  .lgux-mais:focus-visible{outline:2px solid #e2aa1c;outline-offset:2px}
  .lgux-mais span{flex:1}.lgux-mais b{font-size:11.5px;padding:1px 7px;border-radius:999px;background:rgba(255,255,255,.08)}
  .lgux-mais b:empty{display:none}
  .lgux-mais svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2;transition:transform .15s}
  .lgux-mais[aria-expanded=true] svg{transform:rotate(180deg)}
  .lgux-vazio{display:none!important}
  .lgux-rodape{display:flex;flex-wrap:wrap;justify-content:center;gap:4px 18px;margin:36px 16px 18px;padding-top:16px;border-top:1px solid var(--lg28-stroke,rgba(255,255,255,.1));font:12px/1.6 system-ui,sans-serif;color:var(--lg28-muted,#8e9198);text-align:center}
  .lgux-rodape a{color:inherit;text-decoration:none}.lgux-rodape a:hover{text-decoration:underline;color:var(--lg28-ink,#f3f4f6)}
  .lgux-rodape b{font-weight:800;color:var(--lg28-ink,#f3f4f6)}.lgux-rodape b i{font-style:normal;color:#2bb3e8}
  /* menu em grupos (refino v4) */
  nav.lgv31-nav{display:flex;flex-direction:column;gap:8px;padding-bottom:6px}
  .lgm-g{border:1px solid var(--ds-borda,rgba(127,127,127,.22));border-radius:12px;background:var(--ds-superficie,transparent);padding:2px 4px 4px}
  .lgm-g[hidden]{display:none!important}
  .lgm-cab{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;padding:8px 8px 6px;border-radius:9px;cursor:pointer;font:600 12.5px/1.2 var(--ds-fonte,Inter,system-ui,sans-serif);color:var(--v31-side-muted,#5b6570);letter-spacing:0;text-transform:none}
  .lgm-cab:hover{color:var(--v31-side-ink,#1f2933);background:rgba(127,127,127,.08)}
  .lgm-cab:focus-visible{outline:2px solid var(--ds-foco,#2f6bff);outline-offset:1px}
  .lgm-cab span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .lgm-n{font:600 11px/1 var(--ds-fonte,Inter,system-ui,sans-serif);padding:3px 7px;border-radius:999px;background:rgba(127,127,127,.12);color:inherit}
  .lgm-cab svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:2;flex:none;transition:transform .15s}
  .lgm-g.fechado .lgm-cab svg{transform:rotate(-90deg)}
  .lgm-g.fechado{padding-bottom:2px}
  .lgm-itens{display:flex;flex-direction:column;gap:1px}
  .lgm-itens[hidden]{display:none}
  .lgm-g .lgv31-item{min-height:36px!important;padding:6px 8px!important;border-radius:8px!important;gap:10px!important;font-size:13.5px!important}
  .lgm-g .lgv31-item svg.lgv31-ic{width:28px!important;height:28px!important;padding:5px;border-radius:8px;flex:none;box-sizing:border-box;
    background:color-mix(in srgb,currentColor 9%,transparent);color:inherit}
  .lgm-g .lgv31-item.active svg.lgv31-ic{background:color-mix(in srgb,var(--v31-side-bar,#1d4f91) 16%,transparent);color:var(--v31-side-bar,#1d4f91)}
  svg.lgm-duo .lgm-f{fill:currentColor;fill-opacity:.16}
  .lgm-g .lgv31-item.active{font-weight:650!important}
  .lgm-g .lgv31-item.active::before{left:-4px!important}
  .lgm-g .lgv31-item .lg-badge,.lgm-g .lgv31-item [class*=badge]{margin-left:auto}
  .lgm-compacto{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:10px;margin:6px 12px 8px;padding:7px 10px;border-radius:9px;font:500 12.5px/1.2 var(--ds-fonte,Inter,system-ui,sans-serif);color:var(--v31-side-muted,#5b6570);cursor:pointer;border:1px dashed var(--ds-borda,rgba(127,127,127,.3))}
  .lgm-compacto:hover{color:var(--v31-side-ink,#1f2933);background:rgba(127,127,127,.08)}
  .lgm-compacto:focus-visible{outline:2px solid var(--ds-foco,#2f6bff);outline-offset:2px}
  .lgm-compacto svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
  /* modo compacto: só ícones (o nome aparece ao passar o mouse e para o leitor de tela) */
  @media (min-width:821px){
    html.lgm-mini aside.sidebar{width:76px!important;min-width:76px!important;overflow-x:hidden}
    html.lgm-mini .app{grid-template-columns:76px 1fr!important}
    html.lgm-mini aside.sidebar .lgm-cab span,html.lgm-mini aside.sidebar .lgm-n,html.lgm-mini aside.sidebar .lgm-cab svg{display:none}
    html.lgm-mini aside.sidebar .lgm-cab{justify-content:center;padding:4px 0;height:8px;cursor:default;pointer-events:none}
    html.lgm-mini aside.sidebar .lgm-cab::after{content:"";width:24px;height:2px;border-radius:2px;background:currentColor;opacity:.35}
    html.lgm-mini aside.sidebar .lgm-itens[hidden]{display:flex!important}
    html.lgm-mini aside.sidebar .lgv31-item{justify-content:center!important;padding:6px 0!important}
    html.lgm-mini aside.sidebar .lgv31-item>span:not(:empty){position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
    html.lgm-mini aside.sidebar .lgm-compacto span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
    html.lgm-mini aside.sidebar .lgm-compacto{justify-content:center;margin:6px 10px}
    html.lgm-mini aside.sidebar :is(.brand,.lg28-aux,.lgv33-area,.sidebar-foot){overflow:hidden}
    html.lgm-mini aside.sidebar .sidebar-foot :is(p,small,.lg-marca){display:none}
  }
  /* rodapé do menu compacto: site, conta e sair numa linha; o texto institucional já está no rodapé de toda tela */
  aside.sidebar .sidebar-foot{display:grid!important;grid-template-columns:1fr 1fr;gap:6px!important;padding:8px 12px 10px!important}
  aside.sidebar .sidebar-foot #lgv35-site{grid-column:1/-1;min-height:0!important;padding:7px 10px!important;font-size:13px!important;line-height:1.25!important}
  aside.sidebar .sidebar-foot .logout-btn{min-height:0!important;height:34px!important;padding:0 10px!important;font-size:13px!important;justify-content:center}
  aside.sidebar .sidebar-foot .lg-marca-p{display:none!important}
  .lgm-g .lgv31-item svg.lgv31-ic{width:26px!important;height:26px!important;padding:4px}
  .lgm-g .lgv31-item{min-height:34px!important;padding:4px 8px!important}
  html.lgm-mini aside.sidebar .sidebar-foot{grid-template-columns:1fr}
  html.lgm-mini aside.sidebar .sidebar-foot .logout-btn{display:none!important}
  html.lgm-mini aside.sidebar .lgv33-area :is(small,span,b,strong){display:none!important}
  html.lgm-mini aside.sidebar .brand img{content:url(/_gr/prod-legislagov.webp);width:36px!important;height:36px!important;max-width:36px!important;border-radius:9px}
  html.lgm-mini aside.sidebar .sidebar-foot #lgv35-site span{display:none}
  @media (prefers-reduced-motion:reduce){.lgm-cab svg{transition:none}}
  #lgux-barra{display:none}
  @media (max-width:820px){
    html.lgux-com-barra #lgux-barra{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;position:fixed;left:0;right:0;bottom:0;z-index:9000;background:rgba(10,10,12,.96);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border-top:1px solid #23252a;padding:6px 4px calc(6px + env(safe-area-inset-bottom))}
    #lgux-barra button{all:unset;position:relative;display:flex;flex-direction:column;align-items:center;gap:3px;padding:6px 2px;border-radius:10px;color:#9a9fa6;font:600 11px system-ui,sans-serif;cursor:pointer;-webkit-tap-highlight-color:transparent}
    #lgux-barra button.on{color:#fff;background:rgba(255,255,255,.07)}
    #lgux-barra svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
    #lgux-barra span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #lgux-barra .lgux-n{position:absolute;top:2px;left:calc(50% + 6px);min-width:17px;height:17px;padding:0 4px;border-radius:9px;background:#c0392b;color:#fff;font-size:10.5px;line-height:17px;text-align:center}
    html.lgux-com-barra body{padding-bottom:calc(70px + env(safe-area-inset-bottom))}
    html.lgux-com-barra #lgapp-faixa{bottom:calc(76px + env(safe-area-inset-bottom))}
    html.lgux-com-barra #lgsync-status{bottom:calc(80px + env(safe-area-inset-bottom))}
  }`;
  document.head.appendChild(css);

  // rodapé com o site da LegislaGov no fim de todas as telas (também no celular e no app)
  function rodape() {
    const main = document.querySelector('#app > main') || document.querySelector('#app main'); if (!main) return;
    const ja = main.querySelector(':scope > .lgux-rodape'); if (ja) { if (main.lastElementChild !== ja) main.appendChild(ja); return; }   // telas criadas depois ficam acima do rodapé
    const u = 'https://legislagov.com.br', ln = (h, t) => `<a href="${u}${h}" target="_blank" rel="noopener">${t}</a>`;
    main.insertAdjacentHTML('beforeend', `<footer class="lgux-rodape"><span>Desenvolvido por <a href="https://grsoftware.com.br" target="_blank" rel="noopener"><b>GR Software</b></a> · <a href="https://grsoftware.com.br" target="_blank" rel="noopener">grsoftware.com.br</a> · O LegislaGov é um sistema privado da GR Software e não é um software governamental.</span><span>Conheça também: ${ln('/produtos.html#site', 'Site e Transparência')} · ${ln('/produtos.html#email', 'E-mail institucional')} · ${ln('/produtos.html#app', 'App no celular')}</span></footer>`);
  }

  try { new MutationObserver(() => rodape()).observe(document.querySelector('#app main') || document.body, { childList: true }); } catch (e) { }
  function iniciar() {
    const nav = document.querySelector('nav.lgv31-nav');
    if (nav && !nav.__lgux) { nav.__lgux = true; new MutationObserver(() => { if (!nav.querySelector('.lgm-g')) setTimeout(organizar, 0); else contar(nav); marcar(); }).observe(nav, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] }); }
    if (nav && nav.dataset.lguxPapel && nav.dataset.lguxPapel !== papel() && window.lgv33Render) { lgv33Render(); return; }   // entrou outro usuário
    organizar(); botaoCompacto(); barra(); rodape();
  }
  // o Treinamento aponta itens do menu: abre "Mais opções" durante o tour
  const abrirMais = () => { document.querySelectorAll('.lgm-g .lgm-itens[hidden]').forEach(b => { b.hidden = false; b.parentElement.classList.remove('fechado'); }); };
  const t0 = setInterval(() => { if (typeof window.lgtrAbrir === 'function' && !window.lgtrAbrir.__lgux) { const f = window.lgtrAbrir; window.lgtrAbrir = function () { abrirMais(); return f.apply(this, arguments); }; window.lgtrAbrir.__lgux = true; clearInterval(t0); } }, 1000);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(iniciar, 400)); else setTimeout(iniciar, 400);
  setInterval(() => { iniciar(); }, 2000);   // depois de entrar, trocar de painel ou de usuário
})();
