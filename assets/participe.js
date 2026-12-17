/* =====================================================================
   Site — participação e dados abertos (dezembro de 2026)
   · participe.html: enquetes (um voto por internet), formulários dinâmicos, perguntas frequentes
     e cadastro para receber notícias por e-mail (com aceite, LGPD) — o conteúdo vem do painel
     (Site › Enquetes, formulários e perguntas · chave lgs_site_participe_v1).
   · emendas.html: emendas impositivas liberadas para o site, com filtros, gráfico e planilha;
     a ficha do vereador (vereador.html) ganha a lista das emendas dele.
   · Estatística de acesso: cada página conta uma visita no servidor (sem guardar IP).
   ===================================================================== */
(function () {
  const lsj = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const lss = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const N = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const dBR = iso => iso ? new Date(String(iso).length === 10 ? iso + 'T12:00' : iso).toLocaleDateString('pt-BR') : '';
  const brl = v => (+v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const servidor = /^https?:$/.test(location.protocol);
  const trilha = (...l) => `<nav class="trilha" aria-label="Você está em"><a href="index.html">Início</a>${l.map(x => `<span aria-hidden="true">›</span>${x}`).join('')}</nav>`;
  async function enviar(chave, item) {
    try {
      const r = await fetch('/api/publico/enviar', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-LG': '1' }, body: JSON.stringify({ chave, itens: [item] }) });
      const d = await r.json().catch(() => ({})); return r.ok && d.ok ? '' : (d.erro || 'Não foi possível enviar agora. Tente de novo.');
    } catch (e) { return 'Sem conexão. Tente de novo em instantes.'; }
  }

  /* ================= estatística de acesso ================= */
  if (servidor && !/\/painel\//.test(location.pathname)) {
    try { fetch('/api/publico/visita', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-LG': '1' }, body: JSON.stringify({ pagina: location.pathname.split('/').pop() || 'index.html' }) }).catch(() => { }); } catch (e) { }
  }

  /* ================= participe.html ================= */
  const VOTEI = 'lgsite_votei_v1';
  function participe() {
    const app = document.getElementById('part-app'); if (!app) return;
    const P = lsj('lgs_site_participe_v1', {}) || {}, enq = P.enquetes || [], forms = P.formularios || [], faq = P.faq || [], news = P.news || {};
    const abas = [['enquetes', 'Enquetes', enq.length], ['formularios', 'Formulários', forms.length], ['faq', 'Perguntas frequentes', faq.length], ['noticias', 'Receber notícias', news.ativo ? 1 : 0]].filter(a => a[2]);
    const fId = new URLSearchParams(location.search).get('f');
    let aba = fId ? 'formularios' : (abas.find(a => '#' + a[0] === location.hash) || abas[0] || [''])[0];
    document.title = 'Participe — ' + ((typeof CONFIG !== 'undefined' && CONFIG.nome) || 'Câmara Municipal');
    const desenhar = () => {
      app.innerHTML = `<div class="cab-pag"><div class="wrap">${trilha('Participe')}<h1>Participe</h1><p class="sub">Dê sua opinião, responda formulários da Câmara, tire dúvidas e receba as notícias por e-mail.</p></div></div>
      <div class="wrap conteudo">${abas.length ? `<div class="part-abas" role="tablist">${abas.map(([k, n]) => `<button type="button" role="tab" aria-selected="${aba === k}" data-aba="${k}">${n}</button>`).join('')}</div>
      <div class="part-corpo" role="tabpanel">${aba === 'enquetes' ? telaEnquetes(enq) : aba === 'formularios' ? telaForms(forms, fId) : aba === 'faq' ? telaFaq(faq) : aba === 'noticias' ? telaNews(news) : ''}</div>`
        : '<p>No momento não há enquetes nem formulários abertos. Volte em breve.</p><p class="acoes"><a class="btn" href="fale-conosco.html">Fale com a Câmara</a> <a class="btn btn-sec" href="ouvidoria.html">Ouvidoria</a></p>'}</div>`;
      app.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => { aba = b.dataset.aba; history.replaceState(null, '', '#' + aba); desenhar(); app.querySelector('[aria-selected=true]').focus(); });
      ligar(app, P);
    };
    window.lgsitePart = desenhar; desenhar();
    addEventListener('hashchange', () => { const a = abas.find(x => '#' + x[0] === location.hash); if (a && a[0] !== aba) { aba = a[0]; desenhar(); } });
  }
  function resultado(e) {
    const t = (lsj('lgsite_votos_v1', {}) || {})[e.id] || {}, total = Object.values(t).reduce((a, b) => a + b, 0);
    return `<ul class="part-res" aria-label="Resultado parcial">${(e.opcoes || []).map(o => { const n = t[o.id] || 0, pc = total ? Math.round(n / total * 100) : 0; return `<li><span>${E(o.texto)}</span><b>${pc}%</b><i style="width:${pc}%" aria-hidden="true"></i><small>${n} voto(s)</small></li>`; }).join('')}</ul><p class="part-nota">${total} voto(s) até agora. Enquete de opinião, sem valor estatístico.</p>`;
  }
  function telaEnquetes(enq) {
    const votei = lsj(VOTEI, {});
    return enq.map(e => {
      const ver = e.encerrada || votei[e.id] || e.mostrar === 'sempre';
      const podeVerRes = e.encerrada ? true : e.mostrar === 'nunca' ? false : ver;
      return `<article class="part-card" id="enq-${E(e.id)}"><h2>${E(e.pergunta)}</h2>${e.descricao ? `<p>${E(e.descricao)}</p>` : ''}<p class="part-nota">${e.encerrada ? 'Encerrada em ' + dBR(e.fim) : e.fim ? 'Aberta até ' + dBR(e.fim) : 'Aberta'}</p>
        ${!e.encerrada && !votei[e.id] ? `<form class="part-enq" data-enq="${E(e.id)}"><fieldset><legend class="sr">${E(e.pergunta)}</legend>${(e.opcoes || []).map(o => `<label class="part-op"><input type="radio" name="op" value="${E(o.id)}" required> ${E(o.texto)}</label>`).join('')}</fieldset><button class="btn" type="submit">Votar</button><p class="part-msg" role="status"></p></form>` : ''}
        ${votei[e.id] && !e.encerrada ? '<p class="part-ok">Seu voto foi registrado. Obrigado por participar.</p>' : ''}${podeVerRes ? resultado(e) : (votei[e.id] ? '<p class="part-nota">O resultado será divulgado ao final.</p>' : '')}</article>`;
    }).join('');
  }
  const campoHtml = (c, i) => {
    const id = `pf-${i}`, rq = c.obrig ? ' required' : '', rot = `<label for="${id}">${E(c.rotulo)}${c.obrig ? ' <span aria-hidden="true">*</span>' : ''}</label>${c.ajuda ? `<small>${E(c.ajuda)}</small>` : ''}`;
    if (c.tipo === 'textoLongo') return `<div class="part-campo">${rot}<textarea id="${id}" name="${E(c.id)}" rows="4" maxlength="4000"${rq}></textarea></div>`;
    if (c.tipo === 'opcoes') return `<div class="part-campo">${rot}<select id="${id}" name="${E(c.id)}"${rq}><option value="">Escolha…</option>${(c.opcoes || []).map(o => `<option>${E(o)}</option>`).join('')}</select></div>`;
    if (c.tipo === 'varias') return `<fieldset class="part-campo"><legend>${E(c.rotulo)}${c.obrig ? ' *' : ''}</legend>${(c.opcoes || []).map(o => `<label class="part-op"><input type="checkbox" name="${E(c.id)}" value="${E(o)}"> ${E(o)}</label>`).join('')}</fieldset>`;
    if (c.tipo === 'simnao') return `<fieldset class="part-campo"><legend>${E(c.rotulo)}${c.obrig ? ' *' : ''}</legend><label class="part-op"><input type="radio" name="${E(c.id)}" value="Sim"${rq}> Sim</label><label class="part-op"><input type="radio" name="${E(c.id)}" value="Não"> Não</label></fieldset>`;
    const tp = { email: 'email', telefone: 'tel', numero: 'number', data: 'date' }[c.tipo] || 'text';
    return `<div class="part-campo">${rot}<input id="${id}" type="${tp}" name="${E(c.id)}" maxlength="400"${rq}${c.tipo === 'email' ? ' autocomplete="email"' : c.tipo === 'telefone' ? ' autocomplete="tel"' : ''}></div>`;
  };
  function telaForms(forms, fId) {
    const f = forms.find(x => x.id === fId);
    if (!f) return `<div class="part-lista">${forms.map(x => `<a class="part-card part-link" href="participe.html?f=${encodeURIComponent(x.id)}"><h2>${E(x.titulo)}</h2>${x.descricao ? `<p>${E(x.descricao)}</p>` : ''}${x.fim ? `<p class="part-nota">Aberto até ${dBR(x.fim)}</p>` : ''}</a>`).join('')}</div>`;
    return `<article class="part-card"><p><a href="participe.html#formularios">‹ Todos os formulários</a></p><h2>${E(f.titulo)}</h2>${f.descricao ? `<p>${E(f.descricao)}</p>` : ''}
      <form class="part-form" data-form="${E(f.id)}" novalidate>${(f.campos || []).map(campoHtml).join('')}
      <p class="part-nota">Os dados enviados são usados só para a finalidade deste formulário, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018). <a href="pagina.html?p=lgpd">Saiba mais</a>.</p>
      <button class="btn" type="submit">Enviar resposta</button><p class="part-msg" role="status" aria-live="polite"></p></form></article>`;
  }
  function telaFaq(faq) {
    const temas = [...new Set(faq.map(x => x.tema).filter(Boolean))];
    return `<label class="part-busca"><span class="sr">Buscar nas perguntas</span><input type="search" id="part-faq-q" placeholder="Buscar nas perguntas…"></label>
      <div id="part-faq">${(temas.length ? temas : ['']).map(t => `<section>${t ? `<h2>${E(t)}</h2>` : ''}<div class="faq">${faq.filter(x => (x.tema || '') === t || (!temas.length)).sort((a, b) => (a.ordem || 0) - (b.ordem || 0)).map(x => `<details data-q="${E(N(x.pergunta + ' ' + x.resposta))}"><summary>${E(x.pergunta)}</summary><p>${E(x.resposta).replace(/\n/g, '<br>')}</p></details>`).join('')}</div></section>`).join('')}</div>
      <p class="acoes"><a class="btn" href="fale-conosco.html">Não encontrou? Fale conosco</a></p>`;
  }
  function telaNews(n) {
    return `<article class="part-card"><h2>Receber as notícias da Câmara por e-mail</h2><p>${E(n.texto || 'Cadastre seu e-mail para receber as notícias, pautas e resultados das sessões.')}</p>
      <form class="part-news" novalidate><div class="part-campo"><label for="pn-email">E-mail *</label><input id="pn-email" type="email" name="email" required autocomplete="email" value="${E(new URLSearchParams(location.search).get('email') || '')}"></div>
      <div class="part-campo"><label for="pn-nome">Nome (opcional)</label><input id="pn-nome" name="nome" maxlength="120" autocomplete="name"></div>
      ${(n.temas || []).length ? `<fieldset class="part-campo"><legend>Quero receber sobre</legend>${n.temas.map(t => `<label class="part-op"><input type="checkbox" name="tema" value="${E(t)}" checked> ${E(t)}</label>`).join('')}</fieldset>` : ''}
      <label class="part-op"><input type="checkbox" name="aceite" required> Concordo que a Câmara use este e-mail só para enviar as notícias. Posso cancelar quando quiser.</label>
      <div class="acoes"><button class="btn" type="submit">Cadastrar</button> <button class="btn btn-sec" type="button" data-sair>Não quero mais receber</button></div><p class="part-msg" role="status" aria-live="polite"></p></form></article>`;
  }
  function ligar(app, P) {
    app.querySelectorAll('.part-enq').forEach(fm => fm.onsubmit = async ev => {
      ev.preventDefault(); const op = fm.querySelector('input[name=op]:checked'), msg = fm.querySelector('.part-msg'); if (!op) { msg.textContent = 'Escolha uma opção.'; return; }
      const bt = fm.querySelector('button'); bt.disabled = true; const erro = await enviar('lgsite_votos_v1', { enquete: fm.dataset.enq, opcao: op.value });
      if (erro && !/Já registramos/.test(erro)) { msg.textContent = erro; bt.disabled = false; return; }
      const v = lsj(VOTEI, {}); v[fm.dataset.enq] = 1; lss(VOTEI, v);
      if (!erro) { const t = lsj('lgsite_votos_v1', {}) || {}; t[fm.dataset.enq] = t[fm.dataset.enq] || {}; t[fm.dataset.enq][op.value] = (t[fm.dataset.enq][op.value] || 0) + 1; lss('lgsite_votos_v1', t); }
      window.lgsitePart();
    });
    const fm = app.querySelector('.part-form'); if (fm) fm.onsubmit = async ev => {
      ev.preventDefault(); const msg = fm.querySelector('.part-msg'), f = (P.formularios || []).find(x => x.id === fm.dataset.form), resp = {};
      for (const c of f.campos || []) {
        const els = [...fm.querySelectorAll(`[name="${CSS.escape(c.id)}"]`)];
        const v = c.tipo === 'varias' ? els.filter(x => x.checked).map(x => x.value) : c.tipo === 'simnao' ? (els.find(x => x.checked) || {}).value || '' : (els[0] || {}).value.trim();
        if (c.obrig && (!v || !v.length)) { msg.textContent = `Preencha “${c.rotulo}”.`; (els[0] || {}).focus && els[0].focus(); return; }
        if (v && c.tipo === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { msg.textContent = `Confira o e-mail em “${c.rotulo}”.`; els[0].focus(); return; }
        resp[c.id] = v;
      }
      const bt = fm.querySelector('[type=submit]'); bt.disabled = true; msg.textContent = 'Enviando…';
      const erro = await enviar('lgsite_form_v1', { form: f.id, respostas: resp });
      if (erro) { msg.textContent = erro; bt.disabled = false; return; }
      fm.outerHTML = `<p class="part-ok" role="status">${E(f.agradecimento || 'Recebemos sua resposta. Obrigado por participar.')}</p>`;
    };
    const fn = app.querySelector('.part-news'); if (fn) {
      const ir = async sair => {
        const msg = fn.querySelector('.part-msg'), email = fn.email.value.trim(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { msg.textContent = 'Confira o e-mail.'; fn.email.focus(); return; }
        if (!sair && !fn.aceite.checked) { msg.textContent = 'Marque que concorda com o uso do e-mail para este fim.'; fn.aceite.focus(); return; }
        msg.textContent = 'Enviando…';
        const erro = await enviar('lgsite_news_v1', sair ? { email, acao: 'sair' } : { email, nome: fn.nome.value.trim(), temas: [...fn.querySelectorAll('[name=tema]:checked')].map(x => x.value), aceite: true });
        msg.textContent = erro || (sair ? 'Pronto: este e-mail não receberá mais as notícias.' : 'Cadastro feito. Você passará a receber as notícias neste e-mail.');
      };
      fn.onsubmit = ev => { ev.preventDefault(); ir(false); }; fn.querySelector('[data-sair]').onclick = () => ir(true);
    }
    const q = app.querySelector('#part-faq-q'); if (q) q.oninput = () => { const t = N(q.value); app.querySelectorAll('#part-faq details').forEach(d => { d.hidden = t && !d.dataset.q.includes(t); if (t && !d.hidden) d.open = true; }); };
  }

  /* ================= emendas impositivas (emendas.html e ficha do vereador) ================= */
  const vers = () => (lsj('lgv_camara_v1', {}) || {}).vereadores || [];
  const nomeVer = id => (vers().find(v => v.id === id) || {}).nome || id;
  const tipos = d => Object.fromEntries((d.tipos || []).map(t => [t.id, t]));
  window.lgsiteEmendasCSV = lista => {
    const d = lsj('lgei_v1', {}) || {}, T = tipos(d);
    const l = [['Número', 'Autores', 'Tipo', 'Valor', 'Entidade', 'CNPJ', 'Objeto', 'Matéria']].concat(lista.map(e => [`${e.numero}/${e.ano}`, (e.autores || []).map(nomeVer).join(' e '), (T[e.tipo] || {}).titulo || e.tipo, String(e.valor).replace('.', ','), e.entidade, e.cnpj || '', e.objeto || '', (e.vinculo || {}).numero || '']));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + l.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n')], { type: 'text/csv' })); a.download = 'emendas-impositivas.csv'; a.click();
  };
  const barras = (pares, rot) => { const max = Math.max(1, ...pares.map(p => p[1])); return `<div class="em-barras" role="img" aria-label="${E(rot)}">${pares.map(([n, v]) => `<div class="em-barra"><span>${E(n)}</span><i style="width:${Math.max(2, v / max * 100)}%"></i><b>${brl(v)}</b></div>`).join('')}</div>`; };
  function emendas() {
    const app = document.getElementById('emendas-app'); if (!app) return;
    const d = lsj('lgei_v1', {}) || {}, T = tipos(d), todas = (d.emendas || []).slice().sort((a, b) => b.ano - a.ano || b.numero - a.numero);
    const anos = [...new Set(todas.map(e => e.ano))].sort().reverse();
    const P = new URLSearchParams(location.search);
    const f = { ano: P.get('ano') || anos[0] || '', ver: P.get('vereador') || '', tipo: P.get('tipo') || '', q: '' };
    const desenhar = () => {
      const lista = todas.filter(e => (!f.ano || String(e.ano) === String(f.ano)) && (!f.ver || (e.autores || []).includes(f.ver)) && (!f.tipo || e.tipo === f.tipo) && (!f.q || N(`${e.entidade} ${e.objeto} ${e.cnpj}`).includes(N(f.q))));
      const valorDe = (e, vid) => vid ? (e.divisao || {})[vid] ?? (e.valor / (e.autores || [1]).length) : e.valor;
      const porVer = vers().map(v => [v.nome, lista.reduce((s, e) => s + ((e.autores || []).includes(v.id) ? +valorDe(e, v.id) || 0 : 0), 0)]).filter(p => p[1]).sort((a, b) => b[1] - a[1]);
      const porTipo = Object.values(lista.reduce((m, e) => { const t = (T[e.tipo] || {}).titulo || 'Outros'; m[t] = m[t] || [t, 0]; m[t][1] += +e.valor || 0; return m; }, {})).sort((a, b) => b[1] - a[1]);
      const total = lista.reduce((s, e) => s + (+e.valor || 0), 0), cfg = (d.config || []).find(c => String(c.ano) === String(f.ano));
      app.innerHTML = `<div class="cab-pag"><div class="wrap">${trilha('<a href="transparencia.html">Transparência</a>', 'Emendas impositivas')}<h1>Emendas impositivas</h1><p class="sub">Recursos do orçamento que cada vereador indica para entidades e serviços do município.</p></div></div>
      <div class="wrap conteudo"><form class="em-filtros" aria-label="Filtrar emendas">
        <label>Ano<select name="ano">${anos.map(a => `<option ${String(a) === String(f.ano) ? 'selected' : ''}>${a}</option>`).join('') || '<option value="">—</option>'}</select></label>
        <label>Vereador<select name="ver"><option value="">Todos</option>${vers().map(v => `<option value="${E(v.id)}" ${f.ver === v.id ? 'selected' : ''}>${E(v.nome)}</option>`).join('')}</select></label>
        <label>Área<select name="tipo"><option value="">Todas</option>${(d.tipos || []).map(t => `<option value="${E(t.id)}" ${f.tipo === t.id ? 'selected' : ''}>${E(t.titulo)}</option>`).join('')}</select></label>
        <label>Entidade ou objeto<input type="search" name="q" value="${E(f.q)}" placeholder="Buscar…"></label></form>
      <div class="em-resumo"><div><b>${lista.length}</b><span>emenda(s)</span></div><div><b>${brl(total)}</b><span>indicados</span></div>${cfg && cfg.total ? `<div><b>${brl(cfg.total)}</b><span>previstos para ${E(cfg.ano)}</span></div>` : ''}</div>
      ${lista.length ? `<div class="em-graficos"><section><h2>Por vereador</h2>${barras(porVer, 'Valor indicado por vereador')}</section><section><h2>Por área</h2>${barras(porTipo, 'Valor indicado por área')}</section></div>
      <div class="tabela-rolagem"><table class="tabela em-tab"><caption class="sr">Emendas impositivas</caption><thead><tr><th>Nº</th><th>Autoria</th><th>Área</th><th>Entidade</th><th>Objeto</th><th style="text-align:right">Valor</th></tr></thead><tbody>
        ${lista.map(e => `<tr><td>${e.numero}/${e.ano}${e.vinculo && e.vinculo.pid ? `<br><a href="proposituras.html?id=${encodeURIComponent(e.vinculo.pid)}">${E(e.vinculo.numero)}</a>` : ''}</td><td>${(e.autores || []).map(nomeVer).map(E).join(' e ')}${e.conjunta ? '<br><small>conjunta</small>' : ''}</td><td>${E((T[e.tipo] || {}).titulo || '')}</td><td>${E(e.entidade)}${e.cnpj ? `<br><small>CNPJ ${E(e.cnpj)}</small>` : ''}</td><td>${E(e.objeto || '')}</td><td style="text-align:right;white-space:nowrap">${brl(e.valor)}</td></tr>`).join('')}</tbody></table></div>
      <p class="acoes"><button class="btn btn-sec" type="button" id="em-csv">Baixar planilha (CSV)</button></p>` : '<p>Nenhuma emenda publicada com esses filtros.</p>'}
      <p class="part-nota">Aparecem aqui as emendas que a Câmara liberou para o site. Os valores e regras vêm da Lei Orçamentária e da Lei Orgânica do município.</p></div>`;
      app.querySelector('.em-filtros').oninput = ev => { const fm = ev.currentTarget; f.ano = fm.ano.value; f.ver = fm.ver.value; f.tipo = fm.tipo.value; f.q = fm.q.value; const foco = ev.target.name; desenhar(); const el = app.querySelector(`[name=${foco}]`); if (el) { el.focus(); if (el.type === 'search') el.setSelectionRange(el.value.length, el.value.length); } };
      const b = app.querySelector('#em-csv'); if (b) b.onclick = () => lgsiteEmendasCSV(lista);
    };
    document.title = 'Emendas impositivas — ' + ((typeof CONFIG !== 'undefined' && CONFIG.nome) || 'Câmara Municipal');
    desenhar();
  }
  function fichaVereador() {
    const el = document.getElementById('ficha'); if (!el || !el.children.length || el.querySelector('.em-ver')) return;
    const id = new URLSearchParams(location.search).get('id'), titulo = (document.getElementById('titulo-pagina') || {}).textContent || '';
    const v = vers().find(x => String(x.id).replace(/^v/, '') === String(id) || N(x.nome) === N(titulo)); if (!v) return;
    const d = lsj('lgei_v1', {}) || {}, T = tipos(d), minhas = (d.emendas || []).filter(e => (e.autores || []).includes(v.id)); if (!minhas.length) return;
    const total = minhas.reduce((s, e) => s + (+((e.divisao || {})[v.id] ?? e.valor) || 0), 0);
    el.lastElementChild.insertAdjacentHTML('beforeend', `<section class="em-ver"><h3 style="margin:26px 0 8px">Emendas impositivas</h3><p>${minhas.length} emenda(s) · ${brl(total)} indicados.</p>
      <ul class="em-ver-lista">${minhas.slice(0, 8).map(e => `<li><b>${e.numero}/${e.ano}</b> · ${E((T[e.tipo] || {}).titulo || '')} · ${E(e.entidade)} · ${brl((e.divisao || {})[v.id] ?? e.valor)}</li>`).join('')}</ul>
      <p><a href="emendas.html?vereador=${encodeURIComponent(v.id)}">Ver todas as emendas e o gráfico</a></p></section>`);
  }

  /* ================= transmissão própria ao vivo (Amazon IVS; o servidor só responde "no ar" se estiver ligada) ================= */
  async function aoVivo() {
    const pg = location.pathname.split('/').pop() || 'index.html';
    if (!servidor || !(pg === 'index.html' || pg === 'video.html' || (pg === 'pagina.html' && new URLSearchParams(location.search).get('p') === 'tv'))) return;
    let d; try { d = await (await fetch('/api/publico/aovivo', { headers: { 'X-LG': '1' } })).json(); } catch (e) { return; }
    if (!d || !d.aoVivo || !d.player || !/^https:\/\/[\w.-]+\.live-video\.net\//.test(d.player)) return;
    const main = document.getElementById('conteudo'); if (!main || document.getElementById('av-faixa')) return;
    main.insertAdjacentHTML('afterbegin', `<section id="av-faixa" class="av-faixa" aria-label="Transmissão ao vivo"><div class="wrap"><h2><span class="av-ponto" aria-hidden="true"></span> Ao vivo agora</h2>
      <video id="av-video" controls playsinline muted autoplay aria-label="Transmissão ao vivo da Câmara"></video><p class="part-nota">Transmissão da Câmara Municipal. O som começa desligado: toque no alto-falante do player.</p></div></section>`);
    const v = document.getElementById('av-video');
    if (v.canPlayType('application/vnd.apple.mpegurl')) { v.src = d.player; return; }
    const sc = document.createElement('script'); sc.src = 'https://player.live-video.net/1.57.0/amazon-ivs-player.min.js';
    sc.onload = () => { try { if (!IVSPlayer.isPlayerSupported) throw 0; const pl = IVSPlayer.create(); pl.attachHTMLVideoElement(v); pl.load(d.player); pl.play(); } catch (e) { v.insertAdjacentHTML('afterend', `<p><a href="${E(d.player)}">Abrir a transmissão em outro programa</a></p>`); } };
    document.head.appendChild(sc);
  }

  /* ================= estilos ================= */
  const css = document.createElement('style'); css.textContent = `
    .part-abas{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 20px;border-bottom:1px solid var(--borda,#d8dde3)}
    .part-abas button{border:0;background:none;padding:10px 14px;font:inherit;font-weight:600;color:inherit;opacity:.75;border-bottom:3px solid transparent;cursor:pointer}
    .part-abas button[aria-selected=true]{opacity:1;border-bottom-color:currentColor}
    .part-card{display:block;border:1px solid var(--borda,#d8dde3);border-radius:12px;padding:18px 20px;margin:0 0 16px;background:var(--fundo-card,transparent);color:inherit;text-decoration:none}
    .part-card h2{font-size:1.2rem;margin:0 0 6px}.part-link:hover{border-color:currentColor}
    .part-enq fieldset{border:0;padding:0;margin:0 0 12px}.part-op{display:flex;gap:8px;align-items:center;padding:6px 0;cursor:pointer}.part-op input{width:18px;height:18px}
    .part-campo{display:grid;gap:4px;margin:0 0 14px;border:0;padding:0}.part-campo label,.part-campo legend{font-weight:600}
    .part-campo input:not([type=checkbox]):not([type=radio]),.part-campo select,.part-campo textarea{font:inherit;padding:10px 12px;border:1px solid var(--borda,#b9c1ca);border-radius:8px;max-width:560px;width:100%;background:transparent;color:inherit}
    .part-campo small{opacity:.75}.part-nota{font-size:.9rem;opacity:.8}.part-msg{min-height:1.4em;font-weight:600}.part-ok{font-weight:600;color:#17703f}
    .part-res{list-style:none;padding:0;margin:12px 0 4px;display:grid;gap:10px}.part-res li{display:grid;grid-template-columns:1fr auto;gap:2px 10px;position:relative}
    .part-res i{grid-column:1/-1;height:10px;border-radius:5px;background:currentColor;opacity:.55;display:block}.part-res small{grid-column:1/-1;opacity:.7}
    .part-busca input{font:inherit;padding:10px 12px;border:1px solid var(--borda,#b9c1ca);border-radius:8px;width:100%;max-width:560px;margin:0 0 16px;background:transparent;color:inherit}
    .em-filtros{display:flex;flex-wrap:wrap;gap:12px;margin:0 0 18px}.em-filtros label{display:grid;gap:4px;font-weight:600;font-size:.92rem}
    .em-filtros select,.em-filtros input{font:inherit;font-weight:400;padding:9px 10px;border:1px solid var(--borda,#b9c1ca);border-radius:8px;min-width:170px;background:transparent;color:inherit}
    .em-resumo{display:flex;flex-wrap:wrap;gap:12px;margin:0 0 20px}.em-resumo div{border:1px solid var(--borda,#d8dde3);border-radius:10px;padding:12px 16px;display:grid}.em-resumo b{font-size:1.35rem}.em-resumo span{opacity:.8;font-size:.9rem}
    .em-graficos{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:20px;margin:0 0 22px}.em-graficos h2{font-size:1.05rem;margin:0 0 10px}
    .em-barras{display:grid;gap:8px}.em-barra{display:grid;grid-template-columns:minmax(110px,32%) 1fr auto;gap:10px;align-items:center;font-size:.92rem}
    .em-barra i{height:14px;border-radius:4px;background:var(--primario,#1f4e79);display:block}.em-barra b{white-space:nowrap}
    .em-tab td{vertical-align:top}.em-ver-lista{padding-left:18px}
    .av-faixa{background:#14181d;color:#fff;padding:18px 0 10px}.av-faixa h2{margin:0 0 10px;font-size:1.15rem;display:flex;gap:8px;align-items:center}.av-faixa video{width:100%;max-width:960px;aspect-ratio:16/9;background:#000;border-radius:10px;display:block}
    .av-ponto{width:10px;height:10px;border-radius:50%;background:#e5484d;display:inline-block}@media (prefers-reduced-motion:no-preference){.av-ponto{animation:avp 1.4s infinite}}@keyframes avp{50%{opacity:.35}}
    .sr{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}`;
  document.head.appendChild(css);

  const iniciar = () => { participe(); emendas(); setTimeout(fichaVereador, 300); aoVivo(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
  addEventListener('lgsync', ev => {
    const k = (ev.detail || {}).chaves || [], ocupado = document.activeElement && document.activeElement.closest && document.activeElement.closest('form');
    if (k.includes('lgei_v1') && document.getElementById('emendas-app') && !ocupado) emendas();
    if (k.includes('lgs_site_participe_v1') && document.getElementById('part-app') && window.lgsitePart && !ocupado) window.lgsitePart();
    if (k.includes('lgei_v1')) fichaVereador();
  });
})();
