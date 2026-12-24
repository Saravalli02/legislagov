/* =====================================================================
   LegislaGov — PROTOCOLO
   Tudo o que entra e sai da Câmara recebe um número oficial (por tipo e ano), dado pelo servidor.
   · Protocolar: tipo, de onde veio, para quem vai, assunto, anexos (arquivo ou foto do celular).
   · Recibo de protocolo em 2 vias (Câmara e interessado): número, data, hora, assunto e quem protocolou.
   · Andamento: encaminhar para outro setor, concluir, reabrir, anexar mais arquivos.
   · Reservar número (ofício que ainda vai ser escrito) e registrar documento antigo com número manual.
   Dados: lgv9_numeracao_v1 (lista, igual ao formato anterior) e lgv9_setores_v1 (setores).
   ===================================================================== */
(function () {
  const KEY = 'lgv9_numeracao_v1', SET = 'lgv9_setores_v1';
  const SETORES_BASE = ['Protocolo', 'Secretaria', 'Procuradoria Legislativa', 'Presidente da Câmara', 'Vereadores', 'Contabilidade', 'Tesouraria', 'Externo — Prefeitura Municipal'];
  const FORA = '__fora__';
  const TIPOS = [
    ['Documento recebido', 'Carta, pedido ou documento que chegou de fora'],
    ['Ofício', 'Ofício enviado ou recebido'],
    ['Requerimento', 'Pedido formal'],
    ['Projeto de Lei', 'Vai para a tramitação da Câmara'],
    ['Indicação', 'Sugestão ao Executivo'],
    ['Moção', 'Aplauso, apoio ou pesar'],
    ['Memorando', 'Comunicação interna'],
    ['Parecer jurídico', 'Parecer da Procuradoria sobre qualquer assunto'],
    ['Portaria', 'Ato da Presidência'],
    ['Outro', 'Qualquer outro documento'],
  ];
  const ST = { registrado: ['Em andamento', 'and'], encaminhado: ['Em andamento', 'and'], concluido: ['Concluído', 'ok'], reservado: ['Número reservado', 'res'], rascunho: ['Rascunho', 'res'] };
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ler = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const UI = () => window.lgtUI;
  const aviso = (m, t, ti) => UI() ? UI().aviso(m, t, ti) : alert(m);
  const eu = () => { try { return typeof usuarioAtual !== 'undefined' ? usuarioAtual : null; } catch (e) { return null; } };
  const meuNome = () => (eu() && (eu().nome || eu().usuario)) || 'Usuário';
  const municipio = () => { try { return (typeof municipioAtual !== 'undefined' && municipioAtual) ? municipioAtual.replace(/\s[—-]\s[A-Z]{2}$/, '') : 'Neves Paulista'; } catch (e) { return 'Neves Paulista'; } };
  const registros = () => ler(KEY, []).filter(x => x && x.id);
  const setores = () => { const s = ler(SET, null); return Array.isArray(s) && s.length ? s : SETORES_BASE; };
  const quando = iso => { if (!iso) return '—'; const d = new Date(iso); return isNaN(d) ? '—' : d.toLocaleDateString('pt-BR') + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
  const numero = r => `${r.type} ${r.number}`;
  /* ---- prazo para resposta (conta a partir do encaminhamento; quem está com o documento recebe o aviso) ---- */
  const PRAZO_OP = [['', 'Sem prazo'], ['3u', '3 dias úteis'], ['5u', '5 dias úteis'], ['10u', '10 dias úteis'], ['15c', '15 dias corridos'], ['30c', '30 dias corridos'], ['data', 'Escolher a data…']];
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dBR = s => { const [a, m, d] = String(s).split('-'); return `${d}/${m}/${a}`; };
  function somarDias(n, uteis) { const d = new Date(); if (!uteis) { d.setDate(d.getDate() + n); return d; } let k = 0; while (k < n) { d.setDate(d.getDate() + 1); const w = d.getDay(); if (w !== 0 && w !== 6) k++; } return d; }
  const campoPrazo = id => `<div class="lgpr-2col lgpr-prazo"><label>Prazo para resposta<select id="${id}">${PRAZO_OP.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label><label id="${id}-dl" hidden>Até o dia<input type="date" id="${id}-data" min="${ymd(new Date())}"></label></div>`;
  function ligarPrazo(id) { const s = $('#' + id); if (s) s.onchange = () => { $('#' + id + '-dl').hidden = s.value !== 'data'; }; }
  function lerPrazo(id) {
    const s = $('#' + id); const v = s ? s.value : ''; if (!v) return '';
    if (v === 'data') { const d = ($('#' + id + '-data') || {}).value; if (!d) throw new Error('Escolha a data do prazo.'); return d; }
    return ymd(somarDias(parseInt(v, 10), v.endsWith('u')));
  }
  function semaforo(r) {
    if (!r || !r.prazo || ['concluido', 'reservado', 'rascunho'].includes(r.status)) return null;
    const vence = new Date(r.prazo + 'T23:59:59'), ini = new Date(r.prazoDesde || r.createdAt || Date.now()), agora = new Date();
    if (isNaN(vence)) return null;
    const total = Math.max(1, vence - ini), resta = vence - agora, dias = Math.ceil(resta / 864e5);
    const cor = resta < 0 ? 'vermelho' : (dias <= 2 || resta < total * 0.3) ? 'amarelo' : 'verde';
    return { vence: vence.toISOString(), desde: ini.toISOString(), dias, cor, com: r.to, cfg: { nome: 'Prazo do protocolo', quem: r.to },
      txt: resta < 0 ? `vencido há ${Math.max(1, -dias)} dia(s)` : dias <= 0 ? 'vence hoje' : dias === 1 ? 'vence amanhã' : `vence em ${dias} dias (${dBR(r.prazo)})` };
  }
  /* ---- para quem vai: setor e, se quiser, uma pessoa; e o pedido de "marcar como recebido" ---- */
  const lc = x => String(x || '').trim().toLocaleLowerCase('pt-BR');
  const pessoas = () => { try { return (window.lgtUsuariosLista ? lgtUsuariosLista() : []).filter(u => u && u.usuario); } catch (e) { return []; } };
  const doSetor = (u, setor) => { try { return !!window.lgSetoresDe && lgSetoresDe(u).some(x => lc(x) === lc(setor)); } catch (e) { return false; } };
  function opcPessoas(setor, sel) {
    const l = pessoas().sort((a, b) => String(a.nome || a.usuario).localeCompare(String(b.nome || b.usuario), 'pt-BR'));
    const op = u => `<option value="${esc(u.usuario)}" ${lc(u.usuario) === lc(sel) ? 'selected' : ''}>${esc(u.nome || u.usuario)}${u.cargo ? ' — ' + esc(u.cargo) : ''}</option>`;
    const d = l.filter(u => doSetor(u, setor)), o = l.filter(u => !doSetor(u, setor));
    return `<option value="">Qualquer pessoa do setor</option>${d.length ? `<optgroup label="Do setor ${esc(setor)}">${d.map(op).join('')}</optgroup>` : ''}${o.length ? `<optgroup label="Outras pessoas">${o.map(op).join('')}</optgroup>` : ''}`;
  }
  const campoPessoa = (id, setor, sel) => `<div class="lgpr-2col lgpr-quem"><label>Pessoa (opcional)<select id="${id}">${opcPessoas(setor, sel)}</select></label>
    <label class="lgpr-check"><input type="checkbox" id="${id}-rec"> <span>Pedir que marque <b>Recebido</b> quando o documento chegar</span></label></div>`;
  function ligarPessoa(id, selSetor) { const s = $(selSetor), p = $('#' + id); if (s && p) s.addEventListener('change', () => { p.innerHTML = opcPessoas(s.value, p.value); }); }
  function lerPessoa(id) { const p = $('#' + id); const login = p ? p.value : ''; const u = login ? pessoas().find(x => lc(x.usuario) === lc(login)) : null; return { login: u ? u.usuario : '', nome: u ? (u.nome || u.usuario) : '', recibo: !!($('#' + id + '-rec') || {}).checked }; }
  const comQuem = r => (r.to || '—') + (r.toPessoa ? ' — ' + r.toPessoa : '');
  // quem pode marcar "Recebido": a pessoa indicada; sem pessoa, quem é do setor; e o administrador
  function possoReceber(r) {
    const rec = r && r.recebimento; const me = eu(); if (!rec || !me) return false;
    if (rec.login) return lc(rec.login) === lc(me.usuario) || (window.lgPerfil && lgPerfil(me) === 'adm');
    return doSetor(me, rec.setor) || (window.lgPerfil && lgPerfil(me) === 'adm');
  }
  const chipRec = r => r.recebimento && r.status !== 'concluido' ? `<span class="lgav-chip c-amarelo lgpr-chip-rec">Aguardando recebimento</span>` : '';
  window.lgprAguardandoRecebimento = () => registros().filter(r => r.recebimento && r.status !== 'concluido');
  window.lgprDestino = r => r.toLogin ? ['u:' + r.toLogin] : ['setor:' + r.to];
  const chipPrazo = pz => pz ? `<span class="lgav-chip c-${pz.cor}">${ic('prazo')}${esc(pz.txt)}</span>` : '';
  window.lgprSemaforo = semaforo;
  window.lgprComPrazo = () => registros().map(r => ({ r, pz: semaforo(r) })).filter(x => x.pz);
  /* 24/12/2026: painéis dos setores (Procuradoria, Vereador) — só leitura */
  window.lgprDoSetor = re => registros().filter(r => !['concluido', 'reservado', 'rascunho'].includes(r.status) && (re.test(r.to || '') || (r.toLogin && re.test(r.toLogin))))
    .map(r => ({ id: r.id, numero: numero(r), tipo: r.type, assunto: r.subject || '', de: r.from === 'Externo' ? (r.pessoa || 'Externo') : (r.from || ''), para: r.to || '', desde: r.createdAt, pz: semaforo(r), aguardaRecebimento: !!r.recebimento }));
  window.lgprListaSetores = () => setores().filter(s => !/^Externo/i.test(s));
  const ic = n => (window.lgv31Icon ? lgv31Icon(n) : '');

  function gravar(lista) {
    try { localStorage.setItem(KEY, JSON.stringify(lista)); return true; }
    catch (e) { aviso('Não foi possível gravar. Tente de novo.', 'erro'); return false; }
  }
  function atualizar(id, fn) { const l = registros(); const r = l.find(x => x.id === id); if (!r) return null; fn(r); return gravar(l) ? r : null; }

  async function pedirNumero(tipo, ano, manual) {
    try {
      const r = await fetch('/api/protocolo/numero', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-LG': '1' }, body: JSON.stringify({ tipo, ano, manual: manual || null }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.numero) return d.numero;
      if (r.status === 409 || r.status === 403) throw new Error(d.erro || 'Número recusado.');
      if (r.status !== 404) throw new Error(d.erro || 'O servidor não respondeu.');
    } catch (e) { if (!/Failed to fetch|NetworkError|404/.test(e.message)) throw e; }
    // sem servidor (cópia local): próximo da lista
    const usados = registros().filter(x => x.type === tipo && +x.year === +ano).map(x => +x.sequence);
    if (manual) { if (usados.includes(+manual)) throw new Error(`O número ${manual} já foi usado em ${tipo} ${ano}.`); return +manual; }
    return Math.max(0, ...usados) + 1;
  }
  const lerArquivo = f => new Promise((ok, erro) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = erro; r.readAsDataURL(f); });

  /* ================= tela ================= */
  let filtro = { q: '', st: 'todos', tipo: '', ano: '' };
  function criarView() {
    if ($('#view-lgpr')) return;
    const main = document.querySelector('#app main') || document.querySelector('main'); if (!main) return;
    main.insertAdjacentHTML('beforeend', '<section class="view lgt lgpr" id="view-lgpr" style="display:none"></section>');
    const nav = document.querySelector('aside.sidebar nav.primary-nav') || document.querySelector('aside.sidebar');
    if (nav) { const b = document.createElement('button'); b.className = 'nav-item'; b.dataset.nav = 'lgpr'; b.hidden = true; b.style.display = 'none'; nav.appendChild(b); }
  }
  window.lgprAbrir = function (id) {
    criarView();
    if (typeof gotoShared === 'function') gotoShared('lgpr'); else { document.querySelectorAll('section.view').forEach(s => s.style.display = 'none'); $('#view-lgpr').style.display = 'block'; }
    if (window.lgv31Mark) lgv31Mark('protocolo');
    scrollTo(0, 0); desenhar();
    if (id) setTimeout(() => lgprVer(id), 50);
  };
  window.lgv9Open = function () { lgprAbrir(); };
  window.lgv9Close = function () { };

  function desenhar() {
    const el = $('#view-lgpr'); if (!el) return;
    const todos = registros().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const anos = [...new Set(todos.map(r => r.year))].sort((a, b) => b - a);
    const tiposUsados = [...new Set(todos.map(r => r.type))].sort();
    const q = filtro.q.trim().toLowerCase();
    const lista = todos.filter(r => {
      if (filtro.st === 'andamento' && !['registrado', 'encaminhado'].includes(r.status)) return false;
      if (filtro.st === 'concluido' && r.status !== 'concluido') return false;
      if (filtro.st === 'reservado' && !['reservado', 'rascunho'].includes(r.status)) return false;
      if (filtro.tipo && r.type !== filtro.tipo) return false;
      if (filtro.ano && String(r.year) !== filtro.ano) return false;
      if (q && ![numero(r), r.subject, r.description, r.from, r.to, r.toPessoa, r.pessoa, r.user].join(' ').toLowerCase().includes(q)) return false;
      return true;
    });
    const n = s => todos.filter(r => s.includes(r.status)).length;
    el.innerHTML = `
      <div class="letterhead"><div><h1>Protocolo</h1><div class="date">Todo documento que entra ou sai da Câmara recebe um número. O número é dado pelo sistema e nunca se repete.</div></div>
        <div class="lgt-acoes"><button type="button" class="lgt-btn primario lgpr-grande" onclick="lgprNovo()">${ic('protocolo')}Protocolar documento</button></div></div>
      <div class="lgpr-busca">
        <label class="lgpr-q"><span class="lgpr-sr">Buscar</span><input type="search" id="lgpr-q" value="${esc(filtro.q)}" placeholder="Buscar número, assunto ou pessoa" autocomplete="off"></label>
        <div class="lgpr-chips" role="group" aria-label="Situação">
          ${[['todos', 'Todos', todos.length], ['andamento', 'Em andamento', n(['registrado', 'encaminhado'])], ['concluido', 'Concluídos', n(['concluido'])], ['reservado', 'Reservados', n(['reservado', 'rascunho'])]]
            .map(([k, t, c]) => `<button type="button" class="lgpr-chip" aria-pressed="${filtro.st === k}" data-st="${k}">${t} <span>${c}</span></button>`).join('')}
        </div>
        <div class="lgpr-sel">
          <label>Tipo<select id="lgpr-tipo"><option value="">Todos</option>${tiposUsados.map(t => `<option ${filtro.tipo === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
          <label>Ano<select id="lgpr-ano"><option value="">Todos</option>${anos.map(a => `<option ${filtro.ano === String(a) ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
        </div>
      </div>
      <p class="lgpr-total" aria-live="polite">${lista.length === todos.length ? `${todos.length} protocolo(s)` : `${lista.length} de ${todos.length} protocolo(s)`}</p>
      ${lista.length ? `<ul class="lgpr-lista">${lista.map(linha).join('')}</ul>` : `<div class="lgpr-vazio"><b>${todos.length ? 'Nada encontrado com esses filtros' : 'Nenhum documento protocolado ainda'}</b><span>${todos.length ? 'Limpe a busca ou escolha outra situação.' : 'Quando chegar ou sair um documento, toque em "Protocolar documento". Ele recebe número, data e hora na hora.'}</span>${todos.length ? '' : '<button type="button" class="lgt-btn primario lgpr-grande" onclick="lgprNovo()">Protocolar o primeiro documento</button>'}</div>`}
      <div class="lgpr-rodape">
        <button type="button" class="lgt-btn" onclick="lgprReservar()">Reservar um número</button>
        <button type="button" class="lgt-btn" onclick="lgprRelacao()">Imprimir relação</button>
        <button type="button" class="lgt-btn" onclick="lgprGuia()">Guia de recebimento</button>
        <button type="button" class="lgt-btn" onclick="lgprPlanilha()">Baixar planilha</button>
        <button type="button" class="lgt-btn" onclick="lgprSetores()">Setores</button>
        ${window.lgrlPode && lgrlPode() ? `<button type="button" class="lgt-btn" onclick="window.lgrlAbrir&&lgrlAbrir('protocolos')">Relatórios</button>` : ''}
      </div>`;
    const qi = $('#lgpr-q'); qi.oninput = () => { filtro.q = qi.value; const pos = qi.selectionStart; desenhar(); const n2 = $('#lgpr-q'); n2.focus(); try { n2.setSelectionRange(pos, pos); } catch (e) { } };
    el.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { filtro.st = b.dataset.st; desenhar(); $(`[data-st="${filtro.st}"]`)?.focus(); });
    $('#lgpr-tipo').onchange = e => { filtro.tipo = e.target.value; desenhar(); };
    $('#lgpr-ano').onchange = e => { filtro.ano = e.target.value; desenhar(); };
  }
  function linha(r) {
    const [st, cls] = ST[r.status] || ['—', 'res'];
    const anexos = (r.anexos || []).length + (r.fileName && !(r.anexos || []).length ? 1 : 0);
    const onde = r.status === 'concluido' ? 'Concluído' : (r.to ? 'Com: ' + comQuem(r) : '');
    return `<li><button type="button" class="lgpr-item" onclick="lgprVer('${esc(r.id)}')">
      <span class="lgpr-num">${esc(r.type)} <b>${esc(r.number)}</b></span>
      <span class="lgpr-assunto">${esc(r.subject)}</span>
      <span class="lgpr-meta">${esc(r.pessoa || r.from || '')}${r.to ? ' → ' + esc(r.to) : ''} · ${esc(quando(r.registradoEm || r.createdAt))} · por ${esc(r.user || '—')}${anexos ? ` · ${anexos} anexo(s)` : ''}</span>
      <span class="lgpr-st ${cls}">${st}</span>${onde && r.status !== 'concluido' ? `<span class="lgpr-onde">${esc(onde)}</span>` : ''}${semaforo(r) || chipRec(r) ? `<span class="lgpr-chips-it">${chipPrazo(semaforo(r))}${chipRec(r)}</span>` : ''}</button></li>`;
  }

  /* ================= protocolar ================= */
  let novos = [];
  window.lgprNovo = function (reservaId) {
    const res = reservaId ? registros().find(x => x.id === reservaId) : null;
    novos = [];
    const opc = (sel) => setores().map(s => `<option ${s === sel ? 'selected' : ''}>${esc(s)}</option>`).join('');
    const tipoIni = res ? res.type : 'Documento recebido';
    UI().abrirModal(`<form class="lgt-form lgpr-form lgpr-form-largo" id="lgpr-f" novalidate>
      <div class="lgt-modal-cab"><h2 id="lgt-modal-t">${res ? 'Usar o número reservado ' + esc(numero(res)) : 'Protocolar documento'}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgt-campos lgpr-campos lgpr-grade-form">
        <fieldset class="lgpr-tipos lgpr-sec lgpr-sec-tipo" ${res ? 'disabled' : ''}><legend><span class="lgpr-n">1</span>Tipo de documento</legend>
          <div class="lgpr-grade">${TIPOS.map(([t, d]) => `<label class="lgpr-tile" title="${esc(d)}"><input type="radio" name="tipo" value="${esc(t)}" ${t === tipoIni ? 'checked' : ''}><span><b>${esc(t)}</b><small>${esc(d)}</small></span></label>`).join('')}
            ${res && !TIPOS.some(x => x[0] === res.type) ? `<label class="lgpr-tile"><input type="radio" name="tipo" value="${esc(res.type)}" checked><span><b>${esc(res.type)}</b></span></label>` : ''}</div>
          <label class="lgpr-outro" hidden>Qual tipo?<input name="tipoOutro" maxlength="50" placeholder="Ex.: Convite, Notificação, Contrato"></label>
        </fieldset>
        <div class="lgpr-col">
        <fieldset class="lgpr-sec"><legend><span class="lgpr-n">2</span>Origem e destino</legend>
          <div class="lgpr-2col">
            <label>Veio de<select name="from"><option value="${FORA}">Pessoa ou órgão de fora</option>${opc(res ? res.from : '')}</select></label>
            <label>Vai para<select name="to" id="lgpr-to-novo">${opc(res ? res.to : 'Secretaria')}</select></label>
          </div>
          <label class="lgpr-pessoa">Nome de quem trouxe ou enviou<input name="pessoa" maxlength="120" autocomplete="off" list="lgpr-dl-pessoas" placeholder="Ex.: Maria Aparecida, Prefeitura, Sabesp"></label>
          <datalist id="lgpr-dl-pessoas">${(() => { /* 24/12/2026: sugere quem já protocolou nesta Câmara (só o nome; nada é preenchido sozinho) */ const v = new Map(); registros().forEach(r => { const n = String(r.pessoa || '').trim(); if (n) v.set(n.toLowerCase(), n); }); return [...v.values()].sort((x, y) => x.localeCompare(y, 'pt-BR')).slice(0, 300).map(n => `<option value="${esc(n)}">`).join(''); })()}</datalist>
          <label class="lgpr-pessoa">Telefone ou e-mail para retorno (opcional)<input name="contato" maxlength="120" autocomplete="off" inputmode="email"></label>
        </fieldset>
        <fieldset class="lgpr-sec"><legend><span class="lgpr-n">5</span>Anexos</legend>
          <div class="lgpr-anexar">
            <label class="lgt-btn">Escolher arquivo<input type="file" id="lgpr-arq" multiple accept=".pdf,.doc,.docx,.odt,.xls,.xlsx,.jpg,.jpeg,.png" hidden></label>
            <label class="lgt-btn lgpr-foto">Tirar foto do documento<input type="file" id="lgpr-cam" accept="image/*" capture="environment" hidden></label>
          </div>
          <ul class="lgpr-anexos" id="lgpr-anexos" aria-live="polite"></ul>
          <p class="lgpr-dica">Até 10 MB por arquivo. Pode protocolar sem anexo e anexar depois.</p>
        </fieldset>
        </div>
        <div class="lgpr-col">
        <fieldset class="lgpr-sec"><legend><span class="lgpr-n">3</span>Responsável e prazo</legend>
          ${campoPessoa('lgpr-ps-novo', res ? res.to : 'Secretaria', '')}
          ${campoPrazo('lgpr-pz-novo')}
        </fieldset>
        ${res ? '' : `<fieldset class="lgpr-sec"><legend><span class="lgpr-n">6</span>Situações especiais</legend><details class="lgpr-mais"><summary>Registrar documento antigo (número já conhecido)</summary>
            <div class="lgpr-2col"><label>Número<input name="manual" type="number" min="1" inputmode="numeric" placeholder="Ex.: 37"></label><label>Ano<input name="ano" type="number" min="2000" max="2100" value="${new Date().getFullYear()}"></label></div>
            <p class="lgpr-dica">Só para documentos que já tinham número antes do sistema. O sistema avisa se o número já existe.</p></details>
          <details class="lgpr-mais"><summary>Protocolar vários iguais de uma vez</summary>
            <label>Quantidade<input name="qtd" type="number" min="1" max="50" value="1" inputmode="numeric"></label>
            <p class="lgpr-dica">Cada um recebe o próximo número, com o mesmo assunto, origem, destino e anexos.</p></details></fieldset>`}
        </div>
        <div class="lgpr-col">
        <fieldset class="lgpr-sec"><legend><span class="lgpr-n">4</span>Assunto</legend>
          <label class="lgpr-rot-acao"><span>Assunto</span><button type="button" class="lgt-mini" id="lgpr-ementas">Escolher ementa pronta</button><input name="subject" id="lgpr-assunto" required maxlength="200" value="${res && res.subject !== '(número reservado)' ? esc(res.subject) : ''}" placeholder="Ex.: Pedido de cópia da ata da sessão de 10/11"></label>
          <label>Informações complementares (opcional)<textarea name="description" rows="2" maxlength="4000" placeholder="O que ajuda quem vai receber">${res ? esc(res.description || '') : ''}</textarea></label>
        </fieldset>
        <section class="lgpr-sec lgpr-resumo" aria-labelledby="lgpr-resumo-t"><h3 id="lgpr-resumo-t"><span class="lgpr-n">${res ? 6 : 7}</span>Confirmação</h3><dl id="lgpr-resumo" aria-live="polite"></dl>
          <p class="lgpr-dica">Número, data e hora: o sistema dá na hora de protocolar.</p></section>
        </div>
        <p class="lgpr-erro" id="lgpr-erro" role="alert"></p>
      </div>
      <div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="submit" class="lgt-btn primario lgpr-grande" id="lgpr-ok">${res ? 'Protocolar com este número' : 'Protocolar'}</button></div>
    </form>`);
    const f = $('#lgpr-f');
    const quemFora = () => { const fora = f.from.value === FORA; f.querySelectorAll('.lgpr-pessoa').forEach(x => x.hidden = !fora); };
    const tipoOutro = () => { const t = f.querySelector('input[name=tipo]:checked'); $('.lgpr-outro', f).hidden = !(t && t.value === 'Outro'); };
    f.from.onchange = quemFora; f.querySelectorAll('input[name=tipo]').forEach(i => i.onchange = tipoOutro);
    if (res && res.from) f.from.value = res.from;
    quemFora(); tipoOutro(); ligarPrazo('lgpr-pz-novo'); ligarPessoa('lgpr-ps-novo', '#lgpr-to-novo');
    const resumo = () => { const t = f.querySelector('input[name=tipo]:checked'), tp = t ? (t.value === 'Outro' ? (f.tipoOutro.value || 'Outro') : t.value) : '—';
      const de = f.from.value === FORA ? ((f.pessoa.value || '').trim() || 'Pessoa ou órgão de fora') : f.from.value, ps = $('#lgpr-ps-novo'), pz = $('#lgpr-pz-novo');
      const linhas = [['Tipo', tp], ['De', de], ['Para', f.to.value + (ps && ps.value ? ' · ' + ps.options[ps.selectedIndex].text : '')], ['Prazo', pz ? pz.options[pz.selectedIndex].text : 'Sem prazo'],
        ['Assunto', (f.subject.value || '').trim() || '— (obrigatório)'], ['Anexos', novos.length ? novos.length + ' arquivo(s)' : 'Nenhum']];
      $('#lgpr-resumo').innerHTML = linhas.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join(''); };
    f.addEventListener('input', resumo); f.addEventListener('change', resumo); setTimeout(resumo, 0);
    window.__lgprResumo = resumo;
    const anexar = async files => {
      for (const file of files) {
        if (file.size > 10 * 1024 * 1024) { aviso(file.name + ': o limite é 10 MB.', 'erro'); continue; }
        novos.push({ nome: file.name || 'foto.jpg', tipo: file.type, tamanho: file.size, url: await lerArquivo(file) });
      }
      desenharAnexos(); if (window.__lgprResumo) __lgprResumo();
    };
    $('#lgpr-arq').onchange = e => { anexar([...e.target.files]); e.target.value = ''; };
    $('#lgpr-cam').onchange = e => { anexar([...e.target.files].map((x, i) => new File([x], `foto-documento-${novos.length + i + 1}.jpg`, { type: x.type }))); e.target.value = ''; };
    desenharAnexos();
    const limparRasc = res ? null : (window.lgpxRascunho ? lgpxRascunho(f, 'protocolo') : null);
    if (window.lgpxLigarParecidas) lgpxLigarParecidas('#lgpr-assunto', res ? res.id : null);
    $('#lgpr-ementas').onclick = () => { const t = f.querySelector('input[name=tipo]:checked'); window.lgpxEmentas && lgpxEmentas('#lgpr-assunto', t ? (t.value === 'Outro' ? '' : t.value) : ''); };
    f.onsubmit = async ev => {
      ev.preventDefault();
      const erro = $('#lgpr-erro'); erro.textContent = '';
      let tipo = (f.querySelector('input[name=tipo]:checked') || {}).value || '';
      if (tipo === 'Outro') tipo = (f.tipoOutro.value || '').trim();
      const subject = f.subject.value.trim(), fora = f.from.value === FORA, pessoa = (f.pessoa.value || '').trim();
      if (!tipo) { erro.textContent = 'Escolha o tipo do documento.'; return; }
      if (fora && !pessoa) { erro.textContent = 'Escreva o nome de quem trouxe ou enviou o documento.'; f.pessoa.focus(); return; }
      if (!subject) { erro.textContent = 'Escreva o assunto.'; f.subject.focus(); return; }
      let prazo = ''; try { prazo = lerPrazo('lgpr-pz-novo'); } catch (x) { erro.textContent = x.message; return; }
      const ps = lerPessoa('lgpr-ps-novo');
      const qtd = res ? 1 : Math.max(1, Math.min(50, parseInt((f.qtd && f.qtd.value) || '1', 10) || 1));
      if (qtd > 1 && f.manual && f.manual.value) { erro.textContent = 'Para documento antigo com número conhecido, protocole um de cada vez.'; return; }
      const bt = $('#lgpr-ok'); bt.disabled = true; bt.textContent = qtd > 1 ? `Protocolando ${qtd}…` : 'Protocolando…';
      try {
        const ano = res ? res.year : (+(f.ano && f.ano.value) || new Date().getFullYear());
        const manual = res ? null : ((f.manual && f.manual.value) || '').trim();
        const seq = res ? res.sequence : await pedirNumero(tipo, ano, manual);
        const agora = new Date().toISOString();
        const base = {
          type: tipo, year: ano, sequence: seq, number: String(seq).padStart(4, '0') + '/' + ano, subject,
          from: fora ? 'Externo' : f.from.value, pessoa: fora ? pessoa : '', contato: fora ? (f.contato.value || '').trim() : '',
          to: f.to.value, description: f.description.value.trim(), status: 'registrado',
          anexos: novos.slice(), fileName: novos[0] ? novos[0].nome : '', user: meuNome(), antigo: !!manual,
          login: (eu() && eu().usuario) || '', cargo: (eu() && (eu().cargo || eu().setor)) || '',
          prazo, prazoDesde: prazo ? new Date().toISOString() : '',
          toPessoa: ps.nome, toLogin: ps.login,
          recebimento: ps.recibo ? { setor: f.to.value, pessoa: ps.nome, login: ps.login, desde: new Date().toISOString() } : null,
        };
        let r;
        if (res) {
          r = atualizar(res.id, x => { Object.assign(x, base, { createdAt: x.createdAt }); x.andamento = (x.andamento || []).concat([{ em: agora, por: meuNome(), acao: 'Protocolado', para: base.to, ...(ps.nome ? { pessoa: ps.nome } : {}), ...(ps.recibo ? { pedeRecibo: true } : {}), ...(prazo ? { prazo } : {}) }]); });
        } else {
          const novo = sq => ({ id: 'n' + Date.now() + Math.random().toString(36).slice(2, 7), createdAt: agora, ...base, sequence: sq, number: String(sq).padStart(4, '0') + '/' + ano, ...(qtd > 1 ? { lote: qtd } : {}), andamento: [{ em: agora, por: meuNome(), acao: manual ? 'Registro de documento antigo' : (qtd > 1 ? 'Protocolado em lote (' + qtd + ')' : 'Protocolado'), para: base.to, ...(ps.nome ? { pessoa: ps.nome } : {}), ...(ps.recibo ? { pedeRecibo: true } : {}), ...(prazo ? { prazo } : {}) }] });
          r = novo(seq); const l = registros(); l.push(r);
          for (let k = 1; k < qtd; k++) { bt.textContent = `Protocolando ${k + 1} de ${qtd}…`; const x = novo(await pedirNumero(tipo, ano, null)); l.push(x); try { window.registrarLog && registrarLog('Protocolo', numero(x) + ' — ' + x.subject + ' (lote)'); } catch (e) { } }
          if (!gravar(l)) throw new Error('Não foi possível gravar.');
          if (qtd > 1) r.loteAte = l[l.length - 1].number;
        }
        if (!r) throw new Error('Não foi possível gravar.');
        try { window.lgv10Notify && lgv10Notify(r.toLogin || ('setor:' + r.to), 'Novo protocolo para ' + comQuem(r), numero(r) + ' • ' + r.subject + ' • por ' + meuNome() + (r.prazo ? ' • prazo até ' + dBR(r.prazo) : '') + (r.recebimento ? ' • marque Recebido quando chegar' : ''), 'protocolo:' + r.id); } catch (e) { }
        try { window.registrarLog && registrarLog('Protocolo', numero(r) + ' — ' + r.subject); } catch (e) { }
        if (/^projeto de lei$/i.test(r.type)) paraTramitacao(r);
        if (limparRasc) limparRasc();
        sucesso(r);
        desenhar();
      } catch (e) { erro.textContent = e.message || 'Não foi possível protocolar.'; aviso('Motivo: ' + (e.message || 'erro desconhecido') + ' Nada foi protocolado; confira e tente de novo.', 'erro', 'Protocolo não realizado'); bt.disabled = false; bt.textContent = res ? 'Protocolar com este número' : 'Protocolar'; }
    };
  };
  function desenharAnexos() {
    const ul = $('#lgpr-anexos'); if (!ul) return;
    ul.innerHTML = novos.map((a, i) => `<li><span>${esc(a.nome)} <small>${Math.max(1, Math.round((a.tamanho || 0) / 1024))} KB</small></span><button type="button" class="lgt-mini perigo" data-tira="${i}">Tirar</button></li>`).join('');
    ul.querySelectorAll('[data-tira]').forEach(b => b.onclick = () => { novos.splice(+b.dataset.tira, 1); desenharAnexos(); });
  }
  // Projeto de Lei protocolado entra na tramitação (caixa de entrada da Câmara)
  function paraTramitacao(r) {
    try {
      if (typeof protocolos === 'undefined' || protocolos.some(p => p.id === 'pl-' + r.id)) return;
      const pl = { id: 'pl-' + r.id, numero: 'PL ' + r.number, full: 'PL-' + r.year + '-' + String(r.sequence).padStart(5, '0'), autor: r.pessoa || r.from || r.user, ementa: r.subject,
        unidade: r.pessoa || r.from, comissao: '—', status: 'enviado', data: new Date().toLocaleDateString('pt-BR'), docs: (r.anexos || []).map(a => a.nome), anexos: (r.anexos || []).map(a => ({ nome: a.nome, url: a.url })),
        timeline: [{ date: new Date().toLocaleString('pt-BR'), label: 'Projeto protocolado (' + r.type + ' ' + r.number + ') e enviado para recebimento da Câmara' }] };
      protocolos.unshift(pl); if (typeof sincronizarProtocolo === 'function') sincronizarProtocolo(pl, 'Projeto de Lei protocolado'); if (typeof renderAll === 'function') renderAll();
    } catch (e) { console.warn('protocolo → tramitação', e); }
  }
  function sucesso(r) {
    aviso(`${r.type} nº ${r.number} protocolado e enviado para ${comQuem(r)}.`, 'ok', /^projeto de lei$/i.test(r.type) ? 'Projeto de lei protocolado com sucesso' : 'Protocolo realizado com sucesso');
    UI().abrirModal(`<div class="lgt-form lgpr-feito"><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Protocolado</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgpr-selo" role="status"><span>${esc(r.type)}</span><b>${esc(r.number)}${r.loteAte ? ' a ' + esc(r.loteAte) : ''}</b><small>${esc(quando(r.createdAt))}</small></div>
      <p class="lgt-p" style="text-align:center;padding:0 22px">${esc(r.subject)}<br>Enviado para <b>${esc(comQuem(r))}</b>${r.prazo ? `, com prazo até <b>${esc(dBR(r.prazo))}</b>` : ''}. ${/^projeto de lei$/i.test(r.type) ? 'Também entrou na caixa de matérias da Câmara.' : ''}</p>
      <div class="lgt-modal-rod lgpr-rod3"><button type="button" class="lgt-btn" onclick="lgprComprovante('${esc(r.id)}')">Recibo (PDF)</button><button type="button" class="lgt-btn" onclick="lgprEtiqueta('${esc(r.id)}')">Etiqueta</button><button type="button" class="lgt-btn" onclick="lgprNovo()">Protocolar outro</button><button type="button" class="lgt-btn primario" onclick="lgtFechar();lgprVer('${esc(r.id)}')">Ver protocolo</button></div></div>`);
  }

  /* ================= detalhe e andamento ================= */
  window.lgprVer = function (id, soLeitura) {
    const r = registros().find(x => x.id === id); if (!r) { aviso('Protocolo não encontrado.', 'erro'); return; }
    const [st, cls] = ST[r.status] || ['—', 'res'];
    const anexos = (r.anexos || []).filter(a => a && a.url);
    const antigo = r.fileName && !anexos.length ? `<li><button type="button" class="lgt-mini" onclick="lgv9Download('${esc(r.id)}')">${esc(r.fileName)}</button></li>` : '';
    const and = (r.andamento || [{ em: r.createdAt, por: r.user, acao: r.status === 'reservado' ? 'Número reservado' : 'Protocolado', para: r.to }]);
    const reservado = ['reservado', 'rascunho'].includes(r.status);
    const ro = !!soLeitura;
    UI().abrirModal(`<div class="lgt-form lgpr-det"><div class="lgt-modal-cab"><h2 id="lgt-modal-t">${esc(numero(r))}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgpr-det-corpo">
        <p class="lgpr-det-assunto">${esc(r.subject)} <span class="lgpr-st ${cls}">${st}</span></p>
        <dl class="lgpr-dl">
          <div><dt>Protocolado em</dt><dd>${esc(quando(r.registradoEm || r.createdAt))}</dd></div>
          <div><dt>Por</dt><dd>${esc(r.user || '—')}</dd></div>
          <div><dt>Veio de</dt><dd>${esc(r.pessoa ? r.pessoa + ' (fora da Câmara)' : (r.from || '—'))}${r.contato ? '<br><small>' + esc(r.contato) + '</small>' : ''}</dd></div>
          <div><dt>Está com</dt><dd>${esc(r.status === 'concluido' ? 'Concluído' : comQuem(r))}</dd></div>
          ${r.prazo && r.status !== 'concluido' ? `<div><dt>Prazo</dt><dd>até ${esc(dBR(r.prazo))} ${chipPrazo(semaforo(r))}</dd></div>` : ''}
        </dl>
        ${r.recebimento && r.status !== 'concluido' ? `<div class="lgpr-receber" role="status"><span><b>Aguardando recebimento</b> por ${esc(r.recebimento.pessoa || r.recebimento.setor)} desde ${esc(quando(r.recebimento.desde))}.</span>${!ro && possoReceber(r) ? `<button type="button" class="lgt-btn primario" onclick="lgprReceber('${esc(r.id)}')">Marcar como recebido</button>` : ''}</div>` : ''}
        ${r.description ? `<p class="lgpr-desc">${esc(r.description).replace(/\n/g, '<br>')}</p>` : ''}
        ${reservado ? '' : `<p class="lgpr-trava">${ic('cadeado')}<span><b>Protocolo travado.</b> ${r.registradoEm ? 'Registrado no servidor em ' + esc(quando(r.registradoEm)) + '. ' : ''}Número, data, assunto, quem apresentou e anexos não podem ser alterados nem apagados. Correções entram como andamento.</span></p>`}
        <h3>Anexos</h3>
        <ul class="lgpr-anexos">${anexos.map((a, k) => `<li><a href="${esc(a.url)}" target="_blank" rel="noopener" download="${esc(a.nome)}">${esc(a.nome)}</a>${!ro && !/\.p7s$/i.test(a.nome) && window.LG_SYNC && LG_SYNC.ativo ? ` <button type="button" class="lgt-mini" onclick="lgpxAssinarAnexo('${esc(r.id)}',${k})">Assinar</button>` : ''}</li>`).join('')}${antigo}${!anexos.length && !antigo ? '<li class="lgpr-dica">Nenhum anexo.</li>' : ''}</ul>
        <label class="lgt-btn lgpr-mais-anexo" ${ro ? 'hidden' : ''}>Anexar arquivo<input type="file" id="lgpr-add" multiple accept=".pdf,.doc,.docx,.odt,.xls,.xlsx,.jpg,.jpeg,.png,image/*" hidden></label>
        <h3>Andamento</h3>
        <ol class="lgpr-and">${and.map(a => `<li><b>${esc(a.acao)}</b>${a.para ? ' → ' + esc(a.para) + (a.pessoa ? ' — ' + esc(a.pessoa) : '') : ''}${a.pedeRecibo ? ' <small class="lgpr-pz">pediu confirmação de recebimento</small>' : ''}${a.prazo ? ` <small class="lgpr-pz">prazo até ${esc(dBR(a.prazo))}</small>` : ''}<small>${esc(quando(a.servidorEm || a.em))} · ${esc(a.por || '')}${a.login ? ' (' + esc(a.login) + ')' : ''}</small>${a.nota ? `<span>${esc(a.nota)}</span>` : ''}</li>`).join('')}</ol>
        ${reservado || ro ? '' : `<div class="lgpr-encaminhar" ${r.status === 'concluido' ? 'hidden' : ''}>
          <h3>Encaminhar ou concluir</h3>
          <label>Para<select id="lgpr-para">${setores().map(s => `<option ${s === r.to ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
          ${campoPessoa('lgpr-ps', r.to, '')}
          ${campoPrazo('lgpr-pz')}
          <label>Observação (opcional)<input id="lgpr-nota" maxlength="300" placeholder="Ex.: Para análise e resposta"></label>
          <button type="button" class="lgt-btn lgpr-corrigir" onclick="lgprMover('${esc(r.id)}','corrigir')">Registrar correção</button>
        </div>`}
      </div>
      <div class="lgt-modal-rod lgpr-rod3">
        ${ro ? '<button type="button" class="lgt-btn primario" onclick="lgtFechar()">Fechar</button>' : reservado ? `<button type="button" class="lgt-btn perigo" onclick="lgprCancelarReserva('${esc(r.id)}')">Cancelar reserva</button><button type="button" class="lgt-btn primario" onclick="lgprNovo('${esc(r.id)}')">Usar este número</button>`
        : r.status === 'concluido' ? `<button type="button" class="lgt-btn" onclick="lgprComprovante('${esc(r.id)}')">Recibo (PDF)</button><button type="button" class="lgt-btn" onclick="lgprMover('${esc(r.id)}','reabrir')">Reabrir</button>`
        : `<button type="button" class="lgt-btn" onclick="lgprComprovante('${esc(r.id)}')">Recibo (PDF)</button><button type="button" class="lgt-btn" onclick="lgprEtiqueta('${esc(r.id)}')">Etiqueta</button><button type="button" class="lgt-btn" onclick="lgprMover('${esc(r.id)}','concluir')">Concluir</button><button type="button" class="lgt-btn primario" onclick="lgprMover('${esc(r.id)}','encaminhar')">Encaminhar</button>`}
      </div></div>`);
    ligarPrazo('lgpr-pz'); ligarPessoa('lgpr-ps', '#lgpr-para');
    const add = $('#lgpr-add');
    if (add) add.onchange = async e => {
      const files = [...e.target.files]; const lista = [];
      for (const f of files) { if (f.size > 10 * 1024 * 1024) { aviso(f.name + ': o limite é 10 MB.', 'erro'); continue; } lista.push({ nome: f.name, tipo: f.type, tamanho: f.size, url: await lerArquivo(f) }); }
      if (!lista.length) return;
      atualizar(id, x => { x.anexos = (x.anexos || []).concat(lista); x.andamento = (x.andamento || []).concat([{ em: new Date().toISOString(), por: meuNome(), acao: 'Anexou ' + lista.map(a => a.nome).join(', ') }]); });
      aviso('Anexo incluído.'); lgprVer(id); desenhar();
    };
  };
  window.lgprMover = function (id, acao) {
    const para = $('#lgpr-para')?.value, nota = ($('#lgpr-nota')?.value || '').trim(), agora = new Date().toISOString();
    let prazo = ''; if (acao === 'encaminhar') { try { prazo = lerPrazo('lgpr-pz'); } catch (x) { aviso(x.message, 'erro', 'Não encaminhado'); return; } }
    const ps = acao === 'encaminhar' ? lerPessoa('lgpr-ps') : { login: '', nome: '', recibo: false };
    if (acao === 'corrigir' && !nota) { aviso('Escreva na observação o que está errado e qual é a informação certa. O registro original continua como está.', 'erro', 'Correção não registrada'); $('#lgpr-nota')?.focus(); return; }
    const r = atualizar(id, x => {
      if (acao === 'encaminhar') { x.to = para; x.toPessoa = ps.nome; x.toLogin = ps.login; x.status = 'encaminhado'; x.prazo = prazo; x.prazoDesde = prazo ? agora : '';
        x.recebimento = ps.recibo ? { setor: para, pessoa: ps.nome, login: ps.login, desde: agora } : null;
        x.andamento = (x.andamento || []).concat([{ em: agora, por: meuNome(), acao: 'Encaminhado', para, ...(ps.nome ? { pessoa: ps.nome } : {}), ...(ps.recibo ? { pedeRecibo: true } : {}), nota, ...(prazo ? { prazo } : {}) }]); }
      if (acao === 'concluir') { x.status = 'concluido'; x.recebimento = null; x.andamento = (x.andamento || []).concat([{ em: agora, por: meuNome(), acao: 'Concluído', nota }]); }
      if (acao === 'corrigir') { x.andamento = (x.andamento || []).concat([{ em: agora, por: meuNome(), acao: 'Correção registrada', nota }]); }
      if (acao === 'reabrir') { x.status = 'registrado'; x.andamento = (x.andamento || []).concat([{ em: agora, por: meuNome(), acao: 'Reaberto', para: x.to }]); }
    });
    if (!r) return;
    if (acao === 'encaminhar') { try { window.lgv10Notify && lgv10Notify(ps.login || ('setor:' + para), 'Protocolo encaminhado para ' + comQuem(r), numero(r) + ' • ' + r.subject + ' • por ' + meuNome() + (prazo ? ' • prazo até ' + dBR(prazo) : '') + (ps.recibo ? ' • marque Recebido quando chegar' : '') + (nota ? ' • ' + nota : ''), 'protocolo:' + r.id); } catch (e) { } }
    try { window.registrarLog && registrarLog('Protocolo ' + ({ encaminhar: 'encaminhado', concluir: 'concluído', corrigir: 'corrigido', reabrir: 'reaberto' }[acao] || acao), numero(r) + (acao === 'encaminhar' ? ' → ' + comQuem(r) + (prazo ? ' (prazo até ' + dBR(prazo) + ')' : '') : '')); } catch (e) { }
    aviso(acao === 'encaminhar' ? 'Encaminhado para ' + comQuem(r) + (prazo ? ', prazo até ' + dBR(prazo) : '') + '.' : acao === 'concluir' ? 'Protocolo concluído.' : acao === 'corrigir' ? 'Correção registrada no andamento. O registro original foi mantido.' : 'Protocolo reaberto.');
    lgprVer(id); desenhar();
  };

  window.lgprReceber = function (id) {
    const r0 = registros().find(x => x.id === id); if (!r0 || !r0.recebimento) return;
    if (!possoReceber(r0)) { aviso('Só ' + (r0.recebimento.pessoa || 'quem é do setor ' + r0.recebimento.setor) + ' pode marcar como recebido.', 'erro'); return; }
    const agora = new Date().toISOString(), pedido = r0.recebimento;
    const r = atualizar(id, x => { x.recebimento = null; x.recebidoEm = agora; x.recebidoPor = meuNome(); x.andamento = (x.andamento || []).concat([{ em: agora, por: meuNome(), acao: 'Recebido', para: x.to, ...(x.toPessoa ? { pessoa: x.toPessoa } : {}) }]); });
    if (!r) return;
    try { const quem = (r.andamento || []).slice().reverse().find(a => a.pedeRecibo); const login = quem && pessoas().find(u => lc(u.nome || u.usuario) === lc(quem.por)); window.lgv10Notify && lgv10Notify(login ? login.usuario : 'setor:' + (r.from || 'Protocolo'), 'Protocolo recebido: ' + numero(r), r.subject + ' • recebido por ' + meuNome() + ' (' + (pedido.pessoa || pedido.setor) + ') em ' + quando(agora), 'protocolo:' + r.id); } catch (e) { }
    try { window.registrarLog && registrarLog('Protocolo recebido', numero(r) + ' — por ' + meuNome()); } catch (e) { }
    aviso('Recebimento registrado com data e hora.', 'ok'); lgprVer(id); desenhar();
  };

  /* ================= reservar número ================= */
  window.lgprReservar = function () {
    UI().abrirModal(`<form class="lgt-form lgpr-form" id="lgpr-rf"><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Reservar um número</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgt-campos lgpr-campos"><p class="lgt-p">Para quando você precisa do número antes de terminar o documento (ex.: um ofício que ainda vai ser assinado). Depois, abra a reserva e toque em "Usar este número".</p>
        <label>Tipo<select name="tipo">${TIPOS.filter(t => t[0] !== 'Documento recebido' && t[0] !== 'Outro').map(t => `<option>${esc(t[0])}</option>`).join('')}</select></label>
        <label>Para que é (opcional)<input name="subject" maxlength="200" placeholder="Ex.: Ofício ao DER sobre a vicinal"></label>
        <p class="lgpr-erro" id="lgpr-rerro" role="alert"></p></div>
      <div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="submit" class="lgt-btn primario">Reservar</button></div></form>`);
    const f = $('#lgpr-rf');
    f.onsubmit = async e => {
      e.preventDefault(); const ano = new Date().getFullYear();
      try {
        const seq = await pedirNumero(f.tipo.value, ano), agora = new Date().toISOString();
        const r = { id: 'n' + Date.now() + Math.random().toString(36).slice(2, 7), type: f.tipo.value, year: ano, sequence: seq, number: String(seq).padStart(4, '0') + '/' + ano, subject: f.subject.value.trim() || '(número reservado)', from: '', to: '', description: '', status: 'reservado', createdAt: agora, user: meuNome(), anexos: [], andamento: [{ em: agora, por: meuNome(), acao: 'Número reservado' }] };
        const l = registros(); l.push(r); gravar(l); desenhar();
        UI().abrirModal(`<div class="lgt-form lgpr-feito"><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Número reservado</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div><div class="lgpr-selo" role="status"><span>${esc(r.type)}</span><b>${esc(r.number)}</b><small>Reservado para você</small></div><div class="lgt-modal-rod"><button type="button" class="lgt-btn primario" onclick="lgtFechar()">Pronto</button></div></div>`);
      } catch (x) { $('#lgpr-rerro').textContent = x.message; }
    };
  };
  window.lgprCancelarReserva = function (id) {
    UI().confirmar('Cancelar esta reserva? O número fica registrado como cancelado e não será usado de novo.', () => {
      atualizar(id, x => { x.status = 'concluido'; x.subject = '(reserva cancelada) ' + (x.subject === '(número reservado)' ? '' : x.subject); x.andamento = (x.andamento || []).concat([{ em: new Date().toISOString(), por: meuNome(), acao: 'Reserva cancelada' }]); });
      desenhar(); aviso('Reserva cancelada.');
    });
  };

  /* ================= comprovante, relação, planilha ================= */
  function janela(titulo, corpo) {
    const w = window.open('', '_blank'); if (!w) { aviso('Permita janelas deste site para imprimir.', 'erro'); return; }
    w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>
      body{font:14px/1.5 Arial,Helvetica,sans-serif;color:#111;max-width:760px;margin:24px auto;padding:0 18px}h1{font-size:18px;margin:0}h2{font-size:15px;margin:18px 0 6px}
      .cab{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:14px}.num{font-size:26px;font-weight:700;text-align:right}
      table{width:100%;border-collapse:collapse}td,th{border:1px solid #999;padding:6px 8px;text-align:left;vertical-align:top;font-size:12.5px}th{background:#eee}
      .ass{margin-top:60px;display:flex;gap:40px}.ass div{flex:1;border-top:1px solid #111;text-align:center;padding-top:4px;font-size:12px}.p{color:#444;font-size:12px}
      @media print{button{display:none}}</style></head><body>${corpo}<p><button onclick="print()">Imprimir</button></p></body></html>`);
    w.document.close(); setTimeout(() => { try { w.print(); } catch (e) { } }, 400);
  }
  /* ---------- recibo de protocolo em PDF (2 vias numa folha A4), com código de conferência e QR code ----------
     O código só o servidor calcula (HMAC): quem tiver o recibo confere em <endereço>/conferir.html. */
  const codigoLocal = r => { let h = 2166136261; for (const c of String(r.id) + r.createdAt + r.number) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } const t = (h >>> 0).toString(36).toUpperCase().padStart(7, '0'); return t.slice(0, 4) + '-' + t.slice(4, 8); };
  window.lgprCodigo = id => codigoDoServidor(id);
  async function codigoDoServidor(id) {
    if (!(window.LG_SYNC && LG_SYNC.ativo)) return { codigo: codigoLocal(registros().find(x => x.id === id) || { id }), demo: true };
    for (let i = 0; i < 10; i++) {   // o protocolo acabou de ser gravado: espera chegar ao servidor
      try {
        const r = await fetch('/api/protocolo/codigo?id=' + encodeURIComponent(id), { credentials: 'same-origin', headers: { 'X-LG': '1' } });
        if (r.ok) { const d = await r.json(); if (d.codigo) return { codigo: d.codigo }; }
        else if (r.status !== 404) break;
      } catch (e) { break; }
      await new Promise(ok => setTimeout(ok, 800));
    }
    return { codigo: '' };
  }
  function pdfRecibo(r, codigo, demo) {
    const K = window.lgsPdfKit; if (!K) throw new Error('gerador de PDF não carregou');
    const PW = 595.28, PH = 841.89, M = 40, LW = PW - 2 * M, ops = [];
    const T = (x, y, t, f, tam, cor) => ops.push(`${cor || '0'} g BT /${f === 'B' ? 'F2' : 'F1'} ${tam} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td ${K.lit(String(t))} Tj ET 0 g`);
    const TD = (xd, y, t, f, tam, cor) => T(xd - K.largura(String(t), f || 'H', tam), y, t, f, tam, cor);
    const L = (x1, y1, x2, y2, w, cor, tr) => ops.push(`${cor || '0'} G ${w || .6} w ${tr ? '[3 3] 0 d ' : ''}${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S [] 0 d 0 G`);
    const quando2 = r.registradoEm || r.createdAt, d = new Date(quando2);
    const dataHora = isNaN(d) ? '—' : d.toLocaleDateString('pt-BR') + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + (r.registradoEm ? ' (hora do servidor)' : '');
    const anexos = (r.anexos || []).map(a => a && a.nome).filter(Boolean); if (!anexos.length && r.fileName) anexos.push(r.fileName);
    const url = location.origin + '/conferir.html?c=' + encodeURIComponent(codigo || '');
    const linhas = [
      ['Protocolo nº', `${r.type} ${r.number}`],
      ['Data e hora', dataHora],
      ['Assunto', r.subject || '—', 3],
      ['Apresentado por', (r.pessoa || r.from || '—') + (r.contato ? ' — ' + r.contato : ''), 2],
      ['Encaminhado para', comQuem(r)],
      ['Anexos', anexos.length ? anexos.length + ' — ' + anexos.join('; ') : 'Nenhum', 2],
      ['Protocolado por', (r.user || '—') + (r.login ? ` (usuário: ${r.login})` : '') + (r.cargo ? ` — ${r.cargo}` : ''), 2],
    ];
    const qr = codigo && !demo && window.LGQR && LGQR.matriz ? LGQR.matriz(url) : null;
    const via = (top, nome) => {
      T(M, top - 14, 'CÂMARA MUNICIPAL DE ' + municipio().toUpperCase(), 'B', 12);
      T(M, top - 27, 'Estado de São Paulo', 'H', 8.5, '0.35');
      T(M, top - 42, 'RECIBO DE PROTOCOLO', 'B', 10);
      TD(PW - M, top - 14, nome, 'H', 8, '0.35');
      TD(PW - M, top - 30, r.type, 'B', 9.5, '0.3');
      TD(PW - M, top - 50, r.number, 'B', 21);
      L(M, top - 58, PW - M, top - 58, 1.2);
      let y = top - 74; const LAB = 104, VX = M + LAB, VW = LW - LAB;
      linhas.forEach(([lab, val, max], i) => {
        let ls = K.quebrar(val, i === 0 ? 'B' : 'H', 9.5, VW); if (max && ls.length > max) { ls = ls.slice(0, max); ls[max - 1] = ls[max - 1].replace(/.{0,3}$/, '…'); }
        T(M, y, lab, 'B', 8.5, '0.35');
        ls.forEach((l, k) => T(VX, y - k * 12, l, i === 0 ? 'B' : 'H', 9.5));
        y -= Math.max(1, ls.length) * 12 + 5; L(M, y + 8.5, PW - M, y + 8.5, .4, '0.82');
      });
      const ys = Math.min(y - 34, top - 250);
      L(M, ys, M + 220, ys, .6); L(PW - M - 220, ys, PW - M, ys, .6);
      T(M, ys - 11, 'Quem recebeu (Câmara)', 'H', 8, '0.35'); T(PW - M - 220, ys - 11, 'Quem entregou', 'H', 8, '0.35');
      const yb = ys - 30, Q = 78;
      if (qr) {
        const n = qr.n, b = 2, m = Q / (n + 2 * b), x0 = PW - M - Q, y0 = yb - Q; let ret = '';
        for (let rr = 0; rr < n; rr++) for (let c = 0; c < n; c++) if (qr.escuro(rr, c)) ret += `${(x0 + (c + b) * m).toFixed(2)} ${(y0 + Q - (rr + b + 1) * m).toFixed(2)} ${m.toFixed(3)} ${m.toFixed(3)} re `;
        ops.push('0 g ' + ret + 'f');
      }
      T(M, yb - 10, 'Código de conferência', 'B', 8.5, '0.35');
      T(M, yb - 28, codigo ? codigo + (demo ? '  (demonstração)' : '') : 'indisponível (sem conexão com o servidor)', 'B', codigo ? 17 : 10);
      if (codigo && !demo) {
        T(M, yb - 44, 'Confira a autenticidade deste recibo em ' + location.host + '/conferir.html', 'H', 8.5);
        T(M, yb - 56, 'digitando o código acima, ou aponte a câmera do celular para o QR code.', 'H', 8.5);
      }
      T(M, yb - 74, `Emitido em ${quando(new Date().toISOString())} · LegislaGov`, 'H', 7.5, '0.45');
    };
    via(PH - 34, '1ª via — Câmara');
    L(M - 10, PH / 2 + 2, PW - M + 10, PH / 2 + 2, .6, '0.5', true);
    TD(PW / 2 + K.largura('recorte aqui', 'H', 7) / 2, PH / 2 + 6, 'recorte aqui', 'H', 7, '0.5');
    via(PH / 2 - 18, '2ª via — Interessado');
    const conteudo = ops.join('\n'), dd = new Date(), p2 = v => String(v).padStart(2, '0');
    const objs = [];
    objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objs[2] = '<< /Type /Pages /Kids [6 0 R] /Count 1 >>';
    objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    objs[5] = `<< /Title ${K.lit('Recibo de protocolo ' + r.type + ' ' + r.number)} /Subject ${K.lit('Código de conferência ' + (codigo || '-'))} /Producer (LegislaGov) /CreationDate (D:${dd.getFullYear()}${p2(dd.getMonth() + 1)}${p2(dd.getDate())}${p2(dd.getHours())}${p2(dd.getMinutes())}${p2(dd.getSeconds())}) >>`;
    objs[6] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents 7 0 R >>`;
    objs[7] = `<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`;
    let s = '%PDF-1.7\n%âãÏÓ\n'; const off = [];
    for (let i = 1; i < objs.length; i++) { off[i] = s.length; s += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
    const xref = s.length; s += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + off.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
    s += `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 255; return out;
  }
  let urlRecibo = null;
  window.lgprComprovante = async function (id) {
    const r0 = registros().find(x => x.id === id); if (!r0) return;
    const vai = async () => {
      const { codigo, demo } = await codigoDoServidor(id);
      const r = registros().find(x => x.id === id) || r0;   // já com a hora do servidor
      return { r, codigo, demo, pdf: pdfRecibo(r, codigo, demo) };
    };
    let res;
    try { res = window.lgCarregando ? await lgCarregando('Gerando o recibo…', vai, 'Recibo pronto') : await vai(); }
    catch (e) { aviso('Motivo: ' + (e.message || 'erro desconhecido'), 'erro', 'Recibo não gerado'); return; }
    const { r, codigo, demo, pdf } = res;
    if (urlRecibo) URL.revokeObjectURL(urlRecibo);
    urlRecibo = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
    const nomeArq = ('Recibo-protocolo-' + r.type + '-' + r.number).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-') + '.pdf';
    UI().abrirModal(`<div class="lgt-form lgpr-feito"><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Recibo de protocolo</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgpr-selo" role="status"><span>${esc(r.type)}</span><b>${esc(r.number)}</b><small>${codigo ? 'Código de conferência <strong>' + esc(codigo) + '</strong>' + (demo ? ' (demonstração)' : '') : 'Sem código: o servidor não respondeu'}</small></div>
      <p class="lgt-p" style="text-align:center;padding:0 22px">PDF em uma folha A4, com a via da Câmara e a via de quem entregou o documento.${codigo && !demo ? ' Quem recebe o recibo confere em <b>' + esc(location.host) + '/conferir.html</b> ou pelo QR code.' : ''}</p>
      <div class="lgt-modal-rod lgpr-rod3"><a class="lgt-btn" href="${urlRecibo}" target="_blank" rel="noopener">Abrir e imprimir</a><a class="lgt-btn primario" href="${urlRecibo}" download="${esc(nomeArq)}">Baixar PDF</a></div></div>`);
    try { window.registrarLog && registrarLog('Recibo de protocolo emitido', numero(r) + (codigo ? ' · código ' + codigo : '')); } catch (e) { }
  };
  window.lgprRelacao = function () {
    const l = registros().filter(r => (!filtro.tipo || r.type === filtro.tipo) && (!filtro.ano || String(r.year) === filtro.ano)).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    janela('Relação de protocolos', `<div class="cab"><div><h1>Câmara Municipal de ${esc(municipio())}</h1><div class="p">Relação de protocolos${filtro.tipo ? ' — ' + esc(filtro.tipo) : ''}${filtro.ano ? ' — ' + esc(filtro.ano) : ''} · emitida em ${esc(quando(new Date().toISOString()))}</div></div></div>
      <table><thead><tr><th>Número</th><th>Data</th><th>Assunto</th><th>De → Para</th><th>Protocolado por</th><th>Situação</th></tr></thead><tbody>${l.map(r => `<tr><td>${esc(numero(r))}</td><td>${esc(quando(r.registradoEm || r.createdAt))}</td><td>${esc(r.subject)}</td><td>${esc(r.pessoa || r.from || '')} → ${esc(comQuem(r))}</td><td>${esc(r.user || '')}</td><td>${esc((ST[r.status] || ['—'])[0])}</td></tr>`).join('') || '<tr><td colspan="6">Nenhum protocolo.</td></tr>'}</tbody></table>`);
  };
  window.lgprPlanilha = function () {
    const campos = [['Número', r => numero(r)], ['Tipo', r => r.type], ['Ano', r => r.year], ['Data', r => quando(r.createdAt)], ['Assunto', r => r.subject], ['Veio de', r => r.pessoa || r.from], ['Contato', r => r.contato], ['Está com', r => r.to], ['Pessoa', r => r.toPessoa], ['Situação', r => (ST[r.status] || ['—'])[0] + (r.recebimento && r.status !== 'concluido' ? ' (aguardando recebimento)' : '')], ['Recebido por', r => r.recebidoPor ? r.recebidoPor + ' em ' + quando(r.recebidoEm) : ''], ['Protocolado por', r => r.user], ['Usuário', r => r.login], ['Registrado no servidor', r => r.registradoEm ? quando(r.registradoEm) : ''], ['Anexos', r => (r.anexos || []).map(a => a.nome).join(' | ')]];
    const csv = '﻿' + campos.map(c => c[0]).join(';') + '\r\n' + registros().map(r => campos.map(c => '"' + String(c[1](r) ?? '').replace(/"/g, '""') + '"').join(';')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = 'protocolos.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  window.lgv9Export = window.lgprPlanilha;
  window.lgv9Download = function (id) { const r = registros().find(x => x.id === id), d = localStorage.getItem('lgv9_file_' + id); if (!r || !d) { aviso('Este anexo antigo ficou só no computador de quem protocolou.', 'erro'); return; } const a = document.createElement('a'); a.href = d; a.download = r.fileName; a.click(); };

  /* ================= setores ================= */
  window.lgprSetores = function () {
    const desenharS = () => {
      const l = setores();
      UI().abrirModal(`<form class="lgt-form lgpr-form" id="lgpr-sf"><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Setores do protocolo</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
        <div class="lgt-campos lgpr-campos"><p class="lgt-p">São as opções de "Veio de" e "Vai para".</p>
        <ul class="lgpr-anexos">${l.map((s, i) => `<li><span>${esc(s)}</span><button type="button" class="lgt-mini perigo" data-rm="${i}">Tirar</button></li>`).join('')}</ul>
        <div class="lgpr-2col"><label>Novo setor<input name="novo" maxlength="80" placeholder="Ex.: Controle Interno"></label><div style="align-self:end"><button type="submit" class="lgt-btn primario">Incluir</button></div></div></div>
        <div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar();lgprAbrir()">Pronto</button></div></form>`);
      const f = $('#lgpr-sf');
      f.onsubmit = e => { e.preventDefault(); const n = f.novo.value.trim(); if (!n) return; const l2 = setores(); if (l2.some(x => x.toLowerCase() === n.toLowerCase())) { aviso('Esse setor já existe.', 'erro'); return; } l2.push(n); localStorage.setItem(SET, JSON.stringify(l2)); desenharS(); };
      f.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { const l2 = setores(); l2.splice(+b.dataset.rm, 1); localStorage.setItem(SET, JSON.stringify(l2)); desenharS(); });
    };
    desenharS();
  };

  addEventListener('storage', e => { if (e.key === KEY && $('#view-lgpr')?.style.display === 'block' && !document.querySelector('#lgt-modal:not([hidden])')) desenhar(); });

  /* ================= estilo ================= */
  const css = document.createElement('style'); css.id = 'lgpr-style'; css.textContent = `
  .lgpr-grande{height:48px!important;padding:0 22px!important;font-size:15px!important}
  .lgpr-busca{display:flex;flex-direction:column;gap:12px;margin:4px 0 10px}
  .lgpr-q input{width:100%;height:52px;border-radius:12px;border:1px solid var(--lg28-stroke);background:var(--lg28-panel);color:var(--lg28-ink);padding:0 16px;font-size:16px}
  .lgpr-q input:focus,.lgpr-form input:focus,.lgpr-form select:focus,.lgpr-form textarea:focus{outline:3px solid #1f4e7955;outline-offset:1px;border-color:#1f4e79}
  .lgpr-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
  .lgpr-chips{display:flex;gap:8px;flex-wrap:wrap}
  .lgpr-chip{min-height:40px;padding:0 14px;border-radius:999px;border:1px solid var(--lg28-stroke);background:var(--lg28-panel);color:var(--lg28-ink);font-weight:600;font-size:14px;cursor:pointer}
  .lgpr-chip span{color:var(--lg28-muted);font-weight:500;margin-left:4px}
  .lgpr-chip[aria-pressed=true]{background:#1f4e79;border-color:#1f4e79;color:#fff}.lgpr-chip[aria-pressed=true] span{color:#d6e4f2}
  .lgpr-sel{display:flex;gap:10px;flex-wrap:wrap}.lgpr-sel label{display:flex;flex-direction:column;gap:4px;font-size:12.5px;font-weight:600;color:var(--lg28-muted)}
  .lgpr-sel select{height:42px;min-width:170px;border-radius:9px;border:1px solid var(--lg28-stroke);background:var(--lg28-panel);color:var(--lg28-ink);padding:0 10px;font-size:14px}
  .lgpr-total{font-size:13px;color:var(--lg28-muted);margin:6px 0 8px}
  .lgpr-lista{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
  .lgpr-item{width:100%;text-align:left;display:grid;grid-template-columns:minmax(150px,auto) 1fr auto;grid-template-areas:"num assunto st" "num meta onde" "num meta pz";gap:2px 16px;align-items:center;padding:14px 16px;border-radius:12px;border:1px solid var(--lg28-stroke);background:var(--lg28-panel);color:var(--lg28-ink);cursor:pointer;font:inherit}
  .lgpr-item:hover{border-color:#1f4e79}.lgpr-item:focus-visible{outline:3px solid #1f4e7966;outline-offset:2px}
  .lgpr-num{grid-area:num;font-size:13px;color:var(--lg28-muted)}.lgpr-num b{display:block;font-size:20px;color:var(--lg28-ink);font-variant-numeric:tabular-nums;letter-spacing:-.01em}
  .lgpr-assunto{grid-area:assunto;font-weight:600;font-size:15px}.lgpr-meta{grid-area:meta;font-size:13px;color:var(--lg28-muted)}
  .lgpr-st{grid-area:st;justify-self:end;display:inline-block;padding:4px 10px;border-radius:999px;font-size:12.5px;font-weight:700;white-space:nowrap}
  .lgpr-st.and{background:#e3eefb;color:#1f4e79}.lgpr-st.ok{background:#e2f5ea;color:#17703f}.lgpr-st.res{background:#fbf1d9;color:#8a6200}
  .lgpr-item>.lgav-chip{grid-area:pz;justify-self:end}
  .lgpr-pz{color:#8a6200;font-weight:600}
  .lgpr-prazo{margin-top:6px}
  .lgpr-onde{grid-area:onde;justify-self:end;font-size:12.5px;color:var(--lg28-muted)}
  .lgpr-vazio{text-align:center;padding:40px 16px;border:1px dashed var(--lg28-stroke);border-radius:14px;display:flex;flex-direction:column;align-items:center;gap:8px}
  .lgpr-vazio b{font-size:16px}.lgpr-vazio span{color:var(--lg28-muted);max-width:52ch}
  .lgpr-rodape{display:flex;gap:8px;flex-wrap:wrap;margin-top:18px;padding-top:14px;border-top:1px solid var(--lg28-stroke)}
  .lgpr-form fieldset{border:0;margin:0 0 6px;padding:0;display:flex;flex-direction:column;gap:10px}
  .lgpr-form legend{font-weight:700;font-size:15px;color:var(--lg28-ink);margin-bottom:8px;padding:0}
  .lgpr-campos{display:flex;flex-direction:column;gap:14px}
  .lgpr-campos label{display:flex;flex-direction:column;gap:5px;font-size:13.5px;font-weight:600;color:var(--lg28-ink)}
  .lgpr-campos input:not([type=radio]):not([type=file]),.lgpr-campos select{height:46px!important;font-size:16px!important}
  .lgpr-campos textarea{font-size:16px!important}
  .lgpr-grade{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
  /* janela de protocolo larga (refino v4): 900 a 1200 px conforme a tela, seções em 3 colunas, 2 em telas médias e 1 no celular */
  #lgt-modal-box:has(.lgpr-form-largo){width:min(1180px,100%)}
  .lgt-modal:has(.lgpr-form-largo){padding:clamp(8px,2vh,24px) 14px}
  .lgpr-form-largo .lgt-modal-cab{padding:10px 20px}
  .lgpr-form-largo .lgpr-rot-acao .lgt-mini{min-height:0;height:28px;padding:0 10px;font-size:12.5px}
  .lgpr-grade-form{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:12px 16px!important;padding:14px 20px!important;align-items:start}
  .lgpr-grade-form>.lgpr-sec-tipo,.lgpr-grade-form>.lgpr-erro{grid-column:1/-1}
  .lgpr-grade-form>.lgpr-erro:empty{display:none}
  .lgpr-sec{margin:0!important;padding:10px 12px 12px!important;border:1px solid var(--lg28-stroke)!important;border-radius:12px!important;background:var(--lg28-panel);min-width:0;display:flex;flex-direction:column;gap:10px}
  .lgpr-sec>legend,.lgpr-sec>h3{display:flex;align-items:center;gap:8px;margin:0 0 2px;padding:0 4px;font:650 13.5px/1.2 var(--ds-fonte,Inter,sans-serif)!important;color:var(--lg28-ink)!important;float:none}
  .lgpr-sec>h3{padding:0}
  .lgpr-n{display:inline-grid;place-items:center;width:20px;height:20px;border-radius:6px;background:color-mix(in srgb,#1f4e79 14%,transparent);color:#1f4e79;font:700 11.5px/1 var(--ds-fonte,Inter,sans-serif)}
  .lgpr-sec-tipo .lgpr-grade{grid-template-columns:repeat(5,minmax(0,1fr))}
  .lgpr-sec-tipo .lgpr-tile span{min-height:52px;padding:7px 10px}
  .lgpr-sec-tipo .lgpr-tile b{font-size:13.5px}.lgpr-sec-tipo .lgpr-tile small{font-size:11.5px;line-height:1.3}
  .lgpr-sec .lgpr-2col{gap:10px}
  .lgpr-sec label small{font-weight:400;color:var(--lg28-muted)}
  .lgpr-sec .lgpr-quem,.lgpr-sec .lgpr-prazo{grid-template-columns:1fr!important}
  .lgpr-rot-acao{display:grid!important;grid-template-columns:1fr auto;align-items:center;row-gap:6px}
  .lgpr-rot-acao>input{grid-column:1/-1}
  .lgpr-rot-acao .lgt-mini{justify-self:end}
  .lgpr-sec textarea{min-height:64px}
  .lgpr-resumo dl{margin:0;display:grid;gap:4px}
  .lgpr-resumo dl>div{display:grid;grid-template-columns:72px 1fr;gap:8px;font-size:13px;line-height:1.35}
  .lgpr-resumo dt{color:var(--lg28-muted);font-weight:600}.lgpr-resumo dd{margin:0;color:var(--lg28-ink);font-weight:600;overflow-wrap:anywhere}
  .lgpr-form-largo .lgt-modal-rod{position:sticky;bottom:0;background:var(--lg28-panel);border-radius:0 0 16px 16px;padding:10px 20px}
  .lgpr-form-largo .lgpr-mais summary{font-size:12.5px}

  .lgpr-form-largo .lgpr-sec input:not([type=checkbox]):not([type=radio]):not([type=file]),.lgpr-form-largo .lgpr-sec select{height:38px!important;min-height:0!important;padding-top:0!important;padding-bottom:0!important;font-size:14px!important}
  .lgpr-form-largo .lgpr-sec textarea{font-size:14px!important;padding:8px 10px!important}
  .lgpr-form-largo .lgpr-sec label{gap:5px!important;font-size:12.5px!important}
  .lgpr-form-largo .lgpr-anexar{display:flex!important;flex-wrap:wrap;gap:8px}
  .lgpr-form-largo .lgpr-anexar .lgt-btn{min-height:34px!important;height:34px;padding:0 12px!important;font-size:13px!important;display:inline-flex;align-items:center}
  .lgpr-form-largo .lgpr-dica{margin:0!important;font-size:12px!important;line-height:1.4}
  .lgpr-form-largo .lgpr-quem .checkbox,.lgpr-form-largo .lgpr-quem label:has(input[type=checkbox]){font-size:12.5px!important}

  .lgpr-grade-form>.lgpr-col{display:flex;flex-direction:column;gap:12px;min-width:0}
  @media (max-width:1100px){.lgpr-grade-form>.lgpr-col{display:contents}}
  .lgpr-form-largo .lgpr-anexos:empty{display:none!important}
  .lgpr-form-largo .lgpr-mais{margin:0!important;padding:0!important;border:0!important}
  .lgpr-form-largo .lgpr-mais summary{padding:3px 0!important;margin:0!important}
  .lgpr-form-largo .lgpr-mais[open]{display:flex;flex-direction:column;gap:8px}
  .lgpr-resumo dl{grid-template-columns:1fr 1fr;column-gap:12px!important;row-gap:6px!important}
  .lgpr-resumo dl>div{grid-template-columns:1fr!important;gap:0!important}
  .lgpr-resumo dt{font-size:11.5px}.lgpr-resumo dd{font-size:13px}
  @media (max-height:860px){.lgpr-sec-tipo .lgpr-tile small{display:none}.lgpr-sec-tipo .lgpr-tile span{min-height:38px;justify-content:center}}
  @media (max-width:1100px){.lgpr-grade-form{grid-template-columns:repeat(2,minmax(0,1fr))!important}.lgpr-sec-tipo .lgpr-grade{grid-template-columns:repeat(4,minmax(0,1fr))}}
  @media (max-width:720px){.lgpr-grade-form{grid-template-columns:1fr!important;padding:12px!important}.lgpr-sec-tipo .lgpr-grade{grid-template-columns:repeat(2,minmax(0,1fr))}}
  .lgpr-tile{position:relative;cursor:pointer}.lgpr-tile input{position:absolute;opacity:0;inset:0;cursor:pointer}
  .lgpr-tile span{display:flex;flex-direction:column;gap:2px;min-height:64px;padding:10px 12px;border-radius:10px;border:1.5px solid var(--lg28-stroke);background:var(--lg28-panel)}
  .lgpr-tile b{font-size:14px}.lgpr-tile small{font-size:12px;color:var(--lg28-muted);font-weight:500}
  .lgpr-tile input:checked+span{border-color:#1f4e79;background:#eef4fb;box-shadow:inset 0 0 0 1px #1f4e79}
  html[data-lg27-theme=dark] .lgpr-tile input:checked+span,html[data-theme=dark] .lgpr-tile input:checked+span{border-color:#7fb2e5;background:#16263a;color:#f2f6fb;box-shadow:inset 0 0 0 1px #7fb2e5}
  html[data-lg27-theme=dark] .lgpr-tile input:checked+span b,html[data-theme=dark] .lgpr-tile input:checked+span b{color:#f2f6fb}
  html[data-lg27-theme=dark] .lgpr-n,html[data-theme=dark] .lgpr-n{background:#1d3550;color:#cfe3f8}
  .lgpr-tile input:focus-visible+span{outline:3px solid #1f4e7966;outline-offset:2px}
  .lgpr-tile input:disabled+span{opacity:.6}
  .lgpr-2col{display:grid;grid-template-columns:1fr 1fr;gap:10px}
  .lgpr-anexar{display:flex;gap:8px;flex-wrap:wrap}.lgpr-anexar .lgt-btn{height:46px}
  .lgpr-anexos{list-style:none;margin:6px 0;padding:0;display:flex;flex-direction:column;gap:6px}
  .lgpr-anexos li{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 12px;border:1px solid var(--lg28-stroke);border-radius:9px;font-size:14px;word-break:break-word}
  .lgpr-anexos li small{color:var(--lg28-muted);margin-left:6px}.lgpr-anexos a{color:#1f4e79;font-weight:600}
  .lgpr-dica{font-size:12.5px;color:var(--lg28-muted);margin:0;font-weight:500}
  .lgpr-mais summary{cursor:pointer;font-size:13.5px;color:var(--lg28-muted);font-weight:600;padding:6px 0}.lgpr-mais[open]{display:flex;flex-direction:column;gap:10px}
  .lgpr-erro{color:#b42318;font-weight:600;font-size:14px;margin:0;min-height:1em}
  .lgpr-selo{display:flex;flex-direction:column;align-items:center;gap:2px;margin:10px auto 14px;padding:18px 26px;border:2px solid #1f4e79;border-radius:14px;width:max-content;max-width:90%}
  .lgpr-selo span{font-size:14px;color:var(--lg28-muted);font-weight:600}.lgpr-selo b{font-size:34px;letter-spacing:-.02em;font-variant-numeric:tabular-nums;color:#1f4e79}.lgpr-selo small{color:var(--lg28-muted)}
  .lgpr-rod3{flex-wrap:wrap}
  .lgpr-det-corpo{padding:4px 22px 6px;display:flex;flex-direction:column;gap:8px}
  .lgpr-det-corpo h3{font-size:14px!important;margin:10px 0 0}
  .lgpr-det-assunto{font-size:16px;font-weight:600;margin:0;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
  .lgpr-dl{display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;margin:4px 0}.lgpr-dl dt{font-size:12px;color:var(--lg28-muted);font-weight:600}.lgpr-dl dd{margin:0;font-size:14px}
  .lgpr-desc{background:var(--lg28-bg,#f5f7fa);border-radius:9px;padding:10px 12px;margin:0;font-size:14px}
  .lgpr-and{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:6px;font-size:14px}.lgpr-and small{display:block;color:var(--lg28-muted);font-size:12.5px}.lgpr-and span{display:block;font-size:13px}
  .lgpr-encaminhar{display:flex;flex-direction:column;gap:8px}.lgpr-encaminhar label{display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600}
  .lgpr-encaminhar select,.lgpr-encaminhar input{height:44px;border-radius:9px;border:1px solid var(--lg28-stroke);padding:0 10px;font-size:15px;background:var(--lg28-panel);color:var(--lg28-ink)}
  .lgpr-mais-anexo{align-self:flex-start}
  .lgpr-form [hidden],.lgpr-det [hidden]{display:none!important}
  .lgpr-check{display:flex!important;flex-direction:row!important;align-items:center;gap:8px;font-weight:500;align-self:end;padding-bottom:10px}.lgpr-check input{width:20px;height:20px;flex:none;margin:0}
  .lgpr-receber{display:flex;flex-wrap:wrap;gap:10px 14px;align-items:center;justify-content:space-between;margin:2px 0 0;padding:10px 12px;border-radius:10px;background:#fbf1d9;color:#5c4100;font-size:13.5px;line-height:1.45}
  html[data-lgv31-layout] .lgpr-receber{background:color-mix(in srgb,#c58a00 16%,var(--lg28-panel));color:var(--lg28-ink)}
  .lgpr-chips-it{grid-area:pz;display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end}
  .lgpr-trava{display:flex;gap:10px;align-items:flex-start;margin:2px 0 0;padding:10px 12px;border-radius:10px;background:#eef4fb;color:#1f3b57;font-size:13px;line-height:1.45}
  .lgpr-trava .lgv31-ic{width:18px;height:18px;flex:0 0 18px;margin-top:1px;color:#1f4e79}
  html[data-lgv31-layout] .lgpr-trava{background:color-mix(in srgb,#1f4e79 14%,var(--lg28-panel));color:var(--lg28-ink)}
  .lgpr-corrigir{align-self:flex-start}
  @media(max-width:760px){
    .lgpr-item{grid-template-columns:1fr auto;grid-template-areas:"num st" "assunto assunto" "meta meta" "onde pz"}
    .lgpr-onde{justify-self:start}.lgpr-grade{grid-template-columns:1fr 1fr}.lgpr-2col,.lgpr-dl{grid-template-columns:1fr}
    .lgpr-sel select{min-width:0;width:100%}.lgpr-sel label{flex:1}
    #view-lgpr .letterhead .lgt-acoes,#view-lgpr .letterhead .lgt-btn{width:100%;justify-content:center}
    .lgpr-rodape .lgt-btn{flex:1 1 45%;justify-content:center}
  }`;
  document.head.appendChild(css);
})();

/* aviso de carregando nas tarefas pesadas (assets/carregando.js) */
(function () {
  const embrulhar = (nome, t, pronto) => { const f = window[nome]; if (typeof f !== 'function' || f._lgc) return;
    const g = function () { const a = arguments, eu = this; return window.lgCarregando ? window.lgCarregando(t, () => f.apply(eu, a), pronto) : f.apply(eu, a); };
    g._lgc = true; window[nome] = g; };
  embrulhar('lgprPlanilha', 'Gerando planilha…', 'Planilha pronta');
})();
