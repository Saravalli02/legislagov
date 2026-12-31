/* =====================================================================
   LegislaGov — CENTRAL DE CONFIGURAÇÕES (24/12/2026)
   Um lugar só, com menu interno por categoria e busca pelo nome e pela descrição.
   Três partes separadas:
     · Institucionais  — valem para a Câmara toda (prazos, emendas, endereços do site);
     · Permissões      — quem acessa cada painel (só administrador e Procuradoria mudam);
     · Minhas preferências — aparência deste aparelho (só para quem está usando).
   Cada configuração é lida e gravada nas MESMAS informações das telas que já existiam, com as mesmas
   regras de validação; o servidor continua conferindo quem pode gravar cada uma.
   Salvar mostra antes o resumo do que muda; Descartar volta ao que estava.
   Histórico (lgcfg_hist_v1): quem mudou, quando, de quanto para quanto — também quando a mudança é feita
   nas telas próprias. O servidor só deixa acrescentar (lgapi.historico_ok).
   Componente reutilizável: window.lgSeletor (seletor pesquisável), usado também no responsável da tramitação.
   ===================================================================== */
(function () {
  const UI = () => window.lgtUI;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = n => (window.lgv31Icon ? lgv31Icon(n) : '');
  const ler = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const usuario = () => { try { return typeof usuarioAtual !== 'undefined' ? usuarioAtual : null; } catch (e) { return null; } };
  const perfil = () => (window.lgPerfil ? lgPerfil() : '');
  const gestor = () => !!(window.lgEhGestor && lgEhGestor()) || ['adm', 'procurador'].includes(perfil());
  const nivel = a => (window.lgNivelArea ? lgNivelArea(a) : 'nenhum');
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const HIST = 'lgcfg_hist_v1';

  /* ======================= seletor pesquisável (componente comum) ======================= */
  let seqSel = 0;
  window.lgSeletor = function (alvo, o) {
    const id = 'lgsel' + (++seqSel); const op = o.opcoes || [];
    alvo.innerHTML = `<div class="lgsel" data-id="${id}"><input type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-l" id="${id}-i"
      autocomplete="off" placeholder="${esc(o.placeholder || 'Digite para procurar')}" aria-label="${esc(o.rotulo || '')}"><button type="button" class="lgsel-x" aria-label="Limpar" hidden>×</button>
      <ul role="listbox" id="${id}-l" hidden></ul></div>`;
    const inp = alvo.querySelector('input'), ul = alvo.querySelector('ul'), x = alvo.querySelector('.lgsel-x');
    let valor = o.valor || '', ativo = -1, vis = [];
    const rot = v => (op.find(p => p.v === v) || {}).t || '';
    const mostrarValor = () => { inp.value = rot(valor); x.hidden = !valor || o.semLimpar; };
    function lista() {
      const q = norm(inp.value === rot(valor) ? '' : inp.value);
      vis = op.filter(p => !q || norm(p.t + ' ' + (p.sub || '')).includes(q)).slice(0, 60); ativo = vis.findIndex(p => p.v === valor);
      ul.innerHTML = vis.length ? vis.map((p, i) => `<li role="option" id="${id}-o${i}" aria-selected="${p.v === valor}" data-i="${i}"><b>${esc(p.t)}</b>${p.sub ? `<small>${esc(p.sub)}</small>` : ''}</li>`).join('') : `<li class="lgsel-nada">${esc(o.vazio || 'Nada encontrado')}</li>`;
      ul.hidden = false; inp.setAttribute('aria-expanded', 'true'); marcar();
    }
    function marcar() { ul.querySelectorAll('li[role=option]').forEach((li, i) => li.classList.toggle('ativo', i === ativo)); const a = ul.querySelector('li.ativo'); if (a) { inp.setAttribute('aria-activedescendant', a.id); a.scrollIntoView({ block: 'nearest' }); } else inp.removeAttribute('aria-activedescendant'); }
    function fechar() { ul.hidden = true; inp.setAttribute('aria-expanded', 'false'); mostrarValor(); }
    function escolher(p) { valor = p ? p.v : ''; fechar(); o.aoMudar && o.aoMudar(valor, p || null); }
    inp.addEventListener('focus', () => { inp.select(); lista(); });
    inp.addEventListener('input', lista);
    inp.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (ul.hidden) lista(); ativo = Math.min(vis.length - 1, ativo + 1); marcar(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); ativo = Math.max(0, ativo - 1); marcar(); }
      else if (e.key === 'Enter') { if (!ul.hidden && vis[ativo]) { e.preventDefault(); escolher(vis[ativo]); } }
      else if (e.key === 'Escape') { if (!ul.hidden) { e.stopPropagation(); fechar(); } }
    });
    inp.addEventListener('blur', () => setTimeout(() => { if (!alvo.contains(document.activeElement)) fechar(); }, 150));
    ul.addEventListener('mousedown', e => { const li = e.target.closest('li[role=option]'); if (li) { e.preventDefault(); escolher(vis[+li.dataset.i]); } });
    x.addEventListener('click', () => { escolher(null); inp.focus(); });
    mostrarValor();
    return { get valor() { return valor; }, definir(v) { valor = v; mostrarValor(); }, input: inp };
  };

  /* ======================= categorias e configurações ======================= */
  const AREAS = () => [['legislativo', 'Painel Administrativo'], ['procuradoria', 'Painel da Procuradoria'], ['vereador', 'Painel do Vereador'], ['transparencia', 'Portal da Transparência'],
    ['site', 'Portal de Publicações'], ['ouvidoria', 'Painel da Ouvidoria'], ['licitacoes', 'Licitações e Contratos']].filter(a => !(window.lgPaineisOcultos || []).includes(a[0]));
  const NIVEIS = [['nenhum', 'Sem acesso'], ['consulta', 'Consulta'], ['edicao', 'Edição']];
  const url = v => !v || /^https?:\/\/[^\s]+\.[^\s]+$/i.test(v);

  /* Cada categoria: pode() → 'edicao' | 'consulta' | '' ; ler() → valores; salvar(novo, antigo) → '' ou mensagem de erro.
     itens: [{k, tipo, titulo, desc, opcoes, mostrar(v), validar(v, tudo), sub (subtítulo), fmt(v)}] */
  const CATS = [
    { id: 'ouvidoria', secao: 'inst', nome: 'Prazos da Ouvidoria', icone: 'ouvidoria', desc: 'Prazos de resposta da Ouvidoria, do e-SIC e dos setores, usados no semáforo e nos avisos.',
      pode: () => window.lgouCfgAPI ? (lgouCfgAPI.pode() ? 'edicao' : '') : '',
      ler: () => { const a = lgouCfgAPI; const p = a.prazosGravados(); const v = { lei: !Object.keys(p).length }; Object.keys(a.padrao).forEach(k => { v[k] = p[k] || a.padrao[k]; }); return v; },
      salvar: v => lgouCfgAPI.salvarPrazos(v.lei ? {} : Object.fromEntries(Object.keys(lgouCfgAPI.padrao).map(k => [k, v[k]]))),
      itens: () => [{ k: 'lei', tipo: 'switch', titulo: 'Usar os prazos da lei', desc: 'Lei 13.460/2017 (Ouvidoria 30 + 30 dias), LAI (e-SIC 20 + 10), setores 20 + 20, complementação 20. Desligue para definir prazos da lei municipal.' }]
        .concat([['ouvidoria', 'Resposta da Ouvidoria'], ['ouvidoriaProrr', 'Prorrogação da Ouvidoria'], ['esic', 'Pedido de informação (e-SIC)'], ['esicProrr', 'Prorrogação do e-SIC'], ['pedido', 'Resposta dos setores'], ['pedidoProrr', 'Prorrogação dos setores'], ['complementacao', 'Complementação pelo cidadão']]
          .map(([k, t]) => ({ k, tipo: 'numero', titulo: t, unidade: 'dias', min: 1, max: 365, desc: `Padrão da lei: ${lgouCfgAPI.padrao[k]} dias.`, mostrar: v => !v.lei, validar: x => (Number.isInteger(+x) && +x >= 1 && +x <= 365) ? '' : 'Informe de 1 a 365 dias.' })))
    },
    { id: 'tramitacao', secao: 'inst', nome: 'Prazos da tramitação', icone: 'prazo', desc: 'Dias de cada etapa (recebimento, despacho, parecer, comissões, sanção, veto) usados no semáforo das matérias.',
      pode: () => window.lgavPrazosAPI ? (lgavPrazosAPI.pode() ? 'edicao' : 'consulta') : '',
      ler: () => { const P = lgavPrazosAPI.atuais(); const v = {}; Object.entries(P).forEach(([k, p]) => { v[k + '.dias'] = p.dias; v[k + '.uteis'] = !!p.uteis; }); return v; },
      salvar: v => { const o = {}; Object.keys(lgavPrazosAPI.padrao).forEach(k => { o[k] = { dias: +v[k + '.dias'], uteis: !!v[k + '.uteis'] }; }); return lgavPrazosAPI.salvar(o); },
      itens: () => Object.entries(lgavPrazosAPI.padrao).flatMap(([k, p]) => [
        { k: k + '.dias', tipo: 'numero', sub: p.nome, titulo: 'Prazo', unidade: 'dias', min: 1, max: 365, desc: `Quem age: ${p.quem}.${p.base ? ' Base: ' + p.base + '.' : ''} Sugerido: ${p.dias} dia(s) ${p.uteis ? 'úteis' : 'corridos'}.`, validar: x => (Number.isInteger(+x) && +x >= 1 && +x <= 365) ? '' : 'Informe de 1 a 365 dias.' },
        { k: k + '.uteis', tipo: 'switch', titulo: 'Contar só dias úteis', desc: 'Desligado: dias corridos.' }])
    },
    { id: 'emendas', secao: 'inst', nome: 'Emendas impositivas', icone: 'moeda', desc: 'Valor do exercício, divisão entre os vereadores, valor mínimo, prazo de cadastro e avisos.',
      pode: () => window.lgeiCfgAPI ? (lgeiCfgAPI.pode() ? 'edicao' : 'consulta') : '',
      ler: () => { const c = lgeiCfgAPI.atual() || {}; return { total: c.total || '', divisao: c.porVereador ? 'fixo' : 'igual', porVereador: c.porVereador || '', minimo: c.minimoEmenda || '', prazo: c.prazo || '', avisos: (c.avisos || [15, 10, 2]).map(Number), subtipos: c.subtipos || [] }; },
      salvar: v => lgeiCfgAPI.salvar({ total: +v.total, porVereador: v.divisao === 'fixo' ? +v.porVereador : '', minimoEmenda: +v.minimo || '', prazo: v.prazo, avisos: v.avisos.slice().sort((a, b) => b - a), subtipos: v.subtipos }),
      itens: () => { const c = lgeiCfgAPI.atual() || {}; const dias = [...new Set([30, 20, 15, 10, 5, 2, 1, ...(c.avisos || [])].map(Number))].sort((a, b) => b - a);
        return [
          { k: 'total', tipo: 'moeda', titulo: `Valor total do exercício ${lgeiCfgAPI.ano()}`, desc: 'Valor da LOA destinado às emendas impositivas.', validar: x => +x > 0 ? '' : 'Informe o valor total.' },
          { k: 'divisao', tipo: 'radio', titulo: 'Valor por vereador', opcoes: [['igual', `Dividir o total igualmente (${lgeiCfgAPI.vereadores()} vereadores)`], ['fixo', 'Definir um valor por vereador']] },
          { k: 'porVereador', tipo: 'moeda', titulo: 'Valor de cada vereador', mostrar: v => v.divisao === 'fixo', validar: (x, v) => v.divisao !== 'fixo' || +x > 0 ? '' : 'Informe o valor por vereador.' },
          { k: 'minimo', tipo: 'moeda', titulo: 'Valor mínimo por emenda', desc: 'Em branco: sem mínimo.' },
          { k: 'prazo', tipo: 'data', titulo: 'Prazo limite para cadastro' },
          { k: 'avisos', tipo: 'checkbox', titulo: 'Avisar antes do prazo', desc: 'Dias antes do prazo em que o sino avisa vereadores e Secretaria.', opcoes: dias.map(d => [d, d === 1 ? '1 dia' : d + ' dias']), mostrar: v => !!v.prazo },
          { k: 'subtipos', tipo: 'checkbox', titulo: 'Tipos de matéria que podem ser vinculados', opcoes: lgeiCfgAPI.tiposMateria(), desc: 'Nenhum marcado: qualquer matéria.' }];
      }
    },
    { id: 'plenario', secao: 'inst', nome: 'Sessão plenária', icone: 'votacao', desc: 'Cronômetro do orador no telão e tempo de cada fala (Regimento Interno).',
      pode: () => window.lgplCfgAPI ? (lgplCfgAPI.pode() ? 'edicao' : 'consulta') : '',
      ler: () => { const c = lgplCfgAPI.atual(); return { ligado: !!c.ligado, expediente: c.expediente, explicacoes: c.explicacoes, livre: c.livre, aparte: c.aparte, aviso: String(c.aviso) }; },
      salvar: v => lgplCfgAPI.salvar({ ligado: !!v.ligado, expediente: +v.expediente, explicacoes: +v.explicacoes, livre: +v.livre, aparte: +v.aparte, aviso: +v.aviso }),
      itens: () => [{ k: 'ligado', tipo: 'switch', titulo: 'Cronômetro do orador', desc: 'A Mesa dá a palavra pela tela da sessão; o nome, a foto e o tempo aparecem no telão. Cada fala entra na ata e nos capítulos do vídeo.' }]
        .concat([['expediente', 'Oradores do Expediente'], ['explicacoes', 'Explicações Pessoais'], ['livre', 'Uso da palavra (discussão)'], ['aparte', 'Aparte']].map(([k, t]) => ({ k, tipo: 'numero', titulo: t, unidade: 'min', min: 1, max: 60, desc: `Sugerido: ${lgplCfgAPI.padrao[k]} min. Confira no Regimento Interno.`, mostrar: v => !!v.ligado, validar: x => (Number.isInteger(+x) && +x >= 1 && +x <= 60) ? '' : 'Informe de 1 a 60 minutos.' })))
        .concat([{ k: 'aviso', tipo: 'radio', titulo: 'Avisar no fim do tempo', desc: 'O tempo fica amarelo no telão.', opcoes: [['1', 'No último minuto'], ['2', 'Nos 2 últimos minutos']], mostrar: v => !!v.ligado }])
    },
    { id: 'suporte', secao: 'inst', nome: 'Suporte da GR', icone: 'mensagens', desc: 'Chamados de suporte: os usuários pedem ajuda à GR Software e acompanham a resposta no sistema.',
      pode: () => window.lgsupCfgAPI ? (lgsupCfgAPI.pode() ? 'edicao' : '') : '',
      ler: () => ({ ligado: lgsupCfgAPI.atual().ligado }), salvar: v => lgsupCfgAPI.salvar({ ligado: !!v.ligado }),
      itens: () => [{ k: 'ligado', tipo: 'switch', titulo: 'Chamados de suporte', desc: 'Mostra Ajuda › Suporte da GR para todos os usuários da Câmara. Desligado: continua o botão verde “Fale com o desenvolvedor”.' }]
    },
    { id: 'site', secao: 'inst', nome: 'Endereços do site e do painel', icone: 'site', desc: 'Webmail da Câmara e canal do YouTube usados no site e no menu do painel.',
      pode: () => nivel('site') === 'edicao' ? 'edicao' : (nivel('site') === 'consulta' ? 'consulta' : ''),
      ler: () => { const c = ler('lgt_site_cfg_v1', {}) || {}; return { webmail: c.webmail || '', youtube: c.youtube || '' }; },
      salvar: v => { const c = { ...(ler('lgt_site_cfg_v1', {}) || {}), webmail: v.webmail.trim(), youtube: v.youtube.trim() }; try { localStorage.setItem('lgt_site_cfg_v1', JSON.stringify(c)); } catch (e) { return 'Não foi possível salvar.'; } window.lgtAplicarPermissoes && lgtAplicarPermissoes(); return ''; },
      itens: () => [{ k: 'webmail', tipo: 'url', titulo: 'Webmail da Câmara', desc: 'Abre no item Webmail do menu.', validar: x => url(x.trim()) ? '' : 'Use um endereço que comece com http:// ou https://.' },
        { k: 'youtube', tipo: 'url', titulo: 'Canal no YouTube', desc: 'TV Câmara no site.', validar: x => url(x.trim()) ? '' : 'Use um endereço que comece com http:// ou https://.' }]
    },
    { id: 'telas', secao: 'inst', nome: 'Listas e cadastros de apoio', icone: 'lista', desc: 'Configurações em forma de lista, que continuam nas telas próprias.', pode: () => 'consulta', soLinks: true,
      itens: () => [
        { tipo: 'link', titulo: 'Assuntos e regiões da Ouvidoria', desc: 'Assuntos que a Ouvidoria trata e regiões para filtro e relatório.', abrir: () => window.lgouAbrir && lgouAbrir('config'), pode: () => window.lgouCfgAPI && lgouCfgAPI.pode() },
        { tipo: 'link', titulo: 'Tipos de emendas impositivas', desc: 'Áreas, percentual mínimo e cores.', abrir: () => window.lgeiAbrir && lgeiAbrir('tipos'), pode: () => !!window.lgeiAbrir },
        { tipo: 'link', titulo: 'Menus do site', desc: 'Itens e links do menu do site da Câmara.', abrir: () => window.lgscAbrir && lgscAbrir('menus'), pode: () => nivel('site') !== 'nenhum' },
        { tipo: 'link', titulo: 'Unidades e tipos de expediente', desc: 'Na Administração.', abrir: () => typeof gotoShared === 'function' && gotoShared('admin'), pode: () => perfil() === 'adm' }]
    },
    { id: 'acessos', secao: 'perm', nome: 'Acessos por pessoa', icone: 'acessos', desc: 'Escolha a pessoa e defina, painel por painel, sem acesso, consulta ou edição.',
      pode: () => gestor() ? 'edicao' : '', pessoa: '',
      ler() { const v = {}; (window.lgtUsuariosLista ? lgtUsuariosLista() : []).forEach(u => { const l = String(u.usuario || '').toLowerCase(); AREAS().forEach(([a]) => { v[l + '|' + a] = window.lgNivelArea ? lgNivelArea(a, u) : 'nenhum'; }); }); return v; },
      salvar(v, antes) { Object.keys(v).forEach(k => { if (v[k] !== antes[k]) { const [l, a] = k.split('|'); lgtDefinirNivel(l, a, v[k]); } }); return ''; },
      itens() { const us = window.lgtUsuariosLista ? lgtUsuariosLista() : []; const u = us.find(x => String(x.usuario || '').toLowerCase() === this.pessoa); if (!u) return [];
        if (window.lgPerfil && lgPerfil(u) === 'adm') return [{ tipo: 'aviso', titulo: 'Administrador do sistema', desc: 'Tem acesso a todos os painéis. Não se muda por aqui.' }];
        return AREAS().map(([a, n]) => ({ k: this.pessoa + '|' + a, tipo: 'radio', titulo: n, opcoes: NIVEIS, rotuloPessoa: u.nome })); },
      topo() { return 'pessoa'; }
    },
    { id: 'acessos2', secao: 'perm', nome: 'Usuários e tabela de acessos', icone: 'usuarios', desc: 'Cadastro de usuários, liberação de cadastros novos e a tabela completa de acessos.', pode: () => gestor() ? 'consulta' : '', soLinks: true,
      itens: () => [{ tipo: 'link', titulo: 'Áreas e acessos (tabela completa)', desc: 'Todos os usuários e painéis numa tabela; cadastros aguardando liberação.', abrir: () => window.lgtAbrir && lgtAbrir('acessos'), pode: gestor },
        { tipo: 'link', titulo: 'Vereadores e usuários', desc: 'Cadastro, cargo e vínculo do vereador.', abrir: () => typeof gotoShared === 'function' && gotoShared('usuarios'), pode: gestor }]
    },
    { id: 'aparencia', secao: 'pref', nome: 'Aparência e leitura', icone: 'aparencia', desc: 'Só para você, neste aparelho: fundo claro ou escuro, tamanho do texto, contraste e menu.', local: true,
      pode: () => 'edicao',
      ler: () => ({ layout: document.documentElement.getAttribute('data-lgv31-layout') || 'simples', fonte: document.documentElement.getAttribute('data-lgv31-font') || 'normal',
        contraste: document.documentElement.getAttribute('data-lg-contraste') === 'alto', mini: document.documentElement.classList.contains('lgm-mini') }),
      salvar: v => { window.lgv31SetLayout && lgv31SetLayout(v.layout); window.lgv31SetFont && lgv31SetFont(v.fonte); window.lgavContraste && lgavContraste(v.contraste ? 'alto' : 'normal'); window.lgmCompacto && lgmCompacto(v.mini); return ''; },
      itens: () => [{ k: 'layout', tipo: 'radio', titulo: 'Fundo', opcoes: [['simples', 'Claro (padrão)'], ['moderno', 'Escuro']] },
        { k: 'fonte', tipo: 'radio', titulo: 'Tamanho do texto', opcoes: [['normal', 'Normal'], ['grande', 'Maior']] },
        { k: 'contraste', tipo: 'switch', titulo: 'Contraste alto', desc: 'Bordas e textos mais marcados.' },
        { k: 'mini', tipo: 'switch', titulo: 'Menu lateral só com ícones', desc: 'Mais espaço para as telas. Passe o mouse no ícone para ver o nome.' }]
    },
  ];
  const SECOES = [['inst', 'Institucionais', 'Valem para a Câmara toda'], ['perm', 'Permissões administrativas', 'Quem acessa cada painel'], ['pref', 'Minhas preferências', 'Só para você, neste aparelho']];

  /* ======================= estado da tela ======================= */
  let cat = '', busca = '', aba = 'config', base = {}, edit = {}, erros = {}, destaque = '';
  const visiveis = () => CATS.filter(c => { try { return !!c.pode(); } catch (e) { return false; } });
  const C = () => CATS.find(c => c.id === cat);
  const pendentes = () => { const c = C(); if (!c || c.soLinks) return []; return Object.keys(edit).filter(k => JSON.stringify(edit[k]) !== JSON.stringify(base[k])); };
  window.lgcfgPendente = () => document.getElementById('view-lgcfg')?.style.display === 'block' && pendentes().length > 0;
  function carregar() { const c = C(); base = {}; edit = {}; erros = {}; if (c && c.ler) { try { base = c.ler() || {}; } catch (e) { base = {}; } edit = JSON.parse(JSON.stringify(base)); } }

  function criarView() {
    if (document.getElementById('view-lgcfg')) return;
    const main = document.querySelector('#app main') || document.querySelector('main'); if (!main) return;
    main.insertAdjacentHTML('beforeend', '<section class="view lgt lgcfg" id="view-lgcfg" style="display:none"></section>');
    const antigo = document.querySelector('aside.sidebar nav.primary-nav') || document.querySelector('aside.sidebar');
    const b = document.createElement('button'); b.className = 'nav-item'; b.dataset.nav = 'lgcfg'; b.hidden = true; b.style.display = 'none'; antigo && antigo.appendChild(b);
  }
  window.lgcfgAbrir = function (c, item) {
    criarView(); const vs = visiveis();
    if (c && vs.some(x => x.id === c)) { cat = c; } else if (!vs.some(x => x.id === cat)) cat = (vs[0] || {}).id || '';
    destaque = item || ''; aba = 'config'; carregar();
    if (typeof gotoShared === 'function') gotoShared('lgcfg');
    window.lgv31Mark && lgv31Mark('configuracoes'); scrollTo(0, 0); desenhar();
  };

  /* ======================= desenho ======================= */
  function controle(it, c) {
    const v = edit[it.k], ro = c.pode() !== 'edicao', id = 'cf-' + String(it.k || '').replace(/[^\w-]/g, '_'), err = erros[it.k];
    const dis = ro ? 'disabled' : '';
    const cab = `<div class="lgcfg-txt"><label class="lgcfg-t" for="${id}">${esc(it.titulo)}</label>${it.desc ? `<small id="${id}-d">${esc(it.desc)}</small>` : ''}${err ? `<em class="lgcfg-err" role="alert">${esc(err)}</em>` : ''}</div>`;
    const mud = it.k && JSON.stringify(v) !== JSON.stringify(base[it.k]) ? ' mudou' : '';
    const desc = it.desc ? `aria-describedby="${id}-d"` : '';
    let ctl = '';
    if (it.tipo === 'switch') ctl = `<button type="button" role="switch" id="${id}" class="lgcfg-sw" aria-checked="${!!v}" data-k="${esc(it.k)}" ${desc} ${dis}><span class="lgcfg-sw-i"></span><span class="lgcfg-sw-t">${v ? 'Ligado' : 'Desligado'}</span></button>`;
    else if (it.tipo === 'radio') ctl = `<div class="lgcfg-seg" role="radiogroup" aria-labelledby="${id}-g">${it.opcoes.map(([o, t]) => `<label><input type="radio" name="${id}" value="${esc(o)}" data-k="${esc(it.k)}" ${String(v) === String(o) ? 'checked' : ''} ${dis}><span>${esc(t)}</span></label>`).join('')}</div>`;
    else if (it.tipo === 'checkbox') ctl = `<div class="lgcfg-chk" role="group" aria-labelledby="${id}-g">${it.opcoes.map(([o, t]) => `<label><input type="checkbox" value="${esc(o)}" data-k="${esc(it.k)}" ${(v || []).map(String).includes(String(o)) ? 'checked' : ''} ${dis}><span>${esc(t)}</span></label>`).join('')}</div>`;
    else if (it.tipo === 'numero') ctl = `<div class="lgcfg-num"><input id="${id}" type="number" inputmode="numeric" min="${it.min || 0}" max="${it.max || 9999}" value="${esc(v)}" data-k="${esc(it.k)}" ${desc} ${dis}>${it.unidade ? `<span>${esc(it.unidade)}</span>` : ''}</div>`;
    else if (it.tipo === 'moeda') ctl = `<div class="lgcfg-num lgcfg-moeda"><span>R$</span><input id="${id}" inputmode="decimal" value="${v === '' || v == null ? '' : esc(Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 }))}" data-k="${esc(it.k)}" data-moeda="1" ${desc} ${dis}></div>`;
    else if (it.tipo === 'data') ctl = `<input id="${id}" type="date" value="${esc(v)}" data-k="${esc(it.k)}" ${desc} ${dis}>`;
    else if (it.tipo === 'url') ctl = `<input id="${id}" type="url" value="${esc(v)}" data-k="${esc(it.k)}" placeholder="https://" ${desc} ${dis}>`;
    else if (it.tipo === 'link') return `<div class="lgcfg-item lgcfg-link"><div class="lgcfg-txt"><span class="lgcfg-t">${esc(it.titulo)}</span>${it.desc ? `<small>${esc(it.desc)}</small>` : ''}</div><button type="button" class="lgt-btn" data-abrir="${esc(it.titulo)}">Abrir a tela ${ic('externo')}</button></div>`;
    else if (it.tipo === 'aviso') return `<div class="lgcfg-item"><div class="lgcfg-txt"><span class="lgcfg-t">${esc(it.titulo)}</span><small>${esc(it.desc)}</small></div></div>`;
    const grupo = (it.tipo === 'radio' || it.tipo === 'checkbox') ? cab.replace(`<label class="lgcfg-t" for="${id}">`, `<span class="lgcfg-t" id="${id}-g">`).replace('</label>', '</span>') : cab;
    return `<div class="lgcfg-item${mud}${destaque && destaque === it.titulo ? ' lgcfg-alvo' : ''}" data-item="${esc(it.k)}">${grupo}<div class="lgcfg-ctl">${ctl}</div></div>`;
  }
  function corpoCategoria(c) {
    if (!c) return '<div class="lgt-card"><p class="lgt-p">Nenhuma configuração disponível para o seu usuário.</p></div>';
    let its = []; try { its = c.itens.call(c) || []; } catch (e) { its = []; }
    its = its.filter(it => !it.pode || it.pode());
    const ro = c.pode() !== 'edicao';
    let topo = '';
    if (c.id === 'acessos') topo = `<div class="lgcfg-item lgcfg-pessoa"><div class="lgcfg-txt"><span class="lgcfg-t" id="cf-pessoa-t">Pessoa</span><small>Digite parte do nome, do cargo ou do usuário.</small></div><div class="lgcfg-ctl" id="cf-pessoa"></div></div>`;
    let html = '', sub = '';
    its.forEach(it => {
      if (it.mostrar && !it.mostrar(edit)) return;
      if (it.sub && it.sub !== sub) { if (sub) html += '</div>'; html += `<div class="lgcfg-bloco"><h3>${esc(it.sub)}</h3>`; sub = it.sub; }
      html += controle(it, c);
    });
    if (sub) html += '</div>';
    const n = pendentes().length;
    return `<header class="lgcfg-cab"><span class="lgcfg-ic">${ic(c.icone)}</span><div><h2>${esc(c.nome)}</h2><p>${esc(c.desc)}</p></div>${ro && !c.soLinks ? '<span class="lgcfg-ro">Somente consulta</span>' : ''}${c.local ? '<span class="lgcfg-ro local">Só neste aparelho</span>' : ''}</header>
      ${topo}<div class="lgcfg-lista">${html || (c.id === 'acessos' ? '<p class="lgt-p lgcfg-vazio">Escolha uma pessoa para ver e mudar os acessos dela.</p>' : '')}</div>
      ${c.soLinks || ro ? '' : `<footer class="lgcfg-rod${n ? ' tem' : ''}" role="region" aria-label="Salvar configurações"><span aria-live="polite">${n ? `<b>${n}</b> ${n === 1 ? 'alteração não salva' : 'alterações não salvas'}` : 'Nenhuma alteração'}</span>
        <button type="button" class="lgt-btn" id="cf-desc" ${n ? '' : 'disabled'}>Descartar</button><button type="button" class="lgt-btn primario" id="cf-salvar" ${n ? '' : 'disabled'}>Salvar</button></footer>`}`;
  }
  function resultadosBusca() {
    const q = norm(busca); const out = [];
    visiveis().forEach(c => { const its = (() => { try { return c.id === 'acessos' ? [] : c.itens.call(c) || []; } catch (e) { return []; } })();
      if (norm(c.nome + ' ' + c.desc).includes(q)) out.push({ c, it: null });
      its.filter(it => it.titulo && norm((it.sub || '') + ' ' + it.titulo + ' ' + (it.desc || '')).includes(q)).forEach(it => out.push({ c, it })); });
    return out.slice(0, 80);
  }
  function historico() {
    const h = (ler(HIST, []) || []).slice().reverse(); const vs = visiveis().map(c => c.id);
    const meus = gestor() ? h : h.filter(x => vs.includes(x.cat));
    return `<div class="lgcfg-hist"><p class="lgt-p">Cada mudança feita aqui ou nas telas próprias fica registrada com quem fez, quando e o valor de antes e de depois. O registro não pode ser apagado. Preferências pessoais não entram.</p>
      <div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Data e hora</th><th>Usuário</th><th>Configuração</th><th>Antes</th><th>Depois</th><th>Onde</th></tr></thead><tbody>${meus.length ? meus.slice(0, 500).map(x => `<tr><td>${esc(new Date(x.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }))}</td><td>${esc(x.por || x.login)}<small>${esc(x.login || '')}</small></td><td><b>${esc(x.item)}</b><small>${esc(x.catNome || '')}</small></td><td>${esc(x.antes)}</td><td>${esc(x.depois)}</td><td>${esc(x.origem === 'central' ? 'Central' : 'Tela própria')}</td></tr>`).join('') : '<tr><td colspan="6" class="lgt-vazio"><b>Nenhuma alteração registrada ainda.</b></td></tr>'}</tbody></table></div></div>`;
  }
  function desenhar() {
    const el = document.getElementById('view-lgcfg'); if (!el) return;
    const vs = visiveis(), c = C();
    const menu = SECOES.map(([s, n, d]) => { const cs = vs.filter(x => x.secao === s); if (!cs.length) return '';
      return `<div class="lgcfg-sec"><h4>${esc(n)}<small>${esc(d)}</small></h4>${cs.map(x => `<button type="button" class="lgcfg-cat${x.id === cat && !busca && aba === 'config' ? ' ativo' : ''}" data-cat="${x.id}" ${x.id === cat && !busca && aba === 'config' ? 'aria-current="page"' : ''}>${ic(x.icone)}<span>${esc(x.nome)}</span></button>`).join('')}</div>`; }).join('');
    let corpo;
    if (aba === 'hist') corpo = `<header class="lgcfg-cab"><span class="lgcfg-ic">${ic('relatorio')}</span><div><h2>Histórico de alterações</h2><p>Quem mudou cada configuração, quando, e de quanto para quanto.</p></div></header>` + historico();
    else if (busca) { const r = resultadosBusca(); corpo = `<header class="lgcfg-cab"><div><h2>Resultados para “${esc(busca)}”</h2><p>${r.length} encontrado(s)</p></div></header><div class="lgcfg-res">${r.map((x, i) => `<button type="button" class="lgcfg-r" data-r="${i}"><b>${esc(x.it ? (x.it.sub ? x.it.sub + ' · ' : '') + x.it.titulo : x.c.nome)}</b><small>${esc(x.c.nome)} · ${esc((SECOES.find(s => s[0] === x.c.secao) || [])[1])}</small>${x.it && x.it.desc ? `<span>${esc(x.it.desc)}</span>` : ''}</button>`).join('') || '<p class="lgt-p">Nenhuma configuração com esse nome ou descrição.</p>'}</div>`; el.__res = r; }
    else corpo = corpoCategoria(c);
    el.innerHTML = `<div class="letterhead"><div><h1>Configurações</h1><div class="date">Institucionais, permissões e preferências num só lugar</div></div></div>
      <div class="lgcfg-grade"><nav class="lgcfg-menu" aria-label="Categorias de configuração">
        <div class="lgcfg-busca"><input type="search" id="cf-busca" placeholder="Procurar configuração" aria-label="Procurar configuração pelo nome ou descrição" value="${esc(busca)}"></div>
        ${menu}<div class="lgcfg-sec"><button type="button" class="lgcfg-cat${aba === 'hist' ? ' ativo' : ''}" data-hist="1">${ic('lista')}<span>Histórico de alterações</span></button></div></nav>
        <div class="lgcfg-corpo">${corpo}</div></div>`;
    ligar(el);
  }

  /* ======================= interação ======================= */
  function ligar(el) {
    const bq = $('#cf-busca', el); bq.oninput = () => { const pos = bq.selectionStart; if (pendentes().length && bq.value) { avisoPendente(() => { carregar(); busca = bq.value; desenhar(); }); bq.value = busca; return; } busca = bq.value; desenhar(); const n = $('#cf-busca'); n.focus(); n.setSelectionRange(pos, pos); };
    el.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => trocar(() => { cat = b.dataset.cat; busca = ''; aba = 'config'; destaque = ''; carregar(); desenhar(); }));
    el.querySelectorAll('[data-hist]').forEach(b => b.onclick = () => trocar(() => { aba = 'hist'; busca = ''; carregar(); desenhar(); }));
    el.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { const x = el.__res[+b.dataset.r]; cat = x.c.id; busca = ''; aba = 'config'; destaque = x.it ? x.it.titulo : ''; carregar(); desenhar(); const a = $('.lgcfg-alvo'); if (a) { a.scrollIntoView({ block: 'center' }); (a.querySelector('input,button') || a).focus(); } });
    const c = C(); if (!c || aba !== 'config' || busca) return;
    let its = []; try { its = c.itens.call(c) || []; } catch (e) { }
    el.querySelectorAll('[data-abrir]').forEach(b => b.onclick = () => { const it = its.find(x => x.titulo === b.dataset.abrir); it && it.abrir && it.abrir(); });
    const muda = (k, v) => { edit[k] = v; delete erros[k]; const it = its.find(x => x.k === k); const tinha = its.filter(x => x.mostrar).map(x => x.mostrar(edit)).join(); desenhar(); const f = el.querySelector(`[data-k="${CSS.escape(k)}"]`); f && f.focus && (f.type === 'radio' || f.type === 'checkbox' ? el.querySelector(`[data-k="${CSS.escape(k)}"][value="${CSS.escape(String(v))}"]`) || f : f).focus(); void it; void tinha; };
    el.querySelectorAll('.lgcfg-sw[data-k]').forEach(b => b.onclick = () => muda(b.dataset.k, !(edit[b.dataset.k])));
    el.querySelectorAll('input[type=radio][data-k]').forEach(r => r.onchange = () => muda(r.dataset.k, r.value));
    el.querySelectorAll('input[type=checkbox][data-k]').forEach(r => r.onchange = () => { const k = r.dataset.k; const num = (its.find(x => x.k === k) || {}).opcoes?.every(o => typeof o[0] === 'number'); const l = [...el.querySelectorAll(`input[type=checkbox][data-k="${CSS.escape(k)}"]:checked`)].map(x => num ? +x.value : x.value); muda(k, l); });
    el.querySelectorAll('input[data-k]:not([type=radio]):not([type=checkbox])').forEach(i => {
      i.onchange = () => { let v = i.value; if (i.dataset.moeda) { v = v.replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, ''); v = v === '' ? '' : +(+v).toFixed(2); } else if (i.type === 'number') v = v === '' ? '' : +v; muda(i.dataset.k, v); };
    });
    if (c.id === 'acessos') {
      const us = (window.lgtUsuariosLista ? lgtUsuariosLista() : []).map(u => ({ v: String(u.usuario || '').toLowerCase(), t: u.nome || u.usuario, sub: [u.cargo, u.usuario].filter(Boolean).join(' · ') })).sort((a, b) => a.t.localeCompare(b.t, 'pt-BR'));
      lgSeletor($('#cf-pessoa', el), { opcoes: us, valor: c.pessoa, rotulo: 'Pessoa', placeholder: 'Procurar pessoa', aoMudar: v => trocar(() => { c.pessoa = v; desenhar(); }, true) });
    }
    const sv = $('#cf-salvar', el), ds = $('#cf-desc', el);
    if (ds) ds.onclick = () => { edit = JSON.parse(JSON.stringify(base)); erros = {}; desenhar(); UI().aviso('Alterações descartadas.'); };
    if (sv) sv.onclick = resumo;
  }
  // trocar de categoria com alterações pendentes: pergunta antes (o seletor de pessoa mantém as mudanças: mesma categoria)
  function trocar(fn, mesma) { if (!mesma && pendentes().length) return avisoPendente(() => { carregar(); fn(); }); fn(); }
  function avisoPendente(depois) {
    const n = pendentes().length;
    UI().abrirModal(`<div class="lgt-form"><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Alterações não salvas</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <p class="lgt-p" style="padding:4px 22px 8px">Há ${n} ${n === 1 ? 'alteração' : 'alterações'} nesta categoria que ainda não ${n === 1 ? 'foi salva' : 'foram salvas'}.</p>
      <div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Continuar editando</button><button type="button" class="lgt-btn" id="cf-p-desc">Descartar e sair</button><button type="button" class="lgt-btn primario" id="cf-p-salvar">Salvar antes</button></div></div>`);
    $('#cf-p-desc').onclick = () => { UI().fecharModal(); edit = JSON.parse(JSON.stringify(base)); depois(); };
    $('#cf-p-salvar').onclick = () => { UI().fecharModal(); resumo(depois); };
  }
  window.lgcfgAvisoPendente = avisoPendente;

  const fmtValor = (it, v) => {
    if (!it) return String(v ?? '');
    if (it.tipo === 'switch') return v ? 'Ligado' : 'Desligado';
    if (it.tipo === 'radio') return (it.opcoes.find(o => String(o[0]) === String(v)) || [, String(v)])[1];
    if (it.tipo === 'checkbox') { const l = (v || []).map(x => (it.opcoes.find(o => String(o[0]) === String(x)) || [, x])[1]); return l.length ? l.join(', ') : 'nenhum'; }
    if (it.tipo === 'moeda') return v === '' || v == null ? '(em branco)' : 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
    if (it.tipo === 'data') return v ? new Date(v + 'T12:00').toLocaleDateString('pt-BR') : '(sem data)';
    if (it.tipo === 'numero') return v === '' ? '(em branco)' : `${v}${it.unidade ? ' ' + it.unidade : ''}`;
    return v === '' ? '(em branco)' : String(v);
  };
  function itensTodos(c) { if (c.id !== 'acessos') { try { return c.itens.call(c) || []; } catch (e) { return []; } }
    const us = window.lgtUsuariosLista ? lgtUsuariosLista() : []; return us.flatMap(u => AREAS().map(([a, n]) => ({ k: String(u.usuario).toLowerCase() + '|' + a, tipo: 'radio', titulo: n, opcoes: NIVEIS, rotuloPessoa: u.nome }))); }
  function resumo(depois) {
    const c = C(); if (!c) return; const its = itensTodos(c); const ks = pendentes();
    // validação (as mesmas regras das telas próprias); campos escondidos por condição não são validados
    erros = {}; its.forEach(it => { if (!it.k || !ks.length) return; if (it.mostrar && !it.mostrar(edit)) return; const m = it.validar && it.validar(edit[it.k], edit); if (m) erros[it.k] = m; });
    if (Object.keys(erros).length) { desenhar(); UI().aviso('Confira os campos marcados.', 'erro'); const e = $('.lgcfg-err'); e && e.closest('.lgcfg-item').scrollIntoView({ block: 'center' }); return; }
    const linhas = ks.map(k => { const it = its.find(x => x.k === k) || { titulo: k }; return { k, nome: (it.rotuloPessoa ? it.rotuloPessoa + ' · ' : '') + (it.sub ? it.sub + ' · ' : '') + it.titulo, antes: fmtValor(it, base[k]), depois: fmtValor(it, edit[k]) }; });
    UI().abrirModal(`<div class="lgt-form lgcfg-resumo"><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Confira antes de salvar</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <p class="lgt-p" style="padding:4px 22px 0">${esc(c.nome)} · ${linhas.length} ${linhas.length === 1 ? 'alteração' : 'alterações'}${c.local ? ' (só neste aparelho)' : ''}</p>
      <div class="lgt-tabela-wrap" style="margin:8px 22px"><table class="lgt-tabela" data-lgtab="nao"><thead><tr><th>Configuração</th><th>Antes</th><th>Depois</th></tr></thead><tbody>${linhas.map(l => `<tr><td>${esc(l.nome)}</td><td>${esc(l.antes)}</td><td><b>${esc(l.depois)}</b></td></tr>`).join('')}</tbody></table></div>
      ${c.local ? '' : '<p class="lgt-p" style="padding:0 22px 6px;font-size:13px">Fica registrado no histórico com o seu nome, a data e a hora.</p>'}
      <div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Voltar</button><button type="button" class="lgt-btn primario" id="cf-confirma">Salvar ${linhas.length === 1 ? 'a alteração' : 'as ' + linhas.length + ' alterações'}</button></div></div>`);
    $('#cf-confirma').onclick = () => {
      let msg = ''; gravandoCentral = true;
      try { msg = c.salvar(JSON.parse(JSON.stringify(edit)), base) || ''; } catch (e) { msg = 'Não foi possível salvar: ' + (e.message || e); } finally { gravandoCentral = false; }
      if (msg) { UI().fecharModal(); UI().aviso(msg, 'erro'); return; }
      if (!c.local) registrar(linhas.map(l => ({ cat: c.id, catNome: c.nome, item: l.nome, antes: l.antes, depois: l.depois, origem: 'central' })));
      UI().fecharModal(); carregar(); desenhar(); UI().aviso(linhas.length === 1 ? 'Configuração salva.' : 'Configurações salvas.');
      window.lgtUI && lgtUI.log && lgtUI.log('Configurações', `${c.nome}: ${linhas.map(l => `${l.nome} ${l.antes} → ${l.depois}`).join('; ')}`.slice(0, 500));
      if (typeof depois === 'function') depois();
    };
  }

  /* ======================= histórico ======================= */
  let gravandoCentral = false, gravandoHist = false;
  function registrar(regs) {
    const u = usuario() || {}; if (!regs.length || !u.usuario) return;
    const h = ler(HIST, []) || []; const em = Date.now();
    regs.slice(0, 60).forEach((r, i) => h.push({ id: em.toString(36) + i + Math.random().toString(36).slice(2, 5), em, login: String(u.usuario).toLowerCase(), por: u.nome || u.usuario, ...r,
      antes: String(r.antes ?? '').slice(0, 300), depois: String(r.depois ?? '').slice(0, 300) }));
    gravandoHist = true; try { localStorage.setItem(HIST, JSON.stringify(h.length > 3000 ? h.slice(h.length - 3000) : h)); } catch (e) { } finally { gravandoHist = false; }
  }
  window.lgcfgRegistrar = registrar;
  // mudanças feitas nas telas próprias também entram no histórico (só a parte de configuração de cada informação)
  const VIGIA = {
    lgav_prazos_v1: { cat: 'tramitacao', nome: 'Prazos da tramitação', parte: v => v || {}, rot: p => { const [e, c] = p.split('.'); const P = window.lgavPrazosAPI ? lgavPrazosAPI.padrao : {}; return `${(P[e] || {}).nome || e} · ${c === 'dias' ? 'Prazo' : c === 'uteis' ? 'Dias úteis' : c}`; } },
    lgo_v1: { cat: 'ouvidoria', nome: 'Prazos da Ouvidoria', parte: v => ({ prazos: (v && v.cfg && v.cfg.prazos) || {}, assuntos: ((v && v.cfg && v.cfg.assuntos) || []).map(a => a.nome + (a.vereadores ? ' (vereadores veem)' : '')).join(', '), regioes: ((v && v.cfg && v.cfg.regioes) || []).join(', ') }), rot: p => ({ assuntos: 'Assuntos da Ouvidoria', regioes: 'Regiões da Ouvidoria', 'prazos.ouvidoria': 'Resposta da Ouvidoria', 'prazos.ouvidoriaProrr': 'Prorrogação da Ouvidoria', 'prazos.esic': 'Pedido de informação (e-SIC)', 'prazos.esicProrr': 'Prorrogação do e-SIC', 'prazos.pedido': 'Resposta dos setores', 'prazos.pedidoProrr': 'Prorrogação dos setores', 'prazos.complementacao': 'Complementação pelo cidadão' })[p] || p },
    lgei_v1: { cat: 'emendas', nome: 'Emendas impositivas', parte: v => { const o = {}; ((v && v.config) || []).forEach(c => { ['total', 'porVereador', 'minimoEmenda', 'prazo'].forEach(k => { o[c.ano + '.' + k] = c[k] ?? ''; }); o[c.ano + '.avisos'] = (c.avisos || []).join(', '); }); return o; }, rot: p => { const [a, k] = p.split('.'); return `${a} · ${({ total: 'Valor total', porVereador: 'Valor por vereador', minimoEmenda: 'Valor mínimo', prazo: 'Prazo', avisos: 'Avisos' })[k] || k}`; } },
    lgt_site_cfg_v1: { cat: 'site', nome: 'Endereços do site', parte: v => ({ webmail: (v || {}).webmail || '', youtube: (v || {}).youtube || '' }), rot: p => ({ webmail: 'Webmail da Câmara', youtube: 'Canal no YouTube' })[p] || p },
    lgt_areas_v1: { cat: 'acessos', nome: 'Acessos por pessoa', parte: v => v || {}, rot: p => { const [l, a] = p.split('.'); const u = (window.lgtUsuariosLista ? lgtUsuariosLista() : []).find(x => String(x.usuario).toLowerCase() === l); return `${u ? u.nome : l} · ${(AREAS().find(x => x[0] === a) || [, a])[1]}`; } },
  };
  const achatar = (o, pre = '', out = {}) => { if (o && typeof o === 'object' && !Array.isArray(o)) { Object.keys(o).forEach(k => achatar(o[k], pre ? pre + '.' + k : k, out)); } else out[pre] = Array.isArray(o) ? o.join(', ') : o; return out; };
  const txt = v => v === undefined || v === '' || v === null ? '(em branco)' : v === true ? 'Sim' : v === false ? 'Não' : ({ nenhum: 'Sem acesso', consulta: 'Consulta', edicao: 'Edição' })[v] || String(v);
  (function vigiar() {
    const ST = Storage.prototype, set = ST.setItem;
    if (set.__lgcfg) return;
    const novo = function (k, v) {
      const w = this === window.localStorage && VIGIA[k] && !gravandoCentral && !gravandoHist;
      let antes = null; if (w) { try { antes = JSON.parse(this.getItem(k)); } catch (e) { } }
      const r = set.apply(this, arguments);
      if (w) { try { const g = VIGIA[k]; const a = achatar(g.parte(antes)), b = achatar(g.parte(JSON.parse(v))); const ks = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(x => JSON.stringify(a[x]) !== JSON.stringify(b[x]));
        if (ks.length && usuario()) registrar(ks.slice(0, 30).map(x => ({ cat: g.cat, catNome: g.nome, item: g.rot(x), antes: txt(a[x]), depois: txt(b[x]), origem: 'tela' }))); } catch (e) { } }
      return r;
    };
    novo.__lgcfg = true; ST.setItem = novo;
  })();

  // sair da tela com alterações: o clique no menu pergunta antes; fechar a aba também avisa
  document.addEventListener('click', e => {
    const b = e.target.closest('.lgv31-item, aside.sidebar button, aside.sidebar a, .lgv31-tool'); if (!b || !window.lgcfgPendente()) return;
    if (b.closest('#view-lgcfg') || b.matches('[data-v31="configuracoes"]')) return;
    e.preventDefault(); e.stopImmediatePropagation(); avisoPendente(() => b.click());
  }, true);
  addEventListener('beforeunload', e => { if (window.lgcfgPendente && lgcfgPendente()) { e.preventDefault(); e.returnValue = ''; } });

  /* ======================= estilos ======================= */
  const css = document.createElement('style'); css.id = 'lgcfg-css'; css.textContent = `
  .lgcfg-grade{display:grid;grid-template-columns:minmax(220px,260px) minmax(0,1fr);gap:18px;align-items:start}
  .lgcfg-menu{position:sticky;top:12px;display:grid;gap:12px;padding:12px;border:1px solid var(--lg28-stroke,#d0d5dd);border-radius:12px;background:var(--lg28-panel,#fff)}
  .lgcfg-busca input{width:100%;min-height:40px;padding:0 12px;border-radius:9px;border:1px solid var(--ds-borda-campo,#c5ccd6);background:var(--ds-superficie,#fff);color:inherit;font:inherit;font-size:14.5px}
  .lgcfg-sec{display:grid;gap:2px;padding-top:10px;border-top:1px solid var(--lg28-stroke,#e4e7ec)}
  .lgcfg-sec h4{margin:0 0 4px;font-size:12.5px;font-weight:700;color:var(--lg28-muted,#5b6670);display:grid}
  .lgcfg-sec h4 small{font-weight:500;font-size:11.5px}
  .lgcfg-cat{display:flex;align-items:center;gap:9px;width:100%;min-height:38px;padding:6px 10px;border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:14px;text-align:left;cursor:pointer}
  .lgcfg-cat:hover{background:rgba(127,127,127,.08)}
  .lgcfg-cat.ativo{background:color-mix(in srgb,var(--ds-acento,#1f4e79) 12%,transparent);font-weight:700;box-shadow:inset 3px 0 0 var(--ds-acento,#1f4e79)}
  .lgcfg-cat .lgv31-ic{width:18px;height:18px;flex:none}
  .lgcfg-corpo{min-width:0;border:1px solid var(--lg28-stroke,#d0d5dd);border-radius:12px;background:var(--lg28-panel,#fff);padding:18px 20px 0}
  .lgcfg-cab{display:flex;gap:12px;align-items:flex-start;padding-bottom:14px;border-bottom:1px solid var(--lg28-stroke,#e4e7ec)}
  .lgcfg-cab h2{margin:0;font-size:19px}.lgcfg-cab p{margin:2px 0 0;color:var(--lg28-muted,#5b6670);font-size:14px}
  .lgcfg-ic{display:grid;place-items:center;width:38px;height:38px;border-radius:10px;background:color-mix(in srgb,var(--ds-acento,#1f4e79) 12%,transparent);flex:none}.lgcfg-ic .lgv31-ic{width:20px;height:20px}
  .lgcfg-ro{margin-left:auto;font-size:12px;font-weight:700;padding:3px 9px;border-radius:99px;border:1px solid var(--lg28-stroke,#d0d5dd);white-space:nowrap}
  .lgcfg-bloco{margin-top:8px;border:1px solid var(--lg28-stroke,#e4e7ec);border-radius:10px;padding:0 14px}.lgcfg-bloco h3{margin:12px 0 0;font-size:14.5px}
  .lgcfg-item{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto);gap:8px 20px;align-items:center;padding:13px 0;border-bottom:1px solid var(--lg28-stroke,#eef0f3)}
  .lgcfg-bloco .lgcfg-item:last-child{border-bottom:0}
  .lgcfg-item.mudou{box-shadow:inset 3px 0 0 #d69e2e;padding-left:10px;margin-left:-10px}
  .lgcfg-item.lgcfg-alvo{background:color-mix(in srgb,#d69e2e 12%,transparent);border-radius:8px}
  .lgcfg-txt{display:grid;gap:2px}.lgcfg-t{font-weight:650;font-size:14.5px}.lgcfg-txt small{color:var(--lg28-muted,#5b6670);font-size:13px;line-height:1.4}
  .lgcfg-err{color:#b42318;font-style:normal;font-size:13px;font-weight:600}
  .lgcfg-ctl{justify-self:end;min-width:0}
  .lgcfg-sw{display:inline-flex;align-items:center;gap:8px;min-height:36px;padding:0;border:0;background:none;color:inherit;font:inherit;font-size:13.5px;cursor:pointer}
  .lgcfg-sw-i{position:relative;width:44px;height:24px;border-radius:12px;background:#98a2b3;transition:background .15s}
  .lgcfg-sw-i::after{content:"";position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;transition:transform .15s}
  .lgcfg-sw[aria-checked=true] .lgcfg-sw-i{background:#17804a}.lgcfg-sw[aria-checked=true] .lgcfg-sw-i::after{transform:translateX(20px)}
  .lgcfg-sw:focus-visible{outline:2px solid var(--ds-foco,#2f6bff);outline-offset:3px;border-radius:6px}
  .lgcfg-sw[disabled]{opacity:.6;cursor:not-allowed}.lgcfg-sw-t{min-width:66px;text-align:left}
  .lgcfg-seg{display:inline-flex;flex-wrap:wrap;border:1px solid var(--ds-borda-campo,#c5ccd6);border-radius:9px;overflow:hidden}
  .lgcfg-seg label{position:relative}.lgcfg-seg input{position:absolute;opacity:0;inset:0;margin:0;cursor:pointer}
  .lgcfg-seg span{display:block;padding:8px 13px;font-size:13.5px;border-left:1px solid var(--ds-borda-campo,#c5ccd6)}.lgcfg-seg label:first-child span{border-left:0}
  .lgcfg-seg input:checked+span{background:var(--ds-acento,#1f4e79);color:#fff;font-weight:650}
  .lgcfg-seg input:focus-visible+span{outline:2px solid var(--ds-foco,#2f6bff);outline-offset:-2px}
  .lgcfg-chk{display:flex;flex-wrap:wrap;gap:6px 14px;max-width:520px;justify-content:flex-end}.lgcfg-chk label{display:inline-flex;gap:6px;align-items:center;font-size:13.5px;min-height:28px}
  .lgcfg-chk input{width:18px;height:18px}
  .lgcfg-num{display:inline-flex;align-items:center;gap:6px}.lgcfg-num input{width:96px}.lgcfg-moeda input{width:150px;text-align:right}
  .lgcfg-ctl input[type=number],.lgcfg-ctl input[type=date],.lgcfg-ctl input[type=url],.lgcfg-ctl input[inputmode=decimal]{min-height:38px;padding:0 10px;border-radius:8px;border:1px solid var(--ds-borda-campo,#c5ccd6);background:var(--ds-superficie,#fff);color:inherit;font:inherit;font-size:14.5px}
  .lgcfg-ctl input[type=url]{width:min(420px,60vw)}
  .lgcfg-rod{position:sticky;bottom:0;display:flex;align-items:center;gap:10px;justify-content:flex-end;margin:12px -20px 0;padding:12px 20px;border-top:1px solid var(--lg28-stroke,#e4e7ec);background:var(--lg28-panel,#fff);border-radius:0 0 12px 12px}
  .lgcfg-rod span{margin-right:auto;font-size:13.5px;color:var(--lg28-muted,#5b6670)}.lgcfg-rod.tem span{color:#8a5a00}
  .lgcfg-res{display:grid;gap:6px;padding:12px 0 18px}.lgcfg-r{display:grid;gap:2px;text-align:left;padding:10px 12px;border:1px solid var(--lg28-stroke,#e4e7ec);border-radius:9px;background:none;color:inherit;font:inherit;cursor:pointer}
  .lgcfg-r small{color:var(--lg28-muted,#5b6670)}.lgcfg-r span{font-size:13px;color:var(--lg28-muted,#5b6670)}.lgcfg-r:hover{border-color:var(--ds-acento,#1f4e79)}
  .lgcfg-hist{padding:12px 0 18px}.lgcfg-hist td,.lgcfg-hist th{font-size:13px;padding:8px 8px!important}.lgcfg-hist .lgt-tabela-wrap{overflow-x:auto}.lgcfg-vazio{padding:16px 0}
  .lgcfg-pessoa{border-bottom:1px solid var(--lg28-stroke,#e4e7ec)}.lgcfg-pessoa .lgcfg-ctl{width:min(360px,100%)}
  .lgsel{position:relative}.lgsel input{width:100%;min-height:40px;padding:0 34px 0 12px;border-radius:9px;border:1px solid var(--ds-borda-campo,#c5ccd6);background:var(--ds-superficie,#fff);color:inherit;font:inherit;font-size:14.5px}
  .lgsel-x{position:absolute;right:4px;top:4px;width:32px;height:32px;border:0;background:none;color:inherit;font-size:18px;cursor:pointer;border-radius:6px}
  .lgsel ul{position:absolute;z-index:50;left:0;right:0;top:calc(100% + 4px);max-height:280px;overflow:auto;margin:0;padding:4px;list-style:none;border:1px solid var(--lg28-stroke,#d0d5dd);border-radius:10px;background:var(--lg28-panel,#fff);box-shadow:0 10px 30px rgba(16,24,40,.16)}
  .lgsel li{display:grid;padding:8px 10px;border-radius:7px;cursor:pointer;font-size:14px}.lgsel li small{color:var(--lg28-muted,#5b6670);font-size:12.5px}
  .lgsel li.ativo,.lgsel li:hover{background:color-mix(in srgb,var(--ds-acento,#1f4e79) 12%,transparent)}.lgsel li[aria-selected=true] b::after{content:" ✓"}
  .lgsel-nada{color:var(--lg28-muted,#5b6670);cursor:default}
  @media (max-width:900px){.lgcfg-grade{grid-template-columns:1fr}.lgcfg-menu{position:static}.lgcfg-item{grid-template-columns:1fr}.lgcfg-ctl{justify-self:start}.lgcfg-chk{justify-content:flex-start}}
  @media (max-width:520px){.lgcfg-corpo{padding:14px 14px 0}.lgcfg-rod{margin:12px -14px 0;padding:10px 14px;flex-wrap:wrap}.lgcfg-seg{display:grid;grid-template-columns:1fr}.lgcfg-seg span{border-left:0;border-top:1px solid var(--ds-borda-campo,#c5ccd6)}.lgcfg-seg label:first-child span{border-top:0}}
  `;
  document.head.appendChild(css);
})();
