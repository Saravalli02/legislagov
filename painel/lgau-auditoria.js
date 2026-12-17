/* =====================================================================
   LegislaGov — TRILHA DE AUDITORIA e AUTOS COMPLETOS (dezembro de 2026)
   · Trilha (administrador da Câmara): ações registradas no servidor (usuário, data, hora, IP, ação) e
     alterações de dados com o estado anterior e o novo de cada campo, com filtros. Exporta em tela,
     PDF (impressão), TXT, CSV, Excel, Word, HTML e RTF. Dados pessoais aparecem como "(dado pessoal)".
   · Autos completos: íntegra da matéria em um PDF só (capa com a tramitação + documentos escolhidos),
     com "Folha N de M" em cada página (montado no servidor, lgassina.autos).
   ===================================================================== */
(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const UI = () => window.lgtUI;
  const ic = n => (window.lgv31Icon ? lgv31Icon(n) : '');
  const quando = iso => { const d = new Date(String(iso).replace(/([+-]\d{2})(\d{2})$/, '$1:$2')); return isNaN(d) ? String(iso || '—') : d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR'); };
  const hoje = () => new Date().toISOString().slice(0, 10);

  /* ================= trilha de auditoria ================= */
  let aba = 'acoes', f = { de: '', ate: '', por: '', acao: '', ip: '', chave: '' }, itens = [], carregando = false;
  function criarView() {
    const main = document.querySelector('#app main') || document.querySelector('main'); if (!main || $('#view-lgau')) return;
    main.insertAdjacentHTML('beforeend', '<section class="view lgt lgvr lgau" id="view-lgau" style="display:none"></section>');
    const antigo = document.querySelector('aside.sidebar nav.primary-nav') || document.querySelector('aside.sidebar');
    const b = document.createElement('button'); b.className = 'nav-item'; b.dataset.nav = 'lgau'; b.hidden = true; b.style.display = 'none'; antigo.appendChild(b);
  }
  window.lgauAbrir = function () { criarView(); gotoShared('lgau'); if (window.lgv31Mark) lgv31Mark('trilha'); scrollTo(0, 0); if (!f.de) f.de = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10); buscar(); };
  async function buscar() {
    carregando = true; desenhar();
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
    try {
      const r = await fetch(`/api/auditoria/${aba === 'acoes' ? 'consulta' : 'alteracoes'}?${qs}`, { credentials: 'same-origin', headers: { 'X-LG': '1' } });
      const d = await r.json().catch(() => ({})); itens = r.ok && d.ok ? d.itens : []; if (!r.ok) UI().aviso(d.erro || 'Não foi possível consultar.', 'erro');
    } catch (e) { itens = []; UI().aviso('Sem conexão com o servidor.', 'erro'); }
    carregando = false; desenhar();
  }
  function linhas() {
    return aba === 'acoes' ? itens.map(x => [quando(x.quando), x.nome || x.login, x.login, x.perfil || '', x.ip || '', x.acao, x.detalhe || ''])
      : itens.flatMap(x => (x.mudancas || []).map((m, k) => [k ? '' : quando(x.quando), k ? '' : x.por, k ? '' : x.area, m.campo, m.antes || '(vazio)', m.depois || '(vazio)']));
  }
  const colunas = () => aba === 'acoes' ? ['Data e hora', 'Usuário', 'Login', 'Perfil', 'IP', 'Ação', 'Detalhe'] : ['Data e hora', 'Quem', 'Área', 'Campo', 'Antes', 'Depois'];
  function desenhar() {
    const el = $('#view-lgau'); if (!el) return;
    const ls = linhas();
    el.innerHTML = `<div class="letterhead"><div><h1>Trilha de auditoria</h1><div class="date">Quem fez o quê, quando e de onde, e o que mudou em cada informação</div></div>
      <div class="lgt-acoes"><label class="lgpl-sel"><span class="lgt-rot">Exportar</span><select id="lgau-exp" aria-label="Exportar"><option value="">Escolha o formato…</option>${['PDF', 'TXT', 'CSV', 'Excel', 'Word', 'HTML', 'RTF'].map(x => `<option>${x}</option>`).join('')}</select></label></div></div>
      <div class="lgf-abas" role="tablist">${[['acoes', 'Ações'], ['alteracoes', 'Alterações (antes e depois)']].map(([k, n]) => `<button type="button" role="tab" aria-selected="${aba === k}" data-aba="${k}">${n}</button>`).join('')}</div>
      <form class="lgou-filtros" id="lgau-f"><label><span class="lgt-rot">De</span><input type="date" name="de" value="${esc(f.de)}"></label><label><span class="lgt-rot">Até</span><input type="date" name="ate" value="${esc(f.ate)}" max="${hoje()}"></label>
        <input type="search" name="por" placeholder="Usuário" value="${esc(f.por)}" aria-label="Usuário">
        ${aba === 'acoes' ? `<input type="search" name="acao" placeholder="Ação ou detalhe" value="${esc(f.acao)}" aria-label="Operação"><input type="search" name="ip" placeholder="IP" value="${esc(f.ip)}" aria-label="IP">` : `<select name="chave" aria-label="Área"><option value="">Todas as áreas</option>${[['lgv9_numeracao_v1', 'Protocolo'], ['legislagov_protocolos_v2_*', 'Matérias'], ['lgpl_v1', 'Sessões plenárias'], ['lgei_v1', 'Emendas impositivas'], ['lglc*', 'Licitações e contratos'], ['lgt_transp_v1', 'Portal da Transparência'], ['lgo_v1', 'Ouvidoria'], ['lgt_areas_v1', 'Áreas e acessos']].map(([k, n]) => `<option value="${k}" ${f.chave === k ? 'selected' : ''}>${n}</option>`).join('')}</select>`}
        <button class="lgt-btn primario" type="submit">Filtrar</button></form>
      <p class="lgpr-total" aria-live="polite">${carregando ? 'Consultando…' : `${aba === 'acoes' ? itens.length + ' ação(ões)' : itens.length + ' gravação(ões) com alteração'}`}</p>
      <div class="lgt-tabela-wrap lgsit-rolagem"><table class="lgt-tabela lgau-t"><thead><tr>${colunas().map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${ls.slice(0, 1500).map(l => `<tr>${l.map((c, i) => `<td${aba === 'alteracoes' && i >= 4 ? ' class="lgau-val ' + (i === 4 ? 'antes' : 'depois') + '"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${colunas().length}" class="lgt-vazio"><b>Nada no período.</b></td></tr>`}</tbody></table></div>
      <p class="lgvr-regra">${ic('ajuda')}<span>O registro de ações e o de alterações não podem ser alterados nem apagados (nem pelo administrador); cada ação é encadeada à anterior. Dados pessoais aparecem como “(dado pessoal)”.</span></p>`;
    el.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => { if (aba === b.dataset.aba) return; aba = b.dataset.aba; itens = []; buscar(); });
    $('#lgau-f').onsubmit = e => { e.preventDefault(); const fd = new FormData(e.target); Object.keys(f).forEach(k => f[k] = (fd.get(k) || '').toString().trim()); buscar(); };
    $('#lgau-exp').onchange = e => { const v = e.target.value; e.target.value = ''; if (v) exportar(v); };
  }
  function exportar(fmt) {
    const cols = colunas(), ls = linhas(), nome = `trilha-auditoria-${aba}-${hoje()}`, titulo = `Trilha de auditoria — ${aba === 'acoes' ? 'ações' : 'alterações'} — ${(window.LG_SYNC || {}).camaraNome || ''}`;
    const baixar = (txt, mime, ext) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: mime })); a.download = nome + '.' + ext; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
    const tabela = `<table border="1" cellspacing="0" cellpadding="4"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${ls.map(l => `<tr>${l.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>body{font:12px Arial}table{border-collapse:collapse;width:100%}th{background:#eee}td,th{vertical-align:top}</style></head><body><h1 style="font-size:16px">${esc(titulo)}</h1><p>Emitido em ${esc(new Date().toLocaleString('pt-BR'))}</p>${tabela}</body></html>`;
    if (fmt === 'CSV') return baixar('\ufeff' + [cols, ...ls].map(l => l.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n'), 'text/csv', 'csv');
    if (fmt === 'TXT') return baixar([titulo, '', ...ls.map(l => cols.map((c, i) => `${c}: ${l[i] ?? ''}`).join(' | '))].join('\r\n'), 'text/plain;charset=utf-8', 'txt');
    if (fmt === 'HTML') return baixar(html, 'text/html', 'html');
    if (fmt === 'Excel') return baixar(html, 'application/vnd.ms-excel', 'xls');
    if (fmt === 'Word') return baixar(html.replace('<html lang="pt-BR">', '<html lang="pt-BR" xmlns:w="urn:schemas-microsoft-com:office:word">'), 'application/msword', 'doc');
    if (fmt === 'RTF') { const r = s => String(s ?? '').replace(/[\\{}]/g, m => '\\' + m).replace(/[^\x00-\x7f]/g, ch => `\\u${ch.charCodeAt(0)}?`); return baixar(`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\fs20 {\\b ${r(titulo)}}\\par\\par ${ls.map(l => cols.map((c, i) => `{\\b ${r(c)}:} ${r(l[i])}`).join(' \\tab ')).join('\\par ')}}`, 'application/rtf', 'rtf'); }
    if (fmt === 'PDF') { const w = window.open('', '_blank'); if (!w) return UI().aviso('Permita janelas para imprimir.', 'erro'); w.document.write(html.replace('</body>', '<script>setTimeout(()=>print(),300)<\/script></body>')); w.document.close(); }
    try { window.registrarLog && registrarLog('Exportou a trilha de auditoria', `${aba} · ${fmt}`); } catch (e) { }
  }

  /* ================= autos completos da matéria ================= */
  const prot = id => (typeof protocolos !== 'undefined' ? protocolos : []).find(x => x.id === id);
  window.lgauAutos = function (id) {
    const p = prot(id); if (!p) return;
    const anexos = (p.anexos || []).filter(a => a && a.url);
    UI().abrirModal(`<form class="lgt-form" id="lgau-autos" novalidate><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Autos completos · ${esc(p.numero || p.full)}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgt-campos"><p class="lgt-p cheio">Um PDF só, na ordem de juntada: a capa com a tramitação e os documentos escolhidos. Cada página recebe “Folha N de M”.</p>
        <fieldset class="cheio lgpx-lista"><label class="lgpx-item"><input type="checkbox" name="capa" checked disabled><span><b>Capa e tramitação</b><small>${(p.timeline || []).length} andamento(s)</small></span></label>
        ${anexos.map((a, k) => `<label class="lgpx-item"><input type="checkbox" name="a" value="${k}" checked><span><b>${esc(a.nome)}</b></span></label>`).join('') || '<p class="lgpr-dica" style="padding:8px">Esta matéria não tem documentos anexados.</p>'}</fieldset></div>
      <p class="lgt-erro" role="alert"></p><div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="submit" class="lgt-btn primario">Gerar os autos</button></div></form>`);
    const fm = $('#lgau-autos'), er = fm.querySelector('.lgt-erro');
    fm.onsubmit = async e => {
      e.preventDefault(); const bt = fm.querySelector('[type=submit]'); bt.disabled = true; bt.textContent = 'Montando…';
      const b64 = async blob => String(await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); })).split(',')[1];
      try {
        const capa = window.lgsGerarPDF({ titulo: 'Autos ' + (p.numero || p.full), codigo: '', rodape: 'LegislaGov · ' + ((window.LG_SYNC || {}).camaraNome || ''),
          blocos: [{ t: ((window.LG_SYNC || {}).camaraNome || 'Câmara Municipal').toUpperCase(), f: 'B', tam: 13, alin: 'centro' }, { linha: true, antes: 6, depois: 14 },
            { t: 'AUTOS DO PROCESSO LEGISLATIVO', f: 'B', tam: 12, alin: 'centro', depois: 10 }, { t: `${p.numero || ''} (${p.full || ''})`, f: 'B', tam: 14, alin: 'centro', depois: 12 },
            { t: 'Ementa: ' + (p.ementa || ''), tam: 11, depois: 6 }, { t: 'Autor: ' + (p.autor || '—'), tam: 11, depois: 6 }, { t: 'Gerado em ' + new Date().toLocaleString('pt-BR'), tam: 9, depois: 14 },
            { t: 'TRAMITAÇÃO', f: 'B', tam: 11, depois: 6 }, ...(p.timeline || []).map(t => ({ t: `${t.date} — ${t.label}`, tam: 9.5, depois: 3 }))] });
        const arquivos = [{ nome: 'capa.pdf', b64: await b64(new Blob([capa])) }];
        for (const k of [...fm.querySelectorAll('[name=a]:checked')].map(x => +x.value)) { const a = anexos[k]; arquivos.push({ nome: a.nome, b64: await b64(await (await fetch(a.url, { credentials: 'same-origin' })).blob()) }); }
        const r = await fetch('/api/assinatura/autos', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-LG': '1' }, body: JSON.stringify({ titulo: 'Autos ' + (p.numero || p.full), arquivos }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.ok) { er.textContent = d.erro || 'Não foi possível montar os autos.'; bt.disabled = false; bt.textContent = 'Gerar os autos'; return; }
        const bin = atob(d.pdf), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([u8], { type: 'application/pdf' })); a.download = ('Autos-' + (p.numero || p.full)).replace(/[^\w-]+/g, '-') + '.pdf'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
        UI().fecharModal(); UI().aviso(`Autos gerados${d.avisos && d.avisos.length ? '. Ficaram de fora: ' + d.avisos.join('; ') : '.'}`, d.avisos && d.avisos.length ? 'erro' : 'ok');
        try { window.registrarLog && registrarLog('Autos completos gerados', p.numero || p.full); } catch (x) { }
      } catch (x) { er.textContent = 'Não foi possível montar os autos (sem conexão?).'; bt.disabled = false; bt.textContent = 'Gerar os autos'; }
    };
  };
  // botão no detalhe da matéria
  function instalar() {
    const f0 = window.abrirDetalheCam; if (typeof f0 !== 'function' || f0.__lgau) return;
    const w = function (id, ...r) { const x = f0.call(this, id, ...r); try { const side = document.getElementById('cd-side'); if (side && window.LG_SYNC && LG_SYNC.ativo && !side.querySelector('.lgau-autos-bt')) side.insertAdjacentHTML('beforeend', `<button type="button" class="lgt-btn lgau-autos-bt" onclick="lgauAutos('${String(id).replace(/'/g, '')}')">${ic('materias')} Autos completos (PDF)</button>`); } catch (e) { } return x; };
    w.__lgau = true; Object.keys(f0).forEach(k => { w[k] = f0[k]; }); window.abrirDetalheCam = w; try { abrirDetalheCam = w; } catch (e) { }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(instalar, 50)); else setTimeout(instalar, 50);
  setTimeout(instalar, 1500);

  const css = document.createElement('style'); css.id = 'lgau-style'; css.textContent = `
    .lgau-t td{font-size:var(--ds-fs-1,12.5px)}.lgau-val{max-width:280px;word-break:break-word}.lgau-val.antes{color:var(--ds-erro,#b42318)}.lgau-val.depois{color:var(--ds-ok,#17703f)}
    .lgau-autos-bt{margin-top:10px;width:100%}#lgau-f{display:flex;flex-wrap:wrap;gap:10px;align-items:end}#lgau-f>*{flex:0 1 auto;width:auto;min-width:150px}#lgau-f label{display:inline-grid;gap:2px}`;
  document.head.appendChild(css);
})();
