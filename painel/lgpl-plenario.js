/* =====================================================================
   LegislaGov — SESSÃO PLENÁRIA DIGITAL
   · Presidente (Painel do Vereador › Presidência) ou a Mesa/Secretaria (Administrativo › Sessão plenária):
     monta a pauta com as matérias prontas, publica a convocação, abre a sessão, registra presença e quórum,
     coloca cada item em votação, proclama o resultado (aplicado na tramitação) e gera a ata.
   · Vereador: registra presença e vota pelo Painel do Vereador (celular ou computador).
   · Telão: painel/telao.html mostra presença, item em votação, votos e resultado (atualiza sozinho).
   Regras usadas (a confirmar no Regimento Interno e na Lei Orgânica — ajustáveis em REGRAS):
     abertura com 1/3 dos vereadores; deliberação com a maioria absoluta presente;
     maioria simples = mais "sim" que "não" (empate: voto do Presidente);
     maioria absoluta = metade + 1 do total de vereadores; 2/3 = dois terços do total;
     veto: derrubado com a maioria absoluta (CF, art. 66, § 4º).
     O Presidente vota só para desempatar, salvo nas votações de maioria absoluta, 2/3 e veto.
   Os dados ficam neste navegador (lgpl_v1) até existir o servidor com banco de dados.
   ===================================================================== */
