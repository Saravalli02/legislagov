/* =====================================================================
   LegislaGov — EMENDAS IMPOSITIVAS (dezembro de 2026)
   · Definições do exercício: valor total, divisão igual entre os vereadores do mandato (teto individual),
     valor mínimo por emenda, prazo para cadastro e avisos antes do prazo.
   · Tipos de emenda (Saúde, Educação, Geral…) com mínimo a destinar por vereador e exigência de CNES.
   · Cadastro pelo vereador (ou pela Secretaria): número automático por ano, emenda conjunta com divisão
     automática do valor, entidade, objeto, justificativa, documentos exigidos e vínculo com a matéria
     protocolada (a movimentação entra na tramitação dela).
   · Saldo em tempo real; o sistema bloqueia valor abaixo do mínimo, acima do saldo e o que comprometeria
     o mínimo obrigatório de um tipo (ex.: saúde).
   · Visibilidade pública por emenda; página pública com filtros e gráfico (emendas.html).
   As regras e valores vêm da LOA e da Lei Orgânica de cada município: a Câmara cadastra, o sistema só confere.
   Dados: lgei_v1.
   ===================================================================== */
(function () {
  const KEY = 'lgei_v1';
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const UI = () => window.lgtUI;
  const A = () => window.lgvrAPI;
  const ic = n => (window.lgv31Icon ? lgv31Icon(n) : '');
  const ler = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const brl = v => (+v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const num = v => { const t = String(v ?? '').replace(/[^\d,.-]/g, ''); return +(/,\d{1,2}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')) || 0; };
  const dBR = iso => iso ? new Date(String(iso).length === 10 ? iso + 'T12:00' : iso).toLocaleDateString('pt-BR') : '—';
  const diasAte = iso => Math.ceil((new Date(String(iso).length === 10 ? iso + 'T23:59' : iso) - new Date()) / 864e5);
  const usuario = () => { try { return typeof usuarioAtual !== 'undefined' ? usuarioAtual : null; } catch (e) { return null; } };
  const meuNome = () => (usuario() || {}).nome || '';
  const regra = t => `<p class="lgvr-regra">${ic('ajuda')}<span>${t}</span></p>`;
  const cab = (t, sub, acoes = '') => `<div class="letterhead"><div><h1>${t}</h1><div class="date">${sub}</div></div><div class="lgt-acoes">${acoes}</div></div>`;

  const TIPOS_BASE = [
    { id: 'saude', titulo: 'Saúde', minimoPct: 50, cnes: true, ativo: true, cor: '#1f6f8b' },
    { id: 'educacao', titulo: 'Educação', minimoPct: 0, cnes: false, ativo: true, cor: '#6a4c93' },
    { id: 'infra', titulo: 'Infraestrutura', minimoPct: 0, cnes: false, ativo: true, cor: '#8a5a00' },
    { id: 'geral', titulo: 'Geral', minimoPct: 0, cnes: false, ativo: true, cor: '#4a5560' },
  ];
  const DOCS = [['cnpj', 'Cartão CNPJ da entidade'], ['estatuto', 'Estatuto social'], ['ata', 'Ata da diretoria em exercício'], ['cnes', 'CNES (saúde)']];
  function dados() {
    const d = ler(KEY, {}) || {};
    d.tipos = Array.isArray(d.tipos) && d.tipos.length ? d.tipos : TIPOS_BASE.map(t => ({ ...t }));
    d.config = Array.isArray(d.config) ? d.config : [];
    d.emendas = Array.isArray(d.emendas) ? d.emendas : [];
    return d;
  }
  const gravar = d => { try { localStorage.setItem(KEY, JSON.stringify(d)); window.lgavAtualizar && lgavAtualizar(); return true; } catch (e) { UI().aviso('Não foi possível salvar.', 'erro'); return false; } };
  let ano = new Date().getFullYear();
  const cfgAno = (d, a = ano) => d.config.find(c => +c.ano === +a) || null;
  const vereadores = () => (A() ? A().comp().vereadores : []);
  const nomeVer = id => (vereadores().find(v => v.id === id) || {}).nome || '—';
  const tetoInd = (c) => c ? (c.porVereador ? +c.porVereador : (+c.total || 0) / Math.max(1, vereadores().length)) : 0;
  const tipo = (d, id) => d.tipos.find(t => t.id === id) || { titulo: id || '—', cor: '#4a5560' };
  const doAno = d => d.emendas.filter(e => +e.ano === +ano);
  // quanto cada vereador usou (emenda conjunta: a parte dele)
  const parte = (e, vid) => e.divisao && e.divisao[vid] != null ? +e.divisao[vid] : (e.autores || []).includes(vid) ? (+e.valor || 0) / Math.max(1, (e.autores || []).length) : 0;
  function usado(d, vid, tipoId) { return doAno(d).filter(e => (!tipoId || e.tipo === tipoId)).reduce((s, e) => s + parte(e, vid), 0); }
  function saldo(d, vid) {
    const c = cfgAno(d); const teto = tetoInd(c); const tot = usado(d, vid);
    const porTipo = d.tipos.filter(t => t.ativo !== false).map(t => { const u = usado(d, vid, t.id); const min = teto * (+t.minimoPct || 0) / 100; return { t, usado: u, minimo: min, falta: Math.max(0, min - u) }; });
    return { teto, usado: tot, livre: Math.max(0, teto - tot), porTipo };
  }

  /* ---------- quem pode ---------- */
  const gestor = () => (window.lgNivelArea && lgNivelArea('legislativo') === 'edicao') || !!(window.lgvrPresidenteAtual && lgvrPresidenteAtual());
  const meuVer = () => { const a = A() && A().atual(); return a && A().podeEditar() ? a.v : null; };

  /* ---------- telas ---------- */
  function criarView(id) {
    const main = document.querySelector('#app main') || document.querySelector('main'); if (!main || document.getElementById('view-lgei-' + id)) return;
    main.insertAdjacentHTML('beforeend', `<section class="view lgt lgvr lgei" id="view-lgei-${id}" style="display:none"></section>`);
    const antigo = document.querySelector('aside.sidebar nav.primary-nav') || document.querySelector('aside.sidebar');
    const b = document.createElement('button'); b.className = 'nav-item'; b.dataset.nav = 'lgei-' + id; b.hidden = true; b.style.display = 'none'; antigo.appendChild(b);
  }
  const VIEWS = { painel: 'eiPainel', minhas: 'eiMinhas', tipos: 'eiTipos', definicoes: 'eiDefinicoes', relatorios: 'eiRelatorios' };
  let tela = '', filtroTipo = '', verSel = '';
  window.lgeiAbrir = function (k, vid) { if (!VIEWS[k]) return; criarView(k); tela = k; if (vid !== undefined) verSel = vid; gotoShared('lgei-' + k); if (window.lgv31Mark) lgv31Mark(VIEWS[k]); scrollTo(0, 0); desenhar(); };
  function desenhar() { const el = $('#view-lgei-' + tela); if (!el) return; ({ painel: tPainel, minhas: tMinhas, tipos: tTipos, definicoes: tDefinicoes, relatorios: tRelatorios })[tela](el); }
  const seletorAno = () => `<label class="lgpl-sel"><span class="lgt-rot">Exercício</span><select onchange="lgeiAno(this.value)">${[0, 1, -1, 2].map(k => new Date().getFullYear() + k).sort().map(a => `<option ${a === ano ? 'selected' : ''}>${a}</option>`).join('')}</select></label>`;
  window.lgeiAno = a => { ano = +a; desenhar(); };
  const semCfg = () => `<div class="lgt-card"><p class="lgt-p"><b>O exercício ${ano} ainda não foi configurado.</b> ${gestor() ? 'Abra “Definições gerais” e informe o valor total das emendas impositivas previsto na LOA.' : 'A Secretaria informa o valor previsto na LOA em “Definições gerais”.'}</p>${gestor() ? `<button class="lgt-btn primario" type="button" onclick="lgeiAbrir('definicoes')">Definições gerais</button>` : ''}</div>`;
  function barra(d, vid) {
    const s = saldo(d, vid); const t = s.teto || 1;
    return `<div class="lgei-barra" role="img" aria-label="Uso do teto por tipo">${d.tipos.filter(x => x.ativo !== false).map(x => { const u = usado(d, vid, x.id); return u ? `<i style="width:${(u / t * 100).toFixed(1)}%;background:${esc(x.cor || '#4a5560')}" title="${esc(x.titulo)}: ${brl(u)}"></i>` : ''; }).join('')}</div>`;
  }
  function prazoTxt(c) { if (!c || !c.prazo) return ''; const n = diasAte(c.prazo); return n < 0 ? `<span class="lgav-chip c-vermelho">prazo encerrado em ${dBR(c.prazo)}</span>` : `<span class="lgav-chip c-${n <= 10 ? 'amarelo' : 'verde'}">cadastro até ${dBR(c.prazo)} (${n} dia(s))</span>`; }

  function tPainel(el) {
    const d = dados(), c = cfgAno(d);
    const lista = vereadores().map(v => ({ v, s: saldo(d, v.id) })).sort((a, b) => b.s.usado - a.s.usado);
    el.innerHTML = cab('Emendas impositivas', `Exercício ${ano}${c ? ' · ' + esc(c.titulo || '') : ''}`, seletorAno() + (gestor() || meuVer() ? `<button class="lgt-btn primario" type="button" onclick="lgeiNova()">${ic('mais')} Cadastrar emenda</button>` : '')) +
      (!c ? semCfg() : `<div class="lgvr-kpis"><div><b>${brl(c.total)}</b><span>total no exercício</span></div><div><b>${brl(tetoInd(c))}</b><span>teto por vereador</span></div><div><b>${brl(doAno(d).reduce((s, e) => s + (+e.valor || 0), 0))}</b><span>já destinado (${doAno(d).length} emenda(s))</span></div><div><b>${prazoTxt(c) || '—'}</b><span>prazo</span></div></div>
      <div class="lgei-leg">${d.tipos.filter(x => x.ativo !== false).map(x => `<span><i style="background:${esc(x.cor)}"></i>${esc(x.titulo)}${+x.minimoPct ? ` (mín. ${x.minimoPct}%)` : ''}</span>`).join('')}</div>
      <ul class="lgei-vers">${lista.map(({ v, s }) => `<li><button type="button" onclick="lgeiVer('${v.id}')"><span class="lgei-foto">${fotoVer(v)}</span><span class="lgei-nome"><b>${esc(v.nome)}</b><small>${brl(s.usado)} de ${brl(s.teto)} · ${s.teto ? Math.round(s.usado / s.teto * 100) : 0}%</small>${barra(d, v.id)}<small class="lgei-tipos">${s.porTipo.filter(x => x.usado).sort((a, b) => b.usado - a.usado).map(x => `${esc(x.t.titulo)} ${s.teto ? Math.round(x.usado / s.teto * 100) : 0}%`).join(' · ') || 'Nenhuma emenda'}</small></span></button></li>`).join('')}</ul>`) +
      regra('Os valores e percentuais vêm da Lei Orgânica e da LOA do município. O sistema confere o teto de cada vereador, o valor mínimo por emenda e o mínimo de cada área (por exemplo, saúde) e não deixa cadastrar o que passar desses limites.');
  }
  function fotoVer(v) { const f = v.fotoData || ''; return f ? `<img src="${esc(f)}" alt="">` : esc(String(v.nome || '').split(' ').filter(x => x.length > 1).map(x => x[0]).slice(0, 2).join('').toUpperCase()); }
  window.lgeiVer = vid => { verSel = vid; lgeiAbrir('minhas', vid); };

  function tMinhas(el) {
    const d = dados(), c = cfgAno(d); const eu = meuVer();
    const vid = verSel || (eu && eu.id) || ''; const v = vereadores().find(x => x.id === vid);
    if (!v) { el.innerHTML = cab('Emendas impositivas', 'Escolha um vereador') + `<div class="lgt-card"><ul class="lgei-vers">${vereadores().map(x => `<li><button type="button" onclick="lgeiVer('${x.id}')"><span class="lgei-foto">${fotoVer(x)}</span><span class="lgei-nome"><b>${esc(x.nome)}</b></span></button></li>`).join('')}</ul></div>`; return; }
    const s = saldo(d, vid); const meu = eu && eu.id === vid;
    const l = doAno(d).filter(e => (e.autores || []).includes(vid)).filter(e => !filtroTipo || e.tipo === filtroTipo).sort((a, b) => (+a.numero || 0) - (+b.numero || 0));
    el.innerHTML = cab(meu ? 'Minhas emendas impositivas' : 'Emendas de ' + esc(v.nome), `Exercício ${ano}`, seletorAno() + ((meu || gestor()) && c ? `<button class="lgt-btn primario" type="button" onclick="lgeiNova(null,'${vid}')">${ic('mais')} Cadastrar emenda</button>` : '')) +
      (!c ? semCfg() : `<div class="lgvr-kpis"><div><b>${brl(s.teto)}</b><span>teto individual</span></div><div><b>${brl(s.usado)}</b><span>destinado</span></div><div><b>${brl(s.livre)}</b><span>saldo livre</span></div><div><b>${prazoTxt(c) || '—'}</b><span>prazo</span></div></div>
      <div class="lgt-card"><h3>Saldo por área</h3><table class="lgt-tabela"><thead><tr><th>Área</th><th>Destinado</th><th>Mínimo obrigatório</th><th>Falta destinar</th></tr></thead><tbody>${s.porTipo.map(x => `<tr><td><i class="lgei-cor" style="background:${esc(x.t.cor)}"></i>${esc(x.t.titulo)}</td><td>${brl(x.usado)}</td><td>${x.minimo ? brl(x.minimo) + ` (${x.t.minimoPct}%)` : '—'}</td><td>${x.falta ? `<b>${brl(x.falta)}</b>` : '—'}</td></tr>`).join('')}</tbody></table></div>
      <div class="lgou-filtros"><select onchange="lgeiFiltro(this.value)" aria-label="Tipo"><option value="">Todos os tipos</option>${d.tipos.map(t => `<option value="${t.id}" ${filtroTipo === t.id ? 'selected' : ''}>${esc(t.titulo)}</option>`).join('')}</select></div>
      <div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Nº</th><th>Entidade beneficiada</th><th>Tipo</th><th>Valor</th><th>Situação</th><th class="acoes-col"></th></tr></thead><tbody>${l.map(e => `<tr><td><b>${esc(e.numero)}/${e.ano}</b>${e.conjunta ? '<small>conjunta</small>' : ''}</td><td>${esc(e.entidade)}<small>${esc(e.objeto || '')}</small></td><td>${esc(tipo(d, e.tipo).titulo)}</td><td>${brl(parte(e, vid))}${e.conjunta ? `<small>de ${brl(e.valor)}</small>` : ''}</td><td>${pendDocs(d, e).length ? `<span class="lgav-chip c-amarelo">falta: ${esc(pendDocs(d, e).join(', '))}</span>` : '<span class="lgvr-tag t-ok">Documentos ok</span>'}${e.publica ? ' <span class="lgvr-tag t-an">no site</span>' : ''}</td><td class="acoes-col"><button class="lgt-mini" type="button" onclick="lgeiNova('${e.id}')">Abrir</button></td></tr>`).join('') || '<tr><td colspan="6" class="lgt-vazio"><b>Nenhuma emenda.</b></td></tr>'}</tbody></table></div>`);
  }
  window.lgeiFiltro = v => { filtroTipo = v; desenhar(); };
  function pendDocs(d, e) { const t = tipo(d, e.tipo); return DOCS.filter(([k]) => k !== 'cnes' || t.cnes).filter(([k]) => !(e.docs || []).some(x => x.tipo === k)).map(([, n]) => n.split(' ')[0] === 'Cartão' ? 'CNPJ' : n.split(' ')[0]); }

  /* ---------- cadastro / edição ---------- */
  window.lgeiNova = function (id, vidPadrao) {
    const d = dados(), c = cfgAno(d); const e = id ? d.emendas.find(x => x.id === id) : null; const eu = meuVer();
    if (!c && !e) return UI().aviso(`O exercício ${ano} ainda não foi configurado.`, 'erro');
    const pode = gestor() || (eu && (!e || (e.autores || []).includes(eu.id)));
    const prazoFechado = c && c.prazo && diasAte(c.prazo) < 0 && !gestor();
    const ro = !pode || prazoFechado;
    const aut = e ? e.autores : [vidPadrao || (eu && eu.id) || ''].filter(Boolean);
    const docs = e ? (e.docs || []).slice() : [];
    UI().abrirModal(`<form class="lgt-form lgei-form lgdc-form" novalidate><div class="lgt-modal-cab"><h2 id="lgt-modal-t">${e ? `Emenda impositiva ${esc(e.numero)}/${e.ano}` : 'Nova emenda impositiva'}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <fieldset ${ro ? 'disabled' : ''} class="lgt-campos">
        ${prazoFechado ? `<p class="lgt-p cheio"><b>O prazo de cadastro terminou em ${dBR(c.prazo)}.</b> Só a Secretaria pode alterar.</p>` : ''}
        <div class="lgdc-col lgdc-a"><h3 class="lgdc-h">Dados da emenda</h3>
        <label class="cheio"><span>Vincular a matéria protocolada (opcional)</span><input name="vinc" list="lgei-docs" placeholder="Busque por número, tipo ou ano" value="${e && e.vinculo ? esc(e.vinculo.numero) : ''}" autocomplete="off"><datalist id="lgei-docs">${(A() ? A().listaProt() : []).filter(p => !(c && (c.subtipos || []).length) || (c.subtipos || []).includes(A().tipoDe(p))).slice(0, 300).map(p => `<option value="${esc(p.numero)}">${esc(String(p.ementa || '').slice(0, 90))}</option>`).join('')}</datalist></label>
        <label><span>Tipo *</span><select name="tipo">${d.tipos.filter(t => t.ativo !== false || (e && e.tipo === t.id)).map(t => `<option value="${t.id}" ${e && e.tipo === t.id ? 'selected' : ''}>${esc(t.titulo)}</option>`).join('')}</select></label>
        <label><span>Valor (R$) *</span><input name="valor" inputmode="decimal" value="${e ? esc(String(e.valor).replace('.', ',')) : ''}" placeholder="0,00"></label>
        <label class="cheio"><span>Entidade beneficiada *</span><input name="entidade" maxlength="160" value="${e ? esc(e.entidade) : ''}" list="lgei-ents"><datalist id="lgei-ents">${[...new Set(d.emendas.map(x => x.entidade).filter(Boolean))].map(x => `<option value="${esc(x)}">`).join('')}</datalist></label>
        <label><span>CNPJ da entidade</span><input name="cnpj" maxlength="18" inputmode="numeric" value="${e ? esc(e.cnpj || '') : ''}" placeholder="00.000.000/0000-00"></label>
        <label class="lgei-cnes"><span>CNES *</span><input name="cnes" maxlength="7" inputmode="numeric" value="${e ? esc(e.cnes || '') : ''}"></label>
        <label class="cheio"><span>Objeto *</span><input name="objeto" maxlength="200" value="${e ? esc(e.objeto) : ''}" placeholder="Ex.: Aquisição de equipamentos para a sala de vacinação"></label>
        <label class="cheio"><span>Justificativa</span><textarea name="just" rows="3">${e ? esc(e.justificativa || '') : ''}</textarea></label>
        </div><div class="lgdc-col lgdc-b"><h3 class="lgdc-h">Autoria e documentos</h3>
        <fieldset class="cheio lgei-autores"><legend>Autor(es) *</legend>${vereadores().map(v => `<label><input type="checkbox" name="aut" value="${v.id}" ${aut.includes(v.id) ? 'checked' : ''} ${!gestor() && eu && v.id === eu.id && !e ? 'disabled' : ''}> ${esc(v.nome)}</label>`).join('')}<small>Mais de um autor = emenda conjunta: o valor é dividido igualmente entre eles para o controle do saldo.</small></fieldset>
        <div class="cheio lgei-saldo" id="lgei-saldo" aria-live="polite"></div>
        <div class="cheio"><b>Documentos da entidade</b><ul class="lgei-docs">${DOCS.map(([k, n]) => `<li data-doc="${k}"><span>${esc(n)}</span><span class="lgei-doc-st"></span><label class="lgt-mini">Anexar<input type="file" data-up="${k}" accept=".pdf,.jpg,.jpeg,.png" hidden></label></li>`).join('')}</ul></div>
        ${gestor() ? `<label class="cheio lgou-anon"><input type="checkbox" name="publica" ${e && e.publica ? 'checked' : ''}> Mostrar esta emenda no site da Câmara (liberada pelo gestor)</label>` : ''}
        </div>
      </fieldset>
      <p class="lgt-erro" role="alert"></p>
      <div class="lgt-modal-rod">${e && pode && !prazoFechado ? '<button type="button" class="lgt-btn perigo" id="lgei-del">Remover</button>' : ''}<button type="button" class="lgt-btn" onclick="lgtFechar()">${ro ? 'Fechar' : 'Cancelar'}</button>${ro ? '' : `<button type="submit" class="lgt-btn primario">${e ? 'Salvar' : 'Cadastrar emenda'}</button>`}</div></form>`);
    const f = $('#lgt-modal form'), er = f.querySelector('.lgt-erro');
    const autores = () => [...f.querySelectorAll('[name=aut]')].filter(x => x.checked).map(x => x.value);
    const tipoSel = () => tipo(d, f.tipo.value);
    const docsUI = () => { f.querySelectorAll('[data-doc]').forEach(li => { const k = li.dataset.doc; li.hidden = k === 'cnes' && !tipoSel().cnes; const x = docs.find(y => y.tipo === k); li.querySelector('.lgei-doc-st').innerHTML = x ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.nome)}</a>` : '<small>pendente</small>'; }); f.querySelector('.lgei-cnes').hidden = !tipoSel().cnes; };
    // conferência do saldo enquanto digita
    const conferir = () => {
      const dd = dados(); const valor = num(f.valor.value); const au = autores(); const cada = au.length ? valor / au.length : 0; const t = tipoSel(); const cf = cfgAno(dd) || {};
      const linhas = [], erros = [];
      au.forEach(vid => { const s0 = saldo({ ...dd, emendas: dd.emendas.filter(x => !e || x.id !== e.id) }, vid);
        const livre = s0.livre - cada; const reserva = s0.porTipo.filter(x => x.t.id !== t.id).reduce((s, x) => s + x.falta, 0);
        linhas.push(`<li><b>${esc(nomeVer(vid))}</b>: parte ${brl(cada)} · saldo depois ${brl(Math.max(0, livre))}${s0.porTipo.find(x => x.t.id === t.id && x.falta) ? ` · ${esc(t.titulo)} ainda precisa de ${brl(Math.max(0, s0.porTipo.find(x => x.t.id === t.id).falta - cada))}` : ''}</li>`);
        if (cada > s0.livre + 0.005) erros.push(`${nomeVer(vid)} não tem saldo (livre: ${brl(s0.livre)}).`);
        else if (livre + 0.005 < reserva) erros.push(`${nomeVer(vid)} precisa reservar ${brl(reserva)} para os mínimos de outras áreas; nesta emenda cabem até ${brl(Math.max(0, s0.livre - reserva))}.`);
      });
      if (valor && cf.minimoEmenda && valor + 0.005 < +cf.minimoEmenda) erros.push(`O valor mínimo por emenda é ${brl(cf.minimoEmenda)}.`);
      $('#lgei-saldo').innerHTML = au.length ? `<ul>${linhas.join('')}</ul>${erros.length ? `<p class="lgei-bloq">${erros.map(esc).join('<br>')}</p>` : ''}` : '<small>Marque o(s) autor(es).</small>';
      return erros;
    };
    f.oninput = conferir; f.tipo.onchange = () => { docsUI(); conferir(); };
    f.cnpj.oninput = () => { const v = f.cnpj.value.replace(/\D/g, '').slice(0, 14); f.cnpj.value = v.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2'); };
    f.vinc.onchange = () => { const p = A() && A().listaProt().find(x => x.numero === f.vinc.value.trim()); if (p && !f.objeto.value) { f.objeto.value = String(p.ementa || '').slice(0, 200); conferir(); } };
    f.querySelectorAll('[data-up]').forEach(inp => inp.onchange = () => { const fl = inp.files[0]; if (!fl) return; if (fl.size > 8 * 1024 * 1024) { er.textContent = 'Arquivo maior que 8 MB.'; return; } const r = new FileReader(); r.onload = () => { const k = inp.dataset.up; const i = docs.findIndex(y => y.tipo === k); const x = { tipo: k, nome: fl.name, url: r.result, data: new Date().toISOString() }; if (i >= 0) docs[i] = x; else docs.push(x); docsUI(); }; r.readAsDataURL(fl); });
    docsUI(); conferir();
    const del = $('#lgei-del');
    if (del) del.onclick = () => (window.lgConfirmar ? lgConfirmar({ titulo: 'Remover esta emenda?', item: `${e.numero}/${e.ano} · ${e.entidade}`, texto: 'O valor volta para o saldo dos autores. A remoção fica registrada no histórico e na matéria vinculada.', ok: 'Remover', perigo: true }) : Promise.resolve(confirm('Remover?'))).then(sim => { if (!sim) return;
      const dd = dados(); dd.emendas = dd.emendas.filter(x => x.id !== e.id); (dd.removidas = dd.removidas || []).push({ ...e, docs: undefined, removidaEm: new Date().toISOString(), por: meuNome() }); gravar(dd); movimentar(e, `Emenda impositiva ${e.numero}/${e.ano} removida`); UI().fecharModal(); UI().aviso('Emenda removida. Saldo recalculado.'); desenhar(); });
    f.onsubmit = ev => { ev.preventDefault(); er.textContent = '';
      const au = autores(), valor = num(f.valor.value), t = tipoSel();
      if (!au.length) { er.textContent = 'Marque o(s) autor(es).'; return; }
      if (!gestor() && eu && !au.includes(eu.id)) { er.textContent = 'Você precisa ser um dos autores.'; return; }
      if (!valor || !f.entidade.value.trim() || !f.objeto.value.trim()) { er.textContent = 'Preencha valor, entidade e objeto.'; return; }
      if (t.cnes && !/^\d{7}$/.test(f.cnes.value.trim())) { er.textContent = 'Emenda de saúde exige o CNES (7 números).'; f.cnes.focus(); return; }
      const bloq = conferir(); if (bloq.length) { er.textContent = bloq[0]; return; }
      const dd = dados(); const agora = new Date().toISOString();
      const p = f.vinc.value.trim() && A() ? A().listaProt().find(x => x.numero === f.vinc.value.trim()) : null;
      const base = { autores: au, conjunta: au.length > 1, divisao: Object.fromEntries(au.map(v => [v, Math.round(valor / au.length * 100) / 100])), tipo: f.tipo.value, valor, entidade: f.entidade.value.trim(), cnpj: f.cnpj.value.trim(), cnes: t.cnes ? f.cnes.value.trim() : '', objeto: f.objeto.value.trim(), justificativa: f.just.value.trim(), vinculo: p ? { pid: p.id, numero: p.numero } : null, docs, ...(f.publica ? { publica: f.publica.checked } : {}) };
      let x;
      if (e) { x = dd.emendas.find(y => y.id === e.id); Object.assign(x, base); (x.historico = x.historico || []).push({ data: agora, por: meuNome(), texto: 'Emenda alterada' }); }
      else { const n = 1 + Math.max(0, ...dd.emendas.filter(y => +y.ano === +ano).map(y => +y.numero || 0)); x = { id: uid('ei'), numero: n, ano, ...base, publica: base.publica || false, criadoEm: agora, por: meuNome(), historico: [{ data: agora, por: meuNome(), texto: 'Emenda cadastrada' }] }; dd.emendas.push(x); }
      if (!gravar(dd)) return;
      if (!e || (e.vinculo || {}).pid !== (x.vinculo || {}).pid) movimentar(x, `Emenda impositiva ${x.numero}/${x.ano} vinculada: ${brl(x.valor)} para ${x.entidade} (${t.titulo})`);
      if (x.conjunta) try { au.forEach(v => { const ve = vereadores().find(z => z.id === v); if (ve && ve.usuario && (!eu || v !== eu.id)) window.lgv10Notify && lgv10Notify(ve.usuario, 'Emenda impositiva conjunta', `${x.numero}/${x.ano} · ${brl(x.valor)} para ${x.entidade}`, 'emenda:' + x.id); }); } catch (z) { }
      try { window.registrarLog && registrarLog('Emenda impositiva', `${e ? 'Alterou' : 'Cadastrou'} ${x.numero}/${x.ano} · ${brl(x.valor)} · ${x.entidade}`); } catch (z) { }
      UI().fecharModal(); UI().aviso(e ? 'Emenda salva.' : `Emenda impositiva ${x.numero}/${x.ano} cadastrada.`); desenhar();
    };
  };
  function movimentar(e, texto) { try { if (!e.vinculo || !A()) return; const p = A().listaProt().find(x => x.id === e.vinculo.pid); if (!p) return; p.timeline = p.timeline || []; p.timeline.push({ date: A().agoraTL(), label: texto }); A().persistirProt('Emenda impositiva', p); } catch (x) { } }

  /* ---------- tipos ---------- */
  function tTipos(el) {
    const d = dados(); const g = gestor();
    el.innerHTML = cab('Tipos de emendas', 'Áreas, mínimo obrigatório por vereador e exigência de CNES') + (g ? '' : regra('Somente consulta.')) +
      `<form class="lgt-card" id="lgei-tf"><table class="lgt-tabela"><thead><tr><th>Título</th><th>Mínimo do teto (%)</th><th>Exige CNES</th><th>Cor</th><th>Ativo</th></tr></thead><tbody>${[...d.tipos, { id: '', titulo: '', minimoPct: 0, cnes: false, ativo: true, cor: '#4a5560' }].map((t, k) => `<tr><td><input name="t${k}" value="${esc(t.titulo)}" placeholder="Novo tipo" ${g ? '' : 'disabled'} aria-label="Título"><input type="hidden" name="id${k}" value="${esc(t.id)}"></td><td><input name="m${k}" type="number" min="0" max="100" value="${+t.minimoPct || 0}" ${g ? '' : 'disabled'} aria-label="Mínimo"></td><td><input type="checkbox" name="c${k}" ${t.cnes ? 'checked' : ''} ${g ? '' : 'disabled'} aria-label="Exige CNES"></td><td><input type="color" name="k${k}" value="${esc(t.cor || '#4a5560')}" ${g ? '' : 'disabled'} aria-label="Cor"></td><td><input type="checkbox" name="a${k}" ${t.ativo !== false ? 'checked' : ''} ${g ? '' : 'disabled'} aria-label="Ativo"></td></tr>`).join('')}</tbody></table>
      ${g ? '<div style="display:flex;justify-content:flex-end;margin-top:10px"><button class="lgt-btn primario" type="submit">Salvar tipos</button></div>' : ''}</form>` +
      regra('O mínimo é um percentual do teto de cada vereador (ex.: saúde 50%). O sistema impede cadastrar em outras áreas o valor que faltaria para cumprir esse mínimo. Tipo inativo não aparece em novas emendas, mas as já cadastradas continuam.');
    const f = $('#lgei-tf'); if (!g) return;
    f.onsubmit = ev => { ev.preventDefault(); const dd = dados(); const n = dd.tipos.length + 1, l = [];
      for (let k = 0; k < n; k++) { const t = f['t' + k].value.trim(); if (!t) continue; l.push({ id: f['id' + k].value || t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-'), titulo: t, minimoPct: Math.max(0, Math.min(100, +f['m' + k].value || 0)), cnes: f['c' + k].checked, cor: f['k' + k].value, ativo: f['a' + k].checked }); }
      const soma = l.filter(t => t.ativo).reduce((s, t) => s + t.minimoPct, 0); if (soma > 100) { UI().aviso('A soma dos mínimos passa de 100% do teto.', 'erro'); return; }
      dd.tipos = l; gravar(dd); UI().aviso('Tipos salvos.'); desenhar(); };
  }

  /* ---------- definições gerais (por exercício) ---------- */
  function tDefinicoes(el) {
    const d = dados(); const c = cfgAno(d) || { ano, titulo: `Emendas impositivas ${ano}`, total: '', porVereador: '', minimoEmenda: '', prazo: '', avisos: [15, 10, 2], subtipos: [] }; const g = gestor();
    const tiposMat = A() ? Object.keys(A().TIPOS || {}) : [];
    el.innerHTML = cab('Definições gerais', `Regras do exercício ${ano}`, seletorAno()) + (g ? '' : regra('Somente consulta.')) +
      `<form class="lgt-card" id="lgei-df"><fieldset class="lgt-campos" ${g ? '' : 'disabled'}>
        <label class="cheio"><span>Título da configuração</span><input name="titulo" value="${esc(c.titulo || '')}"></label>
        <label><span>Valor total disponível no exercício (R$) *</span><input name="total" inputmode="decimal" value="${c.total ? esc(String(c.total).replace('.', ',')) : ''}"></label>
        <label><span>Valor por vereador (R$)</span><input name="porVer" inputmode="decimal" value="${c.porVereador ? esc(String(c.porVereador).replace('.', ',')) : ''}" placeholder="Em branco = total ÷ ${vereadores().length} vereadores"></label>
        <label><span>Valor mínimo por emenda (R$)</span><input name="minimo" inputmode="decimal" value="${c.minimoEmenda ? esc(String(c.minimoEmenda).replace('.', ',')) : ''}"></label>
        <label><span>Prazo limite para cadastro</span><input name="prazo" type="date" value="${esc(c.prazo || '')}"></label>
        <label><span>Avisar antes do prazo (dias)</span><input name="avisos" value="${esc((c.avisos || []).join(', '))}" placeholder="15, 10, 2"></label>
        ${tiposMat.length ? `<fieldset class="cheio"><legend>Tipos de matéria que podem ser vinculados</legend>${tiposMat.map(k => `<label class="lgou-anon"><input type="checkbox" name="sub" value="${k}" ${(c.subtipos || []).includes(k) ? 'checked' : ''}> ${esc((A().TIPOS[k] || {}).nome || k)}</label>`).join('')}<small>Nenhum marcado = qualquer matéria.</small></fieldset>` : ''}
        <label class="cheio"><span>Formulário complementar (opcional)</span><input name="form" value="${esc(c.formulario || '')}" placeholder="Endereço de um formulário (ex.: pesquisa de opinião) ligado a esta configuração"></label>
      </fieldset>${g ? '<div style="display:flex;justify-content:flex-end;margin-top:10px"><button class="lgt-btn primario" type="submit">Salvar definições</button></div>' : ''}</form>` +
      regra('Informe os valores da LOA do exercício. Os avisos de prazo aparecem no sino dos vereadores e da Secretaria nos dias marcados; o envio por e-mail usa a fila de mensagens quando o envio de e-mails do sistema estiver ligado.');
    const f = $('#lgei-df'); if (!g) return;
    f.onsubmit = ev => { ev.preventDefault(); const total = num(f.total.value); if (!total) { UI().aviso('Informe o valor total.', 'erro'); return; }
      const dd = dados(); const nova = { ano, titulo: f.titulo.value.trim(), total, porVereador: num(f.porVer.value) || '', minimoEmenda: num(f.minimo.value) || '', prazo: f.prazo.value, avisos: f.avisos.value.split(/[,; ]+/).map(x => parseInt(x, 10)).filter(x => x > 0).slice(0, 6), subtipos: [...f.querySelectorAll('[name=sub]:checked')].map(x => x.value), formulario: f.form.value.trim() };
      dd.config = dd.config.filter(x => +x.ano !== +ano).concat([nova]); gravar(dd); UI().aviso('Definições salvas.'); desenhar(); };
  }

  /* 24/12/2026: Central de configurações — mesmas regras do formulário Definições gerais (valor total obrigatório) */
  window.lgeiCfgAPI = { pode: () => gestor(), ano: () => ano, atual: () => cfgAno(dados()), vereadores: () => vereadores().length,
    tiposMateria: () => (A() ? Object.entries(A().TIPOS || {}).map(([k, t]) => [k, (t || {}).nome || k]) : []),
    salvar(x) { if (!gestor()) return 'Sem permissão.'; const total = +x.total; if (!(total > 0)) return 'Informe o valor total.';
      const dd = dados(); const velho = cfgAno(dd) || {};
      const nova = { ...velho, ano, titulo: velho.titulo || `Emendas impositivas ${ano}`, total, porVereador: +x.porVereador || '', minimoEmenda: +x.minimoEmenda || '', prazo: x.prazo || '',
        avisos: (x.avisos || []).map(n => parseInt(n, 10)).filter(n => n > 0).slice(0, 6), subtipos: x.subtipos || [] };
      dd.config = dd.config.filter(c => +c.ano !== +ano).concat([nova]); return gravar(dd) ? '' : 'Não foi possível salvar.'; } };

  /* ---------- relatórios ---------- */
  function tRelatorios(el) {
    const d = dados(); const l = doAno(d); const tot = l.reduce((s, e) => s + (+e.valor || 0), 0) || 1;
    const porTipo = d.tipos.map(t => ({ t, v: l.filter(e => e.tipo === t.id).reduce((s, e) => s + (+e.valor || 0), 0) })).filter(x => x.v).sort((a, b) => b.v - a.v);
    el.innerHTML = cab('Relatórios de emendas impositivas', `Exercício ${ano}`, seletorAno() + '<button class="lgt-btn" type="button" onclick="lgeiCSV()">Baixar planilha</button>') +
      `<div class="lgvr-grade"><div class="lgt-card"><h3>Por área</h3><table class="lgt-tabela"><tbody>${porTipo.map(x => `<tr><td><i class="lgei-cor" style="background:${esc(x.t.cor)}"></i>${esc(x.t.titulo)}</td><td style="text-align:right">${brl(x.v)}</td><td style="text-align:right">${(x.v / tot * 100).toFixed(1)}%</td></tr>`).join('') || '<tr><td>—</td></tr>'}</tbody></table></div>
      <div class="lgt-card"><h3>Por vereador</h3><table class="lgt-tabela"><tbody>${vereadores().map(v => ({ v, u: usado(d, v.id) })).sort((a, b) => b.u - a.u).map(x => `<tr><td>${esc(x.v.nome)}</td><td style="text-align:right">${brl(x.u)}</td><td style="text-align:right">${(x.u / tot * 100).toFixed(1)}%</td></tr>`).join('')}</tbody></table></div></div>
      <div class="lgt-card" style="margin-top:14px"><h3>Comparativo entre áreas</h3>${porTipo.map(x => `<div class="lgou-barra"><span>${esc(x.t.titulo)}</span><i style="--w:${(x.v / porTipo[0].v * 100).toFixed(0)}%;background:${esc(x.t.cor)}"></i><b>${brl(x.v)}</b></div>`).join('') || '<p class="lgt-p">Sem emendas no exercício.</p>'}</div>`;
  }
  window.lgeiCSV = () => { const d = dados(); const linhas = [['Número', 'Ano', 'Autores', 'Conjunta', 'Tipo', 'Valor', 'Entidade', 'CNPJ', 'CNES', 'Objeto', 'Matéria vinculada', 'No site']].concat(doAno(d).map(e => [e.numero, e.ano, (e.autores || []).map(nomeVer).join(' / '), e.conjunta ? 'sim' : 'não', tipo(d, e.tipo).titulo, String(e.valor).replace('.', ','), e.entidade, e.cnpj || '', e.cnes || '', e.objeto, (e.vinculo || {}).numero || '', e.publica ? 'sim' : 'não']));
    const csv = '\ufeff' + linhas.map(l => l.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `emendas-impositivas-${ano}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };

  /* ---------- avisos de prazo (sino) ---------- */
  const antes = window.lgfxPendencias;
  window.lgfxPendencias = function () {
    const out = antes ? (antes.apply(this, arguments) || []) : [];
    try { const d = dados(); const c = cfgAno(d, new Date().getFullYear()); if (c && c.prazo) { const n = diasAte(c.prazo); const marcos = c.avisos && c.avisos.length ? c.avisos : [15, 10, 2];
      const proximo = marcos.filter(m => n <= m).sort((a, b) => a - b)[0];
      if (n >= 0 && proximo != null) { vereadores().forEach(eu => { const s = saldo(d, eu.id); if (s.livre > 0.005 || s.porTipo.some(x => x.falta > 0.005)) out.push({ dest: ['v:' + eu.id], chave: `ei:${c.ano}:${proximo}:${eu.id}`, titulo: `Emendas impositivas: prazo termina em ${n} dia(s)`, texto: `Saldo livre ${brl(s.livre)}${s.porTipo.filter(x => x.falta > 0.005).map(x => ` · ${x.t.titulo}: faltam ${brl(x.falta)}`).join('')}`, acao: "lgeiAbrir('minhas')", area: 'vereador', urgente: n <= 2 }); });
        out.push({ dest: ['perfil:secretaria'], chave: `eig:${c.ano}:${proximo}`, titulo: `Prazo das emendas impositivas termina em ${n} dia(s)`, texto: `${doAno(d).length} emenda(s) cadastrada(s) em ${c.ano}`, acao: "lgeiAbrir('painel')", area: 'legislativo' }); } } } catch (e) { }
    return out;
  };
  window.lgeiDados = dados;

  const css = document.createElement('style'); css.id = 'lgei-style'; css.textContent = `
    .lgei-vers{list-style:none;margin:12px 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px}
    .lgei-vers button{display:flex;gap:12px;width:100%;text-align:left;border:1px solid var(--ds-borda,#dde2e7);border-radius:var(--ds-raio,9px);background:var(--ds-superficie,#fff);color:inherit;padding:10px 12px;cursor:pointer;font:inherit}
    .lgei-vers button:hover,.lgei-vers button:focus-visible{border-color:var(--ds-acento,#1f4e79)}
    .lgei-foto{width:48px;height:48px;border-radius:50%;flex:none;display:grid;place-items:center;background:var(--ds-superficie-2,#f4f6f8);font-weight:700;overflow:hidden}.lgei-foto img{width:100%;height:100%;object-fit:cover}
    .lgei-nome{flex:1;min-width:0;display:grid;gap:3px}.lgei-nome small{color:var(--ds-texto-2,#5b6670)}
    .lgei-barra{display:flex;height:10px;border-radius:999px;overflow:hidden;background:var(--ds-superficie-2,#eef1f4)}.lgei-barra i{display:block;height:100%}
    .lgei-leg{display:flex;gap:14px;flex-wrap:wrap;margin:10px 0}.lgei-leg span{display:inline-flex;gap:6px;align-items:center}.lgei-leg i,.lgei-cor{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-1px}
    .lgei-autores{display:flex;flex-wrap:wrap;gap:6px 14px;border:1px solid var(--ds-borda,#dde2e7);border-radius:var(--ds-raio-p,6px);padding:8px 10px}.lgei-autores small{flex-basis:100%;color:var(--ds-texto-2,#5b6670)}
    .lgei-saldo ul{margin:0;padding-left:18px}.lgei-bloq{color:var(--ds-erro,#b42318);font-weight:600;margin:6px 0 0}
    .lgei-docs{list-style:none;margin:6px 0 0;padding:0;display:grid;gap:4px}.lgei-docs li{display:flex;gap:10px;align-items:center;justify-content:space-between;border-bottom:1px solid var(--ds-borda,#dde2e7);padding:4px 0}
    .lgei-docs li[hidden],.lgei-cnes[hidden]{display:none}`;
  document.head.appendChild(css);
})();
