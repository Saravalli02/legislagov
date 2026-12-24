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
  /* Até 24/12/2026 parte dos andamentos era gravada sem o ano ("17/12 19:01", lgvrAPI.agoraTL). O navegador lia
     "10/12 19:01" como 12 de outubro de 2001 (ano padrão do Chrome) e a tela mostrava "há 9.000 dias".
     Aqui o ano é deduzido só para exibir (o mais recente que não fica no futuro); o registro gravado não muda. */
  function lerData(t) {
    if (!t) return null; const s = String(t);
    let m = /(\d{2})\/(\d{2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2}))?/.exec(s);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0));
    m = /^(\d{1,2})\/(\d{1,2})(?:[ ,]+(\d{1,2}):(\d{2}))?$/.exec(s.trim());
    if (m) {
      const agora = new Date(); let d = new Date(agora.getFullYear(), +m[2] - 1, +m[1], +(m[3] || 0), +(m[4] || 0));
      if (d.getTime() > agora.getTime() + 36e5) d = new Date(agora.getFullYear() - 1, +m[2] - 1, +m[1], +(m[3] || 0), +(m[4] || 0));
      return isNaN(d) ? null : d;
    }
    if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return null;   // só ISO; texto solto não vira data
    const d = new Date(s); return isNaN(d) ? null : d;
  }
  window.lgDataTL = lerData;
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

  /* prazo legal (tem base em lei) x prazo definido pela Câmara (configuração dos prazos); permanência é outra coisa */
  const rotuloPrazo = pz => !pz || !pz.cfg ? 'Prazo' : (pz.cfg.base ? 'Prazo legal' : 'Prazo definido pela Câmara') + (pz.cfg.quem ? ' · ' + pz.cfg.quem : '');
  /* passos da linha do tempo com o tempo até o passo seguinte (permanência) */
  function passos(p) {
    const tl = (p.timeline || []).map(t => ({ label: t.label, d: lerData(t.date), date: t.date }));
    return tl.map((t, i) => { const fim = i + 1 < tl.length ? tl[i + 1].d : new Date(); const dias = t.d && fim ? Math.max(0, Math.floor((fim - t.d) / 864e5)) : null;
      return { ...t, dias, atual: i === tl.length - 1 }; });
  }
  function tabelaPassos(p) {
    const ps = passos(p); if (!ps.length) return '<p class="lgsit-det2">Sem registros na linha do tempo.</p>';
    return `<ol class="lgsit-passos">${ps.map(x => `<li class="${x.atual ? 'atual' : ''}"><span class="lgsit-pd">${esc(x.d ? x.d.toLocaleDateString('pt-BR') : x.date || '—')}</span>
      <span class="lgsit-pl">${esc(x.label)}</span><span class="lgsit-pt">${x.dias === null ? '—' : x.atual ? (x.dias === 0 ? 'desde hoje' : `há ${x.dias} dia(s), ainda aqui`) : (x.dias === 0 ? 'no mesmo dia' : `${x.dias} dia(s) até o passo seguinte`)}</span></li>`).join('')}</ol>
      <p class="lgsit-det2">Permanência é o tempo corrido entre um registro e o seguinte. Não é prazo: os prazos aparecem no semáforo.</p>`;
  }

  window.LGSit = { de, chip, desde: desdeReal, txtDesde, tipoNome, FASES, passos, tabelaPassos, rotuloPrazo };

  /* ---------------- tabela de matérias (reutilizada nas mesas) ---------------- */
  function linhas(ps, opt = {}) {
    if (!ps.length) return `<tr><td colspan="5" class="lgsit-vazio">${esc(opt.vazio || 'Nenhuma matéria aqui.')}</td></tr>`;
    return ps.map(p => {
      const s = de(p), d = desdeReal(p);
      return `<tr class="clickable" tabindex="0" data-lgsit="${esc(p.id)}">
        <td class="lgsit-num"><b>${esc(p.numero)}</b><small>${esc(tipoNome(p))}</small></td>
        <td class="lgsit-em"><span>${esc(p.ementa)}</span><small>${esc(p.autor || 'Autor não informado')}</small></td>
        <td class="lgsit-onde" data-ordem="${esc(s.onde)}"><span>${esc(s.onde)}</span><small>${esc(txtDesde(d))}</small>${(() => { const r = window.LGResp ? LGResp.rotulo(p) : ''; return r ? `<small class="lgresp-t${/^Aguardando/.test(r) ? ' aguarda' : ''}">${esc(r)}</small>` : ''; })()}</td>
        <td class="lgsit-st">${chip(p, true)}</td>
        <td class="lgsit-pz" data-ordem="${peso(p)}">${prazoChip(p) || '<span class="lgsit-sem">—</span>'}</td></tr>`;
    }).join('');
  }
  const cabecalho = '<thead><tr><th>Matéria</th><th>Ementa e autor</th><th>Onde está e há quanto tempo</th><th>Situação e próximo passo</th><th>Prazo</th></tr></thead>';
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
    const tb0 = document.getElementById('cam-materias-docket');
    if (tb0 && !tb0.parentElement.classList.contains('lgsit-rolagem')) { const w = document.createElement('div'); w.className = 'lgsit-rolagem'; tb0.parentNode.insertBefore(w, tb0); w.appendChild(tb0); }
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
      <div><small>${esc(rotuloPrazo(pz))}</small>${prazoChip(p) || '<b>Sem prazo nesta etapa</b>'}${pz && pz.cfg && pz.cfg.base ? `<span class="lgsit-det2">${esc(pz.cfg.base)}</span>` : ''}</div>`;
    let hist = document.getElementById('lgsit-perm');
    if (!hist) { box.insertAdjacentHTML('afterend', '<details id="lgsit-perm" class="lgsit-perm"><summary>Tempo de cada passo da tramitação</summary><div></div></details>'); hist = document.getElementById('lgsit-perm'); }
    hist.querySelector('div').innerHTML = tabelaPassos(p);
    // 24/12/2026: responsável individual nesta etapa (organização do setor; não muda a tramitação)
    if (window.LGResp) { let rb = document.getElementById('lgresp-det'); if (!rb) { box.insertAdjacentHTML('afterend', '<div id="lgresp-det"></div>'); rb = document.getElementById('lgresp-det'); }
      rb.innerHTML = LGResp.bloco(p); LGResp.ligar(rb, p, () => faixaOnde(id)); }
    const tag = document.getElementById('cd-tag'); if (tag) { tag.className = 'lgsit lgsit-' + s.fase; tag.textContent = s.rotulo; }
  }
  function instalarDetalhe() {
    const f = window.abrirDetalheCam; if (typeof f !== 'function' || f.__lgsit) return;
    const w = function (id, ...r) { const x = f.call(this, id, ...r); try { faixaOnde(id); modeloNoDetalhe(id); } catch (e) { console.error(e); } return x; };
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
  let filtroSec = '', buscaSec = '', prazoSec = '';
  const corPrazo = p => { const z = prazo(p); return z ? z.cor : ''; };
  const filtroPrazo = (andam, atual) => {
    const v = andam.filter(p => corPrazo(p) === 'vermelho').length, a = andam.filter(p => corPrazo(p) === 'amarelo').length;
    return `<div class="lgsit-chips" role="group" aria-label="Filtrar por prazo">
      <button type="button" class="lgsit-chip v${atual === 'vermelho' ? ' ativo' : ''}" data-prazo="vermelho" aria-pressed="${atual === 'vermelho'}">Prazo vencido <b>${v}</b></button>
      <button type="button" class="lgsit-chip a${atual === 'amarelo' ? ' ativo' : ''}" data-prazo="amarelo" aria-pressed="${atual === 'amarelo'}">Perto de vencer <b>${a}</b></button></div>`;
  };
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
    let ps = andam.filter(p => (!filtroSec || de(p).grupo === filtroSec) && (!prazoSec || corPrazo(p) === prazoSec) && buscaOk(p, norm(buscaSec)));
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
      <div class="lgsit-barra">${filtroPrazo(andam, prazoSec)}<label class="lgsit-busca"><span class="lgsit-sr">Buscar matéria</span><input type="search" id="lgsit-q" placeholder="Buscar por número, ementa, autor ou comissão" value="${esc(buscaSec)}"></label>
        <span class="lgsit-filtro">${titLocal || prazoSec ? `Mostrando: <b>${esc([titLocal, prazoSec === 'vermelho' ? 'prazo vencido' : prazoSec ? 'perto de vencer' : ''].filter(Boolean).join(' · '))}</b> <button type="button" class="lgt-mini" data-limpa>Mostrar todas</button>` : 'Das mais urgentes para as menos urgentes'}</span></div>
      <div class="lgsit-rolagem"><table class="docket lgsit-tab">${cabecalho}<tbody>${linhas(ps, { vazio: buscaSec ? 'Nenhuma matéria encontrada com essa busca.' : filtroSec ? 'Nenhuma matéria neste local agora.' : 'Nenhuma matéria em andamento.' })}</tbody></table></div>
      <div class="lgsit-rodape"><button type="button" class="lgt-mini" data-ir="materias">Ver todas as matérias, inclusive as concluídas</button><button type="button" class="lgt-mini" data-ir="prazos">Prazos da tramitação</button></div>`;
    ligarLinhas(box);
    box.querySelectorAll('[data-local]').forEach(b => b.onclick = () => { filtroSec = filtroSec === b.dataset.local ? '' : b.dataset.local; mesaSecretaria(); });
    box.querySelectorAll('[data-prazo]').forEach(b => b.onclick = () => { prazoSec = prazoSec === b.dataset.prazo ? '' : b.dataset.prazo; mesaSecretaria(); });
    box.querySelectorAll('[data-ir]').forEach(b => b.onclick = () => window.lgv31Go && lgv31Go(b.dataset.ir));
    const lp = box.querySelector('[data-limpa]'); if (lp) lp.onclick = () => { filtroSec = ''; prazoSec = ''; mesaSecretaria(); };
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
  /* 24/12/2026 (item 3): painel inicial da Procuradoria em blocos, com contadores que levam ao bloco,
     tabelas compactas e ações rápidas que já existiam (abrir a matéria, assumir a análise). Só dados reais. */
  const dataBR = d => d ? d.toLocaleDateString('pt-BR') : '—';
  function blocosProc() {
    const R = window.LGResp;
    const analise = lista().filter(p => p.status === 'analise').sort((a, b) => peso(a) - peso(b));
    const elaboracao = analise.filter(p => R && R.atual(p)), aguardando = analise.filter(p => !(R && R.atual(p)));
    const docs = window.lgprDoSetor ? lgprDoSetor(/procuradoria/i) : [];
    const licit = window.lglcPareceresPendentes ? lglcPareceresPendentes() : [];
    const comissoes = lista().filter(p => p.status === 'comissao').sort((a, b) => peso(a) - peso(b));
    const comPrazo = [...analise.map(p => ({ k: 'm', p, cor: (prazo(p) || {}).cor, vence: (prazo(p) || {}).vence })),
      ...docs.filter(d => d.pz).map(d => ({ k: 'd', d, cor: d.pz.cor, vence: d.pz.vence })), ...licit.map(l => ({ k: 'l', l, cor: l.cor }))];
    const proximos = comPrazo.filter(x => x.cor === 'amarelo'), vencidos = comPrazo.filter(x => x.cor === 'vermelho');
    const ativ = lista().flatMap(p => (p.timeline || []).filter(t => /procuradoria|jur[ií]dic|parecer/i.test(t.label || '')).map(t => ({ p, t, d: lerData(t.date) })))
      .filter(x => x.d).sort((a, b) => b.d - a.d).slice(0, 8);
    return { aguardando, elaboracao, proximos, vencidos, licit, docs, comissoes, ativ };
  }
  let procMais = {};
  function desenharProc() {
    const v = document.getElementById('view-lgsit-proc'); if (!v) return;
    const u = usuario() || {}; const nome = String(u.nome || '').split(' ')[0];
    const B = blocosProc(); const R = window.LGResp; const eu = String(u.usuario || '').toLowerCase();
    let pend = ''; try { pend = window.lgavCardPendencias ? lgavCardPendencias() : ''; } catch (e) { }
    const KP = [['aguardando', 'Pareceres aguardando emissão', B.aguardando.length], ['elaboracao', 'Pareceres em elaboração', B.elaboracao.length], ['proximos', 'Prazos próximos', B.proximos.length],
      ['vencidos', 'Pendências vencidas', B.vencidos.length], ['licit', 'Licitações aguardando análise', B.licit.length], ['docs', 'Documentos recebidos', B.docs.length],
      ['comissoes', 'Matérias nas comissões', B.comissoes.length], ['ativ', 'Atividades recentes', B.ativ.length]];
    const linhaMat = (p, acao) => { const s = de(p), r = R && R.atual(p);
      return `<tr class="clickable" tabindex="0" data-lgsit="${esc(p.id)}"><td><b>${esc(p.numero)}</b><small>${esc(String(p.ementa || '').slice(0, 90))}</small><small>${esc(p.autor || '')}${r ? ' · responsável: ' + esc(r.nome) : ''}</small></td>
        <td>${prazoChip(p) || '<span class="lgsit-sem">sem prazo</span>'}<small>${esc(s.onde)}</small></td><td class="lgpm-acao">${acao || ''}</td></tr>`; };
    const assumir = p => R && R.pode(p) && R.candidatos(p).some(c => String(c.usuario).toLowerCase() === eu) ? `<button type="button" class="lgt-mini" data-assumir="${esc(p.id)}">Assumir</button>` : '';
    const linhaPrazo = x => x.k === 'm' ? linhaMat(x.p) : x.k === 'd'
      ? `<tr class="clickable" tabindex="0" data-doc="${esc(x.d.id)}"><td><b>${esc(x.d.numero)}</b><small>${esc(x.d.assunto)}</small><small>de ${esc(x.d.de)}</small></td><td><span class="lgav-chip c-${esc(x.d.pz.cor)}">${esc(x.d.pz.txt || '')}</span><small>Documento</small></td><td></td></tr>`
      : `<tr class="clickable" tabindex="0" data-lic="${esc(x.l.id)}"><td><b>${esc(x.l.numero)}</b><small>${esc(x.l.objeto)}</small></td><td><span class="lgav-chip c-${esc(x.l.cor)}">aguardando há ${x.l.dias} dia(s)</span><small>Licitação</small></td><td></td></tr>`;
    const tabela = (k, linhas, vazio) => { const max = procMais[k] ? 999 : 5; const n = linhas.length;
      return `<div class="lgpm-tab"><table class="docket lgsit-tab lgpm-t" data-lgtab="nao"><tbody>${n ? linhas.slice(0, max).join('') : `<tr><td class="lgsit-vazio">${esc(vazio)}</td></tr>`}</tbody></table>
        ${n > 5 ? `<button type="button" class="lgt-mini lgpm-mais" data-mais="${k}">${procMais[k] ? 'Mostrar menos' : `Ver todas (${n})`}</button>` : ''}</div>`; };
    const bloco = (k, titulo, desc, corpo, extra) => `<section class="lgpm-b" id="lgpm-${k}" tabindex="-1" aria-labelledby="lgpm-${k}-t"><header><h2 id="lgpm-${k}-t">${esc(titulo)} <span class="lgpm-n">${(KP.find(x => x[0] === k) || [])[2] ?? ''}</span></h2><p>${esc(desc)}</p>${extra || ''}</header>${corpo}</section>`;
    v.innerHTML = `<div class="letterhead"><div><div class="kicker">Procuradoria Jurídica</div><h1>${nome ? 'Olá, ' + esc(nome) : 'Procuradoria'}</h1>
        <div class="date">O que depende da Procuradoria hoje: pareceres, prazos, licitações e documentos.</div></div></div>
      <div class="lgpm-kpis" role="navigation" aria-label="Resumo da Procuradoria">${KP.map(([k, t, n]) => `<button type="button" data-kp="${k}" class="${k === 'vencidos' && n ? 'alerta' : ''}"><b>${n}</b><span>${esc(t)}</span></button>`).join('')}</div>
      ${pend}
      <div class="lgpm-grade">
        ${bloco('aguardando', 'Pareceres aguardando emissão', 'Matérias na Procuradoria sem ninguém cuidando ainda. Abra para analisar, ou assuma.', tabela('aguardando', B.aguardando.map(p => linhaMat(p, assumir(p))), 'Nenhuma matéria aguardando parecer.'))}
        ${bloco('elaboracao', 'Pareceres em elaboração', 'Matérias com responsável na Procuradoria. O parecer é anexado na matéria.', tabela('elaboracao', B.elaboracao.map(p => linhaMat(p)), 'Nenhum parecer em elaboração.'))}
        ${bloco('vencidos', 'Pendências vencidas', 'Matérias, documentos e licitações com o prazo da Procuradoria vencido.', tabela('vencidos', B.vencidos.map(linhaPrazo), 'Nada vencido.'))}
        ${bloco('proximos', 'Prazos próximos', 'Vencem nos próximos dias.', tabela('proximos', B.proximos.map(linhaPrazo), 'Nenhum prazo perto de vencer.'))}
        ${bloco('licit', 'Processos de licitação aguardando análise', 'Pedidos de parecer jurídico (Lei 14.133/2021, art. 53).', tabela('licit', B.licit.map(l => linhaPrazo({ k: 'l', l })), 'Nenhum pedido de parecer de licitação.'), '<button type="button" class="lgt-mini" data-ir="lcPareceres">Todos os pareceres de licitação</button>')}
        ${bloco('docs', 'Documentos recebidos', 'Protocolos destinados à Procuradoria e ainda em aberto.', tabela('docs', B.docs.map(d => `<tr class="clickable" tabindex="0" data-doc="${esc(d.id)}"><td><b>${esc(d.numero)}</b><small>${esc(d.assunto)}</small><small>de ${esc(d.de)}${d.aguardaRecebimento ? ' · aguardando recebimento' : ''}</small></td><td>${d.pz ? `<span class="lgav-chip c-${esc(d.pz.cor)}">${esc(d.pz.txt || '')}</span>` : '<span class="lgsit-sem">sem prazo</span>'}<small>${esc(d.desde ? new Date(d.desde).toLocaleDateString('pt-BR') : '')}</small></td><td></td></tr>`), 'Nenhum documento em aberto para a Procuradoria.'), '<button type="button" class="lgt-mini" data-ir="protocolo">Protocolo</button>')}
        ${bloco('comissoes', 'Matérias nas comissões', 'Para acompanhar: já têm parecer jurídico e aguardam a comissão.', tabela('comissoes', B.comissoes.map(p => linhaMat(p)), 'Nenhuma matéria nas comissões.'))}
        ${bloco('ativ', 'Atividades recentes', 'Últimos registros da Procuradoria na tramitação.', `<ol class="lgsit-passos lgpm-ativ">${B.ativ.map(x => `<li data-lgsit-li="${esc(x.p.id)}"><span class="lgsit-pd">${esc(dataBR(x.d))}</span><span class="lgsit-pl"><b>${esc(x.p.numero)}</b> · ${esc(x.t.label)}</span></li>`).join('') || '<li><span class="lgsit-pl">Nenhum registro recente.</span></li>'}</ol>`)}
      </div>
      <div class="lgsit-atalhos">${[['ouvPedidos', 'Pedidos da Ouvidoria', 'Manifestações que pedem análise jurídica'], ['procMao', 'Assinaturas à mão', 'Documentos assinados à mão para conferir'], ['prazos', 'Prazos da Câmara', 'Todas as etapas com prazo e semáforo']].map(([k, t, d]) => `<button type="button" class="lgsit-atalho" data-ir="${k}"><b>${esc(t)}</b><small>${esc(d)}</small></button>`).join('')}</div>
      ${secaoPareceres()}`;
    ligarLinhas(v); ligarPareceres(v, desenharProc);
    v.querySelectorAll('[data-ir]').forEach(b => b.onclick = () => window.lgv31Go && lgv31Go(b.dataset.ir));
    v.querySelectorAll('[data-kp]').forEach(b => b.onclick = () => { const el = document.getElementById('lgpm-' + b.dataset.kp); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.focus({ preventScroll: true }); el.classList.add('lgpm-real'); setTimeout(() => el.classList.remove('lgpm-real'), 1400); } });
    v.querySelectorAll('[data-mais]').forEach(b => b.onclick = () => { procMais[b.dataset.mais] = !procMais[b.dataset.mais]; desenharProc(); });
    v.querySelectorAll('[data-assumir]').forEach(b => b.onclick = e => { e.stopPropagation(); const p = lista().find(x => x.id === b.dataset.assumir); const m = p && R.atribuir(p, eu); if (m) return window.lgtUI && lgtUI.aviso(m, 'erro'); window.lgtUI && lgtUI.aviso('Você assumiu a análise.'); desenharProc(); });
    v.querySelectorAll('tr[data-doc]').forEach(tr => { const f = () => window.lgprVer && lgprVer(tr.dataset.doc); tr.onclick = f; tr.onkeydown = e => { if (e.key === 'Enter') f(); }; });
    v.querySelectorAll('tr[data-lic]').forEach(tr => { const f = () => { window.lglcAbrir && lglcAbrir('pareceres'); setTimeout(() => window.lglcProcesso && lglcProcesso(tr.dataset.lic), 60); }; tr.onclick = f; tr.onkeydown = e => { if (e.key === 'Enter') f(); }; });
    v.querySelectorAll('[data-lgsit-li]').forEach(li => { li.style.cursor = 'pointer'; li.onclick = () => abrirMateria(li.dataset.lgsitLi); });
  }
  window.lgsitMesaProcuradoria = mesaProcuradoria;

  /* ---------------- Procuradoria: pareceres anteriores (pesquisa e reaproveitamento) ---------------- */
  function pareceresAnteriores(termo) {
    const t = norm(termo);
    return lista().filter(p => p.parecerJuridico).map(p => {
      const ev = (p.timeline || []).find(x => /parecer (jurídico )?da procuradoria|parecer jurídico/i.test(x.label || '')); return { p, data: ev ? lerData(ev.date) : null };
    }).filter(({ p }) => !t || [p.numero, p.ementa, p.autor, p.parecerJuridico].some(x => norm(x).includes(t))).sort((a, b) => (b.data || 0) - (a.data || 0));
  }
  let buscaParecer = '';
  function secaoPareceres() {
    const l = pareceresAnteriores(buscaParecer);
    return `<section class="lgsit-mesa" aria-labelledby="lgsit-proc-h"><div class="lgsit-mesa-cab"><div><h2 id="lgsit-proc-h">Pareceres anteriores</h2>
      <p>Histórico dos pareceres jurídicos já registrados. Pesquise por número, ementa, autor ou trecho do parecer.</p></div></div>
      <div class="lgsit-barra"><label class="lgsit-busca"><span class="lgsit-sr">Pesquisar pareceres</span><input type="search" id="lgsit-qp" placeholder="Número, ementa, autor ou trecho" value="${esc(buscaParecer)}"></label>
        <span class="lgsit-filtro">${l.length} parecer(es)</span></div>
      <div class="lgsit-rolagem"><table class="docket lgsit-tab"><thead><tr><th>Matéria</th><th>Parecer</th><th>Data</th><th><span class="lgsit-sr">Ações</span></th></tr></thead><tbody>
      ${l.length ? l.slice(0, 40).map(({ p, data }) => `<tr><td class="lgsit-num"><b>${esc(p.numero)}</b><small>${esc(tipoNome(p))}</small></td>
        <td class="lgsit-em"><span>${esc(p.ementa)}</span><small class="lgsit-trecho">${esc(String(p.parecerJuridico).slice(0, 220))}${String(p.parecerJuridico).length > 220 ? '…' : ''}</small></td>
        <td class="lgsit-pd2">${data ? esc(data.toLocaleDateString('pt-BR')) : '—'}</td>
        <td class="lgsit-ac"><button type="button" class="lgt-mini" data-ver="${esc(p.id)}">Ver matéria</button><button type="button" class="lgt-mini" data-copiar="${esc(p.id)}">Copiar texto</button></td></tr>`).join('')
        : `<tr><td colspan="4" class="lgsit-vazio">${buscaParecer ? 'Nenhum parecer com esse termo.' : 'Ainda não há pareceres jurídicos registrados.'}</td></tr>`}</tbody></table></div></section>`;
  }
  function ligarPareceres(raiz, redesenhar) {
    raiz.querySelectorAll('[data-ver]').forEach(b => b.onclick = () => abrirMateria(b.dataset.ver));
    raiz.querySelectorAll('[data-copiar]').forEach(b => b.onclick = async () => {
      const p = lista().find(x => x.id === b.dataset.copiar); if (!p) return;
      try { await navigator.clipboard.writeText(p.parecerJuridico); b.textContent = 'Copiado'; } catch (e) { b.textContent = 'Não foi possível copiar'; }
      setTimeout(() => { b.textContent = 'Copiar texto'; }, 1800);
    });
    const q = raiz.querySelector('#lgsit-qp');
    if (q) q.oninput = () => { buscaParecer = q.value; const pos = q.selectionStart; redesenhar(); const n = document.getElementById('lgsit-qp'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { } } };
  }
  /* no detalhe da matéria em análise: inserir um parecer anterior como ponto de partida (só ao clicar; o texto continua editável) */
  function modeloNoDetalhe(id) {
    const ta = document.getElementById('lg24-juridico'); if (!ta || document.getElementById('lgsit-modelo')) return;
    const l = pareceresAnteriores('').filter(x => x.p.id !== id); if (!l.length) return;
    ta.insertAdjacentHTML('afterend', `<div id="lgsit-modelo" class="lgsit-modelo"><label><span>Começar a partir de um parecer anterior</span>
      <select><option value="">Escolha um parecer anterior (opcional)</option>${l.slice(0, 30).map(({ p }) => `<option value="${esc(p.id)}">${esc(p.numero)} · ${esc(String(p.ementa).slice(0, 60))}</option>`).join('')}</select></label>
      <button type="button" class="lgt-mini">Inserir no campo</button><small>O texto entra no campo para você revisar e ajustar. Nada é registrado até você confirmar.</small></div>`);
    const box = document.getElementById('lgsit-modelo');
    box.querySelector('button').onclick = () => { const p = lista().find(x => x.id === box.querySelector('select').value); if (!p) return;
      if (ta.value.trim() && !confirm('Substituir o texto que já está no campo pelo parecer anterior?')) return; ta.value = p.parecerJuridico; ta.focus(); };
  }

  /* ---------------- Presidência ---------------- */
  const ehPres = () => { try { return !!(window.lgvrPresidenteAtual && lgvrPresidenteAtual()); } catch (e) { return false; } };
  function sessoesFuturas() {
    let ag = []; try { ag = JSON.parse(localStorage.getItem('lgv11_agenda_v1') || '[]'); } catch (e) { }
    const h = new Date(); h.setHours(0, 0, 0, 0);
    return ag.filter(x => x && x.when).map(x => ({ quando: new Date(x.when), titulo: x.title || 'Sessão', local: x.local || 'Plenário' })).filter(x => x.quando >= h).sort((a, b) => a.quando - b.quando);
  }
  let filtroPres = '';
  function mesaPresidencia() {
    if (!ehPres()) { try { lgtUI.aviso('Função exclusiva do Presidente da Câmara.', 'erro'); } catch (e) { } return window.lgvrAbrir && lgvrAbrir('inicio'); }
    criarView('lgsit-pres'); gotoShared('lgsit-pres'); if (window.lgv31Mark) lgv31Mark('presMesa'); scrollTo(0, 0); desenharPres();
  }
  function desenharPres() {
    const v = document.getElementById('view-lgsit-pres'); if (!v) return;
    const L = lista(), edita = nivel('vereador') === 'edicao';
    const grupos = [
      ['despacho', 'Aguardando despacho', 'proposições protocoladas', L.filter(p => p.status === 'protocolado'), 'presDespacho', 'Despachar'],
      ['pauta', 'Na Ordem do Dia', 'prontas para votação', L.filter(p => p.status === 'votacao' && !p.resultado && !(p.veto && !p.veto.resultado)), 'presPauta', 'Abrir a pauta'],
      ['veto', 'Vetos a apreciar', 'voltaram do Executivo', L.filter(p => p.status === 'votacao' && p.veto && !p.veto.resultado), 'presPauta', 'Abrir a pauta'],
      ['autografo', 'Autógrafos e promulgação', 'aprovadas aguardando assinatura', L.filter(p => p.status === 'votacao' && p.resultado === 'aprovado'), 'presAutografos', 'Assinar'],
      ['prefeitura', 'Com o Prefeito', 'sanção ou veto em curso', L.filter(p => p.status === 'aguardando_exec'), 'materias', 'Acompanhar'],
      ['devolvido', 'Devolvidas ao autor', 'para correção', L.filter(p => p.status === 'devolvido'), 'materias', 'Acompanhar'],
    ];
    const ativo = grupos.find(g => g[0] === filtroPres);
    const fila = (ativo ? ativo[3] : grupos.slice(0, 4).flatMap(g => g[3])).slice().sort((a, b) => peso(a) - peso(b));
    const venc = grupos.slice(0, 4).flatMap(g => g[3]).filter(p => corPrazo(p) === 'vermelho').length;
    const prox = sessoesFuturas().slice(0, 3);
    let atos = 0; try { const d = JSON.parse(localStorage.getItem('lgvr_v1') || '{}'); atos = (d.atos || []).length; } catch (e) { }
    let pend = ''; try { pend = window.lgavCardPendencias ? lgavCardPendencias() : ''; } catch (e) { }
    v.innerHTML = `<div class="letterhead"><div><div class="kicker">Presidência da Câmara</div><h1>Mesa da Presidência</h1>
        <div class="date">Despachos, Ordem do Dia, autógrafos e atos que dependem do Presidente. As decisões continuam nas telas próprias.</div></div></div>
      ${pend}
      <section class="lgsit-mesa" aria-labelledby="lgsit-pres-t">
        <div class="lgsit-mesa-cab"><div><h2 id="lgsit-pres-t">O que depende da Presidência</h2>
          <p>${fila.length} item(ns)${venc ? ` · <b class="lgsit-alerta">${venc} com prazo vencido</b>` : ''}. Escolha um grupo para ver só ele.</p></div>
          ${edita ? `<div class="lgsit-acoes"><button type="button" class="lgt-btn primario" data-ir="presSessao">${ic('votacao')}Sessão plenária</button>
            <button type="button" class="lgt-btn" data-ir="presAtos">${ic('editor')}Atos da Presidência</button></div>` : ''}</div>
        <div class="lgsit-locais" role="group" aria-label="Filtrar">${grupos.map(([k, n, sub, l]) => { const vv = l.filter(p => corPrazo(p) === 'vermelho').length;
          return `<button type="button" class="lgsit-local${filtroPres === k ? ' ativo' : ''}${l.length ? '' : ' zero'}" data-g="${k}" aria-pressed="${filtroPres === k}"><b>${l.length}</b><span>${esc(n)}</span><small>${vv ? `<em>${vv} com prazo vencido</em>` : esc(sub)}</small></button>`; }).join('')}</div>
        <div class="lgsit-rolagem"><table class="docket lgsit-tab">${cabecalho.replace('<th>Prazo</th>', '<th>Prazo</th><th><span class="lgsit-sr">Ação</span></th>')}<tbody>
        ${fila.length ? fila.map(p => { const g = grupos.find(x => x[3].includes(p)); const s = de(p), d = desdeReal(p);
          return `<tr class="clickable" tabindex="0" data-lgsit="${esc(p.id)}"><td class="lgsit-num"><b>${esc(p.numero)}</b><small>${esc(tipoNome(p))}</small></td>
          <td class="lgsit-em"><span>${esc(p.ementa)}</span><small>${esc(p.autor || '')}</small></td><td class="lgsit-onde"><span>${esc(s.onde)}</span><small>${esc(txtDesde(d))}</small></td>
          <td class="lgsit-st">${chip(p, true)}</td><td class="lgsit-pz">${prazoChip(p) || '<span class="lgsit-sem">—</span>'}</td>
          <td class="lgsit-ac">${g && edita ? `<button type="button" class="lgt-mini" data-acao="${g[4]}">${esc(g[5])}</button>` : ''}</td></tr>`; }).join('')
          : `<tr><td colspan="6" class="lgsit-vazio">${filtroPres ? 'Nada neste grupo agora.' : 'Nada esperando a Presidência agora.'}</td></tr>`}</tbody></table></div>
      </section>
      <div class="lgsit-duas">
        <section class="lgsit-quadro" aria-labelledby="lgsit-pres-s"><h2 id="lgsit-pres-s">Próximas sessões</h2>
          ${prox.length ? `<ul class="lgsit-lista">${prox.map(x => `<li><b>${esc(x.titulo)}</b><span>${esc(x.quando.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' }))} às ${esc(x.quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))} · ${esc(x.local)}</span></li>`).join('')}</ul>`
            : '<p class="lgsit-det2">Nenhuma sessão marcada na agenda.</p>'}
          <div class="lgsit-rodape"><button type="button" class="lgt-mini" data-ir="presSessao">Sessão plenária</button><button type="button" class="lgt-mini" data-ir="presPauta">Ordem do Dia</button></div></section>
        <section class="lgsit-quadro" aria-labelledby="lgsit-pres-a"><h2 id="lgsit-pres-a">Atos da Presidência</h2>
          <p class="lgsit-det2">${atos ? `${atos} ato(s) registrado(s).` : 'Nenhum ato registrado ainda.'} Portarias e demais atos ficam na tela própria, com numeração e assinatura.</p>
          <div class="lgsit-rodape"><button type="button" class="lgt-mini" data-ir="presAtos">Abrir os atos</button></div></section>
      </div>`;
    ligarLinhas(v);
    v.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { filtroPres = filtroPres === b.dataset.g ? '' : b.dataset.g; desenharPres(); });
    v.querySelectorAll('[data-ir],[data-acao]').forEach(b => b.onclick = e => { e.stopPropagation(); const k = b.dataset.ir || b.dataset.acao; if (k === 'materias' && window.lgvrAbrir) return lgvrAbrir('materias'); window.lgv31Go && lgv31Go(k); });
  }
  window.lgsitMesaPresidencia = mesaPresidencia;

  /* ---------------- Vereador: onde estão as minhas matérias ---------------- */
  const vereadorAtual = () => { try { const a = window.lgvrAtual && lgvrAtual(); return a ? a.v : null; } catch (e) { return null; } };
  const minhaMat = (p, v) => p.autorId === v.id || (p.coautores || []).includes(v.id);
  function decorarVereador(k) {
    const v = vereadorAtual();
    // 1) linhas das tabelas (Minhas proposituras / Acompanhar matérias): onde está e há quanto tempo
    document.querySelectorAll('#view-lgvr-proposituras tr[onclick*="lgvrVer("], #view-lgvr-materias tr[onclick*="lgvrVer("]').forEach(tr => {
      if (tr.querySelector('.lgsit-onde-mini')) return;
      const id = (tr.getAttribute('onclick').match(/lgvrVer\('([^']+)'/) || [])[1]; const p = lista().find(x => x.id === id); if (!p) return;
      const s = de(p), d = desdeReal(p); const td = tr.querySelector('.lgvr-tag') ? tr.querySelector('.lgvr-tag').closest('td') : tr.cells[tr.cells.length - 1];
      if (td) td.insertAdjacentHTML('beforeend', `<small class="lgsit-onde-mini">${esc(s.onde)} · ${esc(txtDesde(d))}</small>`);
    });
    // 2) início: as minhas matérias em andamento, onde está cada uma
    if (k === 'inicio' && v) {
      const raiz = document.getElementById('view-lgvr-inicio'); if (!raiz || raiz.querySelector('#lgsit-ver-minhas') || raiz.querySelector('#lgvb-materias')) return;   /* 24/12/2026: o bloco Minhas matérias do início já mostra onde está e a próxima etapa */
      const minhas = lista().filter(p => minhaMat(p, v));
      const andam = minhas.filter(p => !['concluido', 'rejeitado', 'arquivado'].includes(p.status)).sort((a, b) => peso(a) - peso(b));
      const devolv = andam.filter(p => p.status === 'devolvido');
      const ref = raiz.querySelector('.lgvs-fazer') || raiz.querySelector('.lgvs-ola'); if (!ref) return;
      ref.insertAdjacentHTML('afterend', `<section id="lgsit-ver-minhas" class="lgsit-mesa" aria-labelledby="lgsit-ver-t">
        <div class="lgsit-mesa-cab"><div><h2 id="lgsit-ver-t">Onde estão as suas matérias</h2>
          <p>${andam.length ? `${andam.length} em andamento${devolv.length ? ` · <b class="lgsit-alerta">${devolv.length} devolvida(s) para correção</b>` : ''}. Toque na matéria para ver cada passo e quanto tempo levou.` : 'Nenhuma matéria sua em andamento agora.'}</p></div>
          <div class="lgsit-acoes"><button type="button" class="lgt-mini" data-vp>Ver todas as minhas proposituras</button></div></div>
        ${andam.length ? `<div class="lgsit-rolagem"><table class="docket lgsit-tab">${cabecalho}<tbody>${linhas(andam.slice(0, 8))}</tbody></table></div>` : ''}</section>`);
      const sec = document.getElementById('lgsit-ver-minhas'); ligarLinhas(sec);
      sec.querySelector('[data-vp]').onclick = () => lgvrAbrir('proposituras');
    }
  }
  function instalarVereador() {
    const f = window.lgvrAbrir; if (typeof f !== 'function' || f.__lgsit) return;
    const w = function (k, ...r) { const x = f.call(this, k, ...r); try { decorarVereador(k); } catch (e) { console.error('lgsit vereador', e); } return x; };
    w.__lgsit = true; window.lgvrAbrir = w;
    const g = window.lgvrVer; if (typeof g === 'function' && !g.__lgsit) {
      const wv = function (id, ...r) { const x = g.call(this, id, ...r); try { faixaModal(id); } catch (e) { console.error('lgsit detalhe vereador', e); } return x; };
      wv.__lgsit = true; window.lgvrVer = wv;
    }
  }
  function faixaModal(id) {
    const p = lista().find(x => x.id === id); const cab = document.querySelector('#lgt-modal .lgt-modal-cab'); if (!p || !cab || document.getElementById('lgsit-onde-m')) return;
    const s = de(p), d = desdeReal(p), pz = prazo(p);
    cab.insertAdjacentHTML('afterend', `<div id="lgsit-onde-m" class="lgsit-faixa lgsit-faixa-m" role="status">
      <div><small>Onde está agora</small><b>${esc(s.onde)}</b></div><div><small>Situação</small>${chip(p)}<span class="lgsit-det2">${esc(s.detalhe)}</span></div>
      <div><small>Desde</small><b>${d ? esc(d.toLocaleDateString('pt-BR')) : '—'}</b><span class="lgsit-det2">${esc(txtDesde(d))}</span></div>
      <div><small>${esc(rotuloPrazo(pz))}</small>${prazoChip(p) || '<b>Sem prazo nesta etapa</b>'}</div></div>
      ${window.LGResp ? LGResp.bloco(p) : ''}
      <details class="lgsit-perm"><summary>Tempo de cada passo da tramitação</summary><div>${tabelaPassos(p)}</div></details>`);
  }

  /* atualiza a mesa aberta quando os dados mudam (outro usuário, sincronia) */
  function redesenharAberta() {
    try {
      const sec = document.getElementById('lgsit-mesa-sec'); const h = document.getElementById('view-lgv14-inicio');
      if (sec && h && h.style.display !== 'none' && !sec.contains(document.activeElement)) mesaSecretaria();
      const pv = document.getElementById('view-lgsit-proc'); if (pv && pv.style.display !== 'none' && !pv.contains(document.activeElement)) desenharProc();
      const pr = document.getElementById('view-lgsit-pres'); if (pr && pr.style.display !== 'none' && !pr.contains(document.activeElement)) desenharPres();
      const mv = document.getElementById('view-cam-materias'); if (mv && mv.style.display !== 'none' && document.activeElement !== document.getElementById('search-input')) renderMateriasNovo();
    } catch (e) { }
  }
  window.addEventListener('storage', e => { if (e.key && /protocolos/.test(e.key)) setTimeout(redesenharAberta, 50); });
  window.addEventListener('lgsync', () => setTimeout(redesenharAberta, 50));

  /* estilos: painel/lg-ds.css (Design System) */

  /* ---------------- instalação ---------------- */
  function instalarProcuradoria() {
    const A = window.LG_AREAS; if (!A || !A.procuradoria || A.procuradoria.__lgsit) return;
    A.procuradoria.__lgsit = true;
    const g = A.procuradoria.menu[0]; if (g && Array.isArray(g[1]) && !g[1].some(i => i[0] === 'procMesa')) g[1].unshift(['procMesa', 'Início', 'home', () => mesaProcuradoria()]);
    A.procuradoria.inicio = 'procMesa';
    if (window.LG_ACTIONS) LG_ACTIONS.procMesa = () => mesaProcuradoria();
    try { if (sessionStorage.getItem('lg_area') === 'procuradoria' && window.lgv33Render) lgv33Render(); } catch (e) { }
  }
  function instalarPresidencia() {
    const A = window.LG_AREAS; if (!A || !A.vereador || A.vereador.__lgsit) return;
    A.vereador.__lgsit = true;
    const g = A.vereador.menu.find(x => x[0] === 'Presidência');
    if (g && !g[1].some(i => i[0] === 'presMesa')) g[1].unshift(['presMesa', 'Mesa da Presidência', 'home', () => mesaPresidencia(), 'pres']);
    if (window.LG_ACTIONS) LG_ACTIONS.presMesa = () => mesaPresidencia();
  }
  function instalar() { instalarMaterias(); instalarDetalhe(); instalarInicio(); instalarProcuradoria(); instalarPresidencia(); instalarVereador(); }
  instalar();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(instalar, 0));
  window.addEventListener('load', () => setTimeout(instalar, 50));
  setTimeout(instalar, 800);
})();
