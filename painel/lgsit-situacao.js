/* =====================================================================
   LegislaGov — SITUAÇÃO, LOCALIZAÇÃO E MESAS DE TRABALHO (10/12/2026)
   Só apresentação: lê os mesmos dados (protocolos, prazos, pendências) e não muda
   status, fluxo, prazo, competência ou assinatura.
   · LGSit.de(p): situação padronizada da matéria (Em elaboração, Protocolado, Em análise,
     Em deliberação, Aprovado, Encaminhado, Concluído, Devolvido, Rejeitado, Arquivado),
     onde ela está agora e quem age.
   · Matérias (Painel Administrativo): tabela com Onde está, Situação e Prazo.
   · Detalhe da matéria: faixa "Onde está agora".
   · Início do Painel Administrativo: mesa de trabalho da Secretaria Legislativa.
   · Início do Painel da Procuradoria: mesa de trabalho da Procuradoria.
   ===================================================================== */
(function () {
  'use strict';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const $ = (s, el = document) => el.querySelector(s);
  const lista = () => { try { return Array.isArray(protocolos) ? protocolos : []; } catch (e) { return []; } };
  const area = () => { try { return sessionStorage.getItem('lg_area') || ''; } catch (e) { return ''; } };
  const usuario = () => { try { return typeof usuarioAtual !== 'undefined' ? usuarioAtual : null; } catch (e) { return null; } };
  const nivel = a => { try { return window.lgNivelArea ? lgNivelArea(a) : 'edicao'; } catch (e) { return 'edicao'; } };
  const ic = n => { try { return window.lgv31Icon ? lgv31Icon(n) : ''; } catch (e) { return ''; } };

  /* ---------------- tipo da matéria ---------------- */
  const TIPOS = { PL: 'Projeto de Lei', PLC: 'Projeto de Lei Complementar', PR: 'Projeto de Resolução', PDL: 'Projeto de Decreto Legislativo',
    REQ: 'Requerimento', IND: 'Indicação', MOC: 'Moção', EM: 'Emenda', VET: 'Veto', PEL: 'Proposta de Emenda à Lei Orgânica' };
  const sigla = p => String(p.tipo || (p.numero || '').split(' ')[0] || '').toUpperCase();
  const tipoNome = p => p.tipoNome || TIPOS[sigla(p)] || 'Projeto de Lei';

  /* ---------------- situação padronizada ---------------- */
  const FASES = {
    elaboracao: 'Em elaboração', protocolado: 'Protocolado', analise: 'Em análise', deliberacao: 'Em deliberação', aprovado: 'Aprovado',
    encaminhado: 'Encaminhado', concluido: 'Concluído', devolvido: 'Devolvido', rejeitado: 'Rejeitado', arquivado: 'Arquivado'
  };
  function de(p) {
    const s = p.status, T = sigla(p), autorLocal = p.unidade || 'Gabinete do autor';
    const r = (fase, detalhe, onde, grupo) => ({ fase, rotulo: FASES[fase], detalhe, onde, grupo });
    switch (s) {
      case 'rascunho': return r('elaboracao', 'Ainda não protocolado', autorLocal, 'autor');
      case 'enviado': return r('protocolado', 'Aguardando recebimento', 'Secretaria Legislativa', 'secretaria');
      case 'protocolado': return r('protocolado', 'Aguardando despacho do Presidente', 'Presidência', 'presidencia');
      case 'analise': return r('analise', 'Parecer jurídico', 'Procuradoria Jurídica', 'procuradoria');
      case 'comissao': return r('analise', 'Parecer de comissão', p.comissao ? 'Comissão de ' + p.comissao : 'Comissões', 'comissao');
      case 'votacao':
        if (p.resultado === 'aprovado') return r('aprovado', T === 'PL' || T === 'PLC' ? 'Aguardando autógrafo' : 'Aguardando promulgação', 'Presidência', 'presidencia');
        if (p.veto && !p.veto.resultado) return r('deliberacao', 'Apreciação do veto', 'Plenário', 'plenario');
        return r('deliberacao', 'Na Ordem do Dia', 'Plenário', 'plenario');
      case 'aguardando_exec':
        if (p.veto && p.veto.resultado === 'rejeitado') return r('encaminhado', 'Promulgação após veto rejeitado', 'Prefeitura', 'prefeitura');
        return r('encaminhado', 'Sanção ou veto do Prefeito', 'Prefeitura', 'prefeitura');
      case 'devolvido': return r('devolvido', 'Devolvido para correção', autorLocal, 'autor');
      case 'concluido':
        if (p.oficio && !p.resposta && (T === 'REQ' || T === 'IND')) return r('encaminhado', T === 'REQ' ? 'Aguardando resposta da Prefeitura' : 'Aguardando retorno da Prefeitura', 'Prefeitura', 'prefeitura');
        return r('concluido', p.lei ? String(p.lei) : (T === 'PL' || T === 'PLC' ? 'Tramitação concluída' : 'Concluído'), 'Arquivo', 'arquivo');
      case 'rejeitado': return r('rejeitado', 'Rejeitado em Plenário', 'Arquivo', 'arquivo');
      case 'arquivado': return r('arquivado', 'Arquivado', 'Arquivo', 'arquivo');
      default: return r('protocolado', s || '—', p.unidade || '—', 'outros');
    }
  }
  const chip = (p, comDetalhe) => { const s = de(p); return `<span class="lgsit lgsit-${s.fase}">${esc(s.rotulo)}</span>${comDetalhe ? `<small class="lgsit-det">${esc(s.detalhe)}</small>` : ''}`; };

  /* data das linhas do tempo: "10/12/2026, 19:46:00", "10/12/2026 19:46" ou ISO */
  function lerData(t) {
    if (!t) return null; const m = /(\d{2})\/(\d{2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2}))?/.exec(String(t));
    if (m) return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0));
    const d = new Date(t); return isNaN(d) ? null : d;
  }
  function desde(p) {
    let d = null; try { const pz = window.lgavPrazoDe && lgavPrazoDe(p); if (pz && pz.desde) d = new Date(pz.desde); } catch (e) { }
    if (!d) { const tl = p.timeline || []; d = lerData(tl.length ? tl[tl.length - 1].date : p.data); }
    return d;
  }
  // a data de entrada na etapa vem do registro de etapas (lgav) e só é anotada quando o sistema vê a matéria;
  // quando a linha do tempo é mais antiga, vale a linha do tempo
  function desdeReal(p) {
    const tl = p.timeline || []; const ult = lerData(tl.length ? tl[tl.length - 1].date : p.data); const et = desde(p);
    return ult && et ? (ult < et ? ult : et) : (ult || et);
  }
  const diasDesde = d => d ? Math.max(0, Math.floor((Date.now() - d.getTime()) / 864e5)) : null;
  const txtDesde = d => { const n = diasDesde(d); return n === null ? '—' : n === 0 ? 'hoje' : n === 1 ? 'há 1 dia' : `há ${n} dias`; };
  const prazo = p => { try { return window.lgavPrazoDe ? lgavPrazoDe(p) : null; } catch (e) { return null; } };
  const prazoChip = p => { try { return window.lgavChip ? lgavChip(p) : ''; } catch (e) { return ''; } };
  const peso = p => { const z = prazo(p); if (!z) return 9e9; return (z.cor === 'vermelho' ? -1e9 : 0) + new Date(z.vence).getTime() / 1e3; };

  window.LGSit = { de, chip, desde: desdeReal, txtDesde, tipoNome, FASES };

  /* ---------------- tabela de matérias (reutilizada nas mesas) ---------------- */
  function linhas(ps, opt = {}) {
    if (!ps.length) return `<tr><td colspan="5" class="lgsit-vazio">${esc(opt.vazio || 'Nenhuma matéria aqui.')}</td></tr>`;
    return ps.map(p => {
      const s = de(p), d = desdeReal(p);
      return `<tr class="clickable" tabindex="0" data-lgsit="${esc(p.id)}">
        <td class="lgsit-num"><b>${esc(p.numero)}</b><small>${esc(tipoNome(p))}</small></td>
        <td class="lgsit-em"><span>${esc(p.ementa)}</span><small>${esc(p.autor || 'Autor não informado')}</small></td>
        <td class="lgsit-onde"><span>${esc(s.onde)}</span><small>${esc(txtDesde(d))}</small></td>
        <td class="lgsit-st">${chip(p, true)}</td>
        <td class="lgsit-pz">${prazoChip(p) || '<span class="lgsit-sem">—</span>'}</td></tr>`;
    }).join('');
  }
  const cabecalho = '<thead><tr><th>Matéria</th><th>Ementa e autor</th><th>Onde está</th><th>Situação</th><th>Prazo</th></tr></thead>';
  function abrirMateria(id) {
    const a = area();
    if (a === 'vereador' && window.lgvrVer) return lgvrVer(id);
    try { gotoV('cam', 'materias'); } catch (e) { }
    if (typeof abrirDetalheCam === 'function') abrirDetalheCam(id);
    scrollTo(0, 0);
  }
  window.lgsitAbrir = abrirMateria;
  function ligarLinhas(raiz) {
    raiz.querySelectorAll('tr[data-lgsit]').forEach(tr => {
      tr.onclick = () => abrirMateria(tr.dataset.lgsit);
      tr.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirMateria(tr.dataset.lgsit); } };
    });
  }

  /* ---------------- Matérias (Painel Administrativo) ---------------- */
  const buscaOk = (p, termo) => !termo || [p.numero, p.ementa, p.autor, p.comissao, tipoNome(p)].some(x => norm(x).includes(termo));
  function renderMateriasNovo(filter, term) {
    const tabs = document.querySelector('#view-cam-materias .filter-tab.active');
    filter = filter || (tabs ? tabs.dataset.filter : 'todos');
    const inp = document.getElementById('search-input');
    term = norm(term !== undefined ? term : (inp && inp.value) || '');
    const ps = lista().filter(p => p.status !== 'enviado' && (filter === 'todos' || p.status === filter) && buscaOk(p, term));
    const tb = document.getElementById('cam-materias-docket'); if (!tb) return;
    tb.classList.add('lgsit-tab');
    tb.innerHTML = cabecalho + '<tbody>' + linhas(ps, { vazio: term ? 'Nenhuma matéria encontrada com essa busca.' : 'Nenhuma matéria nesta situação.' }) + '</tbody>';
    ligarLinhas(tb);
    const cont = document.getElementById('lgsit-cont'); if (cont) cont.textContent = ps.length === 1 ? '1 matéria' : ps.length + ' matérias';
    document.querySelectorAll('#view-cam-materias .filter-tab').forEach(t => {
      const f = t.dataset.filter, n = lista().filter(p => p.status !== 'enviado' && (f === 'todos' || p.status === f)).length;
      let sp = t.querySelector('.lgsit-n'); if (!sp) { sp = document.createElement('span'); sp.className = 'lgsit-n'; t.appendChild(sp); }
      sp.textContent = n; t.setAttribute('aria-label', t.firstChild.textContent.trim() + ': ' + n);
    });
  }
  function prepararMaterias() {
    const v = document.getElementById('view-cam-materias'); if (!v || v.dataset.lgsit) return;
    v.dataset.lgsit = '1';
    const sub = v.querySelector('.letterhead .date'); if (sub) sub.textContent = 'Todas as proposições protocoladas: projetos, requerimentos, indicações e moções. Clique na matéria para ver a tramitação.';
    const inp = document.getElementById('search-input'); if (inp) inp.placeholder = 'Número, ementa, autor ou comissão';
    const row = v.querySelector('.search-row'); if (row && !document.getElementById('lgsit-cont')) row.insertAdjacentHTML('afterend', '<p class="lgsit-contagem" id="lgsit-cont" aria-live="polite"></p>');
  }
  function instalarMaterias() {
    if (typeof window.renderMaterias !== 'function' || window.renderMaterias.__lgsit) return;
    const novo = function (f, t) { prepararMaterias(); return renderMateriasNovo(f, t); };
    novo.__lgsit = true; window.renderMaterias = novo;
    try { renderMaterias = novo; } catch (e) { }
    // as abas e a busca do HTML base chamam renderMaterias pelo nome global
  }

  /* ---------------- Detalhe: onde está agora ---------------- */
  function faixaOnde(id) {
    const p = lista().find(x => x.id === id); const v = document.getElementById('view-cam-detalhe'); if (!p || !v) return;
    const s = de(p), d = desdeReal(p), pz = prazo(p);
    let box = document.getElementById('lgsit-onde'); if (!box) { const h = v.querySelector('.detail-head'); if (!h) return; h.insertAdjacentHTML('afterend', '<div id="lgsit-onde" class="lgsit-faixa" role="status"></div>'); box = document.getElementById('lgsit-onde'); }
    box.innerHTML = `<div><small>Onde está agora</small><b>${esc(s.onde)}</b></div>
      <div><small>Situação</small>${chip(p)}<span class="lgsit-det2">${esc(s.detalhe)}</span></div>
      <div><small>Desde</small><b>${d ? esc(d.toLocaleDateString('pt-BR')) : '—'}</b><span class="lgsit-det2">${esc(txtDesde(d))}</span></div>
      <div><small>${pz && pz.cfg ? esc(pz.cfg.quem || 'Prazo') + ' · prazo' : 'Prazo'}</small>${prazoChip(p) || '<b>Sem prazo nesta etapa</b>'}</div>`;
    const tag = document.getElementById('cd-tag'); if (tag) { tag.className = 'lgsit lgsit-' + s.fase; tag.textContent = s.rotulo; }
  }
  function instalarDetalhe() {
    const f = window.abrirDetalheCam; if (typeof f !== 'function' || f.__lgsit) return;
    const w = function (id, ...r) { const x = f.call(this, id, ...r); try { faixaOnde(id); } catch (e) { console.error(e); } return x; };
    w.__lgsit = true; window.abrirDetalheCam = w; try { abrirDetalheCam = w; } catch (e) { }
  }

  /* ---------------- contadores por localização ---------------- */
  const LOCAIS = [
    ['secretaria', 'Para receber', 'Secretaria Legislativa'], ['presidencia', 'Com a Presidência', 'despacho, autógrafo e promulgação'],
    ['procuradoria', 'Na Procuradoria', 'parecer jurídico'], ['comissao', 'Nas comissões', 'parecer de comissão'],
    ['plenario', 'No Plenário', 'Ordem do Dia e vetos'], ['prefeitura', 'Com a Prefeitura', 'sanção, veto e respostas'], ['autor', 'Com o autor', 'devolvidas e em elaboração']
  ];
  const emAndamento = p => !['concluido', 'rejeitado', 'arquivado', 'rascunho'].includes(p.status) || de(p).grupo === 'prefeitura';
  function contadores(ps, ativo) {
    return `<div class="lgsit-locais" role="group" aria-label="Filtrar por onde a matéria está">${LOCAIS.map(([k, n, sub]) => {
      const l = ps.filter(p => de(p).grupo === k), venc = l.filter(p => { const z = prazo(p); return z && z.cor === 'vermelho'; }).length;
      return `<button type="button" class="lgsit-local${ativo === k ? ' ativo' : ''}${l.length ? '' : ' zero'}" data-local="${k}" aria-pressed="${ativo === k}">
        <b>${l.length}</b><span>${esc(n)}</span><small>${venc ? `<em>${venc} com prazo vencido</em>` : esc(sub)}</small></button>`;
    }).join('')}</div>`;
  }

  /* ---------------- Mesa da Secretaria Legislativa (Início do Painel Administrativo) ---------------- */
  let filtroSec = '', buscaSec = '';
  function mesaSecretaria() {
    const h = document.getElementById('view-lgv14-inicio'); if (!h) return;
    h.classList.add('lgsit-mesa-on');
    h.querySelectorAll('.lg27-section-heading').forEach(e => { if (/Acesso rápido/.test(e.textContent)) e.setAttribute('data-lgsit-oculto', ''); });
    const mat = h.querySelector('#lg27-matters'); if (mat) { const pn = mat.closest('.lg27-panel'); if (pn) pn.setAttribute('data-lgsit-oculto', ''); }
    let box = document.getElementById('lgsit-mesa-sec');
    if (!box) {
      box = document.createElement('section'); box.id = 'lgsit-mesa-sec'; box.className = 'lgsit-mesa'; box.setAttribute('aria-labelledby', 'lgsit-mesa-t');
      const ref = h.querySelector('.lgav-card') || h.querySelector('.lg27-welcome');
      if (ref) ref.insertAdjacentElement('afterend', box); else h.prepend(box);
    } else {
      const ref = h.querySelector('.lgav-card'); if (ref && ref.nextElementSibling !== box) ref.insertAdjacentElement('afterend', box);
    }
    const edita = nivel('legislativo') === 'edicao';
    const andam = lista().filter(emAndamento);
    let ps = andam.filter(p => (!filtroSec || de(p).grupo === filtroSec) && buscaOk(p, norm(buscaSec)));
    ps = ps.sort((a, b) => peso(a) - peso(b));
    const venc = andam.filter(p => { const z = prazo(p); return z && z.cor === 'vermelho'; }).length;
    const titLocal = filtroSec ? (LOCAIS.find(x => x[0] === filtroSec) || [])[1] : '';
    box.innerHTML = `<div class="lgsit-mesa-cab"><div><h2 id="lgsit-mesa-t">Tramitação na Câmara</h2>
        <p>${andam.length} matéria(s) em andamento${venc ? ` · <b class="lgsit-alerta">${venc} com prazo vencido</b>` : ''}. Escolha um local para ver só o que está lá.</p></div>
        ${edita ? `<div class="lgsit-acoes" role="toolbar" aria-label="Ações da Secretaria">
          <button type="button" class="lgt-btn primario" data-ir="protocolo">${ic('protocolo')}Protocolar documento</button>
          <button type="button" class="lgt-btn" data-ir="expedientes">${ic('expedientes')}Expedientes</button>
          <button type="button" class="lgt-btn" data-ir="oficios">${ic('expedientes')}Ofícios</button>
          <button type="button" class="lgt-btn" data-ir="sessoes">${ic('sessoes')}Sessões e pauta</button></div>` : '<span class="lgsit-consulta">Acesso somente para consulta</span>'}</div>
      ${contadores(andam, filtroSec)}
      <div class="lgsit-barra"><label class="lgsit-busca"><span class="lgsit-sr">Buscar matéria</span><input type="search" id="lgsit-q" placeholder="Buscar por número, ementa, autor ou comissão" value="${esc(buscaSec)}"></label>
        <span class="lgsit-filtro">${titLocal ? `Mostrando: <b>${esc(titLocal)}</b> <button type="button" class="lgt-mini" data-limpa>Mostrar todas</button>` : 'Mostrando todas, das mais urgentes para as menos urgentes'}</span></div>
      <div class="lgsit-rolagem"><table class="docket lgsit-tab">${cabecalho}<tbody>${linhas(ps, { vazio: buscaSec ? 'Nenhuma matéria encontrada com essa busca.' : filtroSec ? 'Nenhuma matéria neste local agora.' : 'Nenhuma matéria em andamento.' })}</tbody></table></div>
      <div class="lgsit-rodape"><button type="button" class="lgt-mini" data-ir="materias">Ver todas as matérias, inclusive as concluídas</button><button type="button" class="lgt-mini" data-ir="prazos">Prazos da tramitação</button></div>`;
    ligarLinhas(box);
    box.querySelectorAll('[data-local]').forEach(b => b.onclick = () => { filtroSec = filtroSec === b.dataset.local ? '' : b.dataset.local; mesaSecretaria(); });
    box.querySelectorAll('[data-ir]').forEach(b => b.onclick = () => window.lgv31Go && lgv31Go(b.dataset.ir));
    const lp = box.querySelector('[data-limpa]'); if (lp) lp.onclick = () => { filtroSec = ''; mesaSecretaria(); };
    const q = box.querySelector('#lgsit-q');
    q.oninput = () => { buscaSec = q.value; const pos = q.selectionStart; mesaSecretaria(); const n = document.getElementById('lgsit-q'); n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { } };
  }
  function instalarInicio() {
    const f = window.lgv14Inicio; if (typeof f !== 'function' || f.__lgsit) return;
    const w = function (...a) {
      const r = f.apply(this, a);
      setTimeout(() => { try { if (area() === 'legislativo' || !area()) mesaSecretaria(); } catch (e) { console.error('Mesa da Secretaria', e); } }, 30);
      return r;
    };
    w.__lgsit = true; window.lgv14Inicio = w;
  }

  /* ---------------- Mesa da Procuradoria (Início do Painel da Procuradoria) ---------------- */
  function criarView(id) {
    if (document.getElementById('view-' + id)) return;
    const main = document.querySelector('#app main') || document.querySelector('main'); if (!main) return;
    main.insertAdjacentHTML('beforeend', `<section class="view lgt lgsit-view" id="view-${id}" style="display:none"></section>`);
    const antigo = document.querySelector('aside.sidebar nav.primary-nav') || document.querySelector('aside.sidebar');
    const b = document.createElement('button'); b.className = 'nav-item'; b.dataset.nav = id; b.hidden = true; b.style.display = 'none'; antigo.appendChild(b);
  }
  function mesaProcuradoria() {
    criarView('lgsit-proc'); gotoShared('lgsit-proc'); if (window.lgv31Mark) lgv31Mark('procMesa'); scrollTo(0, 0);
    desenharProc();
  }
  function desenharProc() {
    const v = document.getElementById('view-lgsit-proc'); if (!v) return;
    const u = usuario() || {}; const nome = String(u.nome || '').split(' ')[0];
    const pareceres = lista().filter(p => p.status === 'analise').sort((a, b) => peso(a) - peso(b));
    const comissoes = lista().filter(p => p.status === 'comissao').sort((a, b) => peso(a) - peso(b));
    const venc = pareceres.filter(p => { const z = prazo(p); return z && z.cor === 'vermelho'; }).length;
    let pend = ''; try { pend = window.lgavCardPendencias ? lgavCardPendencias() : ''; } catch (e) { }
    const atalho = (k, t, s) => `<button type="button" class="lgsit-atalho" data-ir="${k}"><b>${esc(t)}</b><small>${esc(s)}</small></button>`;
    v.innerHTML = `<div class="letterhead"><div><div class="kicker">Procuradoria Jurídica</div><h1>${nome ? 'Olá, ' + esc(nome) : 'Procuradoria'}</h1>
        <div class="date">Pareceres jurídicos, prazos e conferências que dependem da Procuradoria.</div></div></div>
      ${pend}
      <section class="lgsit-mesa" aria-labelledby="lgsit-proc-t">
        <div class="lgsit-mesa-cab"><div><h2 id="lgsit-proc-t">Pareceres jurídicos a emitir</h2>
          <p>${pareceres.length ? `${pareceres.length} matéria(s) aguardando parecer${venc ? ` · <b class="lgsit-alerta">${venc} com prazo vencido</b>` : ''}. Abra a matéria para anexar o parecer.` : 'Nenhuma matéria aguardando parecer jurídico agora.'}</p></div></div>
        <div class="lgsit-rolagem"><table class="docket lgsit-tab">${cabecalho}<tbody>${linhas(pareceres, { vazio: 'Nenhum parecer jurídico pendente.' })}</tbody></table></div>
      </section>
      <div class="lgsit-atalhos">
        ${atalho('ouvPedidos', 'Pedidos da Ouvidoria', 'Manifestações que pedem análise jurídica')}
        ${atalho('lcPareceres', 'Pareceres de licitação', 'Processos de contratação aguardando parecer')}
        ${atalho('procMao', 'Assinaturas à mão', 'Documentos assinados à mão para conferir')}
        ${atalho('prazos', 'Prazos da Câmara', 'Todas as etapas com prazo e semáforo')}
      </div>
      <section class="lgsit-mesa" aria-labelledby="lgsit-proc-c">
        <div class="lgsit-mesa-cab"><div><h2 id="lgsit-proc-c">Matérias nas comissões</h2><p>Para acompanhar: já têm o parecer jurídico e aguardam o parecer da comissão.</p></div></div>
        <div class="lgsit-rolagem"><table class="docket lgsit-tab">${cabecalho}<tbody>${linhas(comissoes, { vazio: 'Nenhuma matéria nas comissões agora.' })}</tbody></table></div>
      </section>`;
    ligarLinhas(v);
    v.querySelectorAll('[data-ir]').forEach(b => b.onclick = () => window.lgv31Go && lgv31Go(b.dataset.ir));
  }
  window.lgsitMesaProcuradoria = mesaProcuradoria;

  /* atualiza a mesa aberta quando os dados mudam (outro usuário, sincronia) */
  function redesenharAberta() {
    try {
      const sec = document.getElementById('lgsit-mesa-sec'); const h = document.getElementById('view-lgv14-inicio');
      if (sec && h && h.style.display !== 'none' && !sec.contains(document.activeElement)) mesaSecretaria();
      const pv = document.getElementById('view-lgsit-proc'); if (pv && pv.style.display !== 'none' && !pv.contains(document.activeElement)) desenharProc();
      const mv = document.getElementById('view-cam-materias'); if (mv && mv.style.display !== 'none' && document.activeElement !== document.getElementById('search-input')) renderMateriasNovo();
    } catch (e) { }
  }
  window.addEventListener('storage', e => { if (e.key && /protocolos/.test(e.key)) setTimeout(redesenharAberta, 50); });
  window.addEventListener('lgsync', () => setTimeout(redesenharAberta, 50));

  /* ---------------- estilos ---------------- */
  const css = document.createElement('style'); css.id = 'lgsit-style'; css.textContent = `
  /* paleta das situações: contraste AA no claro e no escuro */
  :root{--s-ela-bg:#eef1f5;--s-ela:#3b4656;--s-pro-bg:#e7effb;--s-pro:#1d4f91;--s-ana-bg:#fff3d6;--s-ana:#7a4800;--s-del-bg:#efe9fd;--s-del:#5330a6;
    --s-apr-bg:#e2f4e8;--s-apr:#1b6837;--s-enc-bg:#e0f2f4;--s-enc:#0d5c68;--s-dev-bg:#fde8e8;--s-dev:#9a1b1b;--s-arq-bg:#eceef1;--s-arq:#495260}
  html[data-lgv31-layout="moderno"]{--s-ela-bg:rgba(195,202,214,.14);--s-ela:#cdd4df;--s-pro-bg:rgba(96,156,255,.16);--s-pro:#a9c8ff;--s-ana-bg:rgba(245,184,70,.16);--s-ana:#f7c66d;
    --s-del-bg:rgba(170,140,255,.17);--s-del:#c9b6ff;--s-apr-bg:rgba(90,200,130,.15);--s-apr:#8fdcaa;--s-enc-bg:rgba(80,190,205,.15);--s-enc:#86d5df;--s-dev-bg:rgba(255,110,110,.15);--s-dev:#ffa3a3;--s-arq-bg:rgba(170,178,190,.13);--s-arq:#b8c0cc}
  .lgsit{display:inline-flex;align-items:center;gap:6px;padding:3px 10px 3px 8px;border-radius:999px;font:600 12.5px/1.35 var(--v32-font,inherit);white-space:nowrap;background:var(--s-ela-bg);color:var(--s-ela)}
  .lgsit::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor;flex:none}
  .lgsit-elaboracao{background:var(--s-ela-bg);color:var(--s-ela)}.lgsit-protocolado{background:var(--s-pro-bg);color:var(--s-pro)}
  .lgsit-analise{background:var(--s-ana-bg);color:var(--s-ana)}.lgsit-deliberacao{background:var(--s-del-bg);color:var(--s-del)}
  .lgsit-aprovado,.lgsit-concluido{background:var(--s-apr-bg);color:var(--s-apr)}.lgsit-encaminhado{background:var(--s-enc-bg);color:var(--s-enc)}
  .lgsit-devolvido,.lgsit-rejeitado{background:var(--s-dev-bg);color:var(--s-dev)}.lgsit-arquivado{background:var(--s-arq-bg);color:var(--s-arq)}
  .lgsit-det{display:block;margin-top:4px;font-size:12px;color:var(--lg28-muted,#5b6676)}
  /* etiquetas antigas do Painel do Vereador e do detalhe seguem a mesma paleta */
  .lgvr-tag.t-av{background:var(--s-ana-bg)!important;color:var(--s-ana)!important}.lgvr-tag.t-an{background:var(--s-pro-bg)!important;color:var(--s-pro)!important}
  .lgvr-tag.t-ok{background:var(--s-apr-bg)!important;color:var(--s-apr)!important}.lgvr-tag.t-er{background:var(--s-dev-bg)!important;color:var(--s-dev)!important}
  .lgvr-tag.t-vo{background:var(--s-del-bg)!important;color:var(--s-del)!important}
  /* tabelas */
  table.lgsit-tab{width:100%;border-collapse:separate;border-spacing:0;font-variant-numeric:tabular-nums}
  table.lgsit-tab thead th{position:sticky;top:0;z-index:1;text-align:left;font:600 12px/1.3 var(--v32-font,inherit);letter-spacing:.01em;color:var(--lg28-muted,#5b6676);background:var(--lg28-panel2,var(--lg28-bg,#f4f6f9));padding:10px 14px;border-bottom:1px solid var(--lg28-stroke,#dde2ea)}
  table.lgsit-tab tbody td{padding:12px 14px;border-bottom:1px solid var(--lg28-stroke,#e6e9ef);vertical-align:top;font-size:14px;color:var(--lg28-ink,#1d2430);background:transparent}
  table.lgsit-tab tbody tr.clickable{cursor:pointer}
  table.lgsit-tab tbody tr.clickable:hover td{background:color-mix(in srgb,var(--lg28-ink,#1d2430) 4%,transparent)}
  table.lgsit-tab tbody tr.clickable:focus-visible{outline:3px solid #2f6bff;outline-offset:-3px}
  table.lgsit-tab small{display:block;margin-top:3px;font-size:12.5px;color:var(--lg28-muted,#5b6676);line-height:1.35}
  .lgsit-num{width:118px;white-space:nowrap}.lgsit-num b{color:var(--lg28-ink,#1d2430);font-weight:700}
  .lgsit-em span{display:block;line-height:1.4}.lgsit-onde{width:190px}.lgsit-onde span{font-weight:600}.lgsit-st{width:210px}.lgsit-pz{width:210px}
  .lgsit-pz .lgav-chip{white-space:normal}
  .lgsit-sem{color:var(--lg28-muted,#8a94a3)}
  .lgsit-vazio{padding:28px 14px!important;text-align:center;color:var(--lg28-muted,#5b6676)!important}
  .filter-tab .lgsit-n{display:inline-block;min-width:20px;margin-left:6px;padding:0 6px;border-radius:999px;font-size:11.5px;font-weight:700;line-height:18px;text-align:center;background:color-mix(in srgb,currentColor 14%,transparent)}
  .lgsit-contagem{margin:6px 0 10px;font-size:13px;color:var(--lg28-muted,#5b6676)}
  .lgsit-rolagem{overflow-x:auto;border:1px solid var(--lg28-stroke,#dde2ea);border-radius:12px;background:var(--lg28-panel,#fff)}
  .lgsit-rolagem table.lgsit-tab tbody tr:last-child td{border-bottom:0}
  #view-cam-materias table.lgsit-tab{border:1px solid var(--lg28-stroke,#dde2ea);border-radius:12px;overflow:hidden;background:var(--lg28-panel,#fff)}
  /* mesas */
  .lgsit-mesa{margin:18px 0 22px}
  .lgsit-mesa-cab{display:flex;justify-content:space-between;align-items:flex-end;gap:14px;flex-wrap:wrap;margin-bottom:12px}
  .lgsit-mesa-cab h2{margin:0;font:700 19px/1.25 var(--v32-font,inherit);color:var(--lg28-ink,#1d2430)}
  .lgsit-mesa-cab p{margin:4px 0 0;font-size:14px;color:var(--lg28-muted,#5b6676)}
  .lgsit-alerta{color:var(--s-dev)}
  .lgsit-acoes{display:flex;gap:8px;flex-wrap:wrap}
  .lgsit-consulta{font-size:13px;color:var(--lg28-muted,#5b6676)}
  .lgsit-locais{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:0 0 12px}
  .lgsit-local{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;padding:12px 14px;border-radius:12px;border:1px solid var(--lg28-stroke,#dde2ea);background:var(--lg28-panel,#fff);color:var(--lg28-ink,#1d2430);cursor:pointer;font:inherit}
  .lgsit-local b{font:700 24px/1.1 var(--v32-font,inherit);font-variant-numeric:tabular-nums}
  .lgsit-local span{font-weight:600;font-size:13.5px}
  .lgsit-local small{font-size:12px;color:var(--lg28-muted,#5b6676)}
  .lgsit-local small em{font-style:normal;font-weight:600;color:var(--s-dev)}
  .lgsit-local.zero b{color:var(--lg28-muted,#8a94a3)}
  .lgsit-local:hover{border-color:var(--lg28-muted,#8a94a3)}
  .lgsit-local.ativo{border-color:var(--lgt-acc,#1f4e79);box-shadow:inset 0 0 0 1px var(--lgt-acc,#1f4e79)}
  .lgsit-local:focus-visible,.lgsit-atalho:focus-visible{outline:3px solid #2f6bff;outline-offset:2px}
  .lgsit-barra{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin:0 0 10px}
  .lgsit-busca{flex:1 1 320px;max-width:520px}
  .lgsit-busca input{width:100%;height:40px;padding:0 12px;border-radius:9px;border:1px solid var(--lg28-stroke,#cfd6e0);background:var(--lg28-panel,#fff);color:var(--lg28-ink,#1d2430);font:14px var(--v32-font,inherit)}
  .lgsit-filtro{font-size:13px;color:var(--lg28-muted,#5b6676)}
  .lgsit-rodape{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
  .lgsit-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
  .lgsit-atalhos{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;margin:0 0 8px}
  .lgsit-atalho{display:flex;flex-direction:column;gap:3px;text-align:left;padding:14px 16px;border-radius:12px;border:1px solid var(--lg28-stroke,#dde2ea);background:var(--lg28-panel,#fff);color:var(--lg28-ink,#1d2430);cursor:pointer;font:inherit}
  .lgsit-atalho b{font-size:14.5px}.lgsit-atalho small{font-size:12.5px;color:var(--lg28-muted,#5b6676)}
  .lgsit-atalho:hover{border-color:var(--lg28-muted,#8a94a3)}
  /* faixa do detalhe */
  .lgsit-faixa{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1px;margin:14px 0 18px;border:1px solid var(--lg28-stroke,#dde2ea);border-radius:12px;overflow:hidden;background:var(--lg28-stroke,#dde2ea)}
  .lgsit-faixa>div{background:var(--lg28-panel,#fff);padding:12px 14px;display:flex;flex-direction:column;align-items:flex-start;gap:5px;min-width:0}
  .lgsit-faixa small{font-size:12px;color:var(--lg28-muted,#5b6676)}
  .lgsit-faixa b{font-size:15px;color:var(--lg28-ink,#1d2430)}
  .lgsit-det2{font-size:12.5px;color:var(--lg28-muted,#5b6676)}
  @media (max-width:900px){.lgsit-faixa{grid-template-columns:1fr 1fr}.lgsit-onde,.lgsit-st,.lgsit-pz{width:auto}}
  @media (max-width:640px){
    .lgsit-faixa{grid-template-columns:1fr}
    table.lgsit-tab thead{display:none}
    table.lgsit-tab,table.lgsit-tab tbody,table.lgsit-tab tr,table.lgsit-tab td{display:block;width:auto}
    table.lgsit-tab tbody tr{padding:10px 12px;border-bottom:1px solid var(--lg28-stroke,#e6e9ef)}
    table.lgsit-tab tbody td{border:0;padding:3px 0}
  }
  /* legibilidade no claro: botões do rodapé do menu não parecem desligados */
  html[data-lgv31-layout="simples"] :is(body,#v32) aside.sidebar .sidebar-foot .logout-btn{color:#2b3442!important;border-color:#cfd6e0!important}
  html[data-lgv31-layout="simples"] :is(body,#v32) aside.sidebar .sidebar-foot .logout-btn:hover{color:#0f1722!important;background:#eef2f7!important}
  /* mesa da Secretaria: os números genéricos e o acesso rápido saem; expedientes e agenda lado a lado */
  .lgsit-mesa-on #lg27-stats,.lgsit-mesa-on .lg27-actions,.lgsit-mesa-on [data-lgsit-oculto]{display:none!important}
  .lgsit-mesa-on .lg27-dashboard-grid{grid-template-columns:repeat(auto-fit,minmax(320px,1fr))!important}
  .lgsit-mesa-on .lg27-dashboard-grid>.lg27-panel{grid-column:auto!important;min-height:0!important}
  /* etiqueta antiga da lista base: contraste mínimo */
  html[data-lgv31-layout="simples"] #view-cam-detalhe .detail-head .tag:not(.lgsit){color:#1d2430!important}
  `;
  document.head.appendChild(css);

  /* ---------------- instalação ---------------- */
  function instalarProcuradoria() {
    const A = window.LG_AREAS; if (!A || !A.procuradoria || A.procuradoria.__lgsit) return;
    A.procuradoria.__lgsit = true;
    const g = A.procuradoria.menu[0]; if (g && Array.isArray(g[1]) && !g[1].some(i => i[0] === 'procMesa')) g[1].unshift(['procMesa', 'Início', 'home', () => mesaProcuradoria()]);
    A.procuradoria.inicio = 'procMesa';
    if (window.LG_ACTIONS) LG_ACTIONS.procMesa = () => mesaProcuradoria();
    try { if (sessionStorage.getItem('lg_area') === 'procuradoria' && window.lgv33Render) lgv33Render(); } catch (e) { }
  }
  function instalar() { instalarMaterias(); instalarDetalhe(); instalarInicio(); instalarProcuradoria(); }
  instalar();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(instalar, 0));
  window.addEventListener('load', () => setTimeout(instalar, 50));
  setTimeout(instalar, 800);
})();
