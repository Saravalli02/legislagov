/* =====================================================================
   LegislaGov — PAINEL DA OUVIDORIA
   Base legal (resumo nas telas):
   · Lei 13.460/2017 (usuário do serviço público): manifestações (reclamação, denúncia, sugestão, elogio,
     solicitação); nenhuma pode ser recusada (art. 11); etapas: recebimento, comprovante, análise, decisão
     final e ciência ao usuário (art. 12); resposta conclusiva em 30 dias, prorrogáveis uma vez por igual
     período (art. 16); a Ouvidoria pode pedir informações aos agentes públicos, que respondem em 20 dias,
     prorrogáveis uma vez (art. 16, parágrafo único); identidade do manifestante é informação pessoal
     protegida (art. 10, § 7º); relatório anual de gestão publicado na internet (arts. 14 e 15).
   · Decreto 9.492/2018 (referência de boas práticas): pedido de complementação com prazo de 20 dias, que
     suspende o prazo de resposta; sem complementação, arquiva; denúncia só sai da Ouvidoria sem a identidade
     (pseudonimizada) salvo consentimento; matéria de outro órgão é encaminhada ao responsável.
   · Lei 12.527/2011 (LAI, e-SIC): 20 dias + 10; recurso em 10 dias, decidido em 5 (art. 15).
   Dados: lgo_v1 (manifestações; só a Ouvidoria lê a identidade — o servidor filtra para os demais) e
   lgou_pedidos_v1 (pedidos de informação aos setores, sem a identidade do manifestante).
   ===================================================================== */
