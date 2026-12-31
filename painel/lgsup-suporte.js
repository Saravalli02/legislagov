/* =====================================================================
   LegislaGov — SUPORTE DA GR (chamados) · 31/12/2026
   Pesquisa de concorrentes aprovada pelo Ricardo: o edital de Orlândia/SP 2026 (item 5.10) pede sistema de
   chamados na web, e a prova de conceito de São Joaquim da Barra (item 41) pede "sistema de chamados integrado".
   · Qualquer usuário logado abre um chamado (menu Ajuda › Suporte da GR) e acompanha a conversa.
   · A GR responde pela GR Central (Mensagens › Chamados das Câmaras); quem abriu recebe o aviso no sino.
   · O servidor confere tudo (lgapi.suporte_ok): ninguém apaga nem muda o que já foi escrito, cada mensagem leva o
     login de quem escreveu e só a GR escreve como GR.
   · Liga/desliga: Configurações › Suporte da GR (só o administrador). Dados: lgsup_v1 (por Câmara).
   ===================================================================== */
(function () {
  const KEY = 'lgsup_v1', VISTO = 'lgv31_sup_visto';   // lgv31_* fica só neste aparelho
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = n => (window.lgv31Icon ? lgv31Icon(n) : '');
  const UI = () => window.lgtUI;
  const ler = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { UI() && UI().aviso('Não foi possível salvar.', 'erro'); return false; } };
  const usuario = () => { try { return typeof usuarioAtual !== 'undefined' ? usuarioAtual : null; } catch (e) { return null; } };
  const login = () => String((usuario() || {}).usuario || '').toLowerCase();
  const nome = () => (usuario() || {}).nome || login();
  const quando = ms => { const d = new Date(+ms || 0); return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
  const gestor = () => !!(window.lgEhGestor && lgEhGestor()) || ['adm', 'procurador'].includes(window.lgPerfil ? lgPerfil() : '');
  const AREAS = ['Protocolo e matérias', 'Sessão e votação', 'Site e Transparência', 'Ouvidoria e e-SIC', 'Assinatura', 'Acessos e senhas', 'Outro assunto'];
  const URG = [['normal', 'Normal', 'Dá para esperar a resposta'], ['alta', 'Urgente', 'Atrapalha o trabalho de hoje'], ['parado', 'Sistema parado', 'Não consigo trabalhar']];
  const ST = { aberto: ['Esperando a GR', 'av'], respondido: ['Respondido pela GR', 'ok'], resolvido: ['Resolvido', 'an'] };

  const dados = () => { const d = ler(KEY, null) || {}; d.chamados = Array.isArray(d.chamados) ? d.chamados : []; return d; };
  const ligado = () => (dados().cfg || {}).ligado !== false;
  const ultima = x => Math.max(+x.em || 0, ...(x.msgs || []).map(m => +m.em || 0));
  const respostaNova = x => { const g = (x.msgs || []).filter(m => m.de === 'gr'); if (!g.length) return false; const v = ler(VISTO, {}) || {}; return (+g[g.length - 1].em || 0) > (+v[x.id] || 0); };
  const marcarVisto = x => { const v = ler(VISTO, {}) || {}; v[x.id] = ultima(x); try { localStorage.setItem(VISTO, JSON.stringify(v)); } catch (e) { } };
  const uid = () => 'ch' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  /* ---------- tela ---------- */
  function criarTela() {
    const main = document.querySelector('#app main') || document.querySelector('main'); if (!main || $('#view-lgsup')) return;
    main.insertAdjacentHTML('beforeend', '<section class="view lgt lgsup" id="view-lgsup" style="display:none"></section>');
    const antigo = document.querySelector('aside.sidebar nav.primary-nav') || document.querySelector('aside.sidebar');
    const b = document.createElement('button'); b.className = 'nav-item'; b.dataset.nav = 'lgsup'; b.hidden = true; b.style.display = 'none'; antigo && antigo.appendChild(b);
  }
  let filtro = 'abertos', abertoId = '';
  window.lgsupAbrir = function (id) {
    criarTela(); if (id) abertoId = id;
    if (typeof gotoShared === 'function') gotoShared('lgsup'); if (window.lgv31Mark) lgv31Mark('suporte');
    desenhar(); scrollTo(0, 0);
  };
  function desenhar() {
    const el = $('#view-lgsup'); if (!el || el.style.display === 'none') return;
    if (!ligado()) { el.innerHTML = `<div class="letterhead"><div><h1>Suporte da GR</h1></div></div><div class="lgt-card"><p class="lgt-p">Os chamados estão desligados nesta Câmara. ${gestor() ? 'Para ligar: Configurações › Suporte da GR.' : 'Fale com o administrador do sistema.'} Você também pode usar o botão verde “Fale com o desenvolvedor”.</p></div>`; return; }
    const d = dados(); const todos = d.chamados.slice().sort((a, b) => ultima(b) - ultima(a));
    const grupos = { abertos: todos.filter(x => x.status !== 'resolvido'), resolvidos: todos.filter(x => x.status === 'resolvido'), meus: todos.filter(x => String((x.por || {}).login || '').toLowerCase() === login()) };
    const lista = grupos[filtro] || grupos.abertos;
    el.innerHTML = `<div class="letterhead"><div><h1>Suporte da GR</h1><div class="date">Peça ajuda, avise um problema e acompanhe a resposta da GR Software</div></div>
      <div class="lgt-acoes"><button class="lgt-btn primario" type="button" onclick="lgsupNovo()">${ic('mais') || '+'} Abrir chamado</button></div></div>
      <div class="lgsup-fil" role="tablist" aria-label="Filtrar chamados">${[['abertos', 'Em andamento'], ['meus', 'Abertos por mim'], ['resolvidos', 'Resolvidos']].map(([k, t]) => `<button type="button" role="tab" aria-selected="${filtro === k}" class="lgt-mini ${filtro === k ? 'primario' : ''}" onclick="lgsupFiltro('${k}')">${t} (${grupos[k].length})</button>`).join('')}</div>
      ${lista.length ? `<div class="lgsup-lista">${lista.map(cartao).join('')}</div>` : `<div class="lgt-card"><p class="lgt-p">${filtro === 'resolvidos' ? 'Nenhum chamado resolvido ainda.' : 'Nenhum chamado em andamento. Se algo não funcionar ou se tiver dúvida, use “Abrir chamado”: a GR responde aqui mesmo.'}</p></div>`}
      <p class="lgvr-regra">${ic('ajuda')}<span>Os chamados ficam guardados no sistema da Câmara, com data, hora e quem escreveu. Todos os usuários da Câmara veem os chamados. Não escreva senhas nos chamados.</span></p>`;
    const ab = lista.find(x => x.id === abertoId); if (ab && respostaNova(ab)) { marcarVisto(ab); window.lgavAtualizar && lgavAtualizar(); }
  }
  function cartao(x) {
    const st = ST[x.status] || ST.aberto; const aberto = x.id === abertoId; const novo = respostaNova(x);
    const urg = URG.find(u => u[0] === x.urgencia);
    return `<article class="lgt-card lgsup-ch ${aberto ? 'aberto' : ''}"><button type="button" class="lgsup-cab" aria-expanded="${aberto}" onclick="lgsupVer('${esc(x.id)}')">
        <span><b>${esc(x.assunto)}</b><small>${esc(x.area || '')} · aberto por ${esc((x.por || {}).nome || '')} em ${quando(x.em)}${(x.msgs || []).length ? ' · ' + x.msgs.length + ' mensagem(ns)' : ''}</small></span>
        <span class="lgsup-tags">${novo ? '<span class="lgvr-tag t-vo">Resposta nova</span>' : ''}${urg && urg[0] !== 'normal' ? `<span class="lgvr-tag t-er">${esc(urg[1])}</span>` : ''}<span class="lgvr-tag t-${st[1]}">${st[0]}</span></span></button>
      ${aberto ? `<div class="lgsup-conv"><div class="lgsup-m camara"><small>${esc((x.por || {}).nome || '')} · ${quando(x.em)}</small><p>${esc(x.texto)}</p></div>
        ${(x.msgs || []).map(m => `<div class="lgsup-m ${m.de === 'gr' ? 'gr' : 'camara'}"><small>${m.de === 'gr' ? 'GR Software · ' : ''}${esc(m.nome || m.login || '')} · ${quando(m.em)}</small><p>${esc(m.texto)}</p></div>`).join('')}
        <label class="lgsup-resp"><span class="lgt-rot">${x.status === 'resolvido' ? 'Escrever de novo reabre o chamado' : 'Responder ou acrescentar informação'}</span><textarea id="lgsup-tx-${esc(x.id)}" rows="3" maxlength="4000" placeholder="Escreva aqui…"></textarea></label>
        <div class="lgt-acoes"><button class="lgt-btn primario" type="button" onclick="lgsupResponder('${esc(x.id)}')">Enviar</button>${x.status !== 'resolvido' ? `<button class="lgt-btn" type="button" onclick="lgsupSituacao('${esc(x.id)}','resolvido')">Resolvido, pode encerrar</button>` : `<button class="lgt-btn" type="button" onclick="lgsupSituacao('${esc(x.id)}','aberto')">Reabrir</button>`}</div></div>` : ''}</article>`;
  }
  window.lgsupFiltro = k => { filtro = k; desenhar(); };
  window.lgsupVer = id => { abertoId = abertoId === id ? '' : id; desenhar(); };

  /* ---------- abrir chamado ---------- */
  window.lgsupNovo = function () {
    if (!login()) return UI().aviso('Entre no sistema para abrir um chamado.', 'erro');
    UI().abrirModal(`<form class="lgt-form" novalidate><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Abrir chamado</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div><div class="lgt-campos">
      <label class="cheio"><span>Assunto *</span><input name="assunto" maxlength="120" placeholder="Ex.: Não consigo assinar o requerimento" autocomplete="off"></label>
      <fieldset class="cheio lgsup-fs"><legend>Onde é *</legend><div class="lgsup-chips">${AREAS.map((a, i) => `<label><input type="radio" name="area" value="${esc(a)}" ${i === 0 ? 'checked' : ''}><span>${esc(a)}</span></label>`).join('')}</div></fieldset>
      <fieldset class="cheio lgsup-fs"><legend>Urgência *</legend><div class="lgsup-chips">${URG.map(([k, t, d], i) => `<label title="${esc(d)}"><input type="radio" name="urgencia" value="${k}" ${i === 0 ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div></fieldset>
      <label class="cheio"><span>O que aconteceu? *</span><textarea name="texto" rows="5" maxlength="4000" placeholder="Conte o que você estava fazendo, o que esperava e o que apareceu na tela."></textarea></label>
      <p class="lgt-p cheio"><small>Vai junto: seu nome, a data e a hora. Não escreva senhas.</small></p></div>
      <p class="lgt-erro" role="alert"></p><div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="submit" class="lgt-btn primario">Enviar chamado</button></div></form>`);
    const f = $('#lgt-modal form'); setTimeout(() => f.assunto.focus(), 50);
    f.onsubmit = e => { e.preventDefault(); const er = f.querySelector('.lgt-erro');
      const assunto = f.assunto.value.trim(), texto = f.texto.value.trim();
      if (!assunto) { er.textContent = 'Escreva o assunto.'; f.assunto.focus(); return; }
      if (texto.length < 5) { er.textContent = 'Conte o que aconteceu.'; f.texto.focus(); return; }
      const btn = f.querySelector('[type=submit]'); btn.disabled = true;
      const d = dados(); const x = { id: uid(), assunto, area: f.area.value, urgencia: f.urgencia.value, texto, por: { login: login(), nome: nome() }, em: Date.now(), status: 'aberto', msgs: [] };
      d.chamados.push(x);
      if (!gravar(KEY, d)) { btn.disabled = false; return; }
      try { UI().log && UI().log('Suporte', 'Chamado aberto: ' + assunto); } catch (e2) { }
      UI().fecharModal(); abertoId = x.id; filtro = 'abertos'; UI().aviso('Chamado enviado para a GR Software. A resposta aparece aqui e no sino.'); desenhar(); };
  };
  window.lgsupResponder = function (id) {
    const tx = document.getElementById('lgsup-tx-' + id); const t = tx ? tx.value.trim() : ''; if (!t) return UI().aviso('Escreva a mensagem.', 'erro');
    const d = dados(); const x = d.chamados.find(c => c.id === id); if (!x) return;
    x.msgs = x.msgs || []; x.msgs.push({ id: 'm' + Date.now().toString(36), de: 'camara', login: login(), nome: nome(), texto: t.slice(0, 4000), em: Date.now() });
    if (x.status !== 'aberto') x.status = 'aberto';
    if (gravar(KEY, d)) { marcarVisto(x); UI().aviso('Mensagem enviada para a GR.'); desenhar(); }
  };
  window.lgsupSituacao = function (id, st) {
    const d = dados(); const x = d.chamados.find(c => c.id === id); if (!x) return;
    const go = () => { const dd = dados(); const y = dd.chamados.find(c => c.id === id); if (!y) return; y.status = st; if (st === 'resolvido') y.resolvidoEm = Date.now(); if (gravar(KEY, dd)) { UI().aviso(st === 'resolvido' ? 'Chamado encerrado. Obrigado!' : 'Chamado reaberto.'); desenhar(); } };
    st === 'resolvido' && UI().confirmar ? UI().confirmar('Encerrar este chamado? Se o problema voltar, é só escrever de novo.', go) : go();
  };

  /* ---------- sino: resposta nova da GR para quem abriu o chamado ---------- */
  window.lgsupPendencias = function () {
    if (!ligado()) return [];
    return dados().chamados.filter(x => x.status === 'respondido' && respostaNova(x) && (x.por || {}).login)
      .map(x => ({ dest: ['u:' + String(x.por.login).toLowerCase()], chave: 'sup:' + x.id + ':' + ultima(x), titulo: 'A GR respondeu o seu chamado', texto: x.assunto, acao: `lgsupAbrir('${x.id}')`, area: '', data: new Date(ultima(x)).toISOString() }));
  };

  /* ---------- configuração (Configurações › Suporte da GR) ---------- */
  window.lgsupCfgAPI = {
    pode: () => gestor(), atual: () => ({ ligado: ligado() }),
    salvar(v) { const d = dados(); d.cfg = Object.assign({}, d.cfg, { ligado: !!v.ligado }); return gravar(KEY, d) ? (aplicarMenu(), '') : 'Não foi possível salvar.'; }
  };
  function aplicarMenu() { let st = document.getElementById('lgsup-menu'); if (!st) { st = document.createElement('style'); st.id = 'lgsup-menu'; document.head.appendChild(st); } st.textContent = ligado() ? '' : '.lgv31-item[data-v31="suporte"]{display:none!important}'; }
  addEventListener('storage', e => { if (e.key === KEY) { aplicarMenu(); desenhar(); } });
  addEventListener('lgsync', () => { aplicarMenu(); desenhar(); });
  setTimeout(aplicarMenu, 400);

  const css = document.createElement('style'); css.id = 'lgsup-style'; css.textContent = `
  .lgsup-fil{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}.lgsup-lista{display:flex;flex-direction:column;gap:10px}
  .lgsup-cab{all:unset;box-sizing:border-box;width:100%;display:flex;justify-content:space-between;align-items:flex-start;gap:12px;cursor:pointer;flex-wrap:wrap}.lgsup-cab:focus-visible{outline:3px solid #e2aa1c;outline-offset:4px;border-radius:6px}
  .lgsup-cab b{display:block;font-size:15px}.lgsup-cab small{display:block;color:var(--ds-texto-2,#5b6670);font-size:12.5px;margin-top:2px}.lgsup-tags{display:flex;gap:6px;flex-wrap:wrap}
  .lgsup-conv{margin-top:12px;display:flex;flex-direction:column;gap:8px}.lgsup-m{border:1px solid var(--ds-borda,#dde2e7);border-radius:10px;padding:8px 12px;max-width:min(680px,100%)}.lgsup-m p{margin:4px 0 0;white-space:pre-wrap}.lgsup-m small{color:var(--ds-texto-2,#5b6670);font-size:12px}
  .lgsup-m.gr{align-self:flex-end;border-color:rgba(47,191,113,.55);background:rgba(47,191,113,.07)}
  .lgsup-resp{display:grid;gap:4px;margin-top:6px}.lgsup-resp textarea{width:100%;box-sizing:border-box;font:inherit;border:1px solid var(--ds-borda-campo,#8b95a1);border-radius:var(--ds-raio-p,6px);padding:8px;background:var(--ds-superficie,#fff);color:inherit}
  .lgsup-fs{border:0;padding:0;margin:0}.lgsup-fs legend{font-weight:600;margin-bottom:6px}.lgsup-chips{display:flex;flex-wrap:wrap;gap:6px}.lgsup-chips label{display:inline-flex!important;cursor:pointer}
  .lgsup-chips input{position:absolute;opacity:0;width:1px;height:1px}.lgsup-chips span{display:inline-block;padding:7px 12px;border-radius:999px;border:1px solid var(--ds-borda-campo,#8b95a1);font-weight:600;font-size:13px}
  .lgsup-chips input:checked+span{background:var(--ds-acao,#1f4e79);border-color:var(--ds-acao,#1f4e79);color:#fff}.lgsup-chips input:focus-visible+span{outline:3px solid #e2aa1c;outline-offset:2px}`;
  document.head.appendChild(css);
})();
