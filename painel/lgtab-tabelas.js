/* =====================================================================
   LegislaGov — PADRÃO DAS TABELAS (refino v4, 24/12/2026)
   Vale para toda tabela .lgt-tabela das telas do painel, sem mexer nos módulos:
   · ordenar clicando no título da coluna (número, valor em R$, data dd/mm/aaaa e texto, nessa ordem de detecção;
     a célula pode trazer data-ordem com o valor certo, como o prazo em segundos);
   · paginação quando passa de 50 linhas (25 por página), com "Mostrando 1–25 de 120";
   · cabeçalho fixo ao rolar e linhas com altura confortável.
   Não ordena tabelas com células mescladas (rowspan/colspan) nem as marcadas com data-lgtab="nao".
   Quando o módulo redesenha a tabela, o padrão é aplicado de novo (a ordem escolhida é mantida pela coluna).
   ===================================================================== */
(function () {
  const POR_PAG = 25, LIMITE = 50;
  const memoria = new Map();   // chave da tabela (tela + cabeçalhos) -> {col, dir}
  const texto = c => (c ? c.textContent : '').replace(/\s+/g, ' ').trim();
  function valor(t) {
    if (!t || t === '—' || t === '-') return { k: 3, v: '' };
    let m = /^(-?)R\$\s?([\d.]+(?:,\d+)?)/.exec(t); if (m) return { k: 0, v: (m[1] ? -1 : 1) * parseFloat(m[2].replace(/\./g, '').replace(',', '.')) };
    m = /^(\d{2})\/(\d{2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2}))?/.exec(t); if (m) return { k: 1, v: new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)).getTime() };
    m = /^(\d+)\/(\d{4})\b/.exec(t); if (m) return { k: 1, v: +m[2] * 1e5 + +m[1] };   // número/ano (ex.: 12/2026)
    if (/^-?[\d.]+(,\d+)?%?$/.test(t)) return { k: 0, v: parseFloat(t.replace(/\./g, '').replace(',', '.')) };
    return { k: 2, v: t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() };
  }
  const chaveDe = tb => (document.querySelector('.view.active, main')?.id || '') + '|' + [...tb.tHead.rows[0].cells].map(texto).join('|');
  function aplicar(tb) {
    if (tb.dataset.lgtab === 'nao' || !tb.tHead || !tb.tBodies[0]) return;
    const corpo = tb.tBodies[0];
    if (tb.__corpo === corpo && tb.__cab === tb.tHead && tb.__n === corpo.rows.length) return;   // nada mudou
    if (tb.__pager && tb.__corpo !== corpo) { tb.__pager.remove(); tb.__pager = null; }
    tb.__corpo = corpo; tb.__cab = tb.tHead; tb.__n = corpo.rows.length;
    const linhas = [...corpo.rows];
    if (linhas.length < 2 || corpo.querySelector('[rowspan],[colspan]') || linhas.some(l => l.cells.length !== tb.tHead.rows[0].cells.length)) { tb.dataset.lgtabOk = 'simples'; return; }
    tb.dataset.lgtabOk = '1'; tb.classList.add('lgtab');
    const ths = [...tb.tHead.rows[0].cells];
    ths.forEach((th, i) => {
      if (th.querySelector('.lgtab-bt')) return;
      const nome = texto(th); if (!nome || th.classList.contains('sem-ordem') || th.querySelector('input,button,select')) return;
      th.setAttribute('aria-sort', 'none'); th.classList.add('lgtab-ord');
      const b = document.createElement('button'); b.type = 'button'; b.className = 'lgtab-bt'; b.innerHTML = th.innerHTML + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 10 4-4 4 4M8 14l4 4 4-4"/></svg>';
      b.title = 'Ordenar por ' + nome; th.textContent = ''; th.appendChild(b);
      b.onclick = () => { const m = memoria.get(chaveDe(tb)); const dir = m && m.col === i && m.dir === 'asc' ? 'desc' : 'asc'; memoria.set(chaveDe(tb), { col: i, dir }); ordenar(tb, i, dir); paginar(tb, 0); };
    });
    tb.__linhas = linhas;
    const m = memoria.get(chaveDe(tb)); if (m) ordenar(tb, m.col, m.dir);
    paginar(tb, 0);
  }
  function ordenar(tb, col, dir) {
    const ths = [...tb.tHead.rows[0].cells]; ths.forEach((th, i) => th.hasAttribute('aria-sort') && th.setAttribute('aria-sort', i === col ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'));
    const lin = tb.__linhas.map((l, i) => { const c = l.cells[col], o = c && c.dataset.ordem; return { l, i, v: o !== undefined ? (o !== '' && !isNaN(+o) ? { k: 0, v: +o } : { k: 2, v: String(o).toLowerCase() }) : valor(texto(c)) }; });
    lin.sort((a, b) => (a.v.k - b.v.k) || (a.v.v < b.v.v ? -1 : a.v.v > b.v.v ? 1 : a.i - b.i) * (dir === 'asc' ? 1 : -1));
    tb.__linhas = lin.map(x => x.l); const corpo = tb.tBodies[0]; tb.__linhas.forEach(l => corpo.appendChild(l));
  }
  function paginar(tb, pag) {
    const total = tb.__linhas.length; let pe = tb.__pager;
    if (total <= LIMITE) { tb.__linhas.forEach(l => { l.hidden = false; }); if (pe) pe.remove(); tb.__pager = null; return; }
    const paginas = Math.ceil(total / POR_PAG); pag = Math.max(0, Math.min(pag, paginas - 1)); tb.__pag = pag;
    tb.__linhas.forEach((l, i) => { l.hidden = Math.floor(i / POR_PAG) !== pag; });
    if (!pe) { pe = document.createElement('nav'); pe.className = 'lgtab-pag'; pe.setAttribute('aria-label', 'Páginas da tabela'); const alvo = tb.closest('.lgt-tabela-wrap') || tb; alvo.insertAdjacentElement('afterend', pe); tb.__pager = pe; }
    const ini = pag * POR_PAG + 1, fim = Math.min(total, ini + POR_PAG - 1);
    pe.innerHTML = `<span aria-live="polite">Mostrando <b>${ini}–${fim}</b> de <b>${total}</b></span><span class="lgtab-pbt"><button type="button" ${pag ? '' : 'disabled'} data-p="${pag - 1}">Anterior</button><span>Página ${pag + 1} de ${paginas}</span><button type="button" ${pag < paginas - 1 ? '' : 'disabled'} data-p="${pag + 1}">Próxima</button></span>`;
    pe.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { paginar(tb, +b.dataset.p); tb.scrollIntoView({ block: 'nearest' }); });
  }
  let t = 0; const varrer = () => { t = 0; document.querySelectorAll('table.lgt-tabela, table.docket').forEach(aplicar); };
  const agendar = () => { if (!t) t = setTimeout(varrer, 150); };
  const iniciar = () => { const alvo = document.getElementById('app') || document.body; new MutationObserver(agendar).observe(alvo, { childList: true, subtree: true }); varrer(); };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', iniciar) : iniciar();

  const css = document.createElement('style'); css.id = 'lgtab-css'; css.textContent = `
    table.lgtab thead th{position:sticky;top:0;z-index:1;background:var(--ds-superficie-2,#f6f7f9)}
    table.lgtab th.lgtab-ord{padding:0!important}
    .lgtab-bt{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;padding:9px 10px;cursor:pointer;font:inherit;font-weight:650;color:inherit}
    .lgtab-bt:hover{background:rgba(127,127,127,.08)}
    .lgtab-bt:focus-visible{outline:2px solid var(--ds-foco,#2f6bff);outline-offset:-2px}
    .lgtab-bt svg{width:14px;height:14px;flex:none;fill:none;stroke:currentColor;stroke-width:2;opacity:.35}
    th[aria-sort=ascending] .lgtab-bt svg,th[aria-sort=descending] .lgtab-bt svg{opacity:1;color:var(--ds-acento,#1d4f91)}
    th[aria-sort=ascending] .lgtab-bt svg path{d:path("m8 10 4-4 4 4")}
    th[aria-sort=descending] .lgtab-bt svg path{d:path("m8 14 4 4 4-4")}
    table.lgtab tbody tr:hover td{background:rgba(127,127,127,.05)}
    .lgtab-pag{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin:8px 2px 0;font-size:13px;color:var(--ds-texto-2,#475467)}
    .lgtab-pbt{display:flex;align-items:center;gap:8px}
    .lgtab-pbt button{min-height:32px;padding:0 12px;border-radius:8px;border:1px solid var(--ds-borda,#d0d5dd);background:var(--ds-superficie,#fff);color:inherit;font:inherit;font-weight:600;cursor:pointer}
    .lgtab-pbt button:disabled{opacity:.45;cursor:not-allowed}
    .lgkpi-faixa{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 0 12px;padding:10px 14px;border-radius:10px;border:1px solid var(--lg28-stroke,#d0d5dd);background:var(--lg28-panel,#f8fafc);font-size:13.5px}
    .lgkpi-faixa .lgt-btn{margin-left:auto;min-height:32px}
    .lgvr-kpis button{cursor:pointer;text-align:left;font:inherit}
    .lgvr-kpis button:focus-visible{outline:2px solid var(--ds-foco,#2f6bff);outline-offset:2px}
    /* contraste WCAG 2.2 AA (4,5:1 para texto pequeno), medido no refino v4; só cores, mesma aparência */
    .lgv31-tool .lgv31-badge{background:#c0392b!important}
    #lgv10-count{background:#c8283f!important}
    html[data-lgv31-layout="simples"] .lgvs-num{background:#d69e2e!important;color:#111!important}
    .lgpl-ok{color:#17804a!important}
    [data-theme=dark] .lgpl-ok{color:#4ed58f!important}
    /* tema claro: cores pensadas para o fundo escuro ficavam abaixo de 4,5:1 (auditoria de 24/12/2026) */
    html[data-lgv31-layout="simples"] .lgpl-trilho li.feito b{background:#17804a!important;border-color:#17804a!important}
    html[data-lgv31-layout="simples"] .lgpl-placar .sim b,html[data-lgv31-layout="simples"] .lgpl-votos .v-sim span{color:#17804a!important}
    html[data-lgv31-layout="simples"] .lgpl-placar .nao b,html[data-lgv31-layout="simples"] .lgpl-votos .v-nao span{color:#c0392b!important}
    html[data-lgv31-layout="simples"] .lgpl-placar .abs b{color:#3f4bb8!important}html[data-lgv31-layout="simples"] .lgpl-placar .falta b{color:#8a5a00!important}
    html[data-lgv31-layout="simples"] .lgt-st.pub{color:#137a46!important}
    html[data-lgv31-layout="simples"] .lgpl-q.ok{color:#137a46!important}
    .lgpl-lista li.on .lgpl-av,.lgpl-bv.b-sim.on,.lgpl-trilho li.feito b{background:#17804a!important;border-color:#17804a!important;color:#fff!important}
    html[data-lgv31-layout="simples"] .lgpl-lista b small,html[data-lgv31-layout="simples"] .lgpl-q.meio,html[data-lgv31-layout="simples"] .lgpl-kicker{color:#8a5a00!important}
    html[data-lgv31-layout="moderno"] .lgpl-ok{color:#5fe0a0!important}
    html[data-lgv31-layout="simples"] .lgt-mini.perigo{color:#b42318!important;border-color:#e3a5a5!important}
    html[data-lgv31-layout="simples"] .lgsc-selo{color:#7a5806!important}
    html[data-lgv31-layout="simples"] .api-pill.offline{color:#b42318!important}
    /* Mensagens e Relatórios de emendas: 14 px de sobra invisível abriam rolagem lateral; clip não cria área de rolagem (sticky continua) */
    #app.app{overflow-x:clip}
    /* alvo de toque mínimo 24×24 px (WCAG 2.2, critério 2.5.8) */
    .lg27-panel-title button{min-height:28px;padding:4px 8px!important;border-radius:6px}
    #lgv31-burger{min-width:40px!important}
    #lg28-calendar button[aria-label]{min-width:28px;min-height:28px}
    /* com zoom alto (pouca altura), os botões da janela ficam lado a lado e sobra espaço para o formulário */
    @media (max-height:480px){#lgt-modal-box .lgt-modal-rod{flex-direction:row!important;flex-wrap:wrap}#lgt-modal-box .lgt-modal-rod>.lgt-btn{flex:1 1 0;min-height:40px}}
    @media print{.lgtab-pag{display:none}table.lgtab tbody tr[hidden]{display:table-row!important}.lgtab-bt svg{display:none}}`;
  document.head.appendChild(css);
})();