(function () {
  const UI = () => window.lgtUI;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = n => (window.lgv31Icon ? lgv31Icon(n) : '');
  const ler = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); window.dispatchEvent(new Event('lgou-mudou')); return true; } catch (e) { UI() && UI().aviso('Não foi possível salvar.', 'erro'); return false; } };
  const usuario = () => { try { return typeof usuarioAtual !== 'undefined' ? usuarioAtual : null; } catch (e) { return null; } };
  const meuNome = () => (usuario() || {}).nome || '';
  const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const dBR = iso => iso ? new Date(String(iso).length === 10 ? iso + 'T12:00' : iso).toLocaleDateString('pt-BR') : '—';
  const dhBR = iso => iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
  const hojeISO = () => new Date().toISOString().slice(0, 10);
  const addDias = (iso, n) => { const d = new Date(String(iso).length === 10 ? iso + 'T12:00' : iso); d.setDate(d.getDate() + n); return d.toISOString(); };
  const diasAte = iso => Math.ceil((new Date(iso) - new Date()) / 864e5);
  const cab = (t, sub, acoes = '') => `<div class="letterhead"><div><h1>${t}</h1><div class="date">${sub}</div></div><div class="lgt-acoes">${acoes}</div></div>`;
  const regra = t => `<p class="lgvr-regra">${ic('ajuda')}<span>${t}</span></p>`;
  const S = () => window.LG_SYNC || {};
  const nomeCamara = () => S().camaraNome || 'Câmara Municipal';
  const cidade = () => S().cidade ? `${S().cidade}${S().uf ? ' – ' + S().uf : ''}` : '';

  const OUV = 'lgo_v1', PED = 'lgou_pedidos_v1';
  const TIPOS = ['Reclamação', 'Denúncia', 'Solicitação', 'Sugestão', 'Elogio', 'Pedido de informação'];
  const CANAIS = { site: 'Site', ouvidoria: 'Site', esic: 'e-SIC (site)', whatsapp: 'WhatsApp', presencial: 'Presencial', telefone: 'Telefone', email: 'E-mail', carta: 'Carta' };
  const PRAZO_PADRAO = { ouvidoria: 30, ouvidoriaProrr: 30, esic: 20, esicProrr: 10, pedido: 20, pedidoProrr: 20, complementacao: 20 };
  const RESULTADOS = ['Atendida', 'Atendida parcialmente', 'Não atendida (com justificativa)', 'Encaminhada ao órgão competente', 'Denúncia encaminhada para apuração', 'Informação inexistente', 'Negado (informação sigilosa ou pessoal)'];
  const STATUS = { aberto: ['Recebida', 'av'], analise: ['Em análise', 'an'], complementacao: ['Aguardando o cidadão', 'av'], encaminhada: ['Aguardando setor/órgão', 'an'], prorrogado: ['Prazo prorrogado', 'av'], respondido: ['Respondida', 'ok'], arquivado: ['Arquivada', 'er'] };

  const dados = () => { const d = ler(OUV, {}) || {}; d.itens = Array.isArray(d.itens) ? d.itens : []; d.cfg = d.cfg || {}; d.seqOficio = d.seqOficio || {}; return d; };
  const pedidos = () => { const l = ler(PED, []); return Array.isArray(l) ? l : []; };
  const prazos = () => ({ ...PRAZO_PADRAO, ...((dados().cfg || {}).prazos || {}) });
  const ehEsic = i => i.canal === 'esic' || i.categoria === 'Pedido de informação';
  const aberto = i => !['respondido', 'arquivado'].includes(i.status);

  /* ---------- bairros, regiões, assuntos e nº de acompanhamento ---------- */
  const regioes = () => { const r = (dados().cfg || {}).regioes; return Array.isArray(r) ? r.filter(Boolean) : []; };
  const assuntosCfg = () => { const a = (dados().cfg || {}).assuntos; return Array.isArray(a) ? a.filter(x => x && x.nome) : []; };
  // OUV.{diamês}.{assunto}{id}.{ano}.{horaminuto} — número de acompanhamento mostrado ao lado do protocolo (não substitui o protocolo)
  function acomp(i) {
    const d = new Date(i.data); if (isNaN(d)) return '';
    const p2 = n => String(n).padStart(2, '0'); const pre = /^SIC/.test(i.protocolo || '') ? 'SIC' : 'OUV';
    const k = assuntosCfg().findIndex(a => a.nome === i.tema); const seq = (/^(?:OUV|SIC)-\d{4}-(\d+)/.exec(i.protocolo || '') || [0, 0])[1];
    return `${pre}.${p2(d.getDate())}${p2(d.getMonth() + 1)}.${p2(k + 1)}${String(seq).padStart(5, '0')}.${d.getFullYear()}.${p2(d.getHours())}${p2(d.getMinutes())}`;
  }
  window.lgouAcomp = acomp;
  const NO_SITE = { aprovada: ['Publicada no site', 'ok'], recusada: ['Não publicar', 'er'], '': ['Aguardando moderação', 'av'] };

  /* ---------- quem pode o quê ---------- */
  const nivel = () => (window.lgNivelArea ? lgNivelArea('ouvidoria') : 'nenhum');
  function temOuvidor() {
    const us = typeof lgUsers === 'function' ? lgUsers() : [];
    if (us.some(u => u.ativo !== false && u.orgao !== 'ambos' && u.perfil !== 'admin' && (u.cargoId === 'ouvidor' || u.perfil === 'ouvidor' || /ouvid/i.test(`${u.cargo || ''} ${u.setor || ''}`)))) return true;
    const m = ler('lgt_areas_v1', {}) || {}; return Object.values(m).some(a => a && a.ouvidoria === 'edicao');
  }
  window.lgouTemOuvidor = temOuvidor;
  // Ouvidoria trata (com identidade); sem ouvidor cadastrado, a Secretaria continua cuidando (como antes)
  const trata = () => nivel() === 'edicao' || (!temOuvidor() && window.lgNivelArea && lgNivelArea('legislativo') === 'edicao');
  window.lgouTrata = trata;

  /* ---------- prazos ---------- */
  function suspensao(i) { const c = i.complementacao; if (!c) return 0; const fim = c.respondida ? new Date(c.respondida) : new Date(); return Math.max(0, Math.floor((fim - new Date(c.data)) / 864e5)); }
  function prazoFinal(i) {
    const p = prazos(); const esic = ehEsic(i);
    const dias = (esic ? p.esic : p.ouvidoria) + (i.prorrogado ? (esic ? p.esicProrr : p.ouvidoriaProrr) : 0) + suspensao(i);
    return addDias(i.data, dias);
  }
  function semaforo(i) {
    if (!aberto(i)) return null;
    if (i.status === 'complementacao' && i.complementacao && !i.complementacao.respondida) { const r = diasAte(i.complementacao.prazo); return { cor: r < 0 ? 'vermelho' : 'amarelo', txt: r < 0 ? 'complementação vencida: pode arquivar' : `cidadão tem ${r} dia(s) para complementar` }; }
    const r = diasAte(prazoFinal(i)); return { cor: r < 0 ? 'vermelho' : r <= 5 ? 'amarelo' : 'verde', txt: r < 0 ? `vencida há ${-r} dia(s)` : r === 0 ? 'vence hoje' : `vence em ${r} dia(s)${i.prorrogado ? ' (prorrogada)' : ''}` };
  }
  const chip = s => s ? `<span class="lgav-chip c-${s.cor}">${esc(s.txt)}</span>` : '';
  const prazoPedido = p => addDias(p.data, prazos().pedido + (p.prorrogado ? prazos().pedidoProrr : 0));

  /* ---------- gravação ---------- */
  function salvarItem(prot, fn, oque) {
    const d = dados(); const i = d.itens.find(x => x.protocolo === prot); if (!i) return null;
    i.historico = Array.isArray(i.historico) ? i.historico : [];
    const nota = fn(i, d); if (nota) i.historico.push({ data: new Date().toISOString(), por: meuNome(), texto: nota });
    gravar(OUV, d); if (oque) UI().aviso(oque); window.lgavAtualizar && lgavAtualizar(); return i;
  }
  function novoProtocolo(d, esic) {
    const ano = new Date().getFullYear(), pre = esic ? 'SIC' : 'OUV';
    const n = 1 + Math.max(0, ...d.itens.map(i => { const m = new RegExp(`^${pre}-${ano}-(\\d+)$`).exec(i.protocolo || ''); return m ? +m[1] : 0; }));
    return `${pre}-${ano}-${String(n).padStart(4, '0')}`;
  }
  function numeroOficio(d) { const ano = new Date().getFullYear(); d.seqOficio[ano] = (d.seqOficio[ano] || 0) + 1; return `${String(d.seqOficio[ano]).padStart(3, '0')}/${ano}`; }

  /* ---------- telas ---------- */
  const VIEWS = { inicio: 'ouvInicio', manif: 'ouvManif', esic: 'ouvEsic', oficios: 'ouvOficios', pedidosOuv: 'ouvPedEnviados', relatorios: 'ouvRelatorios', config: 'ouvConfig', pedidos: 'ouvPedidos' };
  let tela = '', aba = 'andamento', filtro = { q: '', tipo: '', canal: '', regiao: '', bairro: '', site: '', tema: '', prazo: '', ano: 0, ambos: false };   /* prazo/ano/ambos: vindos dos indicadores do painel inicial (24/12/2026) */
  function criarView(id) {
    const main = document.querySelector('#app main') || document.querySelector('main'); if (!main || document.getElementById('view-lgou-' + id)) return;
    main.insertAdjacentHTML('beforeend', `<section class="view lgt lgvr lgfx lgou" id="view-lgou-${id}" style="display:none"></section>`);
    const antigo = document.querySelector('aside.sidebar nav.primary-nav') || document.querySelector('aside.sidebar');
    const b = document.createElement('button'); b.className = 'nav-item'; b.dataset.nav = 'lgou-' + id; b.hidden = true; b.style.display = 'none'; antigo.appendChild(b);
  }
  window.lgouAbrir = function (k) {
    if (!VIEWS[k]) return; criarView(k); tela = k;
    gotoShared('lgou-' + k); if (window.lgv31Mark) lgv31Mark(VIEWS[k]); scrollTo(0, 0); desenhar();
  };
  function desenhar() { const el = $('#view-lgou-' + tela); if (!el) return; ({ inicio: tInicio, manif: tManif, esic: tManif, oficios: tOficios, pedidosOuv: tPedidosOuv, relatorios: tRelatorios, config: tConfig, pedidos: tPedidosSetor }[tela])(el); }
  const redesenhar = () => { if (tela && $('#view-lgou-' + tela)?.style.display === 'block' && !document.querySelector('#lgt-modal.aberto, #lgt-modal[open]')) desenhar(); };

  const semAcesso = el => { el.innerHTML = cab('Ouvidoria', '') + `<div class="lgt-card"><p class="lgt-p">Só a Ouvidoria vê as manifestações (a identidade de quem se manifesta é protegida por lei). Peça a liberação do <b>Painel da Ouvidoria</b> em Áreas e acessos.</p></div>`; };

  function tInicio(el) {
    if (!trata()) return semAcesso(el);
    const d = dados(), ano = new Date().getFullYear(), ab = d.itens.filter(aberto);
    const venc = ab.filter(i => (semaforo(i) || {}).cor === 'vermelho'), quase = ab.filter(i => (semaforo(i) || {}).cor === 'amarelo');
    const pAtras = pedidos().filter(p => p.status !== 'respondido' && diasAte(prazoPedido(p)) < 0);
    const ofAb = d.itens.flatMap(i => (i.oficios || []).filter(o => !o.resposta && o.prazo).map(o => ({ o, i })));
    const doAno = d.itens.filter(i => new Date(i.data).getFullYear() === ano);
    const porTipo = TIPOS.map(t => [t, doAno.filter(i => (ehEsic(i) ? 'Pedido de informação' : i.categoria) === t).length]).filter(x => x[1]);
    const atencao = [...venc, ...quase].slice(0, 12);
    el.innerHTML = cab('Ouvidoria', `${nomeCamara()} · manifestações, pedidos de informação e encaminhamentos`, `<button class="lgt-btn primario" type="button" onclick="lgouNova()">${ic('mais')} Registrar manifestação</button>`) +
      `<div class="lgvr-kpis">${[['andamento', ab.length, 'em andamento', ''], ['vencido', venc.length, 'com prazo vencido', venc.length ? 'k-alerta' : ''], ['quase', quase.length, 'vencendo em até 5 dias', ''], ['ano', doAno.length, `recebidas em ${ano}`, '']].map(([k, n, t, c]) => `<button type="button" class="${c}" onclick="lgouKpi('${k}')" title="Ver a lista: ${t}"><b>${n}</b><span>${t}</span></button>`).join('')}</div>
      <div class="lgvr-grade">
        <div class="lgt-card"><h3>Precisa de atenção</h3>${atencao.length ? `<ul class="lgou-lista">${atencao.map(i => `<li><button type="button" onclick="lgouFicha('${esc(i.protocolo)}')"><b>${esc(i.protocolo)}</b> · ${esc(ehEsic(i) ? 'Pedido de informação' : i.categoria || '')}<small>${esc(i.assunto || '')}</small></button>${chip(semaforo(i))}</li>`).join('')}</ul>` : '<p class="lgt-p">Nada vencendo. 👍</p>'}
          ${pAtras.length ? `<p class="lgt-p"><b>${pAtras.length}</b> pedido(s) de informação aos setores com prazo vencido. <a href="#" onclick="lgouAbrir('pedidosOuv');return false">Ver pedidos</a></p>` : ''}
          ${ofAb.length ? `<p class="lgt-p"><b>${ofAb.length}</b> ofício(s) aguardando resposta. <a href="#" onclick="lgouAbrir('oficios');return false">Ver ofícios</a></p>` : ''}</div>
        <div class="lgt-card"><h3>Por tipo em ${ano}</h3>${porTipo.length ? porTipo.map(([t, n]) => `<div class="lgou-barra"><span>${esc(t)}</span><i style="--w:${Math.round(n / Math.max(...porTipo.map(x => x[1])) * 100)}%"></i><b>${n}</b></div>`).join('') : '<p class="lgt-p">Nenhuma manifestação neste ano.</p>'}</div>
      </div>` +
      regra('Fluxo da Lei 13.460/2017: receber (sem recusar) → dar o protocolo → analisar e, se precisar, pedir informações aos setores (20 dias) ou complementação ao cidadão → resposta conclusiva em até 30 dias (prorrogáveis uma vez por mais 30, com justificativa) → ciência ao cidadão. A identidade de quem se manifesta é informação pessoal protegida.');
  }

  function lista(esicTela) {
    const q = filtro.q.toLowerCase();
    return dados().itens.filter(i => filtro.ambos ? true : esicTela ? ehEsic(i) : !ehEsic(i))
      .filter(i => !filtro.prazo || (aberto(i) && (semaforo(i) || {}).cor === (filtro.prazo === 'vencido' ? 'vermelho' : 'amarelo')))
      .filter(i => !filtro.ano || new Date(i.data).getFullYear() === filtro.ano)
      .filter(i => aba === 'todas' ? true : aba === 'andamento' ? aberto(i) : aba === 'respondidas' ? i.status === 'respondido' : i.status === 'arquivado')
      .filter(i => !filtro.tipo || i.categoria === filtro.tipo).filter(i => !filtro.canal || (i.canal === 'ouvidoria' ? 'site' : i.canal || 'site') === filtro.canal)
      .filter(i => !filtro.regiao || i.regiao === filtro.regiao).filter(i => !filtro.bairro || String(i.bairro || '').toLowerCase().includes(filtro.bairro.toLowerCase()))
      .filter(i => !filtro.site || (filtro.site === 'publica' ? i.site === 'aprovada' : filtro.site === 'moderar' ? i.publicavel && !i.site : i.site !== 'aprovada'))
      .filter(i => !filtro.tema || i.tema === filtro.tema)
      .filter(i => !q || [i.protocolo, acomp(i), i.assunto, i.texto, i.nome, i.tema, i.bairro].join(' ').toLowerCase().includes(q))
      .sort((a, b) => aberto(b) - aberto(a) || String(b.data).localeCompare(String(a.data)));
  }
  function tManif(el) {
    if (!trata()) return semAcesso(el);
    const esicTela = tela === 'esic'; const l = lista(esicTela); const todos = dados().itens.filter(i => filtro.ambos ? true : esicTela ? ehEsic(i) : !ehEsic(i)).filter(i => !filtro.prazo || (aberto(i) && (semaforo(i) || {}).cor === (filtro.prazo === 'vencido' ? 'vermelho' : 'amarelo'))).filter(i => !filtro.ano || new Date(i.data).getFullYear() === filtro.ano);
    const nomeKpi = filtro.prazo === 'vencido' ? 'com prazo vencido' : filtro.prazo === 'quase' ? 'vencendo em até 5 dias' : filtro.ano ? `recebidas em ${filtro.ano}` : filtro.ambos ? 'manifestações e pedidos de informação' : '';
    const faixaKpi = nomeKpi ? `<div class="lgkpi-faixa" role="status">Mostrando ${l.length} ${l.length === 1 ? 'item' : 'itens'} do indicador do painel: <b>${esc(nomeKpi)}</b> <button type="button" class="lgt-btn" onclick="lgouKpi('')">Limpar este filtro</button></div>` : '';
    const cont = k => todos.filter(i => k === 'andamento' ? aberto(i) : k === 'respondidas' ? i.status === 'respondido' : k === 'arquivadas' ? i.status === 'arquivado' : true).length;
    el.innerHTML = cab(esicTela ? 'Pedidos de informação (e-SIC)' : 'Manifestações', esicTela ? 'Lei de Acesso à Informação: 20 dias, prorrogáveis por mais 10; recurso em 10 dias' : 'Reclamações, denúncias, solicitações, sugestões e elogios', `<button class="lgt-btn primario" type="button" onclick="lgouNova(${esicTela ? "'esic'" : ''})">${ic('mais')} Registrar ${esicTela ? 'pedido' : 'manifestação'}</button>`) +
      faixaKpi + `<div class="lgf-abas" role="tablist">${[['andamento', 'Em andamento'], ['respondidas', 'Respondidas'], ['arquivadas', 'Arquivadas'], ['todas', 'Todas']].map(([k, n]) => `<button type="button" role="tab" aria-selected="${aba === k}" onclick="lgouAba('${k}')">${n} <b>${cont(k)}</b></button>`).join('')}</div>
      <div class="lgou-filtros"><input type="search" placeholder="Buscar protocolo, assunto, nome…" value="${esc(filtro.q)}" oninput="lgouFiltro('q',this.value)" aria-label="Buscar">
        ${esicTela ? '' : `<select onchange="lgouFiltro('tipo',this.value)" aria-label="Tipo"><option value="">Todos os tipos</option>${TIPOS.filter(t => t !== 'Pedido de informação').map(t => `<option ${filtro.tipo === t ? 'selected' : ''}>${t}</option>`).join('')}</select>`}
        <select onchange="lgouFiltro('canal',this.value)" aria-label="Canal"><option value="">Todos os canais</option>${Object.entries(CANAIS).map(([k, n]) => `<option value="${k}" ${filtro.canal === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
        ${assuntosCfg().length ? `<select onchange="lgouFiltro('tema',this.value)" aria-label="Assunto"><option value="">Todos os assuntos</option>${assuntosCfg().map(a => `<option ${filtro.tema === a.nome ? 'selected' : ''}>${esc(a.nome)}</option>`).join('')}</select>` : ''}
        ${regioes().length ? `<select onchange="lgouFiltro('regiao',this.value)" aria-label="Região"><option value="">Todas as regiões</option>${regioes().map(r => `<option ${filtro.regiao === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>` : ''}
        <input type="search" placeholder="Bairro" value="${esc(filtro.bairro)}" onchange="lgouFiltro('bairro',this.value)" aria-label="Filtrar por bairro" style="max-width:150px">
        ${esicTela ? '' : `<select onchange="lgouFiltro('site',this.value)" aria-label="Visibilidade no site"><option value="">Site: todas</option><option value="publica" ${filtro.site === 'publica' ? 'selected' : ''}>Publicadas no site</option><option value="moderar" ${filtro.site === 'moderar' ? 'selected' : ''}>Aguardando moderação</option><option value="interna" ${filtro.site === 'interna' ? 'selected' : ''}>Só internas</option></select>`}</div>
      <div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Protocolo</th><th>Assunto</th><th>Quem</th><th>Situação</th><th>Prazo</th></tr></thead><tbody>${l.map(i => { const st = STATUS[i.status] || STATUS.aberto;
        return `<tr class="lgou-linha" onclick="lgouFicha('${esc(i.protocolo)}')" tabindex="0" onkeydown="if(event.key==='Enter')lgouFicha('${esc(i.protocolo)}')"><td><b>${esc(i.protocolo)}</b><small>${esc(ehEsic(i) ? 'Pedido de informação' : i.categoria || '')} · ${esc(CANAIS[i.canal || 'site'] || i.canal)} · ${dBR(i.data)}</small></td><td>${esc(i.assunto || '')}<small>${esc(String(i.texto || '').slice(0, 100))}</small></td><td><small>${i.anonimo ? 'Anônimo' : esc(i.nome || '—')}${i.sigilo ? ' · 🔒 identidade preservada' : ''}${i.bairro || i.regiao ? '<br>' + esc([i.bairro, i.regiao].filter(Boolean).join(' · ')) : ''}${i.site === 'aprovada' ? '<br>🌐 no site' : i.publicavel && !i.site ? '<br>aguardando moderação' : ''}</small></td><td><span class="lgvr-tag t-${st[1]}">${st[0]}</span></td><td>${i.status === 'respondido' ? `<small>${dBR((i.resposta || {}).data)}</small>` : i.status === 'arquivado' ? `<small>${dBR((i.arquivado || {}).data)}</small>` : chip(semaforo(i))}</td></tr>`; }).join('') ||
        `<tr><td colspan="5" class="lgt-vazio"><b>Nada aqui.</b><span>As manifestações chegam pelo site, pelo WhatsApp da Ouvidoria ou registradas aqui (atendimento presencial, telefone, e-mail ou carta).</span></td></tr>`}</tbody></table></div>`;
  }
  window.lgouAba = k => { aba = k; desenhar(); };
  /* indicador do painel inicial → lista já filtrada (somente leitura dos mesmos critérios das contagens) */
  window.lgouKpi = function (k) {
    filtro.prazo = ''; filtro.ano = 0; filtro.ambos = !!k;
    if (k === 'andamento') aba = 'andamento'; else if (k === 'vencido' || k === 'quase') { aba = 'andamento'; filtro.prazo = k; } else if (k === 'ano') { aba = 'todas'; filtro.ano = new Date().getFullYear(); }
    if (tela !== 'manif') lgouAbrir('manif'); else desenhar();
  };
  window.lgouFiltro = (k, v) => { filtro[k] = v; const p = k === 'q' ? document.activeElement : null; desenhar(); if (p) { const i = $('.lgou-filtros input'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } } };

  /* ---------- registrar (presencial, telefone, e-mail, carta) ---------- */
  window.lgouNova = function (tipoIni) {
    if (!trata()) return UI().aviso('Só a Ouvidoria registra manifestações.', 'erro');
    const esic = tipoIni === 'esic';
    UI().abrirModal(`<form class="lgt-form lgdc-form lgou-nova" novalidate><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Registrar ${esic ? 'pedido de informação' : 'manifestação'}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgt-campos">
        <div class="lgdc-col lgdc-a"><h3 class="lgdc-h">A manifestação</h3>
        <label><span>Tipo *</span><select name="categoria">${TIPOS.map(t => `<option ${(esic ? t === 'Pedido de informação' : t === 'Reclamação') ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label><span>Como chegou *</span><select name="canal">${Object.entries(CANAIS).filter(([k]) => !['site', 'esic'].includes(k)).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
        ${assuntosCfg().length ? `<label class="cheio"><span>Assunto da Ouvidoria</span><select name="tema"><option value="">—</option>${assuntosCfg().map(a => `<option>${esc(a.nome)}</option>`).join('')}</select></label>` : ''}
        <label class="cheio"><span>Assunto *</span><input name="assunto" maxlength="160"></label>
        <label class="cheio"><span>Relato *</span><textarea name="texto" rows="6" placeholder="Escreva o que a pessoa relatou, com datas, locais e envolvidos. Manifestação verbal deve ser reduzida a termo (Lei 13.460, art. 10, § 4º)."></textarea></label>
        </div><div class="lgdc-col lgdc-b"><h3 class="lgdc-h">Quem se manifesta</h3>
        <label class="cheio lgou-anon"><input type="checkbox" name="anonimo"> Denúncia anônima (sem identificação)</label>
        <label><span>Nome</span><input name="nome" maxlength="120" autocomplete="off"></label>
        <label><span>Telefone</span><input name="telefone" maxlength="40" inputmode="tel" autocomplete="off"></label>
        <label class="cheio"><span>E-mail (para a resposta)</span><input name="email" type="email" maxlength="120" autocomplete="off"></label>
        <label><span>Bairro</span><input name="bairro" maxlength="80" autocomplete="off" list="lgou-bairros"><datalist id="lgou-bairros">${[...new Set(dados().itens.map(x => x.bairro).filter(Boolean))].map(b => `<option value="${esc(b)}">`).join('')}</datalist></label>
        ${regioes().length ? `<label><span>Região</span><select name="regiao"><option value="">—</option>${regioes().map(r => `<option>${esc(r)}</option>`).join('')}</select></label>` : ''}
        <label class="cheio"><span>Endereço da ocorrência (opcional)</span><input name="endereco" maxlength="160" autocomplete="off"></label>
        <label class="cheio lgou-anon"><input type="checkbox" name="sigilo" checked> Preservar a identidade (ela não sai da Ouvidoria nos encaminhamentos)</label>
        <label class="cheio lgou-anon"><input type="checkbox" name="publicavel"> A pessoa autorizou mostrar a manifestação no site, sem os dados pessoais (depende da moderação da Ouvidoria)</label>
        </div>
      </div><p class="lgt-erro" role="alert"></p><div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="submit" class="lgt-btn primario">Registrar e gerar protocolo</button></div></form>`);
    const f = $('#lgt-modal form');
    f.anonimo.onchange = () => { ['nome', 'telefone', 'email'].forEach(k => { f[k].disabled = f.anonimo.checked; if (f.anonimo.checked) f[k].value = ''; }); if (f.anonimo.checked) f.categoria.value = 'Denúncia'; };
    f.onsubmit = e => { e.preventDefault(); const er = f.querySelector('.lgt-erro');
      if (!f.assunto.value.trim() || !f.texto.value.trim()) { er.textContent = 'Preencha o assunto e o relato.'; return; }
      if (f.anonimo.checked && f.categoria.value !== 'Denúncia') { er.textContent = 'Sem identificação, só denúncia.'; return; }
      const d = dados(); const pedInfo = f.categoria.value === 'Pedido de informação';
      const it = { protocolo: novoProtocolo(d, pedInfo), canal: pedInfo && f.canal.value === 'site' ? 'esic' : f.canal.value, categoria: f.categoria.value, anonimo: f.anonimo.checked,
        nome: f.anonimo.checked ? '' : f.nome.value.trim(), telefone: f.anonimo.checked ? '' : f.telefone.value.trim(), email: f.anonimo.checked ? '' : f.email.value.trim(),
        assunto: f.assunto.value.trim(), texto: f.texto.value.trim(), sigilo: f.sigilo.checked || f.categoria.value === 'Denúncia', data: new Date().toISOString(), status: 'aberto',
        bairro: f.bairro.value.trim(), regiao: f.regiao ? f.regiao.value : '', endereco: f.endereco.value.trim(), publicavel: f.publicavel.checked, ...(f.tema && f.tema.value ? { tema: f.tema.value } : {}),
        historico: [{ data: new Date().toISOString(), por: meuNome(), texto: `Registrada pela Ouvidoria (${CANAIS[f.canal.value] || f.canal.value}).` }] };
      d.itens.push(it); gravar(OUV, d); UI().fecharModal(); window.lgavAtualizar && lgavAtualizar();
      UI().aviso(`Protocolo ${it.protocolo} gerado. Informe o número à pessoa: com ele, ela consulta a resposta no site.`); lgouFicha(it.protocolo); };
  };

  /* ---------- ficha da manifestação ---------- */
  window.lgouFicha = function (prot) {
    const i = dados().itens.find(x => x.protocolo === prot); if (!i) return;
    const pode = trata(); const esic = ehEsic(i); const st = STATUS[i.status] || STATUS.aberto;
    const meusPed = pedidos().filter(p => p.protocolo === prot);
    const ident = i.anonimo ? '<b>Anônimo</b>' : `<span class="lgou-ident" data-oculto="1"><button type="button" class="lgt-mini" onclick="lgouMostrarIdent(this,'${esc(prot)}')">${ic('olho')} Mostrar identidade</button></span>`;
    const hist = [...(i.historico || [])].reverse();
    UI().abrirModal(`<div class="lgt-form lgou-ficha"><div class="lgt-modal-cab"><h2 id="lgt-modal-t">${esc(i.protocolo)} · ${esc(esic ? 'Pedido de informação' : i.categoria || 'Manifestação')}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgvr-det">
        <p class="lgvr-tipo-l"><span class="lgvr-tag t-${st[1]}">${st[0]}</span> ${chip(semaforo(i))} · ${esc(CANAIS[i.canal || 'site'] || i.canal)} · recebida em ${dhBR(i.data)}${aberto(i) ? ` · prazo final ${dBR(prazoFinal(i))}` : ''}</p>
        <p class="lgt-p"><small>Nº de acompanhamento: <b>${esc(acomp(i))}</b>${i.bairro || i.regiao || i.endereco ? ` · Local: ${esc([i.endereco, i.bairro, i.regiao].filter(Boolean).join(', '))}` : ''}</small></p>
        <p class="lgt-p">Quem: ${ident}${i.sigilo ? ' <small>🔒 identidade preservada</small>' : ''}${i.whatsapp ? ` · <a href="/atendimento/" target="_blank" rel="noopener">Abrir a conversa no Atendimento WhatsApp</a>` : ''}</p>
        <h3>${esc(i.assunto || '')}</h3><p class="lgt-p lgou-relato">${esc(i.texto || '').replace(/\n/g, '<br>')}</p>
        ${i.tema || i.competencia ? `<p class="lgt-p"><small>Tema: ${esc(i.tema || '—')} · Competência: ${esc({ camara: 'Câmara', executivo: 'Prefeitura (Poder Executivo)', outro: 'Outro órgão' }[i.competencia] || '—')}</small></p>` : ''}
        ${i.complementacao ? `<div class="lgou-bloco"><b>Complementação pedida em ${dBR(i.complementacao.data)}</b><p>${esc(i.complementacao.texto)}</p>${i.complementacao.respondida ? `<p><small>Respondida em ${dBR(i.complementacao.respondida)}:</small> ${esc(i.complementacao.resposta || '')}</p>` : `<small>Prazo do cidadão: ${dBR(i.complementacao.prazo)} (o prazo de resposta fica suspenso)</small>`}</div>` : ''}
        ${meusPed.length ? `<div class="lgou-bloco"><b>Pedidos de informação aos setores</b>${meusPed.map(p => `<p>${esc(p.paraNome)} · ${dBR(p.data)} — ${p.resposta ? `<span class="lgvr-tag t-ok">Respondido</span><br><small>${esc(p.resposta.texto)}</small>` : chip({ cor: diasAte(prazoPedido(p)) < 0 ? 'vermelho' : 'amarelo', txt: `prazo ${dBR(prazoPedido(p))}` })}</p>`).join('')}</div>` : ''}
        ${(i.oficios || []).length ? `<div class="lgou-bloco"><b>Ofícios</b>${i.oficios.map((o, k) => `<p>Ofício nº ${esc(o.numero)} · ${esc(o.destino)} · ${dBR(o.data)} ${o.resposta ? `<span class="lgvr-tag t-ok">Respondido ${dBR(o.resposta.data)}</span><br><small>${esc(o.resposta.texto)}</small>` : o.prazo ? chip({ cor: diasAte(o.prazo) < 0 ? 'vermelho' : 'amarelo', txt: `resposta até ${dBR(o.prazo)}` }) : ''} <button type="button" class="lgt-mini" onclick="lgouImprimirOficio('${esc(prot)}',${k})">Imprimir</button>${!o.resposta && pode ? ` <button type="button" class="lgt-mini" onclick="lgouRespostaOficio('${esc(prot)}',${k})">Registrar resposta</button>` : ''}</p>`).join('')}</div>` : ''}
        ${i.intermediaria ? `<div class="lgou-bloco"><b>Resposta intermediária (${dBR(i.intermediaria.data)})</b><p>${esc(i.intermediaria.texto)}</p></div>` : ''}
        ${i.prorrogado ? `<div class="lgou-bloco"><b>Prazo prorrogado em ${dBR(i.prorrogado.data)}</b><p>${esc(i.prorrogado.motivo)}</p></div>` : ''}
        ${i.resposta ? `<div class="lgou-bloco ok"><b>Resposta conclusiva · ${esc(i.resposta.tipo || '')} · ${dBR(i.resposta.data)}</b><p>${esc(i.resposta.texto).replace(/\n/g, '<br>')}</p><small>${esc(i.resposta.por || '')}</small></div>` : ''}
        ${i.arquivado ? `<div class="lgou-bloco"><b>Arquivada em ${dBR(i.arquivado.data)}</b><p>${esc(i.arquivado.motivo)}</p></div>` : ''}
        ${i.recurso ? `<div class="lgou-bloco"><b>Recurso do cidadão (${dBR(i.recurso.data)})</b><p>${esc(i.recurso.motivo || '')}</p></div>` : ''}
        ${!esic ? `<div class="lgou-bloco lgou-mod"><b>Moderação</b>
          <p><small>No site: ${i.publicavel ? '' : 'a pessoa não autorizou a publicação. '}<span class="lgvr-tag t-${(NO_SITE[i.site || ''] || NO_SITE[''])[1]}">${i.publicavel ? (NO_SITE[i.site || ''] || NO_SITE[''])[0] : 'Só interna'}</span>${i.site === 'aprovada' ? ` · ${(i.votos && i.votos.c) || 0} concordam · ${(i.votos && i.votos.d) || 0} discordam` : ''}</small></p>
          ${pode ? `<div class="lgou-mod-bt">${i.publicavel ? `<button type="button" class="lgt-mini" onclick="lgouModerar('${esc(prot)}','site','${i.site === 'aprovada' ? 'recusada' : 'aprovada'}')">${i.site === 'aprovada' ? 'Tirar do site' : 'Publicar no site (sem dados pessoais)'}</button>` : ''}
            <button type="button" class="lgt-mini" onclick="lgouModerar('${esc(prot)}','vereadores',${i.vereadores ? 'false' : 'true'})">${i.vereadores ? 'Esconder dos vereadores' : 'Deixar os vereadores verem'}</button></div>` : ''}
          <p><small>Vereadores: ${i.vereadores ? 'podem ver o assunto, o relato e as respostas (nunca a identidade).' : 'não veem esta manifestação.'}</small></p></div>` : ''}
        <details class="lgou-hist"><summary>Histórico (${hist.length})</summary><ol>${hist.map(h => `<li><small>${dhBR(h.data)} · ${esc(h.por || '')}</small> ${esc(h.texto)}</li>`).join('')}</ol></details>
      </div>
      ${pode ? `<div class="lgou-acoes">${aberto(i) ? `
        <button type="button" class="lgt-mini" onclick="lgouAcao('classificar','${esc(prot)}')">Analisar e classificar</button>
        <button type="button" class="lgt-mini" onclick="lgouAcao('complementar','${esc(prot)}')">Pedir complementação</button>
        <button type="button" class="lgt-mini" onclick="lgouAcao('pedido','${esc(prot)}')">Pedir informação a um setor</button>
        <button type="button" class="lgt-mini" onclick="lgouAcao('procuradoria','${esc(prot)}')">Pedir parecer à Procuradoria</button>
        <button type="button" class="lgt-mini" onclick="lgouAcao('oficio','${esc(prot)}')">Fazer ofício</button>
        <button type="button" class="lgt-mini" onclick="lgouAcao('intermediaria','${esc(prot)}')">Resposta intermediária</button>
        ${i.prorrogado ? '' : `<button type="button" class="lgt-mini" onclick="lgouAcao('prorrogar','${esc(prot)}')">Prorrogar prazo</button>`}
        <button type="button" class="lgt-mini" onclick="lgouAcao('arquivar','${esc(prot)}')">Arquivar</button>
        <button type="button" class="lgt-btn primario" onclick="lgouAcao('responder','${esc(prot)}')">Resposta conclusiva</button>` :
        `<button type="button" class="lgt-mini" onclick="lgouAcao('reabrir','${esc(prot)}')">Reabrir</button><button type="button" class="lgt-mini" onclick="lgouAcao('oficio','${esc(prot)}')">Fazer ofício</button>`}
        <button type="button" class="lgt-mini" onclick="lgouImprimirFicha('${esc(prot)}')">Imprimir ficha</button></div>` : ''}
    </div>`);
  };
  window.lgouModerar = function (prot, campo, valor) {
    if (!trata()) return;
    const txt = campo === 'site' ? (valor === 'aprovada' ? 'Moderação externa: publicada no site, sem dados pessoais.' : 'Moderação externa: retirada do site.') : (valor ? 'Moderação interna: vereadores podem ver.' : 'Moderação interna: escondida dos vereadores.');
    const vai = () => { salvarItem(prot, x => { x[campo] = valor; return txt; }, txt); lgouFicha(prot); desenhar(); };
    if (campo === 'site' && valor === 'aprovada' && window.lgConfirmar) lgConfirmar({ titulo: 'Publicar no site?', item: prot, texto: 'O assunto, o relato, o bairro e a resposta desta manifestação vão aparecer na página da Ouvidoria, sem nome, e-mail, telefone ou CPF. Antes, confira se o relato não cita nomes, telefones ou endereços de outras pessoas.', ok: 'Publicar no site', cancelar: 'Voltar' }).then(sim => { if (sim) vai(); }); else vai();
  };
  window.lgouMostrarIdent = function (b, prot) {
    const i = dados().itens.find(x => x.protocolo === prot); if (!i) return;
    const sp = b.parentNode; sp.innerHTML = `<b>${esc(i.nome || '—')}</b>${i.telefone ? ' · ' + esc(i.telefone) : ''}${i.email ? ' · ' + esc(i.email) : ''}`;
    if (window.lgtLog) try { lgtLog('Ouvidoria', 'Viu a identidade do manifestante ' + prot); } catch (e) { }
  };

  /* ---------- ações ---------- */
  const modal = (titulo, campos, botao, ok) => {
    UI().abrirModal(`<form class="lgt-form" novalidate><div class="lgt-modal-cab"><h2 id="lgt-modal-t">${titulo}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div><div class="lgt-campos">${campos}</div><p class="lgt-erro" role="alert"></p><div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="submit" class="lgt-btn primario">${botao}</button></div></form>`);
    const f = $('#lgt-modal form'); f.onsubmit = e => { e.preventDefault(); const r = ok(f); if (typeof r === 'string') { f.querySelector('.lgt-erro').textContent = r; return; } UI().fecharModal(); if (r && r.ficha) lgouFicha(r.ficha); desenhar(); };
    return f;
  };
  const setores = () => { const l = window.lgprListaSetores ? lgprListaSetores() : ['Secretaria', 'Procuradoria Legislativa', 'Presidente da Câmara', 'Contabilidade', 'Tesouraria']; return [...new Set(l.filter(s => !/ouvidoria/i.test(s)))]; };
  const pessoas = () => (window.lgtUsuariosLista ? lgtUsuariosLista() : []);
  function textoOficio(i, destino, externo) {
    return externo
      ? `Senhor(a),\n\nA Ouvidoria da ${nomeCamara()} recebeu a manifestação protocolada sob o nº ${i.protocolo}, que trata de assunto de competência desse órgão: ${i.assunto}.\n\nEm conformidade com a Lei Federal nº 13.460/2017, encaminhamos o relato para conhecimento e providências, e solicitamos que nos informe as medidas adotadas no prazo de 20 (vinte) dias, para que possamos dar retorno ao cidadão.\n\nResumo do relato (a identidade do manifestante é preservada, art. 10, § 7º, da Lei nº 13.460/2017):\n${i.texto}\n`
      : `Senhor(a),\n\nCom fundamento no art. 16, parágrafo único, da Lei Federal nº 13.460/2017, solicitamos a Vossa Senhoria informações e esclarecimentos sobre o assunto abaixo, objeto da manifestação protocolada nesta Ouvidoria sob o nº ${i.protocolo}, no prazo de 20 (vinte) dias, prorrogável uma única vez, de forma justificada.\n\nRelato (a identidade do manifestante é preservada, art. 10, § 7º, da Lei nº 13.460/2017):\n${i.texto}\n`;
  }
  window.lgouAcao = function (acao, prot) {
    const i = dados().itens.find(x => x.protocolo === prot); if (!i) return; const p = prazos();
    if (acao === 'classificar') return modal(`Analisar e classificar · ${esc(prot)}`, `
      <label><span>Tipo</span><select name="categoria">${TIPOS.map(t => `<option ${i.categoria === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label><span>Tema</span><input name="tema" maxlength="80" value="${esc(i.tema || '')}" placeholder="Ex.: atendimento, obras, conduta, transparência" list="lgou-temas"><datalist id="lgou-temas">${[...new Set([...assuntosCfg().map(a => a.nome), ...dados().itens.map(x => x.tema)].filter(Boolean))].map(t => `<option value="${esc(t)}">`).join('')}</datalist></label>
      <label class="cheio"><span>De quem é a competência?</span><select name="comp"><option value="camara" ${i.competencia === 'camara' ? 'selected' : ''}>Da Câmara (a Ouvidoria trata)</option><option value="executivo" ${i.competencia === 'executivo' ? 'selected' : ''}>Da Prefeitura / Poder Executivo (encaminhar)</option><option value="outro" ${i.competencia === 'outro' ? 'selected' : ''}>De outro órgão (encaminhar e orientar o cidadão)</option></select></label>
      <label class="cheio lgou-anon"><input type="checkbox" name="sigilo" ${i.sigilo ? 'checked' : ''}> Preservar a identidade nos encaminhamentos</label>
      <label class="cheio"><span>Anotação interna (opcional)</span><textarea name="nota" rows="3"></textarea></label>`, 'Salvar', f => {
        salvarItem(prot, x => { x.categoria = f.categoria.value; x.tema = f.tema.value.trim(); const ac = assuntosCfg().find(a => a.nome === x.tema); if (ac && x.vereadores == null) x.vereadores = !!ac.vereadores; x.competencia = f.comp.value; x.sigilo = f.sigilo.checked; if (x.status === 'aberto') x.status = 'analise'; return `Análise: ${x.categoria}${x.tema ? ' · ' + x.tema : ''} · competência ${f.comp.selectedOptions[0].textContent}${f.nota.value.trim() ? ' — ' + f.nota.value.trim() : ''}`; }, 'Classificação salva.');
        return { ficha: prot }; });
    if (acao === 'complementar') return modal(`Pedir complementação · ${esc(prot)}`, `${regra(`O cidadão tem ${p.complementacao} dias para complementar; enquanto isso o prazo de resposta fica suspenso. Sem complementação, a manifestação pode ser arquivada (Decreto 9.492/2018, art. 18).`)}
      <label class="cheio"><span>O que falta? (o cidadão vê na consulta do protocolo) *</span><textarea name="t" rows="4" placeholder="Ex.: Informe o endereço e a data aproximada do fato, e se possível envie fotos."></textarea></label>`, 'Pedir complementação', f => {
        if (!f.t.value.trim()) return 'Escreva o que o cidadão precisa informar.';
        salvarItem(prot, x => { x.complementacao = { texto: f.t.value.trim(), data: new Date().toISOString(), prazo: addDias(new Date().toISOString(), p.complementacao) }; x.status = 'complementacao'; return 'Pediu complementação ao cidadão: ' + f.t.value.trim(); }, 'Pedido registrado. Avise o cidadão pelo contato dele (o pedido aparece na consulta do protocolo).');
        return { ficha: prot }; });
    if (acao === 'complementou') return modal(`Complementação recebida · ${esc(prot)}`, `<label class="cheio"><span>O que o cidadão informou *</span><textarea name="t" rows="4"></textarea></label>`, 'Registrar', f => {
        if (!f.t.value.trim()) return 'Escreva a complementação.';
        salvarItem(prot, x => { x.complementacao.respondida = new Date().toISOString(); x.complementacao.resposta = f.t.value.trim(); x.status = 'analise'; return 'Complementação recebida.'; }, 'Complementação registrada; o prazo voltou a correr.'); return { ficha: prot }; });
    if (acao === 'pedido' || acao === 'procuradoria') {
      const proc = acao === 'procuradoria';
      return modal(proc ? `Pedir parecer à Procuradoria · ${esc(prot)}` : `Pedir informação a um setor · ${esc(prot)}`, `${regra(`Lei 13.460/2017, art. 16, parágrafo único: o setor responde em ${p.pedido} dias, prorrogáveis uma vez. O pedido vai sem o nome de quem se manifestou${i.sigilo ? ' (identidade preservada)' : ''}.`)}
        ${proc ? '' : `<label><span>Setor</span><select name="setor">${setores().map(s => `<option>${esc(s)}</option>`).join('')}</select></label>
        <label><span>Pessoa (opcional)</span><select name="pessoa"><option value="">Qualquer pessoa do setor</option>${pessoas().map(u => `<option value="${esc(u.usuario)}">${esc(u.nome)}${u.cargo ? ' · ' + esc(u.cargo) : ''}</option>`).join('')}</select></label>`}
        <label class="cheio"><span>${proc ? 'Pergunta jurídica *' : 'O que a Ouvidoria precisa saber *'}</span><textarea name="t" rows="5">${esc(`Manifestação ${prot} — ${i.assunto || ''}\n\n${proc ? 'Solicito parecer sobre: ' : 'Solicito informações e esclarecimentos sobre: '}`)}</textarea></label>
        <label class="cheio lgou-anon"><input type="checkbox" name="relato" ${i.sigilo ? '' : 'checked'}> Incluir o relato do cidadão (sem nome e contato)</label>`, 'Enviar pedido', f => {
          if (f.t.value.trim().length < 15) return 'Escreva o pedido.';
          const l = pedidos(); const pessoa = !proc && f.pessoa.value; const setor = proc ? 'Procuradoria Legislativa' : f.setor.value;
          const pu = pessoa ? pessoas().find(u => u.usuario === pessoa) : null;
          l.push({ id: uid('pq'), protocolo: prot, tipo: proc ? 'parecer' : 'informacao', para: pessoa ? 'u:' + pessoa : 'setor:' + setor, paraNome: pu ? `${pu.nome} (${setor})` : setor, pergunta: f.t.value.trim(), relato: f.relato.checked ? (i.texto || '') : '', assunto: i.assunto || '', de: meuNome(), data: new Date().toISOString(), status: 'aberto' });
          gravar(PED, l);
          salvarItem(prot, x => { if (['aberto', 'analise'].includes(x.status)) x.status = 'encaminhada'; return `${proc ? 'Pediu parecer à Procuradoria' : 'Pediu informações a ' + (pu ? pu.nome : setor)} (prazo ${p.pedido} dias).`; }, proc ? 'Pedido de parecer enviado à Procuradoria.' : 'Pedido enviado. Aparece em “Minhas pendências” de quem vai responder.');
          return { ficha: prot }; });
    }
    if (acao === 'oficio') {
      const f = modal(`Fazer ofício · ${esc(prot)}`, `
        <label><span>Para</span><select name="tipo"><option value="interno">Setor ou agente da Câmara (pedido de esclarecimento)</option><option value="externo" ${i.competencia && i.competencia !== 'camara' ? 'selected' : ''}>Outro órgão (Prefeitura, Ministério Público…)</option></select></label>
        <label><span>Destinatário *</span><input name="dest" maxlength="160" placeholder="Ex.: Ilmo. Sr. Secretário Municipal de Obras" list="lgou-dest"><datalist id="lgou-dest">${[...new Set(dados().itens.flatMap(x => (x.oficios || []).map(o => o.destino)))].map(d => `<option value="${esc(d)}">`).join('')}</datalist></label>
        <label class="cheio"><span>Assunto</span><input name="ass" maxlength="200" value="${esc('Manifestação ' + prot + ' — ' + (i.assunto || ''))}"></label>
        <label class="cheio"><span>Texto do ofício</span><textarea name="t" rows="10"></textarea></label>
        <label><span>Prazo para resposta</span><input name="prazo" type="date" value="${addDias(hojeISO(), p.pedido).slice(0, 10)}"></label>
        <label><span>Assina</span><input name="ass2" maxlength="120" value="${esc(meuNome())}"></label>`, 'Gerar ofício', f => {
          if (!f.dest.value.trim() || !f.t.value.trim()) return 'Preencha o destinatário e o texto.';
          const d = dados(); const x = d.itens.find(y => y.protocolo === prot); const num = numeroOficio(d);
          x.oficios = x.oficios || []; x.oficios.push({ numero: num, data: new Date().toISOString(), tipo: f.tipo.value, destino: f.dest.value.trim(), assunto: f.ass.value.trim(), texto: f.t.value.trim(), prazo: f.prazo.value ? f.prazo.value + 'T12:00:00' : '', assina: f.ass2.value.trim() });
          x.historico = x.historico || []; x.historico.push({ data: new Date().toISOString(), por: meuNome(), texto: `Ofício nº ${num} para ${f.dest.value.trim()}.` });
          if (['aberto', 'analise'].includes(x.status)) x.status = 'encaminhada';
          gravar(OUV, d); setTimeout(() => lgouImprimirOficio(prot, x.oficios.length - 1), 50); UI().aviso(`Ofício nº ${num} gerado.`); return { ficha: prot }; });
      const sync = () => { f.t.value = textoOficio(i, f.dest.value, f.tipo.value === 'externo'); }; f.tipo.onchange = sync; sync(); return;
    }
    if (acao === 'intermediaria') return modal(`Resposta intermediária · ${esc(prot)}`, `${regra('Informe ao cidadão o andamento (por exemplo, que o caso foi encaminhado e aguarda informações). Não encerra a manifestação.')}<label class="cheio"><span>Texto (o cidadão vê na consulta) *</span><textarea name="t" rows="5"></textarea></label>`, 'Salvar', f => {
        if (!f.t.value.trim()) return 'Escreva a resposta.'; salvarItem(prot, x => { x.intermediaria = { texto: f.t.value.trim(), data: new Date().toISOString(), por: meuNome() }; return 'Resposta intermediária: ' + f.t.value.trim(); }, 'Resposta intermediária registrada.'); return { ficha: prot }; });
    if (acao === 'prorrogar') return modal(`Prorrogar prazo · ${esc(prot)}`, `${regra(ehEsic(i) ? `LAI: mais ${p.esicProrr} dias, uma vez, com justificativa.` : `Lei 13.460/2017, art. 16: mais ${p.ouvidoriaProrr} dias, uma única vez, com justificativa expressa.`)}<label class="cheio"><span>Justificativa (o cidadão vê) *</span><textarea name="t" rows="3"></textarea></label>`, 'Prorrogar', f => {
        if (!f.t.value.trim()) return 'A prorrogação precisa de justificativa.'; salvarItem(prot, x => { x.prorrogado = { data: new Date().toISOString(), motivo: f.t.value.trim() }; if (x.status !== 'complementacao') x.status = 'prorrogado'; return 'Prazo prorrogado: ' + f.t.value.trim(); }, 'Prazo prorrogado.'); return { ficha: prot }; });
    if (acao === 'arquivar') return modal(`Arquivar · ${esc(prot)}`, `<label class="cheio"><span>Motivo *</span><select name="m"><option>Sem complementação no prazo</option><option>Manifestação repetida (duplicidade)</option><option>Denúncia sem elementos mínimos para apuração</option><option>Desistência do cidadão</option><option>Outro</option></select></label><label class="cheio"><span>Explicação (o cidadão vê)</span><textarea name="t" rows="3"></textarea></label>`, 'Arquivar', f => {
        salvarItem(prot, x => { x.arquivado = { data: new Date().toISOString(), motivo: f.m.value + (f.t.value.trim() ? ': ' + f.t.value.trim() : ''), por: meuNome() }; x.status = 'arquivado'; x.resposta = { texto: `Manifestação arquivada. Motivo: ${x.arquivado.motivo}`, tipo: 'Arquivada', data: x.arquivado.data, por: meuNome() }; return 'Arquivada: ' + x.arquivado.motivo; }, 'Manifestação arquivada.'); return { ficha: prot }; });
    if (acao === 'reabrir') { salvarItem(prot, x => { x.status = 'analise'; x.reaberta = new Date().toISOString(); delete x.arquivado; return 'Reaberta.'; }, 'Reaberta.'); return lgouFicha(prot); }
    if (acao === 'responder') {
      const resp = pedidos().filter(q => q.protocolo === prot && q.resposta).map(q => `${q.paraNome}: ${q.resposta.texto}`).join('\n');
      return modal(`Resposta conclusiva · ${esc(prot)}`, `${regra('Linguagem clara e objetiva. A resposta fica disponível na consulta do protocolo no site; avise o cidadão pelo contato dele (e-mail, telefone ou WhatsApp).')}
        <label class="cheio"><span>Resultado</span><select name="tipo">${RESULTADOS.map(r => `<option>${r}</option>`).join('')}</select></label>
        <label class="cheio"><span>Resposta ao cidadão *</span><textarea name="t" rows="8">${esc(resp ? `Prezado(a) cidadão(ã),\n\nEm atenção à sua manifestação nº ${prot}, informamos que:\n\n` : '')}</textarea></label>
        ${resp ? `<details><summary>Ver respostas dos setores</summary><pre class="lgfx-pre">${esc(resp)}</pre></details>` : ''}
        <label class="cheio lgou-anon"><input type="checkbox" name="publicar" checked> Mostrar a resposta na consulta do protocolo (site)</label>`, 'Enviar resposta', f => {
          if (!f.t.value.trim()) return 'Escreva a resposta.';
          salvarItem(prot, x => { x.resposta = { texto: f.t.value.trim(), tipo: f.tipo.value, data: new Date().toISOString(), por: meuNome(), publica: f.publicar.checked }; x.status = 'respondido'; return 'Resposta conclusiva: ' + f.tipo.value; }, 'Resposta registrada. O cidadão consulta pelo protocolo no site.');
          return { ficha: prot }; });
    }
  };
  window.lgouRespostaOficio = function (prot, k) {
    modal('Resposta ao ofício', `<label class="cheio"><span>O que foi respondido *</span><textarea name="t" rows="5"></textarea></label>`, 'Registrar', f => {
      if (!f.t.value.trim()) return 'Escreva a resposta.';
      salvarItem(prot, x => { x.oficios[k].resposta = { texto: f.t.value.trim(), data: new Date().toISOString(), por: meuNome() }; if (x.status === 'encaminhada') x.status = 'analise'; return `Resposta ao Ofício nº ${x.oficios[k].numero}: ${f.t.value.trim()}`; }, 'Resposta registrada.');
      return { ficha: prot }; });
  };

  /* ---------- impressão (ofício e ficha) ---------- */
  function janela(titulo, corpo) {
    const w = window.open('', '_blank'); if (!w) return UI().aviso('Permita janelas pop-up para imprimir.', 'erro');
    w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>@page{size:A4;margin:22mm 20mm}body{font:12.5pt/1.55 "Times New Roman",Georgia,serif;color:#111;max-width:760px;margin:30px auto;padding:0 24px}header{text-align:center;border-bottom:1.5px solid #222;padding-bottom:10px;margin-bottom:26px}header b{display:block;font:700 14pt Arial,sans-serif;letter-spacing:.04em;text-transform:uppercase}header small{font:10pt Arial,sans-serif;color:#444}.num{font-weight:700;margin:0 0 4px}.dir{text-align:right}.corpo{white-space:pre-wrap;text-align:justify}.ass{margin-top:60px;text-align:center}.ass span{display:inline-block;border-top:1px solid #111;padding-top:6px;min-width:280px}dl{display:grid;grid-template-columns:170px 1fr;gap:4px 12px}dt{font-weight:700}button{position:fixed;top:12px;right:12px;font:14px Arial;padding:8px 14px}@media print{button{display:none}body{margin:0}}</style></head><body><button onclick="print()">Imprimir / salvar PDF</button>${corpo}</body></html>`);
    w.document.close();
  }
  window.lgouImprimirOficio = function (prot, k) {
    const i = dados().itens.find(x => x.protocolo === prot); const o = i && (i.oficios || [])[k]; if (!o) return;
    const quando = new Date(o.data).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
    janela(`Ofício ${o.numero}`, `<header><b>${esc(nomeCamara())}</b><small>Ouvidoria${cidade() ? ' · ' + esc(cidade()) : ''}</small></header>
      <p class="num">OFÍCIO Nº ${esc(o.numero)} – OUVIDORIA</p><p class="dir">${esc(S().cidade || '')}${S().cidade ? ', ' : ''}${esc(quando)}.</p>
      <p>${esc(o.destino)}</p><p><b>Assunto:</b> ${esc(o.assunto)}</p><div class="corpo">${esc(o.texto)}</div>
      ${o.prazo ? `<p>Prazo para resposta: até ${dBR(o.prazo)}.</p>` : ''}<p>Atenciosamente,</p><div class="ass"><span>${esc(o.assina || '')}<br>Ouvidoria da ${esc(nomeCamara())}</span></div>`);
  };
  window.lgouImprimirFicha = function (prot) {
    const i = dados().itens.find(x => x.protocolo === prot); if (!i) return;
    janela(`Ficha ${prot}`, `<header><b>${esc(nomeCamara())}</b><small>Ouvidoria · ficha da manifestação</small></header>
      <dl><dt>Protocolo</dt><dd>${esc(prot)}</dd><dt>Tipo</dt><dd>${esc(i.categoria || '')}</dd><dt>Canal</dt><dd>${esc(CANAIS[i.canal || 'site'] || '')}</dd><dt>Recebida em</dt><dd>${dhBR(i.data)}</dd><dt>Situação</dt><dd>${esc((STATUS[i.status] || STATUS.aberto)[0])}</dd><dt>Manifestante</dt><dd>${i.anonimo ? 'Anônimo' : i.sigilo ? 'Identidade preservada (consta no sistema)' : esc(i.nome || '—')}</dd><dt>Assunto</dt><dd>${esc(i.assunto || '')}</dd></dl>
      <h3>Relato</h3><div class="corpo">${esc(i.texto || '')}</div>${i.resposta ? `<h3>Resposta (${dBR(i.resposta.data)})</h3><div class="corpo">${esc(i.resposta.texto)}</div>` : ''}
      <h3>Histórico</h3><ol>${(i.historico || []).map(h => `<li>${dhBR(h.data)} · ${esc(h.por || '')}: ${esc(h.texto)}</li>`).join('')}</ol>`);
  };

  /* ---------- ofícios ---------- */
  function tOficios(el) {
    if (!trata()) return semAcesso(el);
    const l = dados().itens.flatMap(i => (i.oficios || []).map((o, k) => ({ i, o, k }))).sort((a, b) => String(b.o.data).localeCompare(String(a.o.data)));
    el.innerHTML = cab('Ofícios da Ouvidoria', 'Pedidos de esclarecimento e encaminhamentos a setores e órgãos') + regra('Gere o ofício dentro da manifestação (botão “Fazer ofício”): a numeração é automática por ano e fica registrada no histórico.') +
      `<div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Ofício</th><th>Destinatário</th><th>Manifestação</th><th>Resposta</th><th class="acoes-col"></th></tr></thead><tbody>${l.map(({ i, o, k }) => `<tr><td><b>${esc(o.numero)}</b><small>${dBR(o.data)}</small></td><td>${esc(o.destino)}<small>${esc(o.assunto)}</small></td><td><a href="#" onclick="lgouFicha('${esc(i.protocolo)}');return false">${esc(i.protocolo)}</a></td><td>${o.resposta ? `<span class="lgvr-tag t-ok">Respondido</span><small>${dBR(o.resposta.data)}</small>` : o.prazo ? chip({ cor: diasAte(o.prazo) < 0 ? 'vermelho' : 'amarelo', txt: `até ${dBR(o.prazo)}` }) : '—'}</td><td class="acoes-col"><button class="lgt-mini" type="button" onclick="lgouImprimirOficio('${esc(i.protocolo)}',${k})">Imprimir</button>${!o.resposta ? ` <button class="lgt-mini" type="button" onclick="lgouRespostaOficio('${esc(i.protocolo)}',${k})">Registrar resposta</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="lgt-vazio"><b>Nenhum ofício ainda.</b></td></tr>'}</tbody></table></div>`;
  }

  /* ---------- pedidos aos setores (visão da Ouvidoria) ---------- */
  function tPedidosOuv(el) {
    if (!trata()) return semAcesso(el);
    const l = pedidos().slice().sort((a, b) => (a.status === 'respondido') - (b.status === 'respondido') || String(b.data).localeCompare(String(a.data)));
    el.innerHTML = cab('Pedidos aos setores', 'Informações e pareceres pedidos pela Ouvidoria (Lei 13.460/2017, art. 16, parágrafo único)') +
      `<div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Manifestação</th><th>Para</th><th>Pedido</th><th>Situação</th><th class="acoes-col"></th></tr></thead><tbody>${l.map(p => `<tr><td><a href="#" onclick="lgouFicha('${esc(p.protocolo)}');return false"><b>${esc(p.protocolo)}</b></a><small>${dBR(p.data)}${p.tipo === 'parecer' ? ' · parecer' : ''}</small></td><td>${esc(p.paraNome)}</td><td><small>${esc(p.pergunta.slice(0, 140))}</small></td><td>${p.resposta ? `<span class="lgvr-tag t-ok">Respondido</span><small>${dBR(p.resposta.data)} · ${esc(p.resposta.por || '')}</small>` : chip({ cor: diasAte(prazoPedido(p)) < 0 ? 'vermelho' : diasAte(prazoPedido(p)) <= 5 ? 'amarelo' : 'verde', txt: `prazo ${dBR(prazoPedido(p))}${p.prorrogado ? ' (prorrogado)' : ''}` })}</td><td class="acoes-col">${p.resposta ? `<button class="lgt-mini" type="button" onclick="lgouVerPedido('${p.id}')">Ver resposta</button>` : `<button class="lgt-mini" type="button" onclick="lgouCobrar('${p.id}')">Cobrar</button>`}</td></tr>`).join('') || '<tr><td colspan="5" class="lgt-vazio"><b>Nenhum pedido ainda.</b><span>Use “Pedir informação a um setor” dentro da manifestação.</span></td></tr>'}</tbody></table></div>`;
  }
  window.lgouVerPedido = function (id) { const p = pedidos().find(x => x.id === id); if (!p) return;
    UI().abrirModal(`<div class="lgt-form"><div class="lgt-modal-cab"><h2 id="lgt-modal-t">${esc(p.protocolo)} · ${esc(p.paraNome)}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div><div class="lgvr-det"><h4>Pedido</h4><p class="lgt-p">${esc(p.pergunta).replace(/\n/g, '<br>')}</p>${p.resposta ? `<h4>Resposta · ${esc(p.resposta.por || '')} · ${dhBR(p.resposta.data)}</h4><p class="lgt-p">${esc(p.resposta.texto).replace(/\n/g, '<br>')}</p>` : ''}${p.prorrogado ? `<p class="lgt-p"><small>Prorrogado: ${esc(p.prorrogado.motivo)}</small></p>` : ''}</div><div class="lgt-modal-rod"><button type="button" class="lgt-btn primario" onclick="lgtFechar()">Fechar</button></div></div>`); };
  window.lgouCobrar = function (id) { const p = pedidos().find(x => x.id === id); if (!p) return; const l = pedidos(); const x = l.find(y => y.id === id); x.cobrado = (x.cobrado || 0) + 1; x.cobradoEm = new Date().toISOString(); gravar(PED, l); UI().aviso('Lembrete registrado: o pedido aparece de novo em destaque nas pendências de ' + p.paraNome + '.'); desenhar(); };

  /* ---------- pedidos da Ouvidoria (visão dos setores e da Procuradoria) ---------- */
  function paraMim(p) {
    const u = usuario(); if (!u) return false; const login = String(u.usuario || '').toLowerCase();
    if (p.para.startsWith('u:')) return p.para.slice(2).toLowerCase() === login;
    const n = x => String(x || '').trim().toLocaleLowerCase('pt-BR');
    return (window.lgSetoresDe ? lgSetoresDe(u) : []).some(s => n(s) === n(p.para.slice(6)));
  }
  window.lgouParaMim = paraMim;
  function tPedidosSetor(el) {
    const meus = pedidos().filter(paraMim).sort((a, b) => (a.status === 'respondido') - (b.status === 'respondido') || String(b.data).localeCompare(String(a.data)));
    el.innerHTML = cab('Pedidos da Ouvidoria', 'A Ouvidoria precisa de informações do seu setor para responder ao cidadão') +
      regra(`Prazo de resposta: ${prazos().pedido} dias, prorrogáveis uma vez com justificativa (Lei 13.460/2017, art. 16, parágrafo único). Os pedidos não trazem a identidade de quem se manifestou.`) +
      `<div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Pedido</th><th>O que a Ouvidoria pergunta</th><th>Prazo</th><th class="acoes-col"></th></tr></thead><tbody>${meus.map(p => `<tr><td><b>${esc(p.protocolo)}</b><small>${dBR(p.data)} · ${p.tipo === 'parecer' ? 'Parecer jurídico' : 'Informação'}</small></td><td>${esc(p.assunto || '')}<small>${esc(p.pergunta.slice(0, 160))}</small></td><td>${p.resposta ? `<span class="lgvr-tag t-ok">Respondido</span>` : chip({ cor: diasAte(prazoPedido(p)) < 0 ? 'vermelho' : diasAte(prazoPedido(p)) <= 5 ? 'amarelo' : 'verde', txt: dBR(prazoPedido(p)) })}</td><td class="acoes-col"><button class="lgt-mini ${p.resposta ? '' : 'primario'}" type="button" onclick="lgouResponderPedido('${p.id}')">${p.resposta ? 'Ver' : 'Responder'}</button></td></tr>`).join('') || '<tr><td colspan="4" class="lgt-vazio"><b>Nenhum pedido da Ouvidoria para você.</b></td></tr>'}</tbody></table></div>`;
  }
  window.lgouResponderPedido = function (id) {
    const p = pedidos().find(x => x.id === id); if (!p) return; const pode = !p.resposta;
    UI().abrirModal(`<form class="lgt-form" novalidate><div class="lgt-modal-cab"><h2 id="lgt-modal-t">${p.tipo === 'parecer' ? 'Parecer para a Ouvidoria' : 'Resposta à Ouvidoria'} · ${esc(p.protocolo)}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgvr-det"><p class="lgvr-tipo-l">Pedido de ${esc(p.de || 'Ouvidoria')} · ${dBR(p.data)} · prazo ${dBR(prazoPedido(p))}</p><p class="lgt-p">${esc(p.pergunta).replace(/\n/g, '<br>')}</p>${p.relato ? `<h4>Relato do cidadão (sem identificação)</h4><p class="lgt-p">${esc(p.relato).replace(/\n/g, '<br>')}</p>` : ''}${p.resposta ? `<h4>Resposta enviada</h4><p class="lgt-p">${esc(p.resposta.texto).replace(/\n/g, '<br>')}</p>` : ''}</div>
      ${pode ? `<div class="lgt-campos"><label class="cheio"><span>${p.tipo === 'parecer' ? 'Parecer' : 'Informações e esclarecimentos'} *</span><textarea name="t" rows="7"></textarea></label>${p.prorrogado ? '' : '<label class="cheio lgou-anon"><input type="checkbox" name="prorr"> Preciso de mais prazo (prorrogação única, com justificativa no texto)</label>'}</div>` : ''}
      <p class="lgt-erro" role="alert"></p><div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Fechar</button>${pode ? '<button type="submit" class="lgt-btn primario">Enviar à Ouvidoria</button>' : ''}</div></form>`);
    const f = $('#lgt-modal form'); f.onsubmit = e => { e.preventDefault(); if (!pode) return; const t = f.t.value.trim(); if (t.length < 5) { f.querySelector('.lgt-erro').textContent = 'Escreva a resposta.'; return; }
      const l = pedidos(); const x = l.find(y => y.id === id);
      if (f.prorr && f.prorr.checked) { x.prorrogado = { data: new Date().toISOString(), motivo: t, por: meuNome() }; gravar(PED, l); UI().fecharModal(); UI().aviso('Prazo prorrogado. A Ouvidoria foi avisada.'); desenhar(); return; }
      x.resposta = { texto: t, data: new Date().toISOString(), por: meuNome() }; x.status = 'respondido'; gravar(PED, l); UI().fecharModal(); UI().aviso('Resposta enviada à Ouvidoria.'); window.lgavAtualizar && lgavAtualizar(); desenhar(); };
  };

  /* ---------- relatórios ---------- */
  let anoRel = new Date().getFullYear();
  function estat(ano) {
    const l = dados().itens.filter(i => new Date(i.data).getFullYear() === ano);
    const conta = f => l.reduce((m, i) => { const k = f(i) || '—'; m[k] = (m[k] || 0) + 1; return m; }, {});
    const resp = l.filter(i => i.resposta && i.status === 'respondido');
    const noPrazo = resp.filter(i => new Date(i.resposta.data) <= new Date(prazoFinal({ ...i, status: 'aberto' })));
    const media = resp.length ? Math.round(resp.reduce((s, i) => s + (new Date(i.resposta.data) - new Date(i.data)) / 864e5, 0) / resp.length) : 0;
    const porRegiaoSit = {}; l.forEach(i => { const k = i.regiao || i.bairro || 'Não informado'; const x = porRegiaoSit[k] = porRegiaoSit[k] || { abertas: 0, respondidas: 0 }; if (i.status === 'respondido') x.respondidas++; else if (aberto(i)) x.abertas++; });
    return { l, porRegiaoSit, porBairro: conta(i => i.bairro || 'Não informado'), porRegiao: conta(i => i.regiao || 'Não informada'), porTipo: conta(i => ehEsic(i) ? 'Pedido de informação' : i.categoria), porCanal: conta(i => CANAIS[i.canal || 'site']), porTema: conta(i => i.tema), porResultado: conta(i => i.resposta && i.resposta.tipo), resp, noPrazo, media,
      abertos: l.filter(aberto).length, arquivadas: l.filter(i => i.status === 'arquivado').length, prorrogadas: l.filter(i => i.prorrogado).length };
  }
  const ordena = m => Object.entries(m).sort((a, b) => b[1] - a[1]);
  function textoRelatorio(ano, analise) {
    const e = estat(ano); const lin = m => ordena(m).map(([k, n]) => `· ${k}: ${n}`).join('\n') || '· —';
    return `RELATÓRIO ANUAL DE GESTÃO DA OUVIDORIA — ${ano}\n${nomeCamara()}\n(Lei nº 13.460/2017, arts. 14 e 15)\n\n1. Manifestações recebidas: ${e.l.length}\n${lin(e.porTipo)}\n\n2. Canais de entrada\n${lin(e.porCanal)}\n\n3. Motivos / temas\n${lin(e.porTema)}\n\n4. Resultado\nRespondidas: ${e.resp.length} (${e.resp.length ? Math.round(e.noPrazo.length / e.resp.length * 100) : 0}% dentro do prazo)\nTempo médio de resposta: ${e.media} dia(s)\nProrrogadas: ${e.prorrogadas} · Arquivadas: ${e.arquivadas} · Em andamento: ${e.abertos}\n${lin(e.porResultado)}\n\n5. Análise dos pontos recorrentes\n${analise.recorrentes || '(preencher)'}\n\n6. Providências adotadas e propostas de melhoria\n${analise.providencias || '(preencher)'}\n`;
  }
  function tRelatorios(el) {
    if (!trata()) return semAcesso(el);
    const e = estat(anoRel); const an = ((dados().cfg || {}).analise || {})[anoRel] || {};
    const tab = m => ordena(m).length ? `<table class="lgt-tabela"><tbody>${ordena(m).map(([k, n]) => `<tr><td>${esc(k)}</td><td style="text-align:right"><b>${n}</b></td></tr>`).join('')}</tbody></table>` : '<p class="lgt-p">—</p>';
    el.innerHTML = cab('Relatórios da Ouvidoria', 'Relatório anual de gestão (Lei 13.460/2017, art. 15) e estatísticas', `<label class="lgpl-sel"><span class="lgt-rot">Ano</span><select onchange="lgouAno(this.value)" style="height:38px;border-radius:9px">${[0, 1, 2].map(k => new Date().getFullYear() - k).map(a => `<option ${a === anoRel ? 'selected' : ''}>${a}</option>`).join('')}</select></label><button class="lgt-btn" type="button" onclick="lgouCSV()">Baixar planilha</button>`) +
      `<div class="lgvr-kpis"><div><b>${e.l.length}</b><span>manifestações em ${anoRel}</span></div><div><b>${e.resp.length ? Math.round(e.noPrazo.length / e.resp.length * 100) : 0}%</b><span>respondidas no prazo</span></div><div><b>${e.media}</b><span>dias em média para responder</span></div><div><b>${e.abertos}</b><span>em andamento</span></div></div>
      <div class="lgvr-grade"><div class="lgt-card"><h3>Por tipo</h3>${tab(e.porTipo)}</div><div class="lgt-card"><h3>Por canal</h3>${tab(e.porCanal)}</div><div class="lgt-card"><h3>Por tema</h3>${tab(e.porTema)}</div><div class="lgt-card"><h3>Resultado</h3>${tab(e.porResultado)}</div><div class="lgt-card"><h3>Por bairro</h3>${tab(e.porBairro)}</div><div class="lgt-card"><h3>Por região</h3>${tab(e.porRegiao)}</div></div>
      <div class="lgt-card" style="margin-top:14px"><h3>Quantitativo por ${regioes().length ? 'região' : 'bairro'}: abertas e respondidas</h3><div id="lgou-graf">${graficoRegioes(e.porRegiaoSit)}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="lgt-mini" type="button" onclick="lgouGrafBaixar('png')">Baixar PNG</button><button class="lgt-mini" type="button" onclick="lgouGrafBaixar('jpeg')">Baixar JPEG</button><button class="lgt-mini" type="button" onclick="lgouGrafBaixar('svg')">Baixar SVG</button><button class="lgt-mini" type="button" onclick="lgouGrafBaixar('pdf')">Imprimir / PDF</button></div></div>
      <div class="lgt-card" style="margin-top:14px"><h3>Relatório anual de gestão ${anoRel}</h3><p class="lgt-p">A lei pede, no mínimo: número de manifestações, motivos, análise dos pontos recorrentes e providências adotadas. O relatório vai para a Presidência e é publicado na internet.</p>
        <div class="lgt-campos"><label class="cheio"><span>Análise dos pontos recorrentes</span><textarea id="lgou-rec" rows="4">${esc(an.recorrentes || '')}</textarea></label><label class="cheio"><span>Providências adotadas e propostas de melhoria</span><textarea id="lgou-prov" rows="4">${esc(an.providencias || '')}</textarea></label></div>
        <div class="lgt-acoes" style="justify-content:flex-end;display:flex;gap:8px;margin-top:10px"><button class="lgt-btn" type="button" onclick="lgouRelSalvar()">Salvar análise</button><button class="lgt-btn" type="button" onclick="lgouRelImprimir()">Imprimir / PDF</button><button class="lgt-btn primario" type="button" onclick="lgouRelPublicar()">Publicar no Portal da Transparência</button></div></div>`;
  }
  window.lgouAno = a => { anoRel = +a; desenhar(); };
  // gráfico de barras em SVG (cores neutras do Design System); também serve para baixar como imagem
  function graficoRegioes(m) {
    const l = Object.entries(m).sort((a, b) => (b[1].abertas + b[1].respondidas) - (a[1].abertas + a[1].respondidas)).slice(0, 15);
    if (!l.length) return '<p class="lgt-p">Nenhuma manifestação no ano.</p>';
    const max = Math.max(...l.map(([, x]) => x.abertas + x.respondidas)), W = 640, LAB = 170, H = 26 * l.length + 40, esc2 = esc;
    const barras = l.map(([k, x], j) => { const y = 30 + j * 26, wr = (W - LAB - 60) * x.respondidas / max, wa = (W - LAB - 60) * x.abertas / max;
      return `<text x="${LAB - 8}" y="${y + 13}" text-anchor="end" font-size="12" fill="#1f2933">${esc2(k.slice(0, 24))}</text><rect x="${LAB}" y="${y}" width="${wr.toFixed(1)}" height="18" fill="#1f4e79"/><rect x="${(LAB + wr).toFixed(1)}" y="${y}" width="${wa.toFixed(1)}" height="18" fill="#b8860b"/><text x="${(LAB + wr + wa + 6).toFixed(1)}" y="${y + 13}" font-size="12" fill="#1f2933">${x.respondidas} / ${x.abertas}</text>`; }).join('');
    return `<svg id="lgou-graf-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px" role="img" aria-label="Manifestações respondidas e abertas por região"><rect width="${W}" height="${H}" fill="#fff"/><rect x="${LAB}" y="6" width="12" height="12" fill="#1f4e79"/><text x="${LAB + 16}" y="16" font-size="12" fill="#1f2933">Respondidas</text><rect x="${LAB + 110}" y="6" width="12" height="12" fill="#b8860b"/><text x="${LAB + 126}" y="16" font-size="12" fill="#1f2933">Abertas</text>${barras}</svg>`;
  }
  window.lgouGrafBaixar = function (fmt) {
    const svg = $('#lgou-graf-svg'); if (!svg) return UI().aviso('Não há dados para o gráfico.', 'erro');
    const txt = new XMLSerializer().serializeToString(svg), nome = `ouvidoria-regioes-${anoRel}`;
    const baixar = (url, ext) => { const a = document.createElement('a'); a.href = url; a.download = nome + '.' + ext; a.click(); };
    if (fmt === 'svg') { const u = URL.createObjectURL(new Blob([txt], { type: 'image/svg+xml' })); baixar(u, 'svg'); setTimeout(() => URL.revokeObjectURL(u), 2000); return; }
    if (fmt === 'pdf') { janela(`Ouvidoria — manifestações por região ${anoRel}`, `<header><b>${esc(nomeCamara())}</b><small>Ouvidoria · manifestações respondidas e abertas por região · ${anoRel}</small></header><div class="corpo">${txt}</div>`); return; }
    const vb = svg.viewBox.baseVal, img = new Image(), c = document.createElement('canvas'); c.width = vb.width * 2; c.height = vb.height * 2;
    img.onload = () => { const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); baixar(c.toDataURL('image/' + fmt, .92), fmt === 'jpeg' ? 'jpg' : 'png'); };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(txt);
  };
  const analiseAtual = () => ({ recorrentes: ($('#lgou-rec') || {}).value || '', providencias: ($('#lgou-prov') || {}).value || '' });
  window.lgouRelSalvar = () => { const d = dados(); d.cfg.analise = d.cfg.analise || {}; d.cfg.analise[anoRel] = analiseAtual(); gravar(OUV, d); UI().aviso('Análise salva.'); };
  window.lgouRelImprimir = () => { lgouRelSalvar(); janela(`Relatório da Ouvidoria ${anoRel}`, `<header><b>${esc(nomeCamara())}</b><small>Ouvidoria</small></header><div class="corpo">${esc(textoRelatorio(anoRel, analiseAtual()))}</div>`); };
  window.lgouRelPublicar = () => {
    lgouRelSalvar(); if (typeof transpLer !== 'function' || typeof transpSalvar !== 'function') return UI().aviso('O Portal da Transparência não está disponível neste painel.', 'erro');
    const txt = textoRelatorio(anoRel, analiseAtual()); const agora = new Date().toISOString(); const id = 'ouv-rel-' + anoRel;
    const l = transpLer().filter(x => x.id !== id); l.push({ id, cat: 'ouvidoria', sub: 'Relatório anual da Ouvidoria', titulo: `Relatório anual de gestão da Ouvidoria — ${anoRel}`, descricao: txt.split('\n').slice(4, 6).join(' '), texto: txt, data: hojeISO(), origem: 'sistema', publicado: true, criadoEm: agora, atualizadoEm: agora, competencia: hojeISO().slice(0, 7) });
    transpSalvar(l); UI().aviso('Relatório publicado no Portal da Transparência.');
  };
  window.lgouCSV = () => {
    const e = estat(anoRel); const linhas = [['Protocolo', 'Nº de acompanhamento', 'Bairro', 'Região', 'No site', 'Recebida', 'Tipo', 'Canal', 'Tema', 'Situação', 'Prazo final', 'Respondida em', 'Resultado', 'Prorrogada', 'Dias para responder']].concat(e.l.map(i => [i.protocolo, acomp(i), i.bairro || '', i.regiao || '', i.site === 'aprovada' ? 'sim' : 'não', dBR(i.data), ehEsic(i) ? 'Pedido de informação' : i.categoria || '', CANAIS[i.canal || 'site'] || '', i.tema || '', (STATUS[i.status] || STATUS.aberto)[0], dBR(prazoFinal(i)), i.resposta ? dBR(i.resposta.data) : '', (i.resposta || {}).tipo || '', i.prorrogado ? 'sim' : 'não', i.resposta ? Math.round((new Date(i.resposta.data) - new Date(i.data)) / 864e5) : '']));
    const csv = '﻿' + linhas.map(l => l.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `ouvidoria-${anoRel}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  /* ---------- configurações ---------- */
  function tConfig(el) {
    if (!trata()) return semAcesso(el);
    const p = prazos();
    el.innerHTML = cab('Configurações da Ouvidoria', 'Prazos usados nos avisos e no semáforo') + regra('Padrões da lei: Ouvidoria 30 + 30 dias (Lei 13.460/2017, art. 16); e-SIC 20 + 10 dias (LAI, art. 11); pedidos aos setores 20 + 20 dias (art. 16, parágrafo único); complementação do cidadão 20 dias (Decreto 9.492/2018). Ajuste se a lei municipal da Ouvidoria definir outros prazos.') +
      `<form class="lgt-card" id="lgou-cfg"><div class="lgt-campos">${[['ouvidoria', 'Resposta da Ouvidoria (dias)'], ['ouvidoriaProrr', 'Prorrogação da Ouvidoria'], ['esic', 'Pedido de informação (e-SIC)'], ['esicProrr', 'Prorrogação do e-SIC'], ['pedido', 'Resposta dos setores'], ['pedidoProrr', 'Prorrogação dos setores'], ['complementacao', 'Complementação pelo cidadão']].map(([k, n]) => `<label><span>${n}</span><input name="${k}" type="number" min="1" max="120" value="${p[k]}"></label>`).join('')}</div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px"><button type="button" class="lgt-btn" onclick="lgouCfgPadrao()">Voltar aos padrões da lei</button><button class="lgt-btn primario" type="submit">Salvar</button></div></form>
      <form class="lgt-card" id="lgou-cfg2" style="margin-top:14px"><h3>Assuntos e regiões</h3><p class="lgt-p">Assuntos que a Ouvidoria trata (um por linha). Marque quando os vereadores podem ver, por padrão, as manifestações daquele assunto; cada manifestação pode ser ajustada na ficha. Regiões servem para o filtro e para o relatório por região.</p>
        <div class="lgou-assuntos">${[...assuntosCfg(), { nome: '', vereadores: false }].map((a, k) => `<div class="lgou-assunto"><input name="an${k}" value="${esc(a.nome)}" maxlength="60" placeholder="Novo assunto" aria-label="Assunto ${k + 1}"><label class="lgou-anon"><input type="checkbox" name="av${k}" ${a.vereadores ? 'checked' : ''}> Vereadores podem ver</label></div>`).join('')}</div>
        <label class="cheio" style="display:grid;gap:4px;margin-top:10px"><span>Regiões (uma por linha)</span><textarea name="regioes" rows="4" placeholder="Ex.: Centro&#10;Zona Rural&#10;Distrito de Água Limpa">${esc(regioes().join('\n'))}</textarea></label>
        <div style="display:flex;justify-content:flex-end;margin-top:10px"><button class="lgt-btn primario" type="submit">Salvar assuntos e regiões</button></div></form>`;
    $('#lgou-cfg2').onsubmit = e => { e.preventDefault(); const f = e.target; const d = dados(); const n = assuntosCfg().length + 1; const l = [];
      for (let k = 0; k < n; k++) { const nome = (f['an' + k].value || '').trim(); if (nome && !l.some(x => x.nome === nome)) l.push({ nome, vereadores: f['av' + k].checked }); }
      d.cfg.assuntos = l; d.cfg.regioes = [...new Set(f.regioes.value.split('\n').map(x => x.trim()).filter(Boolean))]; gravar(OUV, d); UI().aviso('Assuntos e regiões salvos.'); desenhar(); };
    $('#lgou-cfg').onsubmit = e => { e.preventDefault(); const f = e.target; const d = dados(); d.cfg.prazos = {}; Object.keys(PRAZO_PADRAO).forEach(k => { const v = parseInt(f[k].value, 10); if (v > 0) d.cfg.prazos[k] = v; }); gravar(OUV, d); UI().aviso('Prazos salvos.'); };
  }
  /* 24/12/2026: a Central de configurações usa esta API (mesmas regras do formulário acima) */
  window.lgouCfgAPI = { pode: () => trata(), padrao: { ...PRAZO_PADRAO }, prazosGravados: () => ({ ...((dados().cfg || {}).prazos || {}) }),
    salvarPrazos(o) { const d = dados(); const p = {}; for (const k of Object.keys(PRAZO_PADRAO)) { if (o[k] == null || o[k] === '') continue; const v = parseInt(o[k], 10); if (!(v > 0)) return 'Prazo inválido: ' + k; p[k] = v; } d.cfg.prazos = p; return gravar(OUV, d) ? '' : 'Não foi possível salvar.'; } };
  window.lgouCfgPadrao = () => { const d = dados(); d.cfg.prazos = {}; gravar(OUV, d); desenhar(); UI().aviso('Prazos da lei restaurados.'); };

  /* ---------- pendências (sino e "Minhas pendências") ---------- */
  const fxAntes = window.lgfxPendencias;
  window.lgfxPendencias = function () {
    let out = []; try { out = (fxAntes ? fxAntes() : []).filter(x => !String(x.chave || '').startsWith('ouv:')); } catch (e) { }
    try {
      const dest = ['area:ouvidoria'];
      dados().itens.filter(aberto).forEach(i => { const s = semaforo(i); out.push({ dest, chave: `ouv:${i.protocolo}:${i.status}`, titulo: `${ehEsic(i) ? 'Pedido de informação' : 'Ouvidoria'} ${i.protocolo}: ${i.status === 'complementacao' ? 'aguardando o cidadão' : 'responder'}`, texto: i.assunto || '', prazo: s, area: 'ouvidoria', abrir: () => { lgouAbrir(ehEsic(i) ? 'esic' : 'manif'); setTimeout(() => lgouFicha(i.protocolo), 80); } }); });
      pedidos().forEach(p => {
        const pz = diasAte(prazoPedido(p));
        if (p.status !== 'respondido') out.push({ dest: [p.para], chave: `ouvped:${p.id}:${p.cobrado || 0}:${p.prorrogado ? 1 : 0}`, titulo: `Ouvidoria pede ${p.tipo === 'parecer' ? 'parecer' : 'informação'}: ${p.protocolo}${p.cobrado ? ' (cobrança)' : ''}`, texto: p.assunto || p.pergunta.slice(0, 90), prazo: { cor: pz < 0 ? 'vermelho' : pz <= 5 ? 'amarelo' : 'verde', txt: pz < 0 ? `vencido há ${-pz} dia(s)` : `responder em ${pz} dia(s)` }, abrir: () => { lgouAbrir('pedidos'); setTimeout(() => lgouResponderPedido(p.id), 80); } });
        else if (!p.lidaOuv) out.push({ dest, chave: `ouvresp:${p.id}`, titulo: `${p.paraNome} respondeu: ${p.protocolo}`, texto: p.resposta.texto.slice(0, 90), area: 'ouvidoria', abrir: () => { lgouAbrir('manif'); setTimeout(() => lgouFicha(p.protocolo), 80); } });
      });
    } catch (e) { }
    return out;
  };

  /* ---------- estilos ---------- */
  const css = document.createElement('style'); css.id = 'lgou-style'; css.textContent = `
  .lgou-filtros{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}.lgou-filtros input,.lgou-filtros select{height:38px;border-radius:9px;border:1px solid var(--lg28-stroke);background:var(--lg28-inset);color:var(--lg28-ink);padding:0 10px;font:14px var(--v32-font,inherit)}.lgou-filtros input{flex:1;min-width:220px}
  .lgou-linha{cursor:pointer}.lgou-linha:hover td{background:var(--lg28-inset)}
  .lgou-lista{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}.lgou-lista li{display:flex;justify-content:space-between;gap:10px;align-items:center;padding:8px 10px;border:1px solid var(--lg28-stroke);border-radius:10px}.lgou-lista button{all:unset;cursor:pointer;flex:1;min-width:0}.lgou-lista small{display:block;color:var(--lg28-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .lgou-barra{display:grid;grid-template-columns:150px 1fr 40px;gap:10px;align-items:center;margin:6px 0;font-size:13.5px}.lgou-barra i{display:block;height:8px;border-radius:99px;background:linear-gradient(90deg,#39bdf6,#19e3d0);width:var(--w)}.lgou-barra b{text-align:right}
  .lgou-ficha .lgou-bloco{margin:12px 0;padding:10px 12px;border-radius:10px;background:var(--lg28-inset);border-left:3px solid #e2aa1c}.lgou-bloco.ok{border-left-color:#2fbf71}.lgou-bloco p{margin:6px 0}.lgou-bloco small{color:var(--lg28-muted)}
  .lgou-relato{white-space:normal;line-height:1.6}.lgou-hist{margin-top:10px}.lgou-hist summary{cursor:pointer;font-weight:700}.lgou-hist ol{margin:8px 0 0;padding-left:18px;font-size:13px}.lgou-hist li{margin:4px 0}
  .lgou-acoes{display:flex;flex-wrap:wrap;gap:8px;padding:12px 22px 18px;border-top:1px solid var(--lg28-stroke)}
  .lgou-anon{flex-direction:row!important;align-items:center;gap:8px;font-size:13.5px}`;
  document.head.appendChild(css);

  addEventListener('storage', e => { if (/^(lgo_v1|lgou_pedidos_v1|lgt_areas_v1)/.test(e.key || '')) redesenhar(); });
  addEventListener('lgou-mudou', () => setTimeout(redesenhar, 30));
})();
