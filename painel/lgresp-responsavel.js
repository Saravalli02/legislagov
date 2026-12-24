/* =====================================================================
   LegislaGov — RESPONSÁVEL INDIVIDUAL NA TRAMITAÇÃO (24/12/2026)
   Organização do trabalho dentro do setor: quem, na Secretaria ou na Procuradoria, está cuidando da matéria
   nesta etapa. NÃO substitui o setor responsável, não muda a tramitação oficial, as competências nem as
   permissões. Nenhum registro antigo recebe responsável sozinho: sem atribuição aparece "Aguardando atribuição".
   Quando a matéria muda de setor, a atribuição anterior fica no histórico e a etapa nova começa sem responsável.
   Dados: lgresp_v1 { [id da matéria]: { login, nome, grupo, onde, desde, por, porLogin } }
          lgresp_hist_v1 [ { id, em, login, por, materia, numero, grupo, onde, de, para, nota } ]  (só cresce; o servidor confere)
   ===================================================================== */
(function () {
  const KEY = 'lgresp_v1', HIST = 'lgresp_hist_v1';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ler = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const usuario = () => { try { return typeof usuarioAtual !== 'undefined' ? usuarioAtual : null; } catch (e) { return null; } };
  const perfilDe = u => (window.lgPerfil ? lgPerfil(u) : '');
  const nivel = (a, u) => (window.lgNivelArea ? lgNivelArea(a, u) : 'nenhum');
  const UI = () => window.lgtUI;
  const SETORES = {
    secretaria: { nome: 'Secretaria Legislativa', candidato: u => nivel('legislativo', u) === 'edicao' && !['vereador', 'adm', 'procurador'].includes(perfilDe(u)) },
    procuradoria: { nome: 'Procuradoria Jurídica', candidato: u => perfilDe(u) === 'procurador' || (nivel('procuradoria', u) === 'edicao' && !['adm', 'vereador'].includes(perfilDe(u))) },
  };
  const grupo = p => (window.LGSit ? LGSit.de(p).grupo : '');
  const atribuivel = p => !!SETORES[grupo(p)];
  const candidatos = p => { const s = SETORES[grupo(p)]; if (!s) return []; return (window.lgtUsuariosLista ? lgtUsuariosLista() : []).filter(u => { try { return s.candidato(u); } catch (e) { return false; } }); };
  function atual(p) {
    const r = (ler(KEY, {}) || {})[p.id]; if (!r) return null;
    // vale só na etapa em que foi dada: mudou de setor, a etapa nova começa sem responsável
    return r.grupo === grupo(p) && r.onde === (window.LGSit ? LGSit.de(p).onde : r.onde) ? r : null;
  }
  function pode(p) {
    const u = usuario(); if (!u || !atribuivel(p)) return false;
    if (perfilDe(u) === 'adm' || (window.lgEhGestor && lgEhGestor())) return true;
    return candidatos(p).some(c => String(c.usuario).toLowerCase() === String(u.usuario).toLowerCase());
  }
  function historico(p) { return (ler(HIST, []) || []).filter(h => h.materia === p.id); }
  function atribuir(p, login, nota) {
    const u = usuario(); if (!u || !pode(p)) return 'Você não pode atribuir responsável nesta etapa.';
    const c = login ? candidatos(p).find(x => String(x.usuario).toLowerCase() === login) : null;
    if (login && !c) return 'Escolha uma pessoa do setor.';
    const s = LGSit.de(p); const m = ler(KEY, {}) || {}; const antes = atual(p);
    if ((antes ? antes.login : '') === (login || '')) return '';
    const agora = new Date().toISOString();
    if (login) m[p.id] = { login, nome: c.nome || login, grupo: grupo(p), onde: s.onde, desde: agora, por: u.nome || u.usuario, porLogin: String(u.usuario).toLowerCase() };
    else delete m[p.id];
    try { localStorage.setItem(KEY, JSON.stringify(m)); } catch (e) { return 'Não foi possível salvar.'; }
    const h = ler(HIST, []) || []; const em = Date.now();
    h.push({ id: em.toString(36) + Math.random().toString(36).slice(2, 6), em, login: String(u.usuario).toLowerCase(), por: u.nome || u.usuario, materia: p.id, numero: p.numero || '', grupo: grupo(p), onde: s.onde,
      de: antes ? antes.nome : '', para: login ? (c.nome || login) : '', nota: String(nota || '').slice(0, 200) });
    try { localStorage.setItem(HIST, JSON.stringify(h.length > 3000 ? h.slice(h.length - 3000) : h)); } catch (e) { }
    try { if (typeof window.renderMaterias === 'function') renderMaterias(); } catch (e) { }   // a lista de matérias mostra o responsável novo na hora
    window.lgtUI && lgtUI.log && lgtUI.log('Responsável na tramitação', `${p.numero || p.id} (${s.onde}): ${antes ? antes.nome : 'sem responsável'} → ${login ? c.nome : 'sem responsável'}`);
    return '';
  }
  // texto curto para a tabela
  function rotulo(p) { if (!atribuivel(p)) return ''; const r = atual(p); return r ? 'Responsável: ' + r.nome : 'Aguardando atribuição'; }

  /* bloco do detalhe da matéria: responsável, histórico de responsáveis e botão para atribuir */
  function bloco(p) {
    if (!atribuivel(p)) return `<div class="lgresp"><div><small>Responsável nesta etapa</small><b>Não se aplica</b><span class="lgsit-det2">Nesta etapa quem age é ${esc(LGSit.de(p).onde)}, sem distribuição interna.</span></div></div>`;
    const r = atual(p), h = historico(p).slice().reverse(), ok = pode(p);
    return `<div class="lgresp"><div><small>Responsável nesta etapa</small>${r ? `<b>${esc(r.nome)}</b><span class="lgsit-det2">desde ${esc(new Date(r.desde).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }))} · por ${esc(r.por)}</span>` : '<b class="lgresp-aguarda">Aguardando atribuição</b><span class="lgsit-det2">O setor responsável continua sendo ' + esc(SETORES[grupo(p)].nome) + '.</span>'}</div>
      ${ok ? `<div class="lgresp-acao"><label class="lgresp-rot" id="lgresp-r-${esc(p.id)}">${r ? 'Trocar o responsável' : 'Atribuir a uma pessoa do setor'}</label><div class="lgresp-sel" data-mat="${esc(p.id)}"></div><button type="button" class="lgt-btn primario lgresp-ok" data-mat="${esc(p.id)}" disabled>Atribuir</button>${r ? `<button type="button" class="lgt-btn lgresp-tirar" data-mat="${esc(p.id)}">Tirar o responsável</button>` : ''}</div>` : ''}
      <details class="lgsit-perm lgresp-hist"><summary>Histórico de responsáveis (${h.length})</summary><div>${h.length ? `<ol class="lgsit-passos">${h.map(x => `<li><span class="lgsit-pd">${esc(new Date(x.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }))}</span><span class="lgsit-pl">${esc(x.onde)}: ${x.para ? esc(x.para) : 'sem responsável'}${x.de ? ` <small>(antes: ${esc(x.de)})</small>` : ''}</span><span class="lgsit-pt">por ${esc(x.por)}</span></li>`).join('')}</ol>` : '<p class="lgsit-det2">Ninguém foi atribuído ainda.</p>'}</div></details></div>`;
  }
  function ligar(raiz, p, depois) {
    const alvo = raiz.querySelector(`.lgresp-sel[data-mat="${CSS.escape(p.id)}"]`); if (!alvo || !window.lgSeletor) return;
    const bt = raiz.querySelector(`.lgresp-ok[data-mat="${CSS.escape(p.id)}"]`); let escolhido = '';
    const r = atual(p);
    window.lgSeletor(alvo, { opcoes: candidatos(p).map(u => ({ v: String(u.usuario).toLowerCase(), t: u.nome || u.usuario, sub: u.cargo || '' })).filter(o => !r || o.v !== r.login),
      rotulo: 'Pessoa do setor', placeholder: 'Procurar pelo nome ou cargo', vazio: 'Ninguém do setor com esse nome', aoMudar: v => { escolhido = v; bt.disabled = !v; } });
    bt.onclick = () => { const m = atribuir(p, escolhido); if (m) return UI().aviso(m, 'erro'); UI().aviso('Responsável atribuído.'); depois && depois(); };
    const tir = raiz.querySelector(`.lgresp-tirar[data-mat="${CSS.escape(p.id)}"]`);
    if (tir) tir.onclick = () => UI().confirmar('Tirar o responsável individual desta etapa? O setor continua responsável e fica registrado no histórico.', () => { const m = atribuir(p, ''); if (m) return UI().aviso(m, 'erro'); UI().aviso('Responsável retirado.'); depois && depois(); });
  }
  window.LGResp = { atual, atribuir, candidatos, pode, historico, rotulo, bloco, ligar, atribuivel, SETORES };

  const css = document.createElement('style'); css.id = 'lgresp-css'; css.textContent = `
  .lgresp{display:grid;gap:10px;margin:10px 0;padding:12px 14px;border:1px solid var(--lg28-stroke,#d0d5dd);border-radius:10px;background:var(--lg28-panel,#fff)}
  .lgresp>div:first-child{display:grid;gap:2px}.lgresp small{font-size:12px;color:var(--lg28-muted,#5b6670);font-weight:600}
  .lgresp-aguarda{color:#8a5a00}
  .lgresp-acao{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px;align-items:end}
  .lgresp-rot{grid-column:1/-1;font-size:13px;font-weight:650}
  .lgresp-hist{margin:0}
  .lgsit-onde .lgresp-t{display:block;font-size:12px;margin-top:2px}.lgresp-t.aguarda{color:#8a5a00}
  @media(max-width:620px){.lgresp-acao{grid-template-columns:1fr}}
  `;
  document.head.appendChild(css);
})();
