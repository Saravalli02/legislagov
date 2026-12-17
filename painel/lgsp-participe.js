/* =====================================================================
   LegislaGov — SITE: PARTICIPAÇÃO E ESTATÍSTICAS (dezembro de 2026)
   · Enquetes (período, opções, quando mostrar o resultado; um voto por internet, conferido no servidor).
   · Formulários dinâmicos (campos de texto, e-mail, telefone, número, data, lista, várias opções, sim/não),
     respostas com exportação em planilha (CSV).
   · Perguntas frequentes (substituem as do site quando houver ao menos uma).
   · Cadastro para receber notícias por e-mail: texto, temas e lista de inscritos (CSV). O envio em massa
     depende do provedor de e-mail, que fica desligado até a Câmara contratar (ver Configurações › E-mail).
   · Estatísticas de acesso ao site (sem IP guardado): por dia, pessoas diferentes por dia, páginas mais vistas.
   Dados: lgs_site_participe_v1 (conteúdo), lgsite_votos_v1 (só o servidor grava), lgsite_form_v1, lgsite_news_v1.
   ===================================================================== */
(function () {
  const KEY = 'lgs_site_participe_v1';
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const UI = () => window.lgtUI;
  const ic = n => (window.lgv31Icon ? lgv31Icon(n) : '');
  const ler = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { UI().aviso('Não foi possível salvar.', 'erro'); return false; } };
  const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const dBR = iso => iso ? new Date(String(iso).length === 10 ? iso + 'T12:00' : String(iso).replace(/([+-]\d{2})(\d{2})$/, '$1:$2')).toLocaleDateString('pt-BR') : '—';
  const hoje = () => new Date().toISOString().slice(0, 10);
  const dados = () => { const d = ler(KEY, {}) || {}; d.enquetes = d.enquetes || []; d.formularios = d.formularios || []; d.faq = d.faq || []; d.news = d.news || { ativo: false, texto: '', temas: [] }; return d; };
  const noAr = x => x.ativo && (!x.inicio || x.inicio <= hoje()) && (!x.fim || x.fim >= hoje());
  const situ = x => !x.ativo ? ['Rascunho', 'cinza'] : x.inicio && x.inicio > hoje() ? ['Agendada', 'azul'] : x.fim && x.fim < hoje() ? ['Encerrada', 'cinza'] : ['No ar', 'verde'];
  const regra = t => `<p class="lgvr-regra">${ic('ajuda')}<span>${t}</span></p>`;
  const csv = (nome, linhas) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + linhas.map(l => l.map(c => `"${String(Array.isArray(c) ? c.join(', ') : c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n')], { type: 'text/csv' })); a.download = nome; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  const confirmar = (titulo, texto, ok) => window.lgConfirmar ? lgConfirmar({ titulo, texto, ok, perigo: true }) : Promise.resolve(confirm(texto));

  function criarView() {
    const main = document.querySelector('#app main') || document.querySelector('main'); if (!main || $('#view-lgsp')) return;
    main.insertAdjacentHTML('beforeend', '<section class="view lgt lgvr lgsp" id="view-lgsp" style="display:none"></section>');
    const nav = document.querySelector('aside.sidebar nav.primary-nav') || document.querySelector('aside.sidebar');
    const b = document.createElement('button'); b.className = 'nav-item'; b.dataset.nav = 'lgsp'; b.hidden = true; b.style.display = 'none'; nav.appendChild(b);
  }
  let tela = 'enquetes', formSel = '';
  window.lgspAbrir = function (t) { criarView(); tela = t || 'enquetes'; gotoShared('lgsp'); if (window.lgv31Mark) lgv31Mark(tela === 'estatisticas' ? 'siteEstat' : 'siteParticipe'); scrollTo(0, 0); desenhar(); };
  const ABAS = [['enquetes', 'Enquetes'], ['formularios', 'Formulários'], ['respostas', 'Respostas'], ['faq', 'Perguntas frequentes'], ['noticias', 'Notícias por e-mail']];
  function desenhar() {
    const el = $('#view-lgsp'); if (!el) return;
    if (tela === 'estatisticas') return estatisticas(el);
    el.innerHTML = `<div class="letterhead"><div><h1>Participação no site</h1><div class="date">Enquetes, formulários, perguntas frequentes e cadastro de notícias por e-mail</div></div>
      <div class="lgt-acoes"><a class="lgt-btn" href="/participe.html" target="_blank" rel="noopener">${ic('site')} Ver no site</a></div></div>
      <div class="lgf-abas" role="tablist">${ABAS.map(([k, n]) => `<button type="button" role="tab" aria-selected="${tela === k}" data-t="${k}">${n}</button>`).join('')}</div><div id="lgsp-corpo"></div>`;
    el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tela = b.dataset.t; desenhar(); $(`#view-lgsp [data-t=${tela}]`).focus(); });
    const c = $('#lgsp-corpo'); ({ enquetes: telaEnquetes, formularios: telaForms, respostas: telaRespostas, faq: telaFaq, noticias: telaNews })[tela](c);
  }

  /* ---------------- enquetes ---------------- */
  function telaEnquetes(c) {
    const d = dados(), votos = ler('lgsite_votos_v1', {}) || {};
    c.innerHTML = `<div class="lgt-acoes" style="margin:0 0 12px"><button class="lgt-btn primario" type="button" onclick="lgspEnquete()">Nova enquete</button></div>
      ${d.enquetes.length ? `<div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Pergunta</th><th>Período</th><th>Situação</th><th>Votos</th><th></th></tr></thead><tbody>${d.enquetes.map(e => {
        const t = (votos[e.id] || {}).t || {}, tot = Object.values(t).reduce((a, b) => a + b, 0), [s, cor] = situ(e);
        return `<tr><td><b>${esc(e.pergunta)}</b><br><small>${(e.opcoes || []).map(o => `${esc(o.texto)}: ${t[o.id] || 0}`).join(' · ')}</small></td><td>${dBR(e.inicio)} a ${e.fim ? dBR(e.fim) : 'sem fim'}</td><td><span class="lgsp-st ${cor}">${s}</span></td><td>${tot}</td>
          <td class="lgsp-ac"><button class="lgt-btn" type="button" onclick="lgspEnquete('${e.id}')">Editar</button><button class="lgt-btn" type="button" onclick="lgspExcluir('enquetes','${e.id}')">Excluir</button></td></tr>`;
      }).join('')}</tbody></table></div>` : '<div class="lgt-vazio"><b>Nenhuma enquete ainda.</b><p>Crie uma pergunta com opções; o cidadão vota no site (um voto por internet).</p></div>'}
      ${regra('Enquete é uma consulta de opinião, sem valor estatístico: o sistema aceita um voto por internet (endereço IP), sem pedir dados pessoais. Depois do primeiro voto, as opções não podem mais ser trocadas.')}`;
  }
  window.lgspEnquete = function (id) {
    const d = dados(), e = d.enquetes.find(x => x.id === id), votos = ((ler('lgsite_votos_v1', {}) || {})[id] || {}).t || {}, travada = Object.keys(votos).length > 0;
    UI().abrirModal(`<form class="lgt-form" id="lgsp-fe" novalidate><div class="lgt-modal-cab"><h2 id="lgt-modal-t">${e ? 'Editar enquete' : 'Nova enquete'}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgt-campos"><label class="cheio"><span>Pergunta *</span><input name="pergunta" required maxlength="200" value="${esc(e && e.pergunta)}"></label>
      <label class="cheio"><span>Explicação (opcional)</span><textarea name="descricao" rows="2" maxlength="600">${esc(e && e.descricao)}</textarea></label>
      <label class="cheio"><span>Opções * (uma por linha, de 2 a 10)</span><textarea name="opcoes" rows="4" ${travada ? 'readonly aria-describedby="lgsp-trav"' : ''}>${esc((e && e.opcoes || []).map(o => o.texto).join('\n'))}</textarea>${travada ? '<small id="lgsp-trav">Já há votos: as opções não podem mudar.</small>' : ''}</label>
      <label><span>Começa em</span><input type="date" name="inicio" value="${esc(e ? e.inicio : hoje())}"></label><label><span>Termina em</span><input type="date" name="fim" value="${esc(e && e.fim)}"></label>
      <label><span>Mostrar o resultado</span><select name="mostrar">${[['aposVoto', 'Depois que a pessoa vota'], ['sempre', 'Sempre'], ['nunca', 'Só depois de encerrada']].map(([k, n]) => `<option value="${k}" ${(e ? e.mostrar : 'aposVoto') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="lgsp-chk"><input type="checkbox" name="resultadoAposFim" ${!e || e.resultadoAposFim ? 'checked' : ''}> Manter o resultado no site depois de encerrada</label>
      <label class="lgsp-chk cheio"><input type="checkbox" name="ativo" ${!e || e.ativo ? 'checked' : ''}> Publicar no site (no período escolhido)</label></div>
      <p class="lgt-erro" role="alert"></p><div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="submit" class="lgt-btn primario">Salvar</button></div></form>`);
    const f = $('#lgsp-fe'); f.onsubmit = ev => {
      ev.preventDefault(); const er = f.querySelector('.lgt-erro'), ops = f.opcoes.value.split('\n').map(s => s.trim()).filter(Boolean);
      if (!f.pergunta.value.trim()) { er.textContent = 'Escreva a pergunta.'; f.pergunta.focus(); return; }
      if (ops.length < 2 || ops.length > 10) { er.textContent = 'Informe de 2 a 10 opções, uma por linha.'; f.opcoes.focus(); return; }
      if (f.fim.value && f.inicio.value && f.fim.value < f.inicio.value) { er.textContent = 'O fim não pode ser antes do começo.'; f.fim.focus(); return; }
      const x = { id: e ? e.id : uid('enq'), pergunta: f.pergunta.value.trim(), descricao: f.descricao.value.trim(), inicio: f.inicio.value, fim: f.fim.value, mostrar: f.mostrar.value, resultadoAposFim: f.resultadoAposFim.checked, ativo: f.ativo.checked,
        opcoes: travada ? e.opcoes : ops.map((t, i) => ({ id: (e && (e.opcoes || [])[i] && e.opcoes[i].texto === t) ? e.opcoes[i].id : 'o' + (i + 1) + Math.random().toString(36).slice(2, 5), texto: t })) };
      const d2 = dados(); d2.enquetes = e ? d2.enquetes.map(y => y.id === x.id ? x : y) : [x, ...d2.enquetes];
      if (gravar(KEY, d2)) { UI().fecharModal(); UI().aviso('Enquete salva.', 'ok'); try { registrarLog('Enquete do site', `${e ? 'Editou' : 'Criou'}: ${x.pergunta}`); } catch (z) { } desenhar(); }
    };
  };
  window.lgspExcluir = async function (lista, id) {
    const d = dados(), x = d[lista].find(y => y.id === id); if (!x) return;
    if (!(await confirmar('Excluir do site', `Excluir “${x.pergunta || x.titulo}”? Ela sai do site. As respostas e votos já recebidos continuam guardados.`, 'Excluir'))) return;
    d[lista] = d[lista].filter(y => y.id !== id); if (gravar(KEY, d)) { UI().aviso('Excluído.', 'ok'); try { registrarLog('Site', `Excluiu ${lista === 'faq' ? 'pergunta frequente' : lista.slice(0, -1)}: ${x.pergunta || x.titulo}`); } catch (z) { } desenhar(); }
  };

  /* ---------------- formulários ---------------- */
  const TIPOS = [['texto', 'Texto curto'], ['textoLongo', 'Texto longo'], ['email', 'E-mail'], ['telefone', 'Telefone'], ['numero', 'Número'], ['data', 'Data'], ['opcoes', 'Lista (escolhe uma)'], ['varias', 'Várias opções'], ['simnao', 'Sim ou não']];
  function telaForms(c) {
    const d = dados(), resp = ler('lgsite_form_v1', []) || [];
    c.innerHTML = `<div class="lgt-acoes" style="margin:0 0 12px"><button class="lgt-btn primario" type="button" onclick="lgspForm()">Novo formulário</button></div>
      ${d.formularios.length ? `<div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Formulário</th><th>Período</th><th>Situação</th><th>Respostas</th><th></th></tr></thead><tbody>${d.formularios.map(f => { const [s, cor] = situ(f); return `<tr><td><b>${esc(f.titulo)}</b><br><small>${(f.campos || []).length} campo(s) · endereço: participe.html?f=${esc(f.id)}</small></td><td>${dBR(f.inicio)} a ${f.fim ? dBR(f.fim) : 'sem fim'}</td><td><span class="lgsp-st ${cor}">${s}</span></td><td>${resp.filter(r => r.form === f.id).length}</td>
        <td class="lgsp-ac"><button class="lgt-btn" type="button" onclick="lgspForm('${f.id}')">Editar</button><button class="lgt-btn" type="button" onclick="lgspVerRespostas('${f.id}')">Respostas</button><button class="lgt-btn" type="button" onclick="lgspExcluir('formularios','${f.id}')">Excluir</button></td></tr>`; }).join('')}</tbody></table></div>`
      : '<div class="lgt-vazio"><b>Nenhum formulário ainda.</b><p>Monte inscrições, pesquisas e pedidos com os campos que precisar.</p></div>'}
      ${regra('Peça só os dados necessários para a finalidade (LGPD, art. 6º). As respostas ficam visíveis apenas para quem edita o site e para o administrador.')}`;
  }
  const linhaCampo = (cp = {}) => `<div class="lgsp-cp" data-id="${esc(cp.id || uid('c'))}"><input name="rot" placeholder="Pergunta ou rótulo" value="${esc(cp.rotulo)}" aria-label="Rótulo do campo" maxlength="160">
    <select name="tipo" aria-label="Tipo do campo">${TIPOS.map(([k, n]) => `<option value="${k}" ${cp.tipo === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <label class="lgsp-chk"><input type="checkbox" name="obrig" ${cp.obrig ? 'checked' : ''}> Obrigatório</label>
    <input name="ops" placeholder="Opções separadas por ;" value="${esc((cp.opcoes || []).join('; '))}" aria-label="Opções" ${['opcoes', 'varias'].includes(cp.tipo) ? '' : 'hidden'}>
    <span class="lgsp-cp-ac"><button type="button" class="lgt-btn" data-sobe aria-label="Subir campo">↑</button><button type="button" class="lgt-btn" data-tira aria-label="Remover campo">×</button></span></div>`;
  window.lgspForm = function (id) {
    const d = dados(), f0 = d.formularios.find(x => x.id === id);
    UI().abrirModal(`<form class="lgt-form lgsp-largo" id="lgsp-ff" novalidate><div class="lgt-modal-cab"><h2 id="lgt-modal-t">${f0 ? 'Editar formulário' : 'Novo formulário'}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgt-campos"><label class="cheio"><span>Título *</span><input name="titulo" required maxlength="160" value="${esc(f0 && f0.titulo)}"></label>
      <label class="cheio"><span>Explicação</span><textarea name="descricao" rows="2" maxlength="1500">${esc(f0 && f0.descricao)}</textarea></label>
      <fieldset class="cheio lgsp-campos"><legend>Campos</legend><div id="lgsp-cps">${(f0 ? f0.campos : [{ rotulo: 'Nome', tipo: 'texto', obrig: true }, { rotulo: 'E-mail', tipo: 'email', obrig: true }]).map(linhaCampo).join('')}</div>
        <button type="button" class="lgt-btn" id="lgsp-mais">Adicionar campo</button></fieldset>
      <label><span>Começa em</span><input type="date" name="inicio" value="${esc(f0 ? f0.inicio : hoje())}"></label><label><span>Termina em</span><input type="date" name="fim" value="${esc(f0 && f0.fim)}"></label>
      <label class="cheio"><span>Mensagem depois do envio</span><input name="agradecimento" maxlength="300" value="${esc(f0 ? f0.agradecimento : 'Recebemos sua resposta. Obrigado por participar.')}"></label>
      <label class="lgsp-chk"><input type="checkbox" name="umaVez" ${f0 && f0.umaVez ? 'checked' : ''}> Aceitar uma resposta por internet</label>
      <label class="lgsp-chk"><input type="checkbox" name="ativo" ${!f0 || f0.ativo ? 'checked' : ''}> Publicar no site (no período escolhido)</label></div>
      <p class="lgt-erro" role="alert"></p><div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="submit" class="lgt-btn primario">Salvar</button></div></form>`);
    const f = $('#lgsp-ff'), cps = $('#lgsp-cps');
    const ligarLinhas = () => cps.querySelectorAll('.lgsp-cp').forEach(l => {
      l.querySelector('[name=tipo]').onchange = ev => { l.querySelector('[name=ops]').hidden = !['opcoes', 'varias'].includes(ev.target.value); };
      l.querySelector('[data-tira]').onclick = () => { l.remove(); };
      l.querySelector('[data-sobe]').onclick = () => { if (l.previousElementSibling) cps.insertBefore(l, l.previousElementSibling); l.querySelector('[data-sobe]').focus(); };
    });
    ligarLinhas(); $('#lgsp-mais').onclick = () => { cps.insertAdjacentHTML('beforeend', linhaCampo()); ligarLinhas(); cps.lastElementChild.querySelector('[name=rot]').focus(); };
    f.onsubmit = ev => {
      ev.preventDefault(); const er = f.querySelector('.lgt-erro');
      if (!f.titulo.value.trim()) { er.textContent = 'Escreva o título.'; f.titulo.focus(); return; }
      const campos = [...cps.querySelectorAll('.lgsp-cp')].map(l => ({ id: l.dataset.id, rotulo: l.querySelector('[name=rot]').value.trim(), tipo: l.querySelector('[name=tipo]').value, obrig: l.querySelector('[name=obrig]').checked, opcoes: l.querySelector('[name=ops]').value.split(';').map(s => s.trim()).filter(Boolean) }));
      const vazio = campos.findIndex(x => !x.rotulo); if (vazio >= 0) { er.textContent = `O campo ${vazio + 1} está sem rótulo.`; cps.children[vazio].querySelector('[name=rot]').focus(); return; }
      const semOp = campos.findIndex(x => ['opcoes', 'varias'].includes(x.tipo) && x.opcoes.length < 2); if (semOp >= 0) { er.textContent = `Informe ao menos 2 opções no campo “${campos[semOp].rotulo}”.`; return; }
      if (!campos.length) { er.textContent = 'Adicione ao menos um campo.'; return; }
      const x = { id: f0 ? f0.id : uid('frm'), titulo: f.titulo.value.trim(), descricao: f.descricao.value.trim(), campos, inicio: f.inicio.value, fim: f.fim.value, agradecimento: f.agradecimento.value.trim(), umaVez: f.umaVez.checked, ativo: f.ativo.checked };
      const d2 = dados(); d2.formularios = f0 ? d2.formularios.map(y => y.id === x.id ? x : y) : [x, ...d2.formularios];
      if (gravar(KEY, d2)) { UI().fecharModal(); UI().aviso('Formulário salvo.', 'ok'); try { registrarLog('Formulário do site', `${f0 ? 'Editou' : 'Criou'}: ${x.titulo}`); } catch (z) { } desenhar(); }
    };
  };
  window.lgspVerRespostas = id => { formSel = id; tela = 'respostas'; desenhar(); };
  function telaRespostas(c) {
    const d = dados(), todas = ler('lgsite_form_v1', []) || [], fs = d.formularios;
    if (!formSel && fs.length) formSel = fs[0].id;
    const f = fs.find(x => x.id === formSel), lista = todas.filter(r => r.form === formSel).sort((a, b) => String(b.quando).localeCompare(String(a.quando)));
    c.innerHTML = `<div class="lgt-acoes" style="margin:0 0 12px;gap:10px;flex-wrap:wrap"><label class="lgpl-sel"><span class="lgt-rot">Formulário</span><select id="lgsp-fsel">${fs.map(x => `<option value="${x.id}" ${x.id === formSel ? 'selected' : ''}>${esc(x.titulo)}</option>`).join('') || '<option>—</option>'}</select></label>
      ${lista.length ? '<button class="lgt-btn" type="button" id="lgsp-csv">Baixar planilha (CSV)</button>' : ''}</div>
      ${!f ? '<div class="lgt-vazio"><b>Crie um formulário primeiro.</b></div>' : lista.length ? `<p class="lgpr-total">${lista.length} resposta(s)</p><div class="lgt-tabela-wrap lgsit-rolagem"><table class="lgt-tabela"><thead><tr><th>Recebida em</th>${f.campos.map(cp => `<th>${esc(cp.rotulo)}</th>`).join('')}<th></th></tr></thead><tbody>${lista.map(r => `<tr><td>${dBR(r.quando)}</td>${f.campos.map(cp => `<td>${esc([].concat(r.respostas[cp.id] ?? '').join(', '))}</td>`).join('')}<td><button class="lgt-btn" type="button" onclick="lgspTirarResp('${r.id}')">Excluir</button></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="lgt-vazio"><b>Nenhuma resposta ainda.</b></div>'}`;
    const s = $('#lgsp-fsel'); if (s) s.onchange = () => { formSel = s.value; desenhar(); };
    const b = $('#lgsp-csv'); if (b) b.onclick = () => { csv(`respostas-${(f.titulo || 'formulario').replace(/[^\w-]+/g, '-').toLowerCase()}.csv`, [['Recebida em', ...f.campos.map(x => x.rotulo)], ...lista.map(r => [dBR(r.quando), ...f.campos.map(x => r.respostas[x.id] ?? '')])]); try { registrarLog('Formulário do site', `Exportou respostas: ${f.titulo}`); } catch (z) { } };
  }
  window.lgspTirarResp = async id => {
    if (!(await confirmar('Excluir resposta', 'Excluir esta resposta? Ela não poderá ser recuperada pela tela.', 'Excluir'))) return;
    const l = (ler('lgsite_form_v1', []) || []).filter(r => r.id !== id); if (gravar('lgsite_form_v1', l)) { UI().aviso('Resposta excluída.', 'ok'); try { registrarLog('Formulário do site', 'Excluiu uma resposta'); } catch (z) { } desenhar(); }
  };

  /* ---------------- perguntas frequentes ---------------- */
  function telaFaq(c) {
    const d = dados(), l = d.faq.slice().sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
    c.innerHTML = `<div class="lgt-acoes" style="margin:0 0 12px"><button class="lgt-btn primario" type="button" onclick="lgspFaq()">Nova pergunta</button></div>
      ${l.length ? `<div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Ordem</th><th>Pergunta</th><th>Tema</th><th>No site</th><th></th></tr></thead><tbody>${l.map(x => `<tr><td>${x.ordem || 0}</td><td><b>${esc(x.pergunta)}</b><br><small>${esc(String(x.resposta || '').slice(0, 140))}${String(x.resposta || '').length > 140 ? '…' : ''}</small></td><td>${esc(x.tema || '—')}</td><td>${x.ativo !== false ? 'Sim' : 'Não'}</td>
        <td class="lgsp-ac"><button class="lgt-btn" type="button" onclick="lgspFaq('${x.id}')">Editar</button><button class="lgt-btn" type="button" onclick="lgspExcluir('faq','${x.id}')">Excluir</button></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="lgt-vazio"><b>Nenhuma pergunta cadastrada.</b><p>Enquanto não houver, o site mostra as perguntas padrão.</p></div>'}`;
  }
  window.lgspFaq = function (id) {
    const d = dados(), x0 = d.faq.find(x => x.id === id), temas = [...new Set(d.faq.map(x => x.tema).filter(Boolean))];
    UI().abrirModal(`<form class="lgt-form" id="lgsp-fq" novalidate><div class="lgt-modal-cab"><h2 id="lgt-modal-t">${x0 ? 'Editar pergunta' : 'Nova pergunta'}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgt-campos"><label class="cheio"><span>Pergunta *</span><input name="pergunta" required maxlength="200" value="${esc(x0 && x0.pergunta)}"></label>
      <label class="cheio"><span>Resposta *</span><textarea name="resposta" rows="5" maxlength="3000">${esc(x0 && x0.resposta)}</textarea></label>
      <label><span>Tema (agrupa no site)</span><input name="tema" list="lgsp-temas" maxlength="60" value="${esc(x0 && x0.tema)}"><datalist id="lgsp-temas">${temas.map(t => `<option value="${esc(t)}">`).join('')}</datalist></label>
      <label><span>Ordem</span><input type="number" name="ordem" min="0" max="999" value="${x0 ? x0.ordem || 0 : d.faq.length + 1}"></label>
      <label class="lgsp-chk cheio"><input type="checkbox" name="ativo" ${!x0 || x0.ativo !== false ? 'checked' : ''}> Mostrar no site</label></div>
      <p class="lgt-erro" role="alert"></p><div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="submit" class="lgt-btn primario">Salvar</button></div></form>`);
    const f = $('#lgsp-fq'); f.onsubmit = ev => {
      ev.preventDefault(); const er = f.querySelector('.lgt-erro');
      if (!f.pergunta.value.trim()) { er.textContent = 'Escreva a pergunta.'; f.pergunta.focus(); return; }
      if (!f.resposta.value.trim()) { er.textContent = 'Escreva a resposta.'; f.resposta.focus(); return; }
      const x = { id: x0 ? x0.id : uid('faq'), pergunta: f.pergunta.value.trim(), resposta: f.resposta.value.trim(), tema: f.tema.value.trim(), ordem: +f.ordem.value || 0, ativo: f.ativo.checked };
      const d2 = dados(); d2.faq = x0 ? d2.faq.map(y => y.id === x.id ? x : y) : [...d2.faq, x];
      if (gravar(KEY, d2)) { UI().fecharModal(); UI().aviso('Pergunta salva.', 'ok'); desenhar(); }
    };
  };

  /* ---------------- notícias por e-mail ---------------- */
  function telaNews(c) {
    const d = dados(), n = d.news, novos = ler('lgsite_news_v1', []) || [], ja = new Set(novos.map(r => r.email)), antigos = (ler('site_inscricoes', []) || []).filter(e => typeof e === 'string' && !ja.has(e.toLowerCase())).map(e => ({ email: e, nome: '', temas: [], desde: '', antigo: true }));
    const ins = novos.slice().sort((a, b) => String(b.desde).localeCompare(String(a.desde))).concat(antigos);
    c.innerHTML = `<form class="lgt-form lgsp-news" id="lgsp-nw" novalidate><div class="lgt-campos">
      <label class="lgsp-chk cheio"><input type="checkbox" name="ativo" ${n.ativo ? 'checked' : ''}> Mostrar o cadastro no site</label>
      <label class="cheio"><span>Texto do convite</span><input name="texto" maxlength="300" value="${esc(n.texto || 'Cadastre seu e-mail para receber as notícias, pautas e resultados das sessões.')}"></label>
      <label class="cheio"><span>Temas que a pessoa pode escolher (separados por ;)</span><input name="temas" maxlength="600" value="${esc((n.temas || ['Notícias', 'Pautas das sessões', 'Resultados das votações']).join('; '))}"></label></div>
      <div class="lgt-acoes"><button class="lgt-btn primario" type="submit">Salvar</button></div></form>
      <h2 class="lgsp-h2">Inscritos (${ins.length})</h2>
      ${ins.length ? `<div class="lgt-acoes" style="margin:0 0 10px"><button class="lgt-btn" type="button" id="lgsp-ncsv">Baixar lista (CSV)</button></div><div class="lgt-tabela-wrap lgsit-rolagem"><table class="lgt-tabela"><thead><tr><th>E-mail</th><th>Nome</th><th>Temas</th><th>Desde</th><th></th></tr></thead><tbody>${ins.map((r, i) => `<tr><td>${esc(r.email)}</td><td>${esc(r.nome || '—')}</td><td>${esc((r.temas || []).join(', ') || 'Todos')}</td><td>${r.antigo ? 'Rodapé do site (sem aceite registrado)' : dBR(r.desde)}</td><td>${r.antigo ? '' : `<button class="lgt-btn" type="button" data-tira="${esc(r.email)}">Remover</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<div class="lgt-vazio"><b>Ninguém cadastrado ainda.</b></div>'}
      ${regra('O cadastro guarda a data do aceite (LGPD, art. 7º, I) e a pessoa pode sair pelo próprio site. O envio das notícias em massa depende de um provedor de e-mail, que ainda não está contratado: por enquanto, baixe a lista para enviar pelo e-mail da Câmara.')}`;
    $('#lgsp-nw').onsubmit = ev => { ev.preventDefault(); const f = ev.target, d2 = dados(); d2.news = { ativo: f.ativo.checked, texto: f.texto.value.trim(), temas: f.temas.value.split(';').map(s => s.trim()).filter(Boolean).slice(0, 20) }; if (gravar(KEY, d2)) { UI().aviso('Salvo.', 'ok'); desenhar(); } };
    const b = $('#lgsp-ncsv'); if (b) b.onclick = () => { csv('inscritos-noticias.csv', [['E-mail', 'Nome', 'Temas', 'Desde', 'Aceite'], ...ins.map(r => [r.email, r.nome, r.temas, r.antigo ? 'rodapé (antigo)' : dBR(r.desde), r.aceite || ''])]); try { registrarLog('Notícias por e-mail', 'Exportou a lista de inscritos'); } catch (z) { } };
    c.querySelectorAll('[data-tira]').forEach(bt => bt.onclick = async () => {
      if (!(await confirmar('Remover inscrito', `Remover ${bt.dataset.tira} da lista?`, 'Remover'))) return;
      if (gravar('lgsite_news_v1', (ler('lgsite_news_v1', []) || []).filter(r => r.email !== bt.dataset.tira))) { UI().aviso('Removido.', 'ok'); desenhar(); }
    });
  }

  /* ---------------- estatísticas de acesso ---------------- */
  let per = { de: '', ate: '' };
  async function estatisticas(el) {
    el.innerHTML = `<div class="letterhead"><div><h1>Estatísticas do site</h1><div class="date">Acessos por dia e páginas mais vistas</div></div></div><p class="lgpr-total" aria-live="polite">Consultando…</p>`;
    let d = null;
    try { const r = await fetch(`/api/site/estatisticas?de=${per.de}&ate=${per.ate}`, { credentials: 'same-origin', headers: { 'X-LG': '1' } }); d = await r.json().catch(() => null); if (!r.ok || !d || !d.ok) { el.querySelector('.lgpr-total').textContent = (d && d.erro) || 'Não foi possível consultar.'; return; } }
    catch (e) { el.querySelector('.lgpr-total').textContent = 'Sem conexão com o servidor.'; return; }
    per = { de: d.de, ate: d.ate };
    { const m = Object.fromEntries(d.dias.map(x => [x.dia, x])), cheio = []; for (let t = new Date(d.de + 'T12:00'); t <= new Date(d.ate + 'T12:00') && cheio.length < 400; t.setDate(t.getDate() + 1)) { const k = t.toISOString().slice(0, 10); cheio.push(m[k] || { dia: k, acessos: 0, pessoas: 0 }); } if (cheio.length) d.dias = cheio; }
    const tot = d.dias.reduce((s, x) => s + x.acessos, 0), pes = d.dias.reduce((s, x) => s + x.pessoas, 0), max = Math.max(1, ...d.dias.map(x => x.acessos));
    const W = 760, H = 200, bw = d.dias.length ? Math.max(2, Math.min(28, Math.floor((W - 40) / d.dias.length) - 2)) : 0, temAlgum = d.dias.some(x => x.acessos);
    const NOMES = { 'index.html': 'Página inicial', 'noticias.html': 'Notícias', 'noticia.html': 'Notícia (leitura)', 'proposituras.html': 'Proposituras', 'leis.html': 'Leis municipais', 'sessoes.html': 'Sessões', 'vereadores.html': 'Vereadores', 'vereador.html': 'Ficha de vereador', 'transparencia.html': 'Transparência', 'ouvidoria.html': 'Ouvidoria e e-SIC', 'participe.html': 'Participe', 'emendas.html': 'Emendas impositivas', 'fale-conosco.html': 'Fale conosco', 'pagina.html': 'Páginas institucionais', 'busca.html': 'Busca', 'video.html': 'TV Câmara', 'tribuna.html': 'Tribuna Livre', 'conferir.html': 'Conferir documento' };
    el.innerHTML = `<div class="letterhead"><div><h1>Estatísticas do site</h1><div class="date">Acessos por dia e páginas mais vistas</div></div>
      <div class="lgt-acoes"><button class="lgt-btn" type="button" id="lgsp-ecsv">Baixar planilha (CSV)</button></div></div>
      <form class="lgou-filtros" id="lgsp-per" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end"><label style="display:grid;gap:2px"><span class="lgt-rot">De</span><input type="date" name="de" value="${d.de}"></label><label style="display:grid;gap:2px"><span class="lgt-rot">Até</span><input type="date" name="ate" value="${d.ate}" max="${hoje()}"></label><button class="lgt-btn primario" type="submit">Ver período</button></form>
      <div class="lgsp-kpis"><div><b>${tot.toLocaleString('pt-BR')}</b><span>páginas vistas</span></div><div><b>${pes.toLocaleString('pt-BR')}</b><span>visitas (pessoas por dia, somadas)</span></div><div><b>${d.dias.length ? Math.round(tot / d.dias.length).toLocaleString('pt-BR') : 0}</b><span>páginas por dia, em média</span></div></div>
      ${temAlgum ? `<figure class="lgsp-graf"><svg viewBox="0 0 ${W} ${H + 30}" role="img" aria-label="Páginas vistas por dia"><line x1="30" y1="${H}" x2="${W}" y2="${H}" stroke="currentColor" stroke-opacity=".25"/>
        ${d.dias.map((x, i) => { const h = x.acessos ? Math.max(2, Math.round(x.acessos / max * (H - 16))) : 0, X = 34 + i * (bw + 2); return `<rect x="${X}" y="${H - h}" width="${bw}" height="${h}" rx="2" fill="var(--ds-acento,#1f4e79)"><title>${dBR(x.dia)}: ${x.acessos} página(s), ${x.pessoas} pessoa(s)</title></rect>`; }).join('')}
        <text x="30" y="${H + 20}" font-size="11" fill="currentColor">${dBR(d.dias[0].dia)}</text><text x="${W}" y="${H + 20}" font-size="11" text-anchor="end" fill="currentColor">${dBR(d.dias[d.dias.length - 1].dia)}</text><text x="26" y="12" font-size="11" text-anchor="end" fill="currentColor">${max}</text></svg>
        <figcaption>Páginas vistas por dia. Passe o mouse (ou toque) numa barra para ver o número.</figcaption></figure>
        <h2 class="lgsp-h2">Páginas mais vistas</h2><div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Página</th><th>Acessos</th><th>Parte do total</th></tr></thead><tbody>${d.paginas.map(p => `<tr><td>${esc(NOMES[p.pagina] || p.pagina)}</td><td>${p.acessos.toLocaleString('pt-BR')}</td><td>${tot ? Math.round(p.acessos / tot * 100) : 0}%</td></tr>`).join('')}</tbody></table></div>` : '<div class="lgt-vazio"><b>Nenhum acesso no período.</b><p>Os acessos passam a ser contados a partir da instalação desta versão.</p></div>'}
      ${regra('A contagem não guarda o IP de ninguém: cada visitante vira um código que muda todo dia, só para contar pessoas diferentes. Robôs de busca não entram na conta. Os números ficam guardados por 400 dias.')}`;
    $('#lgsp-per').onsubmit = ev => { ev.preventDefault(); per = { de: ev.target.de.value, ate: ev.target.ate.value }; estatisticas(el); };
    $('#lgsp-ecsv').onclick = () => csv(`acessos-site-${d.de}-a-${d.ate}.csv`, [['Dia', 'Páginas vistas', 'Pessoas'], ...d.dias.map(x => [dBR(x.dia), x.acessos, x.pessoas]), [], ['Página', 'Acessos'], ...d.paginas.map(p => [NOMES[p.pagina] || p.pagina, p.acessos])]);
  }

  const css = document.createElement('style'); css.id = 'lgsp-style'; css.textContent = `
    .lgsp-st{display:inline-block;padding:2px 9px;border-radius:999px;font-size:var(--ds-fs-1,12px);font-weight:600;background:var(--ds-superficie-2,#eef1f4)}
    .lgsp-st.verde{background:#e3f4ea;color:#17603a}.lgsp-st.azul{background:var(--ds-info-bg,#e6effa);color:var(--ds-info,#1d4f91)}
    .lgsp-ac{white-space:nowrap}.lgsp-ac .lgt-btn{margin:2px}.lgsp-chk{display:flex!important;gap:8px;align-items:center;flex-direction:row!important}
    .lgsp-largo{max-width:900px}.lgsp-campos{border:1px solid var(--ds-borda-campo,#ccd3db);border-radius:var(--ds-raio,10px);padding:10px 12px}
    .lgsp-cp{display:grid;grid-template-columns:minmax(160px,1.6fr) minmax(130px,1fr) auto auto;gap:8px;align-items:center;margin:0 0 8px}
    .lgsp-cp [name=ops]{grid-column:1/-2}.lgsp-cp-ac{display:flex;gap:4px}
    .lgsp-h2{font-size:var(--ds-fs-4,17px);margin:22px 0 10px}
    .lgsp-kpis{display:flex;flex-wrap:wrap;gap:12px;margin:14px 0}.lgsp-kpis div{border:1px solid var(--ds-borda-campo,#d6dce2);border-radius:var(--ds-raio,10px);padding:12px 16px;display:grid;min-width:170px}
    .lgsp-kpis b{font-size:22px}.lgsp-kpis span{color:var(--ds-texto-2,#5b6570);font-size:var(--ds-fs-2,13px)}
    .lgsp-graf{margin:8px 0 6px}.lgsp-graf svg{width:100%;max-width:900px;height:auto;color:var(--ds-texto-2,#5b6570)}.lgsp-graf figcaption{font-size:var(--ds-fs-1,12px);color:var(--ds-texto-2,#5b6570)}
    @media (max-width:640px){.lgsp-cp{grid-template-columns:1fr 1fr}.lgsp-cp [name=ops]{grid-column:1/-1}}`;
  document.head.appendChild(css);
})();