(function () {
  const KEY = 'lgpl_v1';
  const A = () => window.lgvrAPI;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = n => (window.lgv31Icon ? lgv31Icon(n) : '');
  const UI = () => window.lgtUI;
  const ler = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { UI() && UI().aviso('Espaço do navegador esgotado.', 'erro'); return false; } };
  const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const pad = n => String(n).padStart(2, '0');
  const hora = iso => { const d = new Date(iso); return `${pad(d.getHours())}h${pad(d.getMinutes())}`; };
  const dataBR = iso => new Date(iso).toLocaleDateString('pt-BR');
  const dataLonga = iso => new Date(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

  const REGRAS = {
    abertura: n => Math.ceil(n / 3),
    deliberar: n => Math.floor(n / 2) + 1,
    absoluta: n => Math.floor(n / 2) + 1,
    dois_tercos: n => Math.ceil(2 * n / 3),
  };
  const QUORUNS = { simples: 'Maioria simples', absoluta: 'Maioria absoluta', dois_tercos: 'Dois terços', veto: 'Veto (maioria absoluta para derrubar)' };
  const TIPOS_VOT = { nominal: 'Nominal', simbolica: 'Simbólica', secreta: 'Secreta' };
  const TURNOS = { unico: 'Turno único', '1': '1ª discussão (1º turno)', '2': '2ª discussão (2º turno)' };
  const TRIBUNA = { expediente: 'Oradores do Expediente', explicacoes: 'Explicações Pessoais' };
  const ESTADOS = { agendada: 'Agendada', convocada: 'Convocada', aberta: 'Em andamento', encerrada: 'Encerrada' };
  const EST_CLS = { agendada: 'av', convocada: 'an', aberta: 'vo', encerrada: 'ok' };

  /* ================= dados ================= */
  function dados() {
    const d = ler(KEY, null) || {};
    d.sessoes = Array.isArray(d.sessoes) ? d.sessoes : [];
    if (!d.semeado && A()) {
      // sessões já agendadas (agenda do Administrativo + calendário) entram como "agendadas"
      try { A().sessoes().forEach(s => { if (!d.sessoes.some(x => Math.abs(new Date(x.quando) - s.quando) < 6e4)) d.sessoes.push(novaBase(s.titulo, s.quando.toISOString(), s.local)); }); } catch (e) { }
      // só quem pode mexer na pauta grava (os demais só veem; evita aviso de "sem permissão" para a Procuradoria)
      if (!window.lgNivelArea || lgNivelArea('legislativo') === 'edicao') { d.semeado = true; gravar(KEY, d); }
    }
    return d;
  }
  const salvar = d => { const ok = gravar(KEY, d); try { window.lgavAtualizar && lgavAtualizar(); } catch (e) { } return ok; };
  function novaBase(titulo, quando, local) {
    const m = /^(\d+)ª Sess[aã]o (Ordinária|Extraordinária|Solene)/i.exec(titulo || '');
    return { id: uid('s'), numero: m ? +m[1] : '', tipo: m ? m[2] : 'Ordinária', titulo: titulo || 'Sessão Ordinária', quando, local: local || 'Plenário da Câmara Municipal', status: 'agendada', itens: [], presenca: {}, expediente: '', criadaEm: new Date().toISOString() };
  }
  const sessaoPorId = (d, id) => d.sessoes.find(s => s.id === id);
  const ordenadas = d => d.sessoes.slice().sort((a, b) => new Date(a.quando) - new Date(b.quando));
  function sessaoAtiva(d) {
    d = d || dados();
    const ab = d.sessoes.find(s => s.status === 'aberta'); if (ab) return ab;
    const h = new Date(); h.setHours(0, 0, 0, 0);
    return ordenadas(d).find(s => s.status !== 'encerrada' && new Date(s.quando) >= h) || null;
  }
  const comp = () => A().comp();
  const totalVer = () => comp().vereadores.length;
  const nomeVer = id => (comp().vereadores.find(v => v.id === id) || {}).nome || '—';
  const prot = id => A().listaProt().find(p => p.id === id);
  const ehVeto = p => !!(p && p.veto && !p.veto.resultado);
  const quorumPadrao = p => ehVeto(p) ? 'veto' : 'simples';
  const fasePadrao = p => (['IND', 'REQ', 'MOC'].includes(A().tipoDe(p)) ? 'expediente' : 'ordem');
  const presentes = s => Object.keys(s.presenca || {}).filter(id => comp().vereadores.some(v => v.id === id));

  /* ================= permissões ================= */
  function usuario() { try { return typeof usuarioAtual !== 'undefined' ? usuarioAtual : null; } catch (e) { return null; } }
  function operador() {
    // Presidente (pelo Painel do Vereador) ou a Mesa/Secretaria (adm, secretaria, procurador com edição no Administrativo)
    const u = usuario(); if (!u) return null;
    const a = A() && A().atual();
    if (a && a.v.id === comp().presidente && A().podeEditar()) return { tipo: 'presidente', nome: a.v.nome, demo: a.demo };
    const pf = window.lgPerfil ? lgPerfil(u) : '';
    if (['adm', 'secretaria', 'procurador'].includes(pf) && (!window.lgNivelArea || lgNivelArea('legislativo') === 'edicao')) return { tipo: 'mesa', nome: u.nome || 'Mesa', demo: pf === 'adm' };
    return null;
  }
  const exigeOperador = () => { const o = operador(); if (!o) { UI().aviso('Só o Presidente da Câmara ou a Mesa/Secretaria conduzem a sessão.', 'erro'); return null; } return o; };
  const podeSimular = () => { const u = usuario(); const pf = window.lgPerfil ? lgPerfil(u) : ''; const a = A() && A().atual(); return pf === 'adm' || pf === 'procurador' || !!(a && a.demo); };

  /* ================= contagem ================= */
  function quemVota(s, it) {
    const pres = comp().presidente; const q = it.quorum;
    return presentes(s).filter(id => id !== pres || q !== 'simples');
  }
  function apurar(s, it) {
    const n = totalVer(); const votos = it.votos || {}; const conta = v => Object.values(votos).filter(x => x === v).length;
    let sim = conta('Sim'), nao = conta('Não'), abst = conta('Abstenção');
    if (it.tipoVot === 'secreta') { const u = it.urna || {}; sim = u.Sim || 0; nao = u['Não'] || 0; abst = u['Abstenção'] || 0; }
    if (it.tipoVot === 'simbolica') { const x = it.simbolica || {}; sim = +x.sim || 0; nao = +x.nao || 0; abst = +x.abst || 0; }
    let aprovado = null, regra = '', precisa = 0, empate = false;
    if (it.quorum === 'simples') { regra = 'mais votos “sim” que “não”'; if (sim > nao) aprovado = true; else if (nao > sim) aprovado = false; else { empate = true; aprovado = it.desempate ? it.desempate === 'Sim' : null; } }
    else { precisa = it.quorum === 'dois_tercos' ? REGRAS.dois_tercos(n) : REGRAS.absoluta(n); regra = `${precisa} votos “sim” de ${n}`; aprovado = sim >= precisa; }
    const votou = it.tipoVot === 'secreta' ? (it.votaram || {}) : votos;
    return { sim, nao, abst, aprovado, regra, precisa, empate, faltam: it.tipoVot === 'simbolica' ? [] : quemVota(s, it).filter(id => !votou[id]) };
  }
  const rotVoto = (it, v) => it.quorum === 'veto' ? ({ Sim: 'Derrubar o veto', 'Não': 'Manter o veto', 'Abstenção': 'Abstenção' })[v] : v;

  /* ================= telas ================= */
  function criarTela() {
    const main = document.querySelector('#app main') || document.querySelector('main'); if (!main || $('#view-lgpl')) return;
    main.insertAdjacentHTML('beforeend', '<section class="view lgt lgvr lgpl" id="view-lgpl" style="display:none"></section>');
    const antigo = document.querySelector('aside.sidebar nav.primary-nav') || document.querySelector('aside.sidebar');
    const b = document.createElement('button'); b.className = 'nav-item'; b.dataset.nav = 'lgpl'; b.hidden = true; b.style.display = 'none'; antigo.appendChild(b);
  }
  let selId = '', marcaMenu = 'presSessao', abaPauta = false;
  window.lgplAbrir = function (de, id) {
    if (!A()) return;
    marcaMenu = de === 'adm' ? 'plenario' : 'presSessao';
    if (de !== 'adm' && !(A().atual() && A().atual().v.id === comp().presidente)) { UI().aviso('Função exclusiva do Presidente da Câmara.', 'erro'); return; }
    criarTela(); if (id) selId = id;
    gotoShared('lgpl'); if (window.lgv31Mark) lgv31Mark(marcaMenu);
    desenhar(); scrollTo(0, 0);
  };
  function desenhar() {
    const el = $('#view-lgpl'); if (!el || el.style.display === 'none') return;
    const d = dados(); let s = sessaoPorId(d, selId) || sessaoAtiva(d) || ordenadas(d).slice(-1)[0];
    if (s) selId = s.id;
    const o = operador(); const a = A().atual();
    const lista = ordenadas(d);
    el.innerHTML = (marcaMenu === 'presSessao' && a ? A().faixaDemo(a) : '') +
      `<div class="letterhead"><div><h1>Sessão plenária</h1><div class="date">Pauta, convocação, presença, votação nominal e ata</div></div>
        <div class="lgt-acoes"><label class="lgpl-sel"><span class="lgt-rot">Sessão</span><select onchange="lgplSel(this.value)" aria-label="Escolher a sessão">${lista.map(x => `<option value="${x.id}" ${s && x.id === s.id ? 'selected' : ''}>${esc(x.titulo)} · ${dataBR(x.quando)} — ${ESTADOS[x.status]}</option>`).join('') || '<option>Nenhuma sessão</option>'}</select></label>
        ${o ? `<button class="lgt-btn" type="button" onclick="lgplNova()">+ Nova sessão</button>` : ''}
        <button class="lgt-btn" type="button" onclick="lgplTelao()">${ic('telao')} Abrir telão</button></div></div>` +
      (!o ? `<p class="lgvr-regra">${ic('ajuda')}<span>Você está vendo a sessão em modo consulta. Quem conduz é o Presidente da Câmara ou a Mesa/Secretaria.</span></p>` : '') +
      (s ? corpo(s, o) : `<div class="lgt-card"><p class="lgt-p">Nenhuma sessão cadastrada. Use “Nova sessão”.</p></div>`);
  }
  window.lgplSel = id => { selId = id; abaPauta = false; desenhar(); };

  function trilho(s) {
    const passos = [['agendada', 'Pauta'], ['convocada', 'Convocação'], ['aberta', 'Sessão e votações'], ['encerrada', 'Encerramento e ata']];
    const i = passos.findIndex(p => p[0] === s.status);
    return `<ol class="lgpl-trilho">${passos.map(([k, n], j) => `<li class="${j < i ? 'feito' : j === i ? 'agora' : ''}"><b>${j + 1}</b><span>${n}</span></li>`).join('')}</ol>`;
  }
  function corpo(s, o) {
    const n = totalVer(), pr = presentes(s), abre = REGRAS.abertura(n), delib = REGRAS.deliberar(n);
    const cabS = `<div class="lgt-card lgpl-cab"><div><span class="lgvr-tag t-${EST_CLS[s.status]}">${ESTADOS[s.status]}</span><h2>${esc(s.titulo)}</h2><p>${esc(dataLonga(s.quando))} às ${hora(s.quando)} · ${esc(s.local)}${s.abertura ? ` · aberta às ${hora(s.abertura)}` : ''}${s.encerramento ? ` · encerrada às ${hora(s.encerramento)}` : ''}</p></div>
      <div class="lgpl-cab-ac">${acoesSessao(s, o)}</div></div>${trilho(s)}`;
    const presenca = `<div class="lgt-card lgpl-pres"><div class="lgvr-card-cab"><h3>${ic('usuarios')} Presença</h3><span class="lgpl-q ${pr.length >= delib ? 'ok' : pr.length >= abre ? 'meio' : ''}">${pr.length} de ${n} presentes</span></div>
      <p class="lgpl-qinfo">Abrir a sessão: ${abre} · Votar: ${delib} (maioria absoluta)</p>
      <ul class="lgpl-lista">${comp().vereadores.map(v => { const p = (s.presenca || {})[v.id]; return `<li class="${p ? 'on' : ''}"><span class="lgpl-av">${esc(ini(v.nome))}</span><span><b>${esc(v.nome)}${v.id === comp().presidente ? ' <small>Presidente</small>' : ''}</b><small>${p ? `Presente às ${hora(p.hora)}${p.por === 'mesa' ? ' · registrado pela Mesa' : ''}` : 'Ausente'}</small></span>${o && ['convocada', 'aberta'].includes(s.status) ? `<button class="lgt-mini" type="button" onclick="lgplPresenca('${s.id}','${v.id}')">${p ? 'Desfazer' : 'Presente'}</button>` : ''}</li>`; }).join('')}</ul>
      ${o && podeSimular() && ['convocada', 'aberta'].includes(s.status) ? `<button class="lgt-mini lgpl-sim" type="button" onclick="lgplSimularPresenca('${s.id}')">Demonstração: marcar todos presentes</button>` : ''}</div>`;
    let centro = '';
    if (s.status === 'agendada' || abaPauta) centro = telaPauta(s, o);
    else if (s.status === 'encerrada') centro = telaAta(s, o) + listaItens(s, o);
    else centro = itemAtual(s, o) + (s.status === 'aberta' ? telaOrador(s, o) : '') + listaItens(s, o);
    if (['convocada', 'aberta'].includes(s.status)) centro += telaTribuna(s, o) + telaRoteiro(s, o);
    return cabS + `<div class="lgpl-grade"><div class="lgpl-centro">${centro}</div>${presenca}</div>`;
  }
  const ini = n => String(n).split(' ').filter(x => x.length > 1).map(x => x[0]).slice(0, 2).join('').toUpperCase();
  function acoesSessao(s, o) {
    if (!o) return '';
    const b = (t, f, c = '') => `<button class="lgt-btn ${c}" type="button" onclick="${f}">${t}</button>`;
    if (s.status === 'agendada') return b('Editar dados', `lgplNova('${s.id}')`) + b(`${ic('sessoes')} Publicar convocação`, `lgplConvocar('${s.id}')`, 'primario');
    if (s.status === 'convocada') return b(abaPauta ? 'Ver sessão' : 'Ajustar pauta', `lgplAbaPauta()`) + b('Convocação', `lgplVerConvocacao('${s.id}')`) + b(`${ic('whats')} Enviar pelo WhatsApp`, `lgplWhatsConvocacao('${s.id}')`) + b('Abrir a sessão', `lgplAbrirSessao('${s.id}')`, 'primario');
    if (s.status === 'aberta') return b('Convocação', `lgplVerConvocacao('${s.id}')`) + b('Encerrar a sessão', `lgplEncerrar('${s.id}')`, 'perigo');
    return b('Convocação', `lgplVerConvocacao('${s.id}')`);
  }
  window.lgplAbaPauta = () => { abaPauta = !abaPauta; desenhar(); };

  /* ---- pauta ---- */
  function elegiveis(s) {
    const d = dados(); const emOutra = new Set(d.sessoes.filter(x => x.id !== s.id && x.status !== 'encerrada').flatMap(x => x.itens.filter(i => !['votado', 'retirado', 'adiado'].includes(i.status)).map(i => i.pid)));
    return A().listaProt().filter(p => p.status === 'votacao' && !p.resultado && !emOutra.has(p.id) && !s.itens.some(i => i.pid === p.id));
  }
  function telaPauta(s, o) {
    const el = elegiveis(s);
    const linha = (it, i) => { const p = prot(it.pid); if (!p) return ''; return `<li class="lgpl-pi"><span class="lgpl-ord">${i + 1}</span><div><b>${esc(p.numero)}${ehVeto(p) ? ' <span class="lgvr-tag t-er">Veto</span>' : ''}</b><span>${esc(p.ementa)}</span><small>${esc(p.autor || '')} · ${it.fase === 'expediente' ? 'Expediente' : 'Ordem do Dia'}</small></div>
      ${o ? `<div class="lgpl-pi-ac"><select aria-label="Tipo de votação" onchange="lgplTipoVot('${s.id}',${i},this.value)">${Object.entries(TIPOS_VOT).map(([k, nn]) => `<option value="${k}" ${(it.tipoVot || 'nominal') === k ? 'selected' : ''}>${nn}</option>`).join('')}</select><select aria-label="Turno" onchange="lgplTurno('${s.id}',${i},this.value)">${Object.entries(TURNOS).map(([k, nn]) => `<option value="${k}" ${(it.turno || 'unico') === k ? 'selected' : ''}>${nn}</option>`).join('')}</select><select aria-label="Quórum" onchange="lgplQuorum('${s.id}',${i},this.value)">${Object.entries(QUORUNS).filter(([k]) => ehVeto(p) ? k === 'veto' : k !== 'veto').map(([k, nn]) => `<option value="${k}" ${it.quorum === k ? 'selected' : ''}>${nn}</option>`).join('')}</select><button class="lgt-mini" type="button" aria-label="Subir" onclick="lgplMover('${s.id}',${i},-1)">↑</button><button class="lgt-mini" type="button" aria-label="Descer" onclick="lgplMover('${s.id}',${i},1)">↓</button><button class="lgt-mini perigo" type="button" onclick="lgplTirar('${s.id}',${i})">Tirar</button></div>` : `<small>${QUORUNS[it.quorum]} · votação ${TIPOS_VOT[it.tipoVot || 'nominal'].toLowerCase()}${it.turno && it.turno !== 'unico' ? ' · ' + TURNOS[it.turno] : ''}</small>`}</li>`; };
    return `<div class="lgt-card"><div class="lgvr-card-cab"><h3>${ic('lista')} Pauta da sessão (${s.itens.length})</h3>${s.status === 'convocada' ? '<span class="lgvr-sub">Mudanças na pauta depois da convocação ficam registradas</span>' : ''}</div>
      ${s.itens.length ? `<ol class="lgpl-pauta">${s.itens.map(linha).join('')}</ol>` : '<p class="lgt-p">Nenhuma matéria na pauta ainda.</p>'}
      ${o ? `<label class="cheio lgpl-exp"><span class="lgt-rot">Expediente (leitura de ofícios, correspondências e comunicações)</span><textarea rows="2" onchange="lgplExpediente('${s.id}',this.value)" placeholder="Ex.: Leitura do Ofício nº 120/2026 da Prefeitura…">${esc(s.expediente || '')}</textarea></label>` : ''}</div>
      ${o ? `<div class="lgt-card"><div class="lgvr-card-cab"><h3>Matérias prontas para o Plenário (${el.length})</h3>${el.length ? `<button class="lgt-mini primario" type="button" onclick="lgplIncluirTodas('${s.id}')">Incluir todas</button>` : ''}</div>
      ${el.map(p => `<div class="lgvr-item"><div><b>${esc(p.numero)} · ${esc(p.tipoNome || 'Projeto de Lei')}${ehVeto(p) ? ' (veto)' : ''}</b><small>${esc(p.ementa)}</small></div><button class="lgt-mini" type="button" onclick="lgplIncluir('${s.id}','${p.id}')">Incluir</button></div>`).join('') || '<p class="lgt-p">Nenhuma matéria na Ordem do Dia. As matérias entram aqui depois do despacho do Presidente ou do parecer das comissões.</p>'}</div>` : ''}`;
  }
  const mexer = (sid, fn, motivo) => { const d = dados(); const s = sessaoPorId(d, sid); if (!s || !exigeOperador()) return; fn(s, d); if (motivo && s.status === 'convocada') (s.alteracoes = s.alteracoes || []).push({ data: new Date().toISOString(), texto: motivo }); salvar(d); desenhar(); };
  window.lgplIncluir = (sid, pid) => mexer(sid, s => { const p = prot(pid); s.itens.push({ pid, fase: fasePadrao(p), quorum: quorumPadrao(p), status: 'aguardando', votos: {} }); s.itens.sort((a, b) => (a.fase === 'expediente' ? 0 : 1) - (b.fase === 'expediente' ? 0 : 1)); }, 'Matéria incluída na pauta');
  window.lgplIncluirTodas = sid => mexer(sid, s => { elegiveis(s).forEach(p => s.itens.push({ pid: p.id, fase: fasePadrao(p), quorum: quorumPadrao(p), status: 'aguardando', votos: {} })); s.itens.sort((a, b) => (a.fase === 'expediente' ? 0 : 1) - (b.fase === 'expediente' ? 0 : 1)); }, 'Matérias incluídas na pauta');
  window.lgplTirar = (sid, i) => mexer(sid, s => { s.itens.splice(i, 1); }, 'Matéria retirada da pauta');
  window.lgplMover = (sid, i, dlt) => mexer(sid, s => { const j = i + dlt; if (j < 0 || j >= s.itens.length) return; [s.itens[i], s.itens[j]] = [s.itens[j], s.itens[i]]; });
  window.lgplQuorum = (sid, i, q) => mexer(sid, s => { s.itens[i].quorum = q; });
  window.lgplTipoVot = (sid, i, t) => mexer(sid, s => { s.itens[i].tipoVot = t; }, 'Tipo de votação alterado: ' + (TIPOS_VOT[t] || t));
  window.lgplTurno = (sid, i, t) => mexer(sid, s => { s.itens[i].turno = t; }, 'Turno de votação: ' + (TURNOS[t] || t));
  window.lgplExpediente = (sid, t) => mexer(sid, s => { s.expediente = t.trim(); });

  /* ---- nova sessão ---- */
  window.lgplNova = function (id) {
    if (!exigeOperador()) return; const d = dados(); const s = id ? sessaoPorId(d, id) : null;
    const ano = new Date().getFullYear();
    const prox = tipo => 1 + Math.max(0, ...d.sessoes.filter(x => x.tipo === tipo && new Date(x.quando).getFullYear() === ano && x.numero).map(x => +x.numero));
    const q = s ? new Date(s.quando) : (() => { const x = new Date(); x.setDate(x.getDate() + ((8 - x.getDay()) % 7 || 7)); x.setHours(20, 0, 0, 0); return x; })();
    const iso = `${q.getFullYear()}-${pad(q.getMonth() + 1)}-${pad(q.getDate())}`;
    UI().abrirModal(`<form class="lgt-form" novalidate><div class="lgt-modal-cab"><h2 id="lgt-modal-t">${s ? 'Dados da sessão' : 'Nova sessão'}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div><div class="lgt-campos">
      <label><span>Tipo *</span><select name="tipo">${['Ordinária', 'Extraordinária', 'Solene'].map(t => `<option ${s && s.tipo === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label><span>Número *</span><input name="numero" type="number" min="1" inputmode="numeric" value="${s ? esc(s.numero) : prox('Ordinária')}"></label>
      <label><span>Data *</span><input name="data" type="date" value="${iso}"></label><label><span>Horário *</span><input name="hora" type="time" value="${pad(q.getHours())}:${pad(q.getMinutes())}"></label>
      <label class="cheio"><span>Local</span><input name="local" value="${esc(s ? s.local : 'Plenário da Câmara Municipal')}"></label></div>
      <p class="lgt-erro" role="alert"></p><div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="submit" class="lgt-btn primario">${s ? 'Salvar' : 'Criar sessão'}</button></div></form>`);
    const f = $('#lgt-modal form');
    f.tipo.onchange = () => { if (!s) f.numero.value = prox(f.tipo.value); };
    f.onsubmit = e => { e.preventDefault(); if (!f.numero.value || !f.data.value || !f.hora.value) { f.querySelector('.lgt-erro').textContent = 'Preencha tipo, número, data e horário.'; return; }
      const dd = dados(); const quando = new Date(`${f.data.value}T${f.hora.value}`).toISOString(); const titulo = `${f.numero.value}ª Sessão ${f.tipo.value}`;
      if (s) { const x = sessaoPorId(dd, s.id); Object.assign(x, { tipo: f.tipo.value, numero: +f.numero.value, titulo, quando, local: f.local.value.trim() || x.local }); }
      else { const nova = novaBase(titulo, quando, f.local.value.trim()); nova.tipo = f.tipo.value; nova.numero = +f.numero.value; dd.sessoes.push(nova); selId = nova.id; }
      salvar(dd); UI().fecharModal(); UI().aviso(s ? 'Sessão atualizada.' : 'Sessão criada. Agora monte a pauta.'); desenhar(); };
  };

  /* ---- convocação ---- */
  function textoConvocacao(s) {
    const pres = comp().vereadores.find(v => v.id === comp().presidente) || {};
    const it = f => s.itens.filter(i => i.fase === f).map(i => prot(i.pid)).filter(Boolean);
    const linhas = l => l.map((p, k) => `${k + 1}. ${p.numero} — ${p.tipoNome || 'Projeto de Lei'}${ehVeto(p) ? ' (apreciação do veto ' + p.veto.tipo + ')' : ''}, de autoria de ${p.autor || '—'}. ${p.ementa}`).join('\n') || '— nenhuma matéria —';
    return `EDITAL DE CONVOCAÇÃO\n\nO Presidente da Câmara Municipal de Neves Paulista, Vereador ${pres.completo || pres.nome || ''}, no uso de suas atribuições legais e regimentais, CONVOCA os Senhores Vereadores para a ${s.titulo}, a realizar-se ${dataLonga(s.quando)}, às ${hora(s.quando)}, no ${s.local}, com a seguinte pauta:\n\nEXPEDIENTE\n${s.expediente ? s.expediente + '\n' : ''}${linhas(it('expediente'))}\n\nORDEM DO DIA\n${linhas(it('ordem'))}\n\nNeves Paulista, ${new Date(s.convocacao ? s.convocacao.data : Date.now()).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })}.\n\n${pres.completo || pres.nome || ''}\nPresidente da Câmara Municipal`;
  }
  window.lgplConvocar = function (sid) {
    if (!exigeOperador()) return; const d = dados(); const s = sessaoPorId(d, sid); if (!s) return;
    if (!s.itens.length) return UI().aviso('Inclua ao menos uma matéria na pauta antes de convocar.', 'erro');
    UI().confirmar ? UI().confirmar(`Publicar a convocação da ${s.titulo}? A pauta vai para o Portal da Transparência e os vereadores recebem o aviso.`, () => fazer()) : fazer();
    function fazer() {
      const dd = dados(); const x = sessaoPorId(dd, sid); x.status = 'convocada'; x.convocacao = { data: new Date().toISOString(), por: (operador() || {}).nome || '' };
      salvar(dd); publicarTransparencia(x, 'pauta'); UI().log && UI().log('Sessão plenária', `Convocação publicada: ${x.titulo}`);
      UI().aviso('Convocação publicada. Envie também pelo WhatsApp, se quiser.'); desenhar(); setTimeout(() => lgplWhatsConvocacao(sid), 300);
    }
  };
  window.lgplVerConvocacao = sid => { const s = sessaoPorId(dados(), sid); if (s) documento(`Convocação — ${s.titulo}`, textoConvocacao(s)); };
  window.lgplWhatsConvocacao = function (sid) {
    const s = sessaoPorId(dados(), sid); if (!s) return;
    const msg = `Câmara Municipal de Neves Paulista\n*${s.titulo}*\n${dataLonga(s.quando)}, às ${hora(s.quando)} — ${s.local}\n\nPauta:\n${s.itens.map((i, k) => { const p = prot(i.pid); return p ? `${k + 1}. ${p.numero} — ${p.ementa}` : ''; }).filter(Boolean).join('\n')}\n\nA pauta completa está no Painel do Vereador.`;
    UI().abrirModal(`<div class="lgt-form"><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Enviar a convocação pelo WhatsApp</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <p class="lgt-p">Cada botão abre o WhatsApp com a mensagem pronta para o vereador. É só apertar enviar. Os avisos também aparecem no sino do sistema.</p>
      <ul class="lgpl-whats">${comp().vereadores.map(v => `<li><span><b>${esc(v.nome)}</b><small>${esc(window.lgavTelefone ? (lgavTelefone(v.id) || 'sem telefone cadastrado — você escolhe o contato') : '')}</small></span><a class="lgt-mini" target="_blank" rel="noopener" href="${esc(window.lgavLinkWhats ? lgavLinkWhats(v.id, msg) : 'https://wa.me/?text=' + encodeURIComponent(msg))}">${ic('whats')} Abrir WhatsApp</a></li>`).join('')}</ul>
      <details><summary>Ver a mensagem</summary><pre class="lgpl-msg">${esc(msg)}</pre></details>
      <div class="lgt-modal-rod"><button type="button" class="lgt-btn primario" onclick="lgtFechar()">Concluir</button></div></div>`);
  };

  /* ---- presença ---- */
  window.lgplPresenca = (sid, vid) => mexer(sid, s => { s.presenca = s.presenca || {}; if (s.presenca[vid]) delete s.presenca[vid]; else s.presenca[vid] = { hora: new Date().toISOString(), por: 'mesa' }; });
  window.lgplSimularPresenca = sid => mexer(sid, s => { s.presenca = s.presenca || {}; comp().vereadores.forEach((v, k) => { if (!s.presenca[v.id] && k < totalVer() - 1) s.presenca[v.id] = { hora: new Date().toISOString(), por: 'mesa' }; }); });
  window.lgplMinhaPresenca = function (sid) {
    const a = A().atual(); if (!a) return; const d = dados(); const s = sessaoPorId(d, sid); if (!s || !['convocada', 'aberta'].includes(s.status)) return;
    if (!A().podeEditar()) return UI().aviso('Seu acesso é somente consulta.', 'erro');
    const hoje = new Date().toDateString() === new Date(s.quando).toDateString();
    if (s.status === 'convocada' && !hoje) return UI().aviso('A presença é registrada no dia da sessão.', 'erro');
    s.presenca = s.presenca || {}; s.presenca[a.v.id] = { hora: new Date().toISOString(), por: 'proprio' }; salvar(d);
    UI().aviso('Presença registrada.'); A().redesenhar(); desenhar();
  };

  /* ---- condução ---- */
  window.lgplAbrirSessao = function (sid) {
    if (!exigeOperador()) return; const d = dados(); const s = sessaoPorId(d, sid); const n = totalVer(), pr = presentes(s).length, min = REGRAS.abertura(n);
    if (pr < min) return UI().aviso(`Sem quórum: são necessários ${min} vereadores presentes para abrir a sessão (há ${pr}).`, 'erro');
    if (d.sessoes.some(x => x.status === 'aberta' && x.id !== sid)) return UI().aviso('Já existe outra sessão em andamento. Encerre-a primeiro.', 'erro');
    s.status = 'aberta'; s.abertura = new Date().toISOString(); abaPauta = false; salvar(d); UI().aviso('Sessão aberta. Coloque o primeiro item em votação.'); desenhar();
  };
  function itemAtual(s, o) {
    if (s.status !== 'aberta') return `<div class="lgt-card lgpl-agora"><h3>${ic('votacao')} Quando a sessão abrir</h3><p class="lgt-p">Os vereadores registram presença pelo Painel do Vereador (ou a Mesa marca ao lado). Com quórum, use “Abrir a sessão”; cada item da pauta vai à votação e o resultado entra na tramitação automaticamente.</p></div>`;
    const idx = s.itens.findIndex(i => ['discussao', 'votacao'].includes(i.status));
    const prox = s.itens.findIndex(i => i.status === 'aguardando');
    if (idx < 0) {
      if (prox < 0) return `<div class="lgt-card lgpl-agora"><h3>Pauta concluída</h3><p class="lgt-p">Todos os itens foram apreciados. Use “Encerrar a sessão” para gerar a ata.</p></div>`;
      const p = prot(s.itens[prox].pid);
      return `<div class="lgt-card lgpl-agora"><span class="lgpl-kicker">Próximo item · ${prox + 1} de ${s.itens.length}</span><h3>${esc(p ? p.numero : '')}</h3><p class="lgpl-ementa">${esc(p ? p.ementa : '')}</p>
        ${o ? `<div class="lgt-acoes"><button class="lgt-btn" type="button" onclick="lgplItem('${s.id}',${prox},'discussao')">Colocar em discussão</button><button class="lgt-btn primario" type="button" onclick="lgplItem('${s.id}',${prox},'votacao')">${ic('votacao')} Abrir votação</button><button class="lgt-btn" type="button" onclick="lgplItem('${s.id}',${prox},'adiado')">Adiar</button></div>` : ''}</div>`;
    }
    const it = s.itens[idx], p = prot(it.pid), r = apurar(s, it), vota = quemVota(s, it);
    if (it.status === 'votacao' && it.tipoVot === 'simbolica') return `<div class="lgt-card lgpl-agora lgpl-votando"><span class="lgpl-kicker"><i class="lgpl-ao-vivo"></i> Votação simbólica · item ${idx + 1} de ${s.itens.length}</span><h3>${esc(p.numero)}</h3><p class="lgpl-ementa">${esc(p.ementa)}</p>
      <p class="lgpl-regra">${QUORUNS[it.quorum]}: ${esc(r.regra)}${it.turno && it.turno !== 'unico' ? ' · ' + TURNOS[it.turno] : ''}. O Presidente pede que os favoráveis permaneçam como estão e anuncia o resultado; registre a contagem.</p>
      ${o ? `<div class="lgpl-simb">${[['sim', rotVoto(it, 'Sim')], ['nao', rotVoto(it, 'Não')], ['abst', 'Abstenções']].map(([k, nn]) => `<label><span>${esc(nn)}</span><input type="number" min="0" max="${totalVer()}" inputmode="numeric" value="${(it.simbolica || {})[k] || 0}" onchange="lgplSimbolica('${s.id}',${idx},'${k}',this.value)"></label>`).join('')}</div>
      <div class="lgt-acoes"><button class="lgt-btn primario" type="button" onclick="lgplProclamar('${s.id}',${idx})">Proclamar o resultado</button></div>` : `<div class="lgpl-placar"><div class="sim"><b>${r.sim}</b><span>${esc(rotVoto(it, 'Sim'))}</span></div><div class="nao"><b>${r.nao}</b><span>${esc(rotVoto(it, 'Não'))}</span></div></div>`}</div>`;
    if (it.status === 'votacao' && it.tipoVot === 'secreta') { const vt = it.votaram || {}; return `<div class="lgt-card lgpl-agora lgpl-votando"><span class="lgpl-kicker"><i class="lgpl-ao-vivo"></i> Votação secreta · item ${idx + 1} de ${s.itens.length}</span><h3>${esc(p.numero)}</h3><p class="lgpl-ementa">${esc(p.ementa)}</p>
      <p class="lgpl-regra">${QUORUNS[it.quorum]}: ${esc(r.regra)}. O voto de cada vereador não fica registrado: o servidor guarda só quem votou e a contagem, mostrada ao proclamar.</p>
      <div class="lgpl-placar"><div class="falta"><b>${Object.keys(vt).length}</b><span>Já votaram</span></div><div class="falta"><b>${r.faltam.length}</b><span>Faltam votar</span></div></div>
      <ul class="lgpl-votos">${vota.map(id => `<li class="v-${vt[id] ? 'sim' : 'pend'}"><b>${esc(nomeVer(id))}</b><span>${vt[id] ? 'Votou' : 'Aguardando'}</span></li>`).join('')}</ul>
      ${o ? `<div class="lgt-acoes"><button class="lgt-btn primario" type="button" onclick="lgplProclamar('${s.id}',${idx})">Encerrar votação e proclamar o resultado</button></div>` : ''}</div>`; }
    if (it.status === 'discussao') return `<div class="lgt-card lgpl-agora"><span class="lgpl-kicker">Em discussão · item ${idx + 1}</span><h3>${esc(p.numero)}</h3><p class="lgpl-ementa">${esc(p.ementa)}</p><p class="lgt-p">${esc(p.autor || '')} · ${QUORUNS[it.quorum]}</p>
      ${o ? `<div class="lgt-acoes"><button class="lgt-btn primario" type="button" onclick="lgplItem('${s.id}',${idx},'votacao')">${ic('votacao')} Encerrar discussão e abrir votação</button><button class="lgt-btn" type="button" onclick="lgplItem('${s.id}',${idx},'adiado')">Adiar</button></div>` : ''}</div>`;
    return `<div class="lgt-card lgpl-agora lgpl-votando"><span class="lgpl-kicker"><i class="lgpl-ao-vivo"></i> Em votação · item ${idx + 1} de ${s.itens.length}</span><h3>${esc(p.numero)}${ehVeto(p) ? ' · veto ' + esc(p.veto.tipo) : ''}</h3><p class="lgpl-ementa">${esc(p.ementa)}</p>
      <p class="lgpl-regra">${QUORUNS[it.quorum]}: ${esc(r.regra)}${it.quorum === 'simples' ? ' · o Presidente vota só se houver empate' : ' · o Presidente também vota'}</p>
      <div class="lgpl-placar"><div class="sim"><b>${r.sim}</b><span>${esc(rotVoto(it, 'Sim'))}</span></div><div class="nao"><b>${r.nao}</b><span>${esc(rotVoto(it, 'Não'))}</span></div><div class="abs"><b>${r.abst}</b><span>Abstenções</span></div><div class="falta"><b>${r.faltam.length}</b><span>Faltam votar</span></div></div>
      <ul class="lgpl-votos">${vota.map(id => `<li class="v-${(it.votos[id] || 'pend').replace('ã', 'a').toLowerCase()}"><b>${esc(nomeVer(id))}</b><span>${esc(it.votos[id] ? rotVoto(it, it.votos[id]) : 'Aguardando')}</span>${o ? `<select aria-label="Registrar voto de ${esc(nomeVer(id))} pela Mesa" onchange="lgplVotoMesa('${s.id}',${idx},'${id}',this.value)"><option value="">Registrar pela Mesa…</option>${['Sim', 'Não', 'Abstenção'].map(v => `<option value="${v}">${esc(rotVoto(it, v))}</option>`).join('')}</select>` : ''}</li>`).join('')}</ul>
      ${o ? `<div class="lgt-acoes">${podeSimular() && r.faltam.length ? `<button class="lgt-btn lgpl-sim" type="button" onclick="lgplSimularVotos('${s.id}',${idx})">Demonstração: simular votos que faltam</button>` : ''}<button class="lgt-btn primario" type="button" onclick="lgplProclamar('${s.id}',${idx})">Encerrar votação e proclamar o resultado</button></div>` : ''}</div>`;
  }
  window.lgplItem = function (sid, idx, acao) {
    if (!exigeOperador()) return; const d = dados(); const s = sessaoPorId(d, sid); const it = s.itens[idx]; if (!it) return;
    if (acao === 'votacao') { const n = totalVer(), pr = presentes(s).length, min = REGRAS.deliberar(n); if (pr < min) return UI().aviso(`Sem quórum para votar: são necessários ${min} vereadores presentes (há ${pr}).`, 'erro'); it.votos = {}; it.inicioVotacao = new Date().toISOString(); }
    it.status = acao; salvar(d); desenhar();
  };
  window.lgplSimbolica = function (sid, idx, k, v) { if (!exigeOperador()) return; const d = dados(); const it = sessaoPorId(d, sid).itens[idx]; it.simbolica = it.simbolica || {}; it.simbolica[k] = Math.max(0, Math.min(totalVer(), parseInt(v, 10) || 0)); salvar(d); };
  window.lgplVotoMesa = function (sid, idx, vid, voto) {
    if (!voto || !exigeOperador()) return; const d = dados(); const s = sessaoPorId(d, sid); const it = s.itens[idx]; if (!it || it.status !== 'votacao') return;
    it.votos[vid] = voto; (it.porMesa = it.porMesa || {})[vid] = true; salvar(d); desenhar();
  };
  window.lgplSimularVotos = function (sid, idx) {
    const d = dados(); const s = sessaoPorId(d, sid); const it = s.itens[idx]; const r = apurar(s, it);
    r.faltam.forEach((id, k) => { it.votos[id] = k % 5 === 3 ? 'Não' : k % 7 === 6 ? 'Abstenção' : 'Sim'; (it.porMesa = it.porMesa || {})[id] = true; }); salvar(d); desenhar();
  };
  window.lgplVotar = function (sid, voto) {
    const a = A().atual(); if (!a) return; if (!A().podeEditar()) return UI().aviso('Seu acesso é somente consulta.', 'erro');
    const d = dados(); const s = sessaoPorId(d, sid); if (!s || s.status !== 'aberta') return;
    const it = s.itens.find(i => i.status === 'votacao'); if (!it) return UI().aviso('Não há votação aberta agora.', 'erro');
    if (!(s.presenca || {})[a.v.id]) return UI().aviso('Registre sua presença antes de votar.', 'erro');
    if (!quemVota(s, it).includes(a.v.id)) return UI().aviso('Nesta votação o Presidente só vota em caso de empate.', 'erro');
    if (it.tipoVot === 'simbolica') return UI().aviso('Votação simbólica: o resultado é anunciado pelo Presidente no Plenário.', 'erro');
    if (it.tipoVot === 'secreta') {
      if ((it.votaram || {})[a.v.id]) return UI().aviso('Você já votou. Na votação secreta o voto não pode ser mudado.', 'erro');
      return UI().confirmar ? UI().confirmar(`Confirmar o voto secreto: ${rotVoto(it, voto)}? Depois de enviado, não pode ser mudado e ninguém vê o que você votou.`, () => votoSecreto(sid, s.itens.indexOf(it), voto)) : votoSecreto(sid, s.itens.indexOf(it), voto);
    }
    it.votos[a.v.id] = voto; if (it.porMesa) delete it.porMesa[a.v.id]; salvar(d);
    UI().aviso(`Voto registrado: ${rotVoto(it, voto)}. Você pode mudar até o Presidente encerrar a votação.`); A().redesenhar(); desenhar();
  };
  async function votoSecreto(sid, idx, voto) {
    try {
      const r = await fetch('/api/plenario/voto-secreto', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-LG': '1' }, body: JSON.stringify({ sessao: sid, item: idx, voto }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) return UI().aviso(d.erro || 'Não foi possível registrar o voto.', 'erro');
      if (d.valor) try { localStorage.setItem(KEY, d.valor); } catch (e) { }
      UI().aviso('Voto secreto registrado.'); A().redesenhar(); desenhar();
    } catch (e) { UI().aviso('Sem conexão com o servidor. O voto não foi registrado; tente de novo.', 'erro'); }
  }
  window.lgplProclamar = function (sid, idx) {
    if (!exigeOperador()) return; const d = dados(); const s = sessaoPorId(d, sid); const it = s.itens[idx]; const p = prot(it.pid); const r = apurar(s, it);
    const fim = desempate => {
      const dd = dados(); const ss = sessaoPorId(dd, sid); const ii = ss.itens[idx]; if (desempate) ii.desempate = desempate;
      const rr = apurar(ss, ii); const pp = prot(ii.pid); const pres = comp().presidente;
      const nominal = ii.tipoVot === 'simbolica' ? [] : comp().vereadores.map(v => ({ id: v.id, nome: v.nome, voto: ii.tipoVot === 'secreta' ? (!(ss.presenca || {})[v.id] ? 'Ausente' : (ii.votaram || {})[v.id] ? 'Votou (secreto)' : 'Não votou') : ii.votos[v.id] ? rotVoto(ii, ii.votos[v.id]) : !(ss.presenca || {})[v.id] ? 'Ausente' : v.id === pres && ii.quorum === 'simples' ? (ii.desempate ? 'Desempate: ' + rotVoto(ii, ii.desempate) : 'Presidente (não vota)') : 'Não votou' }));
      const ausentes = totalVer() - presentes(ss).length;
      if (ii.quorum === 'veto') { const derr = A().aplicarVeto(pp, { rejeicao: rr.sim, manutencao: rr.nao, abst: rr.abst + ausentes, sessao: `${ss.titulo} de ${dataBR(ss.quando)}`, nominal }); ii.resultado = derr ? 'Veto rejeitado (derrubado)' : 'Veto mantido'; }
      else if (ii.turno === '1' && rr.aprovado) {   // 1º turno aprovado: a matéria continua para a 2ª discussão (não vai ao Executivo ainda)
        pp.turnos = Object.assign({}, pp.turnos, { 1: { data: new Date().toISOString(), favor: rr.sim, contra: rr.nao, abst: rr.abst + ausentes, sessao: `${ss.titulo} de ${dataBR(ss.quando)}`, tipo: TIPOS_VOT[ii.tipoVot || 'nominal'] } });
        pp.timeline.push({ date: A().agoraTL(), label: `Aprovado em 1º turno (${rr.sim} a ${rr.nao}, votação ${TIPOS_VOT[ii.tipoVot || 'nominal'].toLowerCase()}) — ${ss.titulo} de ${dataBR(ss.quando)}; segue para a 2ª discussão` });
        A().persistirProt('Aprovado em 1º turno', pp); ii.resultado = 'Aprovado em 1º turno';
      }
      else { A().aplicarVotacao(pp, { favor: rr.sim, contra: rr.nao, abst: rr.abst + ausentes, desempate: ii.desempate ? (ii.desempate === 'Sim' ? 'Favorável' : 'Contrário') : '', sessao: `${ss.titulo} de ${dataBR(ss.quando)}`, nominal, quorum: QUORUNS[ii.quorum], tipoVotacao: TIPOS_VOT[ii.tipoVot || 'nominal'], turno: ii.turno && ii.turno !== 'unico' ? TURNOS[ii.turno] : '' }, rr.aprovado); ii.resultado = (rr.aprovado ? 'Aprovado' : 'Rejeitado') + (ii.turno === '2' ? ' em 2º turno' : ii.turno === '1' ? ' em 1º turno' : ''); }
      ii.placar = { sim: rr.sim, nao: rr.nao, abst: rr.abst, ausentes }; ii.nominal = nominal; ii.status = 'votado'; ii.fimVotacao = new Date().toISOString();
      salvar(dd); publicarTransparencia(ss, 'resultado'); UI().aviso(`${pp.numero}: ${ii.resultado.toUpperCase()} (${rr.sim} × ${rr.nao}).`); desenhar();
    };
    const go = () => {
      if (r.empate && it.quorum === 'simples' && !it.desempate) {
        UI().abrirModal(`<div class="lgt-form"><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Empate: ${r.sim} × ${r.nao}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div><p class="lgt-p">O Presidente desempata. Registre o voto de ${esc(nomeVer(comp().presidente))}:</p>
          <div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="button" class="lgt-btn" id="lgpl-de-n">Não (rejeita)</button><button type="button" class="lgt-btn primario" id="lgpl-de-s">Sim (aprova)</button></div></div>`);
        $('#lgpl-de-s').onclick = () => { UI().fecharModal(); fim('Sim'); }; $('#lgpl-de-n').onclick = () => { UI().fecharModal(); fim('Não'); }; return;
      }
      fim();
    };
    if (r.faltam.length) return UI().confirmar ? UI().confirmar(`${r.faltam.length} vereador(es) presente(s) ainda não votaram (${r.faltam.map(nomeVer).join(', ')}). Encerrar a votação assim mesmo?`, go) : go();
    go();
  };
  function listaItens(s, o) {
    if (!s.itens.length) return '';
    return `<div class="lgt-card"><div class="lgvr-card-cab"><h3>${ic('lista')} Pauta (${s.itens.length})</h3></div><ol class="lgpl-pauta">${s.itens.map((it, i) => { const p = prot(it.pid); if (!p) return ''; const st = { aguardando: ['Aguardando', 'av'], discussao: ['Em discussão', 'an'], votacao: ['Em votação', 'vo'], votado: [it.resultado || 'Votado', /rejeitado|mantido/i.test(it.resultado || '') && !/veto rejeitado/i.test(it.resultado || '') ? 'er' : 'ok'], adiado: ['Adiado', 'av'], retirado: ['Retirado', 'er'] }[it.status] || ['', ''];
      return `<li class="lgpl-pi"><span class="lgpl-ord">${i + 1}</span><div><b>${esc(p.numero)}</b><span>${esc(p.ementa)}</span><small>${it.fase === 'expediente' ? 'Expediente' : 'Ordem do Dia'} · ${QUORUNS[it.quorum]}${it.placar ? ` · ${it.placar.sim} × ${it.placar.nao}${it.placar.abst ? ', ' + it.placar.abst + ' abst.' : ''}` : ''}</small></div><span class="lgvr-tag t-${st[1]}">${esc(st[0])}</span>${o && s.status === 'aberta' && it.status === 'adiado' ? `<button class="lgt-mini" type="button" onclick="lgplItem('${s.id}',${i},'aguardando')">Voltar à pauta</button>` : ''}${o && s.status === 'aberta' && ['aguardando', 'discussao'].includes(it.status) ? `<button class="lgt-mini" type="button" onclick="lgplVista('${s.id}',${i})">Pedido de vista</button>` : ''}${o && it.status === 'votado' && /^Aprovado/.test(it.resultado || '') && it.resultado !== 'Aprovado em 1º turno' ? `<button class="lgt-mini" type="button" onclick="lgplRedacao('${it.pid}')">${(p.redacaoFinal || {}).aprovadaEm ? 'Redação final ✓' : 'Redação final'}</button>` : ''}${it.vista ? `<small class="lgpl-vista">Vista: ${esc(nomeVer(it.vista.vid))}${it.vista.prazo ? ' até ' + esc(dataBR(it.vista.prazo + 'T12:00')) : ''}</small>` : ''}</li>`; }).join('')}</ol></div>`;
  }
  window.lgplEncerrar = function (sid) {
    if (!exigeOperador()) return; const s = sessaoPorId(dados(), sid); const abertos = s.itens.filter(i => ['discussao', 'votacao'].includes(i.status)).length;
    if (abertos) return UI().aviso('Há um item em discussão ou votação. Proclame o resultado ou adie antes de encerrar.', 'erro');
    const pend = s.itens.filter(i => i.status === 'aguardando').length;
    const go = () => { const d = dados(); const x = sessaoPorId(d, sid); x.itens.forEach(i => { if (i.status === 'aguardando') i.status = 'adiado'; }); if (x.orador) fecharFala(x); x.orador = null; x.status = 'encerrada'; x.encerramento = new Date().toISOString(); x.ata = { texto: gerarAta(x), status: 'rascunho' }; salvar(d); UI().aviso('Sessão encerrada. Confira a ata gerada.'); desenhar(); };
    UI().confirmar ? UI().confirmar(`Encerrar a ${s.titulo}?${pend ? ` ${pend} item(ns) não apreciado(s) ficam adiados e continuam na Ordem do Dia.` : ''}`, go) : go();
  };

  /* ---- pedido de vista ---- */
  window.lgplVista = function (sid, idx) {
    if (!exigeOperador()) return; const s0 = sessaoPorId(dados(), sid); const p = prot(s0.itens[idx].pid);
    UI().abrirModal(`<form class="lgt-form" novalidate><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Pedido de vista · ${esc(p ? p.numero : '')}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div><div class="lgt-campos">
      <label><span>Vereador que pediu vista *</span><select name="vid">${comp().vereadores.map(v => `<option value="${v.id}">${esc(v.nome)}</option>`).join('')}</select></label>
      <label><span>Devolver até</span><input type="date" name="prazo"></label>
      <label class="cheio lgou-anon"><input type="checkbox" name="votado"> O pedido de vista foi submetido a votação e aprovado pelo Plenário</label>
      <p class="lgt-p cheio">O prazo e a necessidade de votação do pedido seguem o Regimento Interno. A matéria sai desta sessão e volta à Ordem do Dia depois da vista.</p></div>
      <p class="lgt-erro" role="alert"></p><div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="submit" class="lgt-btn primario">Registrar</button></div></form>`);
    const f = $('#lgt-modal form');
    f.onsubmit = e => { e.preventDefault(); UI().fecharModal();
      mexer(sid, (s) => { const it = s.itens[idx]; it.status = 'adiado'; it.vista = { vid: f.vid.value, prazo: f.prazo.value, votado: f.votado.checked, data: new Date().toISOString() }; const pp = prot(it.pid); if (pp) { pp.timeline.push({ date: A().agoraTL(), label: `Pedido de vista do(a) vereador(a) ${nomeVer(f.vid.value)}${f.prazo.value ? ' até ' + dataBR(f.prazo.value + 'T12:00') : ''}${f.votado.checked ? ' (aprovado pelo Plenário)' : ''} — ${s.titulo}` }); A().persistirProt('Pedido de vista', pp); } }, 'Pedido de vista registrado'); };
  };

  /* ---- tribuna: inscrições e sorteio da ordem ---- */
  function telaTribuna(s, o) {
    const t = s.tribuna || {}; const agora = Date.now();
    const bloco = k => { const x = t[k] || {}; const aberta = x.abre && agora >= new Date(x.abre) && (!x.fecha || agora < new Date(x.fecha)); const insc = Object.entries(x.inscritos || {}).sort((a, b) => String(a[1]).localeCompare(String(b[1]))); const ordem = x.ordem || [];
      return `<div class="lgpl-trib"><div class="lgvr-card-cab"><h4>${TRIBUNA[k]}</h4><span class="lgvr-tag t-${aberta ? 'ok' : x.abre ? 'av' : 'an'}">${aberta ? 'Inscrições abertas' + (x.fecha ? ' até ' + hora(x.fecha) : '') : x.abre && agora < new Date(x.abre) ? 'Abre às ' + hora(x.abre) : x.abre ? 'Inscrições encerradas' : 'Sem inscrições'}</span></div>
        ${ordem.length ? `<ol class="lgpl-ordem">${ordem.map(v => `<li>${esc(nomeVer(v))}</li>`).join('')}</ol><small>Ordem sorteada às ${hora(x.sorteadoEm)}.</small>` : insc.length ? `<ul class="lgpl-insc">${insc.map(([v, h]) => `<li>${esc(nomeVer(v))} <small>${hora(h)}</small></li>`).join('')}</ul>` : '<p class="lgt-p">Ninguém inscrito.</p>'}
        ${o ? `<div class="lgt-acoes">${aberta ? `<button class="lgt-mini" type="button" onclick="lgplTribPrazo('${s.id}','${k}',0)">Encerrar inscrições</button>` : `<button class="lgt-mini" type="button" onclick="lgplTribPrazo('${s.id}','${k}',10)">Abrir por 10 min</button><button class="lgt-mini" type="button" onclick="lgplTribPrazo('${s.id}','${k}',30)">Abrir por 30 min</button>`}${insc.length > 1 && !ordem.length ? `<button class="lgt-mini primario" type="button" onclick="lgplSortear('${s.id}','${k}')">Sortear a ordem</button>` : ''}${o ? `<select aria-label="Inscrever pela Mesa" onchange="lgplTribInscrever('${s.id}','${k}',this.value)"><option value="">Inscrever pela Mesa…</option>${comp().vereadores.filter(v => !(x.inscritos || {})[v.id]).map(v => `<option value="${v.id}">${esc(v.nome)}</option>`).join('')}</select>` : ''}</div>` : ''}</div>`; };
    return `<div class="lgt-card"><div class="lgvr-card-cab"><h3>${ic('usuarios')} Uso da tribuna</h3></div><div class="lgpl-trib-g">${bloco('expediente')}${bloco('explicacoes')}</div></div>`;
  }
  window.lgplTribPrazo = (sid, k, min) => mexer(sid, s => { s.tribuna = s.tribuna || {}; const x = s.tribuna[k] = s.tribuna[k] || {}; const ag = new Date();
    if (!min) { x.fecha = ag.toISOString(); return; } x.abre = ag.toISOString(); x.fecha = new Date(ag.getTime() + min * 60000).toISOString(); x.ordem = []; x.inscritos = x.inscritos || {}; });
  window.lgplTribInscrever = (sid, k, vid) => { if (!vid) return; mexer(sid, s => { s.tribuna = s.tribuna || {}; const x = s.tribuna[k] = s.tribuna[k] || {}; x.inscritos = x.inscritos || {}; x.inscritos[vid] = new Date().toISOString(); }); };
  window.lgplSortear = (sid, k) => mexer(sid, s => { const x = (s.tribuna || {})[k]; if (!x) return; const l = Object.keys(x.inscritos || {});
    for (let i = l.length - 1; i > 0; i--) { const r = new Uint32Array(1); crypto.getRandomValues(r); const j = r[0] % (i + 1); [l[i], l[j]] = [l[j], l[i]]; }
    x.ordem = l; x.sorteadoEm = new Date().toISOString(); x.fecha = x.fecha && new Date(x.fecha) < new Date() ? x.fecha : new Date().toISOString(); }, 'Ordem da tribuna sorteada');
  // vereador se inscreve (o servidor aceita só a própria inscrição)
  window.lgplMinhaInscricao = function (sid, k) {
    const a = A().atual(); if (!a || !A().podeEditar()) return; const d = dados(); const s = sessaoPorId(d, sid); const x = ((s && s.tribuna) || {})[k] || {};
    const ab = x.abre && Date.now() >= new Date(x.abre) && (!x.fecha || Date.now() < new Date(x.fecha)); if (!ab) return UI().aviso('As inscrições não estão abertas.', 'erro');
    s.tribuna[k].inscritos = s.tribuna[k].inscritos || {}; if (s.tribuna[k].inscritos[a.v.id]) delete s.tribuna[k].inscritos[a.v.id]; else s.tribuna[k].inscritos[a.v.id] = new Date().toISOString();
    salvar(d); UI().aviso(s.tribuna[k].inscritos[a.v.id] ? 'Inscrição feita.' : 'Inscrição cancelada.'); A().redesenhar(); desenhar();
  };

  /* ---- orador com a palavra e cronômetro (31/12/2026) ----
     Pesquisa de concorrentes aprovada pelo Ricardo: o TR da Câmara de Jaguaré/ES 2026 (item 4.8.2 e) pede
     "inscrição para uso da palavra, identificação do orador e cronômetro". As inscrições e o sorteio já existiam;
     aqui a Mesa dá a palavra, o tempo corre no telão (amarelo no último minuto, vermelho quando acaba) e cada
     fala fica registrada (s.falas), entrando na ata e nos capítulos do vídeo. Liga/desliga e tempos padrão:
     Configurações › Sessão plenária (d.cfg.cronometro). Os tempos são do Regimento: a Câmara ajusta. */
  const FALA_FASES = { expediente: 'Oradores do Expediente', explicacoes: 'Explicações Pessoais', livre: 'Uso da palavra', aparte: 'Aparte' };
  const CRON_PADRAO = { ligado: true, expediente: 5, explicacoes: 5, livre: 3, aparte: 1, aviso: 1 };
  const cfgCron = d => Object.assign({}, CRON_PADRAO, ((d || dados()).cfg || {}).cronometro || {});
  const usado = x => !x ? 0 : Math.max(0, (x.acumulado || 0) + (x.pausado || !x.inicio ? 0 : (Date.now() - new Date(x.inicio)) / 1000));
  const mmss = t => { const n = Math.abs(Math.round(t)); return `${t < 0 ? '+' : ''}${Math.floor(n / 60)}:${pad(n % 60)}`; };
  function telaOrador(s, o) {
    const d = dados(); const cf = cfgCron(d); if (!cf.ligado) return '';
    const x = s.orador;
    if (!o && !x) return '';
    if (x) {
      const resta = x.dur - usado(x); const cls = resta < 0 ? 'esg' : resta <= cf.aviso * 60 ? 'fim' : '';
      return `<div class="lgt-card lgpl-orador ${cls}" data-lgpl-cron><div class="lgvr-card-cab"><h3>${ic('usuarios')} Com a palavra</h3><span class="lgvr-tag t-${x.pausado ? 'av' : 'vo'}">${x.pausado ? 'Pausado' : 'Falando'}</span></div>
        <div class="lgpl-or-g"><div><b class="lgpl-or-nome">${esc(nomeVer(x.vid))}</b><small>${esc(FALA_FASES[x.fase] || '')}${x.aparteDe ? ' · no tempo de ' + esc(nomeVer(x.aparteDe)) : ''} · ${Math.round(x.dur / 60)} min</small></div>
        <div class="lgpl-or-tempo" aria-live="off"><span data-lgpl-resta>${mmss(resta)}</span><small>${resta < 0 ? 'tempo esgotado' : 'restam'}</small></div></div>
        ${o ? `<div class="lgt-acoes"><button class="lgt-btn" type="button" onclick="lgplCron('${s.id}','pausa')">${x.pausado ? 'Continuar' : 'Pausar'}</button><button class="lgt-btn" type="button" onclick="lgplCron('${s.id}','mais')">+1 min</button><button class="lgt-btn" type="button" onclick="lgplAparte('${s.id}')">Conceder aparte</button><button class="lgt-btn primario" type="button" onclick="lgplCron('${s.id}','fim')">Encerrar a fala</button></div>` : ''}</div>`;
    }
    const t = s.tribuna || {}; const ja = new Set((s.falas || []).map(f => f.fase + ':' + f.vid));
    const prox = ['expediente', 'explicacoes'].map(k => [k, ((t[k] || {}).ordem && t[k].ordem.length ? t[k].ordem : Object.keys((t[k] || {}).inscritos || {})).find(v => !ja.has(k + ':' + v))]).find(z => z[1]);
    const falas = (s.falas || []).slice(-4).reverse();
    return `<div class="lgt-card lgpl-orador"><div class="lgvr-card-cab"><h3>${ic('usuarios')} Dar a palavra</h3><span class="lgvr-sub">O tempo aparece no telão</span></div>
      ${prox ? `<div class="lgvr-item"><div><b>Próximo da lista: ${esc(nomeVer(prox[1]))}</b><small>${esc(FALA_FASES[prox[0]])} · ${cf[prox[0]]} min</small></div><button class="lgt-btn primario" type="button" onclick="lgplDarPalavra('${s.id}','${prox[1]}','${prox[0]}',${cf[prox[0]]})">Dar a palavra</button></div>` : ''}
      <div class="lgpl-or-form"><label><span class="lgt-rot">Vereador(a)</span><select id="lgpl-or-v">${comp().vereadores.map(v => `<option value="${v.id}">${esc(v.nome)}</option>`).join('')}</select></label>
        <div><span class="lgt-rot" id="lgpl-or-fr">Momento</span><div class="lgpl-chips" role="radiogroup" aria-labelledby="lgpl-or-fr">${['expediente', 'explicacoes', 'livre'].map((k, i) => `<label><input type="radio" name="lgpl-or-f" value="${k}" ${i === 0 ? 'checked' : ''} onchange="document.querySelector('#lgpl-or-t${cf[k]}') && (document.querySelector('#lgpl-or-t${cf[k]}').checked=true)"><span>${FALA_FASES[k]}</span></label>`).join('')}</div></div>
        <div><span class="lgt-rot" id="lgpl-or-tr">Tempo</span><div class="lgpl-chips" role="radiogroup" aria-labelledby="lgpl-or-tr">${[...new Set([1, 2, 3, 5, 10, 15, cf.expediente, cf.explicacoes, cf.livre].map(Number))].sort((a, b) => a - b).map(m => `<label><input type="radio" name="lgpl-or-t" id="lgpl-or-t${m}" value="${m}" ${m === cf.expediente ? 'checked' : ''}><span>${m} min</span></label>`).join('')}</div></div>
        <button class="lgt-btn" type="button" onclick="lgplDarPalavraForm('${s.id}')">Começar a fala</button></div>
      ${falas.length ? `<details class="lgpl-falas"><summary>Já falaram (${(s.falas || []).length})</summary><ul>${(s.falas || []).map(f => `<li>${hora(f.inicio)} · <b>${esc(nomeVer(f.vid))}</b> · ${esc(FALA_FASES[f.fase] || '')} · ${mmss(f.usado)} de ${Math.round(f.dur / 60)} min</li>`).join('')}</ul></details>` : ''}</div>`;
  }
  window.lgplDarPalavraForm = sid => { const v = $('#lgpl-or-v'), f = document.querySelector('input[name=lgpl-or-f]:checked'), t = document.querySelector('input[name=lgpl-or-t]:checked'); if (!v || !f || !t) return; lgplDarPalavra(sid, v.value, f.value, +t.value); };
  window.lgplDarPalavra = (sid, vid, fase, min) => mexer(sid, s => { if (s.orador) fecharFala(s); s.orador = { vid, fase, dur: Math.max(1, Math.min(60, +min || 5)) * 60, inicio: new Date().toISOString(), acumulado: 0, pausado: false }; }, '');
  function fecharFala(s) { const x = s.orador; if (!x) return; (s.falas = s.falas || []).push({ vid: x.vid, fase: x.fase, inicio: x.comeco || x.inicio, fim: new Date().toISOString(), dur: x.dur, usado: Math.round(usado(x)), aparteDe: x.aparteDe || '' });
    const volta = x.volta; s.orador = null; if (volta) { volta.inicio = new Date().toISOString(); volta.pausado = false; s.orador = volta; } }
  window.lgplCron = (sid, acao) => mexer(sid, s => { const x = s.orador; if (!x) return; x.comeco = x.comeco || x.inicio;
    if (acao === 'pausa') { if (x.pausado) { x.inicio = new Date().toISOString(); x.pausado = false; } else { x.acumulado = usado(x); x.pausado = true; } }
    else if (acao === 'mais') x.dur += 60;
    else if (acao === 'fim') fecharFala(s); });
  // aparte: pausa quem está falando e dá 1 minuto (padrão) a outro vereador; ao encerrar o aparte, o tempo do orador continua
  window.lgplAparte = function (sid) {
    const s0 = sessaoPorId(dados(), sid); if (!s0 || !s0.orador || !exigeOperador()) return; const cf = cfgCron();
    UI().abrirModal(`<form class="lgt-form" novalidate><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Conceder aparte</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div><div class="lgt-campos">
      <label class="cheio"><span>Quem pede o aparte</span><select name="vid">${comp().vereadores.filter(v => v.id !== s0.orador.vid).map(v => `<option value="${v.id}">${esc(v.nome)}</option>`).join('')}</select></label>
      <p class="lgt-p cheio">O tempo de ${esc(nomeVer(s0.orador.vid))} fica parado e volta a correr quando o aparte terminar. Tempo do aparte: ${cf.aparte} min.</p></div>
      <div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="submit" class="lgt-btn primario">Começar o aparte</button></div></form>`);
    const f = $('#lgt-modal form'); f.onsubmit = e => { e.preventDefault(); const vid = f.vid.value; UI().fecharModal();
      mexer(sid, s => { const x = s.orador; if (!x || x.fase === 'aparte') return; x.comeco = x.comeco || x.inicio; x.acumulado = usado(x); x.pausado = true;
        s.orador = { vid, fase: 'aparte', aparteDe: x.vid, dur: cf.aparte * 60, inicio: new Date().toISOString(), acumulado: 0, pausado: false, volta: x }; }); };
  };
  // o relógio da tela anda sozinho (só redesenha o número; o resto da tela fica como está)
  setInterval(() => { const el = document.querySelector('#view-lgpl [data-lgpl-cron]'); if (!el || el.offsetParent === null) return; const s = sessaoPorId(dados(), selId); const x = s && s.orador; if (!x) return;
    const resta = x.dur - usado(x), cf = cfgCron(), sp = el.querySelector('[data-lgpl-resta]'); if (sp) sp.textContent = mmss(resta);
    el.classList.toggle('fim', resta >= 0 && resta <= cf.aviso * 60); el.classList.toggle('esg', resta < 0); const sm = sp && sp.nextElementSibling; if (sm) sm.textContent = resta < 0 ? 'tempo esgotado' : 'restam'; }, 1000);
  window.lgplCfgAPI = {
    padrao: CRON_PADRAO, atual: () => cfgCron(),
    pode: () => !!operador() || (window.lgNivelArea && lgNivelArea('legislativo') === 'edicao'),
    salvar(c) { const d = dados(); d.cfg = d.cfg || {}; d.cfg.cronometro = Object.assign({}, CRON_PADRAO, c); return salvar(d) ? '' : 'Não foi possível salvar.'; }
  };

  /* ---- roteiro do Presidente e dos Secretários ---- */
  function roteiroPadrao(s) {
    const exp = s.itens.filter(i => i.fase === 'expediente').map(i => prot(i.pid)).filter(Boolean), ord = s.itens.filter(i => i.fase !== 'expediente').map(i => prot(i.pid)).filter(Boolean);
    return `ABERTURA\n"Sob a proteção de Deus, declaro aberta a ${s.titulo}." Peço ao(à) Secretário(a) que faça a chamada dos Senhores Vereadores.\n\nVERIFICAÇÃO DE QUÓRUM\n"Há número legal. Passemos à leitura da ata da sessão anterior."\n\nEXPEDIENTE\n${s.expediente ? s.expediente + '\n' : ''}${exp.map((p, k) => `${k + 1}. Leitura: ${p.numero} — ${p.ementa}`).join('\n') || '—'}\n\nORADORES DO EXPEDIENTE\nChamar os inscritos na ordem da lista.\n\nORDEM DO DIA\n${ord.map((p, k) => `${k + 1}. ${p.numero} — ${p.ementa}\n   "Em discussão." (aguardar inscrições) "Encerrada a discussão. Em votação."`).join('\n') || '—'}\n\nEXPLICAÇÕES PESSOAIS\nChamar os inscritos na ordem da lista.\n\nENCERRAMENTO\n"Nada mais havendo a tratar, declaro encerrada a presente sessão."`;
  }
  function telaRoteiro(s, o) {
    const r = s.roteiro || {}; const a = A().atual(); const souPres = a && a.v.id === comp().presidente;
    if (!o) return '';
    return `<details class="lgt-card lgpl-roteiro" ${souPres && marcaMenu === 'presSessao' && s.status === 'aberta' ? 'open' : ''}><summary><b>${ic('lista')} Roteiro da sessão</b> <small>Presidente e Secretários</small></summary>
      <div class="lgpl-rot-g"><label><span class="lgt-rot">Roteiro do Presidente</span><textarea rows="12" onchange="lgplRoteiro('${s.id}','presidente',this.value)">${esc(r.presidente || roteiroPadrao(s))}</textarea></label>
      <label><span class="lgt-rot">Roteiro do(a) Secretário(a)</span><textarea rows="12" onchange="lgplRoteiro('${s.id}','secretario',this.value)">${esc(r.secretario || 'Chamada dos vereadores; leitura da ata anterior; leitura do Expediente; registro das inscrições na tribuna; leitura das matérias da Ordem do Dia quando o Presidente pedir.')}</textarea></label></div>
      <div class="lgt-acoes"><button class="lgt-mini" type="button" onclick="lgplRoteiro('${s.id}','presidente','')">Refazer o roteiro do Presidente com a pauta</button><button class="lgt-mini" type="button" onclick="lgplRoteiroLer('${s.id}')">Abrir em tela cheia para leitura</button></div></details>`;
  }
  window.lgplRoteiro = (sid, quem, t) => mexer(sid, s => { s.roteiro = s.roteiro || {}; s.roteiro[quem] = t.trim(); });
  window.lgplRoteiroLer = sid => { const s = sessaoPorId(dados(), sid); if (s) documento(`Roteiro — ${s.titulo}`, ((s.roteiro || {}).presidente || roteiroPadrao(s)) + '\n\n— SECRETÁRIO(A) —\n' + ((s.roteiro || {}).secretario || '')); };

  /* ---- emendas e redação final (consolidação assistida) ---- */
  const TIPOS_EMENDA = ['Aditiva', 'Modificativa', 'Supressiva', 'Substitutiva', 'Aglutinativa', 'De redação', 'Modificativa/Impositiva'];
  window.lgplRedacao = function (pid) {
    const p = prot(pid); if (!p || !exigeOperador()) return;
    const em = p.emendas || []; const rf = p.redacaoFinal || {};
    UI().abrirModal(`<form class="lgt-form lgpl-red" novalidate><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Redação final · ${esc(p.numero)}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgt-campos">
        <div class="cheio"><b>Emendas (${em.length})</b>${em.length ? `<ol class="lgpl-em">${em.map((e, k) => `<li><b>Emenda ${k + 1} — ${esc(e.tipo)}</b>${e.dispositivo ? ' ao ' + esc(e.dispositivo) : ''} · ${esc(e.autor || '')} · <i>${esc(e.resultado || 'aprovada')}</i><br><small>${esc(e.texto)}</small></li>`).join('')}</ol>` : '<p class="lgt-p">Nenhuma emenda cadastrada.</p>'}
          <details><summary>Cadastrar emenda aprovada</summary><div class="lgpl-em-nova"><select name="etipo">${TIPOS_EMENDA.map(t => `<option>${t}</option>`).join('')}</select><input name="edisp" placeholder="Dispositivo (ex.: art. 2º, § 1º)"><input name="eautor" placeholder="Autor"><textarea name="etexto" rows="3" placeholder="Texto da emenda"></textarea><select name="eres"><option>aprovada</option><option>rejeitada</option><option>prejudicada</option></select><button type="button" class="lgt-mini" id="lgpl-em-add">Incluir emenda</button></div></details></div>
        <label class="cheio"><span>Texto aprovado, com as emendas incorporadas</span><textarea name="texto" rows="14">${esc(rf.texto || [p.texto || p.ementa, ...em.filter(e => (e.resultado || 'aprovada') === 'aprovada').map((e, k) => `\n[Emenda ${k + 1} — ${e.tipo}${e.dispositivo ? ' ao ' + e.dispositivo : ''}: ${e.texto}]`)].join('\n'))}</textarea></label>
        <p class="lgt-p cheio"><small>Consolidação assistida: o sistema junta o texto original e as emendas aprovadas (entre colchetes) para você ajustar cada dispositivo. A redação final aprovada fica registrada na tramitação e é usada no autógrafo.</small></p>
        ${rf.aprovadaEm ? `<p class="lgt-p cheio"><span class="lgvr-tag t-ok">Aprovada em ${esc(dataBR(rf.aprovadaEm))}</span> por ${esc(rf.por || '')}</p>` : ''}
      </div><p class="lgt-erro" role="alert"></p>
      <div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Fechar</button><button type="button" class="lgt-btn" id="lgpl-red-salvar">Salvar rascunho</button><button type="submit" class="lgt-btn primario">Aprovar redação final</button></div></form>`);
    const f = $('#lgt-modal form');
    const gravarP = (fn, rot) => { const pp = prot(pid); fn(pp); A().persistirProt(rot, pp); };
    $('#lgpl-em-add').onclick = () => { if (!f.etexto.value.trim()) { f.querySelector('.lgt-erro').textContent = 'Escreva o texto da emenda.'; return; }
      gravarP(pp => { pp.emendas = (pp.emendas || []).concat([{ tipo: f.etipo.value, dispositivo: f.edisp.value.trim(), autor: f.eautor.value.trim(), texto: f.etexto.value.trim(), resultado: f.eres.value, data: new Date().toISOString() }]); pp.timeline.push({ date: A().agoraTL(), label: `Emenda ${f.etipo.value.toLowerCase()} ${f.eres.value}${f.edisp.value.trim() ? ' (' + f.edisp.value.trim() + ')' : ''}` }); }, 'Emenda registrada');
      UI().fecharModal(); lgplRedacao(pid); };
    $('#lgpl-red-salvar').onclick = () => { gravarP(pp => { pp.redacaoFinal = Object.assign({}, pp.redacaoFinal, { texto: f.texto.value, rascunho: true }); }, 'Redação final (rascunho)'); UI().aviso('Rascunho da redação final salvo.'); };
    f.onsubmit = e => { e.preventDefault(); if (!f.texto.value.trim()) { f.querySelector('.lgt-erro').textContent = 'O texto não pode ficar vazio.'; return; }
      gravarP(pp => { pp.redacaoFinal = { texto: f.texto.value, aprovadaEm: new Date().toISOString(), por: (operador() || {}).nome || '', emendas: (pp.emendas || []).length }; pp.timeline.push({ date: A().agoraTL(), label: `Redação final aprovada${(pp.emendas || []).length ? ' com ' + pp.emendas.filter(x => (x.resultado || 'aprovada') === 'aprovada').length + ' emenda(s) incorporada(s)' : ''}` }); }, 'Redação final aprovada');
      UI().fecharModal(); UI().aviso('Redação final aprovada e registrada na tramitação.'); desenhar(); };
  };

  /* ---- ata ---- */
  function gerarAta(s) {
    const c = comp(); const pres = c.vereadores.find(v => v.id === c.presidente) || {}; const d = new Date(s.abertura || s.quando);
    const pr = presentes(s).map(nomeVer), aus = c.vereadores.filter(v => !(s.presenca || {})[v.id]).map(v => v.nome);
    const sec = (window.MESA_SECRETARIO || '').trim();
    const itens = s.itens.map((it, k) => { const p = prot(it.pid); if (!p) return ''; const cab = `Item ${k + 1} — ${p.numero} (${p.tipoNome || 'Projeto de Lei'}), de autoria de ${p.autor || '—'}: ${p.ementa}.`;
      if (it.status !== 'votado') return `${cab} ${it.status === 'retirado' ? 'Retirado de pauta.' : 'Adiado; permanece na Ordem do Dia.'}`;
      const grupo = v => (it.nominal || []).filter(x => x.voto === rotVoto(it, v)).map(x => x.nome);
      return `${cab} Submetido a votação nominal (${QUORUNS[it.quorum].toLowerCase()}), resultado: ${it.resultado.toUpperCase()}, com ${it.placar.sim} voto(s) ${it.quorum === 'veto' ? 'pela rejeição do veto' : 'favorável(is)'}, ${it.placar.nao} ${it.quorum === 'veto' ? 'pela manutenção' : 'contrário(s)'} e ${it.placar.abst} abstenção(ões)${it.desempate ? `, com voto de desempate do Presidente (${it.desempate === 'Sim' ? 'favorável' : 'contrário'})` : ''}. ${grupo('Sim').length ? `Votaram ${it.quorum === 'veto' ? 'pela rejeição do veto' : 'SIM'}: ${grupo('Sim').join(', ')}. ` : ''}${grupo('Não').length ? `Votaram ${it.quorum === 'veto' ? 'pela manutenção' : 'NÃO'}: ${grupo('Não').join(', ')}. ` : ''}${grupo('Abstenção').length ? `Abstiveram-se: ${grupo('Abstenção').join(', ')}.` : ''}`.trim(); }).filter(Boolean);
    return `ATA DA ${s.titulo.toUpperCase()} DA CÂMARA MUNICIPAL DE NEVES PAULISTA\n\nAos ${d.getDate()} dias do mês de ${MESES[d.getMonth()]} de ${d.getFullYear()}, às ${hora(s.abertura || s.quando)}, no ${s.local}, reuniu-se a Câmara Municipal de Neves Paulista, sob a presidência do Vereador ${pres.completo || pres.nome || '—'}.\n\nPRESENÇA: estiveram presentes os Vereadores ${pr.join(', ') || '—'}${aus.length ? `; ausente(s): ${aus.join(', ')}` : ''}. Havendo quórum regimental, o Presidente declarou aberta a sessão.\n\nEXPEDIENTE: ${s.expediente || 'Nada a registrar.'}\n\n${(s.falas || []).length ? 'USO DA PALAVRA: ' + s.falas.map(f => `${nomeVer(f.vid)} (${(FALA_FASES[f.fase] || '').toLowerCase()}${f.aparteDe ? ' a ' + nomeVer(f.aparteDe) : ''}, ${mmss(f.usado)})`).join('; ') + '.\n\n' : ''}ORDEM DO DIA:\n${itens.join('\n\n') || 'Nenhuma matéria apreciada.'}\n\nENCERRAMENTO: nada mais havendo a tratar, o Presidente declarou encerrada a sessão às ${hora(s.encerramento || new Date().toISOString())}. E, para constar, foi lavrada a presente ata, que, lida e aprovada, será assinada na forma regimental.\n\nNeves Paulista, ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })}.\n\n${pres.completo || pres.nome || ''}\nPresidente${sec ? `\n\n${sec}\n1º Secretário` : ''}`;
  }
  function telaAta(s, o) {
    const at = s.ata || { texto: gerarAta(s), status: 'rascunho' };
    const st = { rascunho: ['Rascunho — confira e publique', 'av'], publicada: ['Publicada no Portal da Transparência', 'ok'], aprovada: ['Aprovada em sessão e publicada', 'ok'] }[at.status] || ['', ''];
    return `<div class="lgt-card lgpl-ata"><div class="lgvr-card-cab"><h3>${ic('editor')} Ata da sessão</h3><span class="lgvr-tag t-${st[1]}">${st[0]}</span></div>
      ${o && at.status === 'rascunho' ? `<textarea id="lgpl-ata-tx" rows="14" aria-label="Texto da ata">${esc(at.texto)}</textarea>` : `<div class="lgpl-ata-tx">${esc(at.texto).replace(/\n/g, '<br>')}</div>`}
      ${at.assinatura ? `<p class="lgt-p">${ic('assinar')} Assinada por ${esc(at.assinatura.nome)} em ${new Date(at.assinatura.data).toLocaleString('pt-BR')} (${esc(at.assinatura.metodo)})</p>` : ''}
      <div class="lgt-acoes">${o && at.status === 'rascunho' ? `<button class="lgt-btn" type="button" onclick="lgplAtaRefazer('${s.id}')">Gerar de novo</button><button class="lgt-btn" type="button" onclick="lgplAtaSalvar('${s.id}')">Salvar texto</button><button class="lgt-btn primario" type="button" onclick="lgplAtaPublicar('${s.id}')">Assinar e publicar</button>` : ''}
        ${o && at.status === 'publicada' ? `<button class="lgt-btn" type="button" onclick="lgplAtaAprovada('${s.id}')">Marcar como aprovada em sessão</button>` : ''}
        <button class="lgt-btn" type="button" onclick="lgplAtaVer('${s.id}')">${ic('externo')} Imprimir / PDF</button>${window.lgsTemPDF && lgsTemPDF('ata-' + s.id) ? `<button class="lgt-btn" type="button" onclick="lgsBaixarPDF('ata-${s.id}','Ata-${esc(s.titulo.replace(/[^A-Za-z0-9]+/g, '-'))}-assinada.pdf')">PDF assinado</button>` : ''}</div>
      <p class="lgvr-regra">${ic('ajuda')}<span>A ata sai pronta com presença, expediente, resultados e votos nominais. Confira o texto; em regra ela é lida e aprovada na sessão seguinte (confirme no Regimento).</span></p></div>`;
  }
  const comAta = (sid, fn) => { if (!exigeOperador()) return; const d = dados(); const s = sessaoPorId(d, sid); s.ata = s.ata || { texto: gerarAta(s), status: 'rascunho' }; const tx = $('#lgpl-ata-tx'); if (tx && s.ata.status === 'rascunho') s.ata.texto = tx.value; fn(s, d); };
  window.lgplAtaSalvar = sid => comAta(sid, (s, d) => { salvar(d); UI().aviso('Texto da ata salvo.'); });
  window.lgplAtaRefazer = sid => comAta(sid, (s, d) => { s.ata.texto = gerarAta(s); salvar(d); desenhar(); });
  window.lgplAtaVer = sid => { const s = sessaoPorId(dados(), sid); const tx = $('#lgpl-ata-tx'); documento(`Ata — ${s.titulo}`, tx ? tx.value : (s.ata ? s.ata.texto : gerarAta(s))); };
  window.lgplAtaAprovada = sid => comAta(sid, (s, d) => { s.ata.status = 'aprovada'; s.ata.aprovadaEm = new Date().toISOString(); salvar(d); publicarTransparencia(s, 'ata'); desenhar(); });
  window.lgplAtaPublicar = sid => comAta(sid, (s, d) => {
    salvar(d); const pres = comp().vereadores.find(v => v.id === comp().presidente);
    const acao = { nome: 'lgpl.ata', args: { sid, texto: s.ata.texto } };
    if (pres && A().assinarDoc) A().assinarDoc({ titulo: `Ata da ${s.titulo}`, arquivo: A().arq('Ata ' + s.titulo), docId: 'ata-' + s.id, acao, doc: { tipo: 'Ata', numero: `${s.numero || ''}/${new Date(s.quando).getFullYear()}`, ementa: `Ata da ${s.titulo} de ${dataBR(s.quando)}`, texto: s.ata.texto } }, pres, null);
    else window.LG_ACOES['lgpl.ata'].fazer(acao.args, null, {});
  });

  // publicar a ata assinada (refeito por quem autoriza, se a assinatura foi à mão)
  (window.LG_ACOES = window.LG_ACOES || {})['lgpl.ata'] = {
    fazer(g, ass, ctx) {
      const dd = dados(); const x = sessaoPorId(dd, g.sid); if (!x) throw new Error('sessão não encontrada');
      x.ata = { ...(x.ata || {}), texto: g.texto, status: 'publicada', publicadaEm: new Date().toISOString(), assinatura: ass || null }; salvar(dd); publicarTransparencia(x, 'ata');
      if (ctx.autorizacao) return; UI().aviso('Ata publicada no Portal da Transparência.'); desenhar();
    }
  };
  /* ---- documento para imprimir ---- */
  function documento(titulo, texto) {
    const w = window.open('', '_blank'); if (!w) return UI().aviso('Permita janelas pop-up para ver o documento.', 'erro');
    w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>body{font:15px/1.6 Georgia,serif;max-width:760px;margin:40px auto;padding:0 24px;color:#111}h1{font:700 16px Arial,sans-serif;text-align:center;letter-spacing:.04em}header{text-align:center;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:24px;font-family:Arial,sans-serif}header b{display:block;font-size:17px}header small{color:#555}p{white-space:pre-wrap;text-align:justify}@media print{button{display:none}}button{position:fixed;top:12px;right:12px;padding:8px 14px}</style></head><body><button onclick="print()">Imprimir / salvar PDF</button><header><b>CÂMARA MUNICIPAL DE NEVES PAULISTA</b><small>Estado de São Paulo · Poder Legislativo</small></header><p>${esc(texto)}</p><footer style="margin-top:40px;padding-top:8px;border-top:1px solid #ccc;font:11px Arial,sans-serif;color:#777;text-align:center">Documento gerado pelo LegislaGov · legislagov.com.br</footer></body></html>`);
    w.document.close();
  }

  /* ---- Portal da Transparência: pauta, resultados e ata ---- */
  function publicarTransparencia(s, oque) {
    if (typeof transpLer !== 'function' || typeof transpSalvar !== 'function') return;
    try {
      const agora = new Date().toISOString(); const dia = s.quando.slice(0, 10);
      const outros = transpLer().filter(i => !(i.origem === 'plenario' && i.sessao === s.id && i.tipoPl === oque));
      const base = { origem: 'plenario', sessao: s.id, tipoPl: oque, cat: 'legislativo', data: dia, competencia: dia.slice(0, 7), publicado: true, criadoEm: agora, atualizadoEm: agora };
      let item = null;
      if (oque === 'pauta') item = { ...base, id: 'pl-pauta-' + s.id, sub: 'Pautas das sessões', titulo: `Pauta — ${s.titulo} (${dataBR(s.quando)})`, descricao: s.itens.map((i, k) => { const p = prot(i.pid); return p ? `${k + 1}. ${p.numero} — ${p.ementa}` : ''; }).filter(Boolean).join(' · '), numero: s.titulo, texto: textoConvocacao(s) };
      if (oque === 'ata') item = { ...base, id: 'pl-ata-' + s.id, sub: 'Atas e lista de presença', titulo: `Ata — ${s.titulo} (${dataBR(s.quando)})${s.ata && s.ata.status === 'aprovada' ? ' · aprovada' : ''}`, descricao: `Presentes: ${presentes(s).map(nomeVer).join(', ')}. ${s.itens.filter(i => i.status === 'votado').map(i => { const p = prot(i.pid); return p ? `${p.numero}: ${i.resultado} (${i.placar.sim} × ${i.placar.nao})` : ''; }).join(' · ')}`, numero: s.titulo, texto: s.ata ? s.ata.texto : '' };
      if (item) transpSalvar([...outros, item]); else transpSalvar(outros);
    } catch (e) { }
  }

  /* ================= telão ================= */
  window.lgplTelao = function () {
    const url = (/\/painel\//.test(location.pathname) ? '' : 'painel/') + 'telao.html' + (selId ? '?s=' + encodeURIComponent(selId) : '');
    const w = window.open(url, 'lgpl-telao'); if (!w) UI().aviso('Permita janelas pop-up para abrir o telão.', 'erro');
  };

  /* ================= Painel do Vereador: cartão da sessão ================= */
  window.lgplCardVereador = function (a) {
    if (!A() || !a) return ''; const d = dados(); const s = sessaoAtiva(d); if (!s) return '';
    const hoje = new Date().toDateString() === new Date(s.quando).toDateString();
    const meu = (s.presenca || {})[a.v.id]; const it = s.itens.find(i => i.status === 'votacao'); const pres = a.v.id === comp().presidente;
    if (s.status === 'agendada') return pres ? `<div class="lgt-card lgpl-vcard"><div class="lgvr-card-cab"><h3>${ic('votacao')} ${esc(s.titulo)}</h3><span class="lgvr-tag t-av">Pauta a montar</span></div><p class="lgt-p">${esc(dataLonga(s.quando))} às ${hora(s.quando)}. Monte a pauta e publique a convocação.</p><button class="lgt-btn primario" type="button" onclick="lgplAbrir('pres')">Abrir a sessão plenária</button></div>` : '';
    const pauta = s.itens.map((i, k) => { const p = prot(i.pid); return p ? `<li><b>${k + 1}. ${esc(p.numero)}</b> ${esc(p.ementa)}${i.status === 'votado' ? ` <span class="lgvr-tag t-${/Aprovado|derrubado/.test(i.resultado) ? 'ok' : 'er'}">${esc(i.resultado)}</span>` : ''}</li>` : ''; }).join('');
    let acao = '';
    if (s.status === 'aberta' || (s.status === 'convocada' && hoje)) {
      if (!meu) acao = `<button class="lgt-btn primario lgpl-grande" type="button" data-edita onclick="lgplMinhaPresenca('${s.id}')">${ic('assinar')} Registrar minha presença</button>`;
      else acao = `<p class="lgpl-ok">${ic('assinar')} Presença registrada às ${hora(meu.hora)}</p>`;
    }
    const trib = ['convocada', 'aberta'].includes(s.status) && meu ? Object.entries(TRIBUNA).map(([k, nn]) => { const x = (s.tribuna || {})[k] || {}; const ab = x.abre && Date.now() >= new Date(x.abre) && (!x.fecha || Date.now() < new Date(x.fecha)); const eu = (x.inscritos || {})[a.v.id]; const pos = (x.ordem || []).indexOf(a.v.id);
      return ab || eu || pos >= 0 ? `<div class="lgpl-vtrib"><b>${nn}</b>${pos >= 0 ? ` <span class="lgvr-tag t-ok">Você é o ${pos + 1}º a falar</span>` : ab ? `<button type="button" class="lgt-mini ${eu ? '' : 'primario'}" data-edita onclick="lgplMinhaInscricao('${s.id}','${k}')">${eu ? 'Cancelar inscrição' : 'Inscrever-me para falar'}</button>${x.fecha ? ` <small>até ${hora(x.fecha)}</small>` : ''}` : eu ? ' <small>Inscrito(a) · aguardando o sorteio da ordem</small>' : ''}</div>` : ''; }).join('') : '';
    let voto = '';
    if (s.status === 'aberta' && it && it.tipoVot === 'simbolica') voto = `<div class="lgpl-vvoto"><span class="lgpl-kicker"><i class="lgpl-ao-vivo"></i> Votação simbólica</span><h4>${esc((prot(it.pid) || {}).numero || '')}</h4><p class="lgt-p">O Presidente conduz a votação no Plenário e anuncia o resultado.</p></div>`;
    else if (s.status === 'aberta' && it && it.tipoVot === 'secreta') { const p = prot(it.pid); const ja = (it.votaram || {})[a.v.id]; const vota = quemVota(s, it).includes(a.v.id);
      voto = `<div class="lgpl-vvoto"><span class="lgpl-kicker"><i class="lgpl-ao-vivo"></i> Votação secreta</span><h4>${esc(p ? p.numero : '')}</h4><p>${esc(p ? p.ementa : '')}</p>${!meu ? '<p class="lgt-p">Registre sua presença para votar.</p>' : !vota ? '<p class="lgt-p">O Presidente vota só se houver empate.</p>' : ja ? '<p class="lgpl-ok">Seu voto secreto foi registrado. Ninguém vê o que você votou.</p>' : `<div class="lgpl-botoes" role="group" aria-label="Seu voto secreto">${['Sim', 'Não', 'Abstenção'].map(v => `<button type="button" data-edita class="lgpl-bv b-${v === 'Sim' ? 'sim' : v === 'Não' ? 'nao' : 'abs'}" onclick="lgplVotar('${s.id}','${v}')">${esc(rotVoto(it, v))}</button>`).join('')}</div><small>O voto secreto não pode ser mudado depois de enviado.</small>`}</div>`; }
    else if (s.status === 'aberta' && it) {
      const p = prot(it.pid); const meuVoto = it.votos[a.v.id]; const vota = quemVota(s, it).includes(a.v.id);
      voto = `<div class="lgpl-vvoto"><span class="lgpl-kicker"><i class="lgpl-ao-vivo"></i> Em votação agora</span><h4>${esc(p ? p.numero : '')}${ehVeto(p) ? ' · veto' : ''}</h4><p>${esc(p ? p.ementa : '')}</p>
        ${!meu ? '<p class="lgt-p">Registre sua presença para votar.</p>' : !vota ? '<p class="lgt-p">Nesta votação (maioria simples) o Presidente vota só se houver empate.</p>' :
        `<div class="lgpl-botoes" role="group" aria-label="Seu voto">${['Sim', 'Não', 'Abstenção'].map(v => `<button type="button" data-edita class="lgpl-bv b-${v === 'Sim' ? 'sim' : v === 'Não' ? 'nao' : 'abs'} ${meuVoto === v ? 'on' : ''}" aria-pressed="${meuVoto === v}" onclick="lgplVotar('${s.id}','${v}')">${esc(rotVoto(it, v))}</button>`).join('')}</div>
        <small>${meuVoto ? `Seu voto: <b>${esc(rotVoto(it, meuVoto))}</b>. Você pode mudar até o encerramento da votação.` : 'Toque na sua opção.'}</small>`}</div>`;
    }
    const orx = s.status === 'aberta' && s.orador && cfgCron(d).ligado ? `<p class="lgpl-vor">${s.orador.vid === a.v.id ? '<b>Você está com a palavra</b>' : 'Com a palavra: <b>' + esc(nomeVer(s.orador.vid)) + '</b>'} · ${mmss(s.orador.dur - usado(s.orador))}</p>` : '';
    acao = orx + acao;
    return `<div class="lgt-card lgpl-vcard ${s.status === 'aberta' ? 'aovivo' : ''}"><div class="lgvr-card-cab"><h3>${ic('votacao')} ${esc(s.titulo)}</h3><span class="lgvr-tag t-${EST_CLS[s.status]}">${s.status === 'convocada' ? 'Você foi convocado(a)' : ESTADOS[s.status]}</span></div>
      <p class="lgt-p">${esc(dataLonga(s.quando))} às ${hora(s.quando)} · ${esc(s.local)} · ${presentes(s).length} de ${totalVer()} presentes</p>
      ${acao}${trib}${voto}${pauta ? `<details ${s.status !== 'aberta' ? 'open' : ''}><summary>Pauta (${s.itens.length})</summary><ol class="lgpl-vpauta">${pauta}</ol></details>` : ''}
      <div class="lgt-acoes">${pres ? `<button class="lgt-btn" type="button" onclick="lgplAbrir('pres')">Conduzir a sessão</button>` : ''}<button class="lgt-btn" type="button" onclick="lgplVerConvocacao('${s.id}')">Convocação</button></div></div>`;
  };

  /* ================= pendências (usadas pelo sino de avisos) ================= */
  window.lgplPendencias = function (v) {
    if (!A()) return []; const d = dados(); const out = []; const s = sessaoAtiva(d); const o = operador();
    if (s && v) {
      if (s.status === 'convocada') out.push({ chave: `conv:${s.id}`, titulo: `Convocação: ${s.titulo}`, texto: `${dataLonga(s.quando)} às ${hora(s.quando)} · ${s.itens.length} item(ns) na pauta`, acao: "lgvrAbrir('sessoes')", area: 'vereador', quando: s.quando });
      if (s.status === 'aberta' && !(s.presenca || {})[v.id]) out.push({ chave: `pres:${s.id}`, titulo: `Sessão em andamento: registre sua presença`, texto: s.titulo, acao: "lgvrAbrir('sessoes')", area: 'vereador', urgente: true });
      const it = s.status === 'aberta' && s.itens.find(i => i.status === 'votacao');
      if (it && (s.presenca || {})[v.id] && quemVota(s, it).includes(v.id) && !it.votos[v.id]) { const p = prot(it.pid); out.push({ chave: `voto:${s.id}:${it.pid}:${it.inicioVotacao}`, titulo: `Votação aberta: ${p ? p.numero : ''}`, texto: p ? p.ementa : '', acao: "lgvrAbrir('sessoes')", area: 'vereador', urgente: true }); }
    }
    if (o) {
      d.sessoes.filter(x => x.status === 'encerrada' && (!x.ata || x.ata.status === 'rascunho')).forEach(x => out.push({ chave: `ata:${x.id}`, titulo: `Ata a publicar: ${x.titulo}`, texto: 'Confira o texto gerado, assine e publique.', acao: `lgplAbrir('${o.tipo === 'presidente' ? 'pres' : 'adm'}','${x.id}')`, area: o.tipo === 'presidente' ? 'vereador' : 'legislativo' }));
      const h = new Date(); const prox = ordenadas(d).find(x => x.status === 'agendada' && new Date(x.quando) > h && (new Date(x.quando) - h) < 7 * 864e5);
      if (prox) out.push({ chave: `pauta:${prox.id}`, titulo: `Montar pauta e convocar: ${prox.titulo}`, texto: `${dataLonga(prox.quando)} às ${hora(prox.quando)}`, acao: `lgplAbrir('${o.tipo === 'presidente' ? 'pres' : 'adm'}','${prox.id}')`, area: o.tipo === 'presidente' ? 'vereador' : 'legislativo', quando: prox.quando });
    }
    return out;
  };
  window.lgplDados = () => dados();
  const cssx = document.createElement('style'); cssx.id = 'lgpl-extra'; cssx.textContent = `
    .lgpl-pi-ac select{max-width:150px}.lgpl-simb{display:flex;gap:12px;flex-wrap:wrap;margin:10px 0}.lgpl-simb label{display:grid;gap:4px;font-weight:600}.lgpl-simb input{width:90px;height:var(--ds-alt-campo,40px);border:1px solid var(--ds-borda-campo,#8b95a1);border-radius:var(--ds-raio-p,6px);padding:0 8px;font:inherit;background:var(--ds-superficie,#fff);color:inherit}
    .lgpl-trib-g{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}.lgpl-trib{border:1px solid var(--ds-borda,#dde2e7);border-radius:var(--ds-raio,9px);padding:10px 12px}.lgpl-trib h4{margin:0;font-size:var(--ds-fs-2,14px)}
    .lgpl-ordem,.lgpl-insc{margin:8px 0;padding-left:20px}.lgpl-vtrib{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0}.lgpl-vista{display:block;color:var(--ds-texto-2,#5b6670)}
    .lgpl-roteiro summary{cursor:pointer;padding:4px 0}.lgpl-rot-g{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;margin-top:10px}.lgpl-rot-g label{display:grid;gap:4px}.lgpl-rot-g textarea{width:100%;font:inherit;border:1px solid var(--ds-borda-campo,#8b95a1);border-radius:var(--ds-raio-p,6px);padding:8px;background:var(--ds-superficie,#fff);color:inherit}
    .lgpl-orador .lgpl-or-g{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;margin:6px 0 12px}.lgpl-or-nome{display:block;font-size:22px;line-height:1.2}.lgpl-orador small{color:var(--ds-texto-2,#5b6670)}
    .lgpl-or-tempo{text-align:right}.lgpl-or-tempo span{display:block;font:800 44px/1 var(--v32-font,inherit);font-variant-numeric:tabular-nums;color:#2fbf71}.lgpl-orador.fim .lgpl-or-tempo span{color:#b7791f}.lgpl-orador.esg .lgpl-or-tempo span{color:#d63c41}.lgpl-orador.esg{border-color:#d63c41!important}
    .lgpl-or-form{display:grid;gap:10px;margin-top:8px}.lgpl-or-form select{height:var(--ds-alt-campo,40px);border:1px solid var(--ds-borda-campo,#8b95a1);border-radius:var(--ds-raio-p,6px);padding:0 8px;font:inherit;background:var(--ds-superficie,#fff);color:inherit;max-width:100%}.lgpl-or-form label{display:grid;gap:4px}
    .lgpl-chips{display:flex;flex-wrap:wrap;gap:6px}.lgpl-chips label{display:inline-flex!important;cursor:pointer}.lgpl-chips input{position:absolute;opacity:0;width:1px;height:1px}.lgpl-chips span{display:inline-block;padding:7px 12px;border-radius:999px;border:1px solid var(--ds-borda-campo,#8b95a1);font-weight:600;font-size:13px}
    .lgpl-chips input:checked+span{background:var(--ds-acao,#1f4e79);border-color:var(--ds-acao,#1f4e79);color:#fff}.lgpl-chips input:focus-visible+span{outline:3px solid #e2aa1c;outline-offset:2px}
    .lgpl-falas{margin-top:10px}.lgpl-falas ul{margin:6px 0 0;padding-left:18px;font-size:13px}.lgpl-vor{margin:6px 0;padding:8px 10px;border-radius:8px;background:var(--lg28-inset,#f2f4f7);font-size:14px}
    .lgpl-em{margin:6px 0;padding-left:20px}.lgpl-em-nova{display:grid;gap:6px;margin-top:6px}.lgpl-red textarea{width:100%}`;
  document.head.appendChild(cssx);
  window.lgplPresentes = presentes;

  /* atualiza as telas quando outra aba (telão, outro usuário no mesmo computador) muda a sessão */
  addEventListener('storage', e => { if (e.key === KEY) { desenhar(); try { const t = A() && A().tela(); if (['sessoes', 'inicio'].includes(t)) A().redesenhar(); } catch (er) { } } });

  /* ================= estilos ================= */
  const css = document.createElement('style'); css.id = 'lgpl-style'; css.textContent = `
  .lgpl-sel{display:flex;flex-direction:column;min-width:240px}.lgpl-sel select{height:38px;border-radius:9px;border:1px solid var(--lg28-stroke);background:var(--lg28-inset);color:var(--lg28-ink);padding:0 10px;font:600 13px var(--v32-font,inherit);max-width:min(360px,80vw)}
  .lgpl-cab{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;align-items:flex-start}.lgpl-cab h2{margin:8px 0 4px;font-size:20px}.lgpl-cab p{margin:0;color:var(--lg28-muted);font-size:13.5px}.lgpl-cab-ac{display:flex;gap:8px;flex-wrap:wrap}
  .lgpl-trilho{list-style:none;display:grid;grid-template-columns:repeat(4,1fr);gap:8px;padding:0;margin:12px 0}.lgpl-trilho li{display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:10px;border:1px solid var(--lg28-stroke);font-size:13px;color:var(--lg28-muted)}.lgpl-trilho b{width:24px;height:24px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--lg28-stroke);font-size:12px;flex:none}
  .lgpl-trilho li.feito{color:var(--lg28-ink)}.lgpl-trilho li.feito b{background:#2fbf71;border-color:#2fbf71;color:#fff}.lgpl-trilho li.agora{border-color:#e2aa1c;color:var(--lg28-ink);font-weight:700}.lgpl-trilho li.agora b{background:#e2aa1c;border-color:#e2aa1c;color:#111}
  .lgpl-grade{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:14px;align-items:start}.lgpl-centro{display:flex;flex-direction:column;gap:14px;min-width:0}
  .lgpl-q{font-weight:700;font-size:13px;padding:4px 10px;border-radius:20px;background:rgba(201,133,133,.15);color:#e08a8a}.lgpl-q.meio{background:rgba(226,170,28,.15);color:#e2aa1c}.lgpl-q.ok{background:rgba(47,191,113,.15);color:#2fbf71}
  .lgpl-qinfo{margin:6px 0 10px;font-size:12.5px;color:var(--lg28-muted)}
  .lgpl-lista{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}.lgpl-lista li{display:flex;align-items:center;gap:10px;padding:8px;border-radius:10px;border:1px solid var(--lg28-stroke);opacity:.7}.lgpl-lista li.on{opacity:1;border-color:rgba(47,191,113,.5)}
  .lgpl-lista li > span:nth-child(2){flex:1;min-width:0}.lgpl-lista b{display:block;font-size:13.5px}.lgpl-lista b small{font-weight:600;color:#e2aa1c;margin-left:4px}.lgpl-lista small{display:block;font-size:12px;color:var(--lg28-muted)}
  .lgpl-av{width:34px;height:34px;border-radius:50%;background:var(--lg28-inset);border:1px solid var(--lg28-stroke);display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;flex:none}.lgpl-lista li.on .lgpl-av{background:#2fbf71;color:#fff;border-color:#2fbf71}
  .lgpl-sim{margin-top:10px;border-style:dashed!important}
  .lgpl-pauta{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}.lgpl-pi{display:flex;gap:12px;align-items:center;padding:10px;border-radius:10px;border:1px solid var(--lg28-stroke);flex-wrap:wrap}.lgpl-pi > div{flex:1;min-width:200px}.lgpl-pi b{display:block}.lgpl-pi span{display:block;font-size:13.5px}.lgpl-pi small{display:block;color:var(--lg28-muted);font-size:12px;margin-top:2px}
  .lgpl-ord{width:28px;height:28px;border-radius:8px;background:var(--lg28-inset);display:inline-flex!important;align-items:center;justify-content:center;font-weight:800;flex:none}
  .lgpl-pi-ac{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.lgpl-pi-ac select{padding:0 6px!important;line-height:1.2!important;height:32px;border-radius:8px;border:1px solid var(--lg28-stroke);background:var(--lg28-inset);color:var(--lg28-ink);font:600 12.5px var(--v32-font,inherit);padding:0 6px}
  .lgpl-exp{display:block;margin-top:12px}.lgpl-exp textarea,.lgpl-ata textarea{width:100%;box-sizing:border-box;border-radius:10px;border:1px solid var(--lg28-stroke);background:var(--lg28-inset);color:var(--lg28-ink);padding:10px;font:14px/1.55 var(--v32-font,inherit)}
  .lgpl-agora h3{margin:6px 0 4px;font-size:22px}.lgpl-kicker{display:inline-flex;align-items:center;gap:8px;font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#e2aa1c}
  .lgpl-ao-vivo{width:9px;height:9px;border-radius:50%;background:#e5484d;display:inline-block;animation:lgplPulso 1.2s infinite}@keyframes lgplPulso{50%{opacity:.25}}
  .lgpl-ementa{font-size:15.5px;margin:4px 0 10px}.lgpl-regra{font-size:12.5px;color:var(--lg28-muted);margin:0 0 12px}
  .lgpl-placar{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:12px}.lgpl-placar div{border-radius:12px;padding:12px;text-align:center;border:1px solid var(--lg28-stroke)}.lgpl-placar b{display:block;font-size:30px;line-height:1}.lgpl-placar span{font-size:12px;color:var(--lg28-muted)}
  .lgpl-placar .sim b{color:#2fbf71}.lgpl-placar .nao b{color:#e5484d}.lgpl-placar .abs b{color:#8b9cff}.lgpl-placar .falta b{color:#e2aa1c}
  .lgpl-votos{list-style:none;margin:0 0 12px;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:6px}.lgpl-votos li{padding:8px 10px;border-radius:10px;border:1px solid var(--lg28-stroke);display:flex;flex-direction:column;gap:4px}.lgpl-votos b{font-size:13px}.lgpl-votos span{font-size:12.5px;font-weight:700}
  .lgpl-votos select{padding:0 6px!important;line-height:1.2!important;height:28px;border-radius:7px;border:1px solid var(--lg28-stroke);background:var(--lg28-inset);color:var(--lg28-ink);font:500 12px var(--v32-font,inherit);padding:0 4px;max-width:100%}
  .lgpl-votos .v-sim{border-color:rgba(47,191,113,.6)}.lgpl-votos .v-sim span{color:#2fbf71}.lgpl-votos .v-nao{border-color:rgba(229,72,77,.6)}.lgpl-votos .v-nao span{color:#e5484d}.lgpl-votos .v-abstencao span{color:#8b9cff}.lgpl-votos .v-pend span{color:var(--lg28-muted)}
  .lgpl-ata-tx{font:14px/1.6 Georgia,serif;padding:14px;border-radius:10px;background:var(--lg28-inset);max-height:420px;overflow:auto;margin-bottom:10px}
  .lgpl-whats{list-style:none;margin:0 0 12px;padding:0;display:flex;flex-direction:column;gap:6px;max-height:50vh;overflow:auto}.lgpl-whats li{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--lg28-stroke);border-radius:10px}.lgpl-whats b{display:block}.lgpl-whats small{color:var(--lg28-muted);font-size:12px}.lgpl-whats a{text-decoration:none;display:inline-flex;align-items:center;gap:6px}
  .lgpl-msg{white-space:pre-wrap;font-size:12.5px;background:var(--lg28-inset);padding:10px;border-radius:8px}
  .lgpl-vcard.aovivo{border-color:#e5484d!important;box-shadow:0 0 0 1px rgba(229,72,77,.35)}.lgpl-vcard{margin-bottom:14px}.lgpl-grande{min-height:48px;font-size:15px!important}
  .lgpl-ok{display:flex;align-items:center;gap:8px;color:#2fbf71;font-weight:700;margin:6px 0}.lgpl-ok .lgv31-ic{width:18px;height:18px}
  .lgpl-vvoto{margin:12px 0;padding:14px;border-radius:12px;background:var(--lg28-inset)}.lgpl-vvoto h4{margin:6px 0 2px;font-size:18px}.lgpl-vvoto p{margin:0 0 10px}
  .lgpl-botoes{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:8px}.lgpl-bv{min-height:56px;border-radius:12px;border:2px solid var(--lg28-stroke);background:transparent;color:var(--lg28-ink);font:800 16px var(--v32-font,inherit);cursor:pointer}
  .lgpl-bv.b-sim.on{background:#2fbf71;border-color:#2fbf71;color:#fff}.lgpl-bv.b-nao.on{background:#e5484d;border-color:#e5484d;color:#fff}.lgpl-bv.b-abs.on{background:#5b6bd6;border-color:#5b6bd6;color:#fff}.lgpl-bv:focus-visible{outline:3px solid #e2aa1c;outline-offset:2px}
  .lgpl-vpauta{margin:8px 0 0;padding-left:0;list-style:none;display:flex;flex-direction:column;gap:6px;font-size:13.5px}
  @media(max-width:1000px){.lgpl-grade{grid-template-columns:1fr}.lgpl-trilho{grid-template-columns:1fr 1fr}.lgpl-placar{grid-template-columns:1fr 1fr}}
  @media(max-width:560px){.lgpl-botoes{grid-template-columns:1fr}.lgpl-bv{min-height:52px}}
  @media (prefers-reduced-motion:reduce){.lgpl-ao-vivo{animation:none}}`;
  document.head.appendChild(css);
  setTimeout(() => { if (A()) { try { dados(); } catch (e) { } } }, 600);
})();
