/* =====================================================================
   LegislaGov — sincronia com o banco de dados do servidor
   Carregado antes de tudo (no <head>). Se o servidor tiver o banco ligado (/api/inicio),
   as informações do sistema passam a vir do servidor e cada alteração é enviada para lá,
   para todos os usuários verem. Sem banco (Render, arquivo local), não faz nada:
   o sistema continua no modo demonstração, com os dados no navegador.
   ===================================================================== */
(function () {
  'use strict';
  const PAINEL = /\/painel(\/|$)/.test(location.pathname);
  const LOCAIS = /^(site_(tema|fonte|cookies|contraste)|lg_contraste|lgv31_.*|lgv27_theme_v1|lgtr_.*|lg_brasao_v1|lgtv_cache_v1|lg_previa_.*|legislagov_v7_rascunho_.*|lgc_seguindo_v1|lg_area|lgp_escolher|lgvr_como|legislagov_session_v1|lg_camara_session_v3|lg_camara_lembrar|lgsync_.*)$/;
  const ENVIO_PUBLICO = ['lgo_v1', 'site_mensagens', 'site_inscricoes', 'lgc_inscricoes_v1', 'lgtl_v1'];
  const USUARIOS = 'lg_camara_local_users_v3', SESSAO = 'lg_camara_session_v3';
  const ST = Storage.prototype, orig = { get: ST.getItem, set: ST.setItem, rem: ST.removeItem, key: ST.key };
  const LS = window.localStorage;
  const sincroniza = k => typeof k === 'string' && !LOCAIS.test(k);

  let info = null;
  try {
    const x = new XMLHttpRequest();
    x.open('GET', '/api/inicio' + (PAINEL ? '' : '?publico=1'), false);
    x.send();
    if (x.status === 200) info = JSON.parse(x.responseText);
  } catch (e) { info = null; }
  if (!info || !info.ok) { window.LG_SYNC = { ativo: false }; return; }

  const ver = {}, base = {};
  let seq = info.seq || 0, eu = info.eu || null;
  const SYNC = window.LG_SYNC = { ativo: true, camara: info.camara, modo: info.modo, plano: info.plano || 'completo', eu, ocupados: info.ocupados || [],
    entrada: !!info.entrada, google: !!info.google, camaras: info.camaras || [], camaraNome: info.camaraNome || '', cidade: info.cidade || '', uf: info.uf || '', site: info.site || '', siteExterno: !!info.siteExterno };
  const LEMBRAR = 'lg_camara_lembrar';
  try { document.documentElement.classList.add('lg-sincronizado'); } catch (e) { }

  function chavesLocais() { const out = []; for (let i = 0; i < LS.length; i++) out.push(orig.key.call(LS, i)); return out; }
  function aplicar(dados, limpar) {
    if (limpar) chavesLocais().forEach(k => { if (sincroniza(k) && !(k in dados)) orig.rem.call(LS, k); });
    Object.entries(dados || {}).forEach(([k, [v, n]]) => {
      if (v === 'null' || v == null) { orig.rem.call(LS, k); delete base[k]; } else { try { orig.set.call(LS, k, v); } catch (e) { console.warn('sem espaço no navegador para', k); } base[k] = v; }
      ver[k] = n;
    });
  }
  // abrir a página: o servidor manda. Sem login, só as informações públicas.
  aplicar(info.dados, true);
  // o site (sem login) grava aqui só a versão pública; se o painel estiver aberto em outra aba, ele recarrega a versão completa
  if (!PAINEL) { try { orig.set.call(LS, 'lgsync_publico', String(Date.now())); } catch (e) { } }
  try { if (PAINEL) { if (eu) sessionStorage.setItem(SESSAO, eu.id); else sessionStorage.removeItem(SESSAO); } } catch (e) { }

  /* ---------------- envio das alterações ---------------- */
  const pendentes = new Map(); let emEnvio = new Set(), falhou = false, sessaoCaiu = false;
  const cab = { 'Content-Type': 'application/json', 'X-LG': '1' };
  function status() {
    let el = document.getElementById('lgsync-status');
    if (!el && document.body) { el = document.createElement('div'); el.id = 'lgsync-status'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    if (!el) return;
    const salvando = pendentes.size || emEnvio.size;
    el.className = sessaoCaiu ? 'erro' : falhou ? 'erro' : salvando ? 'salvando' : '';
    el.textContent = sessaoCaiu ? 'Sua sessão terminou. Saia e entre de novo para continuar salvando.' : falhou ? 'Sem conexão com o servidor. Tentando de novo…' : salvando ? 'Salvando…' : '';
  }
  const recusas = {}; let ultimaAcao = 0;
  ['pointerdown', 'keydown'].forEach(t => addEventListener(t, () => { ultimaAcao = Date.now(); }, true));
  function negado(k, erro) {
    const agora = Date.now(), r = recusas[k] = (recusas[k] || []).filter(t => agora - t < 60000); r.push(agora);
    console.warn('LegislaGov: o servidor recusou', k, erro || '');
    // só avisa quando foi a pessoa que mandou gravar (gravações automáticas de fundo são recusadas em silêncio)
    if (r.length === 1 && agora - ultimaAcao < 5000) { try { const U = window.lgtUI; if (U && U.aviso) U.aviso('Você não tem permissão para alterar esta informação. Nada foi gravado.', 'erro'); } catch (e) { } }
  }
  // quando a pessoa acabou de mandar gravar e o servidor não recebeu, avisa no canto da tela com o motivo
  const avisados = {};
  function falhaServidor(k, motivo) {
    const agora = Date.now(); if (agora - ultimaAcao > 10000 || agora - (avisados[k] || 0) < 60000) return; avisados[k] = agora;
    try { const U = window.lgtUI; if (U && U.aviso) U.aviso('Motivo: ' + motivo, 'erro', 'Não foi enviado ao servidor'); } catch (e) { }
  }
  function confirmouServidor(k) {
    if (!avisados[k]) return; delete avisados[k];
    try { const U = window.lgtUI; if (U && U.aviso) U.aviso('A informação que estava pendente foi gravada no servidor.', 'ok', 'Enviado com sucesso'); } catch (e) { }
  }
  const bloqueado = k => (recusas[k] || []).filter(t => Date.now() - t < 60000).length >= 3;   // a tela insiste: espera um minuto
  function agendar(k) {
    if (!eu || sessaoCaiu || bloqueado(k)) return;
    clearTimeout(pendentes.get(k)); pendentes.set(k, setTimeout(() => enviar(k), 350)); status();
  }
  async function enviar(k) {
    pendentes.delete(k);
    if (emEnvio.has(k)) { agendar(k); return; }
    emEnvio.add(k); status();
    const valor = orig.get.call(LS, k);
    try {
      let r;
      if (valor == null) r = await fetch('/api/dados/' + encodeURIComponent(k), { method: 'DELETE', headers: cab, credentials: 'same-origin' });
      else r = await fetch('/api/dados/' + encodeURIComponent(k), { method: 'PUT', headers: cab, credentials: 'same-origin', body: JSON.stringify({ valor, versao: k in ver ? ver[k] : null }) });
      const d = await r.json().catch(() => ({}));
      falhou = false;
      if (r.status === 401) { sessaoCaiu = true; falhaServidor(k, 'sua sessão terminou. Saia, entre de novo e repita a operação.'); }
      else if (r.status === 409) {
        const junto = mesclar(base[k], valor, d.valor);
        ver[k] = d.versao; base[k] = d.valor;
        orig.set.call(LS, k, junto); avisar([k]);
        if (junto !== d.valor) agendar(k);
      } else if (r.ok) {
        if (k === USUARIOS && typeof d.valor === 'string') { orig.set.call(LS, k, d.valor); base[k] = d.valor; }
        else if (typeof d.valor === 'string') {   // o servidor trocou arquivos embutidos por endereços
          ver[k] = d.versao; base[k] = d.valor; if (orig.get.call(LS, k) === valor) orig.set.call(LS, k, d.valor);
        }
        else { ver[k] = d.versao; base[k] = valor; }
        confirmouServidor(k);
      } else if (r.status === 403) {
        // sem permissão: volta ao que está no servidor (sem redesenhar, para não repetir)
        if (typeof d.valor === 'string') { orig.set.call(LS, k, d.valor); base[k] = d.valor; ver[k] = d.versao; }
        else if (base[k] != null) orig.set.call(LS, k, base[k]); else orig.rem.call(LS, k);
        negado(k, d.erro);
      } else { console.warn('LegislaGov: não salvou', k, d.erro); falhaServidor(k, (d.erro || ('o servidor respondeu com erro ' + r.status)) + '.'); }
    } catch (e) { falhou = true; falhaServidor(k, 'sem conexão com o servidor. O sistema tenta de novo sozinho; não feche esta página.'); setTimeout(() => agendar(k), 5000); }
    emEnvio.delete(k); status();
  }
  // site sem login: só acrescenta pedidos novos (ouvidoria, e-SIC, contato, inscrições)
  async function enviarPublico(k, antes, depois) {
    let a, b; try { a = JSON.parse(antes || 'null'); b = JSON.parse(depois || 'null'); } catch (e) { return; }
    const lista = x => Array.isArray(x) ? x : (x && Array.isArray(x.itens) ? x.itens : []);
    const ja = new Set(lista(a).map(i => JSON.stringify(i)));
    const novos = lista(b).filter(i => !ja.has(JSON.stringify(i)));
    if (!novos.length) return;
    try { await fetch('/api/publico/enviar', { method: 'POST', headers: cab, body: JSON.stringify({ chave: k, itens: novos }) }); } catch (e) { }
  }

  /* ---------------- arquivos: vão para o servidor, a informação guarda só o endereço ---------------- */
  const DATA_RE = /data:([\w.+\-]+\/[\w.+\-]+)(?:;[\w.+\-]+=[\w.+\-]+)*;base64,([A-Za-z0-9+/=]+)/g, MIN_B64 = 3000;
  function subir(chave, tipo, b64) {
    const x = new XMLHttpRequest(); x.open('POST', '/api/arquivo', false);
    x.setRequestHeader('Content-Type', 'application/json'); x.setRequestHeader('X-LG', '1');
    x.send(JSON.stringify({ chave, tipo, b64 }));
    if (x.status !== 200) throw new Error('arquivo ' + x.status);
    return JSON.parse(x.responseText).url;
  }
  function tirarArquivos(k, v) {
    try {
      if (k.startsWith('lgs_pdf_')) {
        if (v.startsWith('lgarq:') || v.length < MIN_B64) return v;
        const m = /^data:([^;,]+)[^,]*;base64,(.*)$/.exec(v);
        return 'lgarq:' + subir(k, m ? m[1] : 'application/pdf', m ? m[2] : v);
      }
      if (v.length < MIN_B64 || v.indexOf('base64,') < 0) return v;
      return v.replace(DATA_RE, (t, tipo, b64) => b64.length < MIN_B64 ? t : subir(k, tipo, b64));
    } catch (e) { console.warn('LegislaGov: arquivo não enviado agora (o servidor tenta ao gravar)', e); return v; }
  }
  // lê um arquivo guardado (para assinar por cima, conferir, juntar páginas)
  SYNC.bytes = function (url) {
    const x = new XMLHttpRequest(); x.open('GET', url, false); x.overrideMimeType('text/plain; charset=x-user-defined'); x.send();
    if (x.status !== 200) return null;
    const t = x.responseText, u8 = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u8[i] = t.charCodeAt(i) & 255; return u8;
  };
  window.lgArquivoBytes = SYNC.bytes;
  // anexos de expedientes, mensagens e agenda (antes ficavam só no navegador de quem enviou)
  const REF_ANEXOS = 'lg_anexos_ref_v1';
  if (PAINEL) window.lgAnexo = {
    async salvar(chave, file, acesso) {
      const b64 = await new Promise((ok, erro) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = erro; r.readAsDataURL(file); });
      const r = await fetch('/api/arquivo', { method: 'POST', headers: cab, credentials: 'same-origin', body: JSON.stringify({ chave: REF_ANEXOS, tipo: file.type || 'application/octet-stream', b64, acesso: acesso || null }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.url) throw new Error(d.erro || 'o servidor não recebeu o arquivo');
      let m = {}; try { m = JSON.parse(localStorage.getItem(REF_ANEXOS) || '{}') || {}; } catch (e) { }
      m[chave] = { url: d.url, nome: file.name || 'documento', tipo: file.type || '', tamanho: file.size || 0, em: new Date().toISOString() };
      localStorage.setItem(REF_ANEXOS, JSON.stringify(m));
    },
    async ler(chave) {
      let m = {}; try { m = JSON.parse(localStorage.getItem(REF_ANEXOS) || '{}') || {}; } catch (e) { }
      const x = m[chave]; if (!x) return null;
      const r = await fetch(x.url, { credentials: 'same-origin' }); if (!r.ok) return null;
      const bl = await r.blob(); return new File([bl], x.nome || 'documento', { type: x.tipo || bl.type });
    }
  };

  ST.setItem = function (k, v) {
    if (this !== LS || !sincroniza(k)) return orig.set.call(this, k, v);
    if (PAINEL && eu && typeof v === 'string') v = tirarArquivos(k, v);
    const antes = orig.get.call(LS, k);
    orig.set.call(this, k, v);
    if (String(v) === antes) return;
    if (PAINEL && eu) agendar(k);
    else if (ENVIO_PUBLICO.includes(k)) enviarPublico(k, antes, String(v));
  };
  ST.removeItem = function (k) {
    if (this !== LS || !sincroniza(k)) return orig.rem.call(this, k);
    const tinha = orig.get.call(LS, k) != null;
    orig.rem.call(this, k);
    if (tinha && PAINEL && eu) agendar(k);
  };

  /* ---------------- juntar alterações feitas ao mesmo tempo ---------------- */
  function mesclar(b, l, r) {
    let B, L, R; try { B = JSON.parse(b ?? 'null'); L = JSON.parse(l ?? 'null'); R = JSON.parse(r ?? 'null'); } catch (e) { return l; }
    try { return JSON.stringify(junta(B, L, R)); } catch (e) { return l; }
  }
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const idDe = x => x && typeof x === 'object' ? (x.id ?? x.protocolo ?? x.numero ?? null) : null;
  function junta(B, L, R) {
    if (igual(L, B)) return R; if (igual(R, B) || igual(L, R)) return L;
    if (Array.isArray(L) && Array.isArray(R)) {
      if (L.concat(R).every(x => idDe(x) != null)) {
        const Bm = new Map((Array.isArray(B) ? B : []).map(x => [idDe(x), x])), Lm = new Map(L.map(x => [idDe(x), x]));
        const out = [], vistos = new Set();
        for (const x of R) { const k = idDe(x); vistos.add(k);
          if (!Lm.has(k)) { if (Bm.has(k) && igual(Bm.get(k), x)) continue; out.push(x); continue; }
          out.push(junta(Bm.get(k), Lm.get(k), x)); }
        for (const x of L) { const k = idDe(x); if (vistos.has(k)) continue; if (Bm.has(k) && igual(Bm.get(k), x)) continue; out.push(x); }
        return out;
      }
      const out = R.slice(); for (const x of L) if (!out.some(y => igual(x, y)) && !(Array.isArray(B) && B.some(y => igual(x, y)))) out.push(x); return out;
    }
    if (L && R && typeof L === 'object' && typeof R === 'object' && !Array.isArray(L) && !Array.isArray(R)) {
      const b = B && typeof B === 'object' && !Array.isArray(B) ? B : {}, out = {};
      for (const k of new Set([...Object.keys(R), ...Object.keys(L)])) {
        if (k in L && k in R) out[k] = junta(b[k], L[k], R[k]);
        else if (k in L) { if (!(k in b && igual(b[k], L[k]))) out[k] = L[k]; }
        else if (!(k in b && igual(b[k], R[k]))) out[k] = R[k];
      }
      return out;
    }
    return L;
  }

  /* ---------------- receber o que os outros mudaram ---------------- */
  function avisar(chaves) {
    chaves.forEach(k => { try { window.dispatchEvent(new StorageEvent('storage', { key: k, newValue: orig.get.call(LS, k), storageArea: LS })); } catch (e) { } });
    window.dispatchEvent(new CustomEvent('lgsync', { detail: { chaves } }));
    const ocupado = document.querySelector('.lgt-modal:not([hidden]), [role=dialog]:not([hidden]) form, dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '') || (document.activeElement || {}).isContentEditable;
    if (!ocupado && typeof window.renderAll === 'function' && window.usuarioAtual !== null) { try { window.renderAll(); } catch (e) { } }
  }
  async function conferir() {
    if (!eu || sessaoCaiu) return;
    try {
      const r = await fetch('/api/mudancas?desde=' + seq, { credentials: 'same-origin', headers: { 'X-LG': '1' } });
      if (r.status === 401) { sessaoCaiu = true; status(); return; }
      const d = await r.json(); falhou = false; seq = d.seq || seq;
      const mudou = [];
      Object.entries(d.dados || {}).forEach(([k, [v, n]]) => {
        if (pendentes.has(k) || emEnvio.has(k)) return;   // a nossa alteração vai juntar com a deles
        if (v === orig.get.call(LS, k)) { ver[k] = n; base[k] = v; return; }
        if (v === 'null') orig.rem.call(LS, k); else orig.set.call(LS, k, v);
        ver[k] = n; base[k] = v; mudou.push(k);
      });
      if (mudou.length) avisar(mudou);
    } catch (e) { falhou = true; }
    status();
  }
  if (PAINEL) {
    let t; const ciclo = () => { clearTimeout(t); t = setTimeout(async () => { await conferir(); ciclo(); }, document.hidden ? 30000 : 8000); };
    ciclo(); document.addEventListener('visibilitychange', () => { if (!document.hidden) { conferir(); ciclo(); } });
    addEventListener('beforeunload', e => { if (pendentes.size || emEnvio.size) { e.preventDefault(); e.returnValue = ''; } });
    // o site aberto em outra aba trocou os dados deste navegador pela versão pública: busca de novo a versão completa
    addEventListener('storage', async e => {
      if (e.key !== 'lgsync_publico' || !e.newValue || !eu || sessaoCaiu) return;
      try {
        const r = await fetch('/api/inicio', { credentials: 'same-origin' }); const i = await r.json(); if (!i.ok || !i.eu) return;
        const dados = {}; Object.entries(i.dados || {}).forEach(([k, x]) => { if (!pendentes.has(k) && !emEnvio.has(k)) dados[k] = x; });
        aplicar(dados, false); seq = Math.max(seq, i.seq || 0); avisar(Object.keys(dados));
      } catch (er) { }
    });
  }

  /* ---------------- entrar, sair, trocar senha ---------------- */
  async function api(url, corpo) {
    const r = await fetch(url, { method: 'POST', headers: cab, credentials: 'same-origin', body: JSON.stringify(corpo || {}) });
    const d = await r.json().catch(() => ({ ok: false, erro: 'Falha de conexão.' })); d.status = r.status; return d;
  }
  SYNC.api = api;
  async function entrar(ev) {
    if (ev) ev.preventDefault();
    const v = id => (document.getElementById(id) || {}).value || '';
    const erro = m => { if (typeof window.mostrarErro === 'function') window.mostrarErro('login-error', m); else alert(m); return false; };
    const usuario = v('login-email').trim(), senha = v('login-senha');
    const camEsc = SYNC.entrada ? v('login-camara') : '';
    if (SYNC.entrada && !camEsc) return erro('Escolha a sua Câmara.');
    if (!usuario || !senha) return erro('Informe usuário e senha.');
    const btn = document.querySelector('#login-form button[type=submit]'); if (btn) btn.disabled = true;
    try {
      const codEl = document.getElementById('login-codigo');
      const d = await api('/api/login', { usuario, senha, codigo: codEl ? codEl.value : '', ...(SYNC.entrada ? { camara: camEsc } : {}), ...(window.LGSEG ? LGSEG.extra : {}) });
      if (window.LGSEG && (d.precisaTermos || d.precisaCaptcha)) {   // aceite dos Termos de uso / "não sou um robô"
        if (btn) btn.disabled = false;
        if (await LGSEG.trata(d)) return entrar();
        return erro(d.precisaTermos ? 'Para usar o sistema é preciso aceitar os Termos de uso.' : (d.erro || 'Confirme que você não é um robô.'));
      }
      if (d.precisaCodigo) {
        // primeiro acesso com e-mail cadastrado: confirma com o código de 6 números que chegou no e-mail
        let c = codEl;
        if (!c) {
          const sen = document.getElementById('login-senha'), w = document.createElement('div');
          w.className = 'form-group'; w.style.marginTop = '12px';
          w.innerHTML = '<label for="login-codigo">Código que chegou no e-mail</label><input id="login-codigo" class="form-control" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6 números" style="letter-spacing:.35em;font-weight:800;font-size:20px;text-align:center">';
          const alvo = (sen && (sen.closest('.form-group') || sen.closest('.lg-olho-w') || sen)) || null;
          if (alvo && alvo.parentNode) alvo.parentNode.insertBefore(w, alvo.nextSibling); else document.getElementById('login-form').appendChild(w);
          c = document.getElementById('login-codigo');
        }
        c.value = ''; c.focus();
        if (btn) { btn.disabled = false; btn.textContent = 'Confirmar e entrar'; }
        return erro(d.erro);
      }
      if (!d.ok) return erro(d.erro || 'Não foi possível entrar.');
      if (window.LGSEG) LGSEG.limpar();
      if (SYNC.entrada) {
        try { if ((document.getElementById('login-lembrar') || {}).checked) orig.set.call(LS, LEMBRAR, camEsc); else orig.rem.call(LS, LEMBRAR); } catch (e) { }
        if (camEsc !== SYNC.camara) {   // outra Câmara: recarrega já dentro dela (dados, nome e site da Câmara certa)
          try { sessionStorage.setItem(SESSAO, d.id); } catch (e) { }
          location.reload(); return false;
        }
      }
      const r = await fetch('/api/inicio', { credentials: 'same-origin' }); const i = await r.json();
      eu = SYNC.eu = i.eu; seq = i.seq || seq;
      // o que só existe aqui (informações iniciais criadas ao abrir) vai para o servidor
      const soLocal = chavesLocais().filter(k => sincroniza(k) && k !== USUARIOS && !(k in i.dados));
      aplicar(i.dados, false);
      soLocal.forEach(agendar);
      sessionStorage.setItem(SESSAO, eu.id);
      if (typeof window.esconderErro === 'function') window.esconderErro('login-error');
      const u = (JSON.parse(orig.get.call(LS, USUARIOS) || '[]')).find(x => x.id === eu.id) || eu;
      window.iniciarSessao({ ...u, email: u.usuario });
      if (d.provisoria) setTimeout(() => avisoSenha(true), 600);
    } catch (e) { return erro('Falha de conexão com o servidor.'); }
    finally { if (btn) btn.disabled = false; }
    return false;
  }
  async function sair() {
    if (pendentes.size) { for (const k of [...pendentes.keys()]) { clearTimeout(pendentes.get(k)); await enviar(k); } }
    try { await api('/api/logout'); } catch (e) { }
    eu = SYNC.eu = null;
    chavesLocais().forEach(k => { if (sincroniza(k)) orig.rem.call(LS, k); });
    try { sessionStorage.clear(); } catch (e) { }
    location.reload();
  }
  function trocarSenha(obrigatoria) {
    obrigatoria = obrigatoria === true;
    let m = document.getElementById('lgsync-senha'); if (m) m.remove();
    document.body.insertAdjacentHTML('beforeend', `<div id="lgsync-senha" role="dialog" aria-modal="true" aria-labelledby="lgsync-senha-t"><form>
      <h2 id="lgsync-senha-t">${obrigatoria ? 'Crie a sua senha' : 'Minha senha e e-mail'}</h2>${obrigatoria ? '<p style="margin:0;color:#b4b8be">Este é o seu primeiro acesso (ou a sua senha foi refeita). Para continuar, crie uma senha só sua: ninguém mais vê.</p>' : ''}
      <label>E-mail para recuperar a senha<span style="display:flex;gap:6px"><input type="email" name="email" autocomplete="email" value="${String((eu && eu.email) || '').replace(/"/g, '&quot;')}" placeholder="seu.email@exemplo.com" style="flex:1"><button type="button" data-email>Salvar</button></span></label>
      <p class="ok-email" hidden style="color:#1d7a46;margin:0">E-mail salvo. Se esquecer a senha, o link chega nele.</p>
      <h3 style="margin:10px 0 0;font-size:15px">Trocar a senha</h3>
      <label>${obrigatoria ? 'Senha provisória (a que você recebeu)' : 'Senha atual'}<input type="password" name="atual" autocomplete="current-password" required></label>
      <label>Nova senha (mínimo 8 caracteres)<input type="password" name="nova" autocomplete="new-password" minlength="8" required></label>
      <label>Repita a nova senha<input type="password" name="nova2" autocomplete="new-password" minlength="8" required></label>
      <p class="erro" hidden></p>
      <div class="acoes">${obrigatoria ? '<button type="button" data-sair>Sair</button>' : '<button type="button" data-x>Cancelar</button>'}<button type="submit" class="pri">${obrigatoria ? 'Criar minha senha' : 'Trocar senha'}</button></div></form></div>`);
    m = document.getElementById('lgsync-senha'); const f = m.querySelector('form'), er = m.querySelector('.erro');
    if (m.querySelector('[data-x]')) m.querySelector('[data-x]').onclick = () => m.remove();
    if (m.querySelector('[data-sair]')) m.querySelector('[data-sair]').onclick = () => sair();
    m.querySelector('[data-email]').onclick = async () => {
      const em = m.querySelector('[name=email]').value.trim();
      const r = await api('/api/meu-email', { email: em });
      if (!r.ok) { er.textContent = r.erro || 'Não foi possível salvar.'; er.hidden = false; return; }
      er.hidden = true; m.querySelector('.ok-email').hidden = false; if (eu) eu.email = em;
    };
    f.querySelector('input').focus();
    f.onsubmit = async e => {
      e.preventDefault(); const d = Object.fromEntries(new FormData(f));
      const falha = t => { er.textContent = t; er.hidden = false; };
      if (d.nova !== d.nova2) return falha('As senhas novas não são iguais.');
      const r = await api('/api/senha', { atual: d.atual, nova: d.nova });
      if (!r.ok) return falha(r.erro || 'Não foi possível trocar.');
      f.innerHTML = '<h2>Senha trocada</h2><p>Por segurança, entre de novo com a senha nova.</p><div class="acoes"><button type="button" class="pri">Entrar de novo</button></div>';
      f.querySelector('button').onclick = sair;
    };
  }
  function avisoSenha(provisoria) {
    // senha provisória: a pessoa só continua depois de criar a própria senha (o servidor também não deixa gravar nada antes)
    if (!provisoria || document.getElementById('lgsync-senha')) return;
    trocarSenha(true);
  }
  SYNC.trocarSenha = trocarSenha; SYNC.sair = sair;
  window.lgTrocarSenha = trocarSenha;

  /* entrada única (painel.legislagov.com.br): a pessoa escolhe a Câmara no login; "Lembrar esta Câmara" guarda a escolha neste aparelho */
  function escolhaDaCamara() {
    const f = document.getElementById('login-form'); if (!f || document.getElementById('login-camara')) return;
    let lembrada = ''; try { lembrada = orig.get.call(LS, LEMBRAR) || ''; } catch (e) { }
    const sel = SYNC.camara || lembrada, esc = t => String(t || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const caixa = document.createElement('div'); caixa.className = 'field-group lgsync-camara';
    caixa.innerHTML = `<label for="login-camara">Câmara</label><select id="login-camara" required><option value="">Escolha a sua Câmara</option>${SYNC.camaras.map(c => `<option value="${esc(c.id)}"${c.id === sel ? ' selected' : ''}>${esc(c.nome)}${c.cidade ? ' — ' + esc(c.cidade) + '/' + esc(c.uf) : ''}</option>`).join('')}</select>
      <label class="lgsync-lembrar"><input type="checkbox" id="login-lembrar"${lembrada ? ' checked' : ''}><span>Lembrar esta Câmara neste aparelho</span></label>`;
    const ref = document.getElementById('login-email'); const g = ref && (ref.closest('.field-group') || ref.parentNode);
    if (g && g.parentNode === f) f.insertBefore(caixa, g); else f.insertBefore(caixa, f.firstChild);
  }
  /* nome da Câmara nas telas (o painel nasceu com o nome de Neves Paulista escrito) */
  function nomeDaCamara() {
    if (!SYNC.camaraNome || /neves paulista/i.test(SYNC.camaraNome) || SYNC.camara === 'teste') return;
    const nome = SYNC.camaraNome, cid = SYNC.cidade || '';
    const troca = t => t.replace(/C[âa]mara Municipal de Neves Paulista/g, nome).replace(/C[ÂA]MARA MUNICIPAL DE NEVES PAULISTA/g, nome.toUpperCase())
      .replace(/Neves Paulista/g, cid || nome).replace(/NEVES PAULISTA/g, (cid || nome).toUpperCase());
    const passa = raiz => {
      const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT); let n;
      while ((n = w.nextNode())) {
        const v = n.nodeValue; if (!v || !/neves paulista/i.test(v)) continue;
        const pe = n.parentElement; if (!pe || pe.closest('script,style,textarea,[contenteditable],select,option')) continue;
        n.nodeValue = troca(v);
      }
    };
    passa(document.body);
    new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(x => { if (x.nodeType === 1) passa(x); else if (x.nodeType === 3 && /neves paulista/i.test(x.nodeValue || '')) { const pe = x.parentElement; if (pe && !pe.closest('script,style,textarea,[contenteditable],select,option')) x.nodeValue = troca(x.nodeValue); } }))).observe(document.body, { childList: true, subtree: true });
    document.title = troca(document.title);
  }
  function estilos() {
    const s = document.createElement('style'); s.textContent = `
    #lgsync-status{position:fixed;left:14px;bottom:14px;z-index:99999;font:600 12px/1.2 system-ui,sans-serif;padding:8px 12px;border-radius:999px;background:#1f2937;color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.25);pointer-events:none}
    #lgsync-status:empty{display:none}#lgsync-status.erro{background:#9b1c1c}
    #lgsync-aviso{position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:99998;background:#141209;border:1px solid #6b5520;color:#f3dfa6;padding:10px 14px;border-radius:10px;font:500 13px system-ui,sans-serif;display:flex;gap:10px;align-items:center;box-shadow:0 10px 30px rgba(0,0,0,.4)}
    #lgsync-aviso button{background:#f2f3f5;color:#111;border:0;border-radius:7px;padding:6px 10px;font-weight:600;cursor:pointer}#lgsync-aviso .x{background:transparent;color:#f3dfa6;font-size:18px;padding:0 4px}
    #lgsync-senha{position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.6);display:grid;place-items:center;padding:16px}
    #lgsync-senha form{background:#0d0e10;border:1px solid #2a2c31;border-radius:14px;padding:22px;width:min(100%,380px);color:#f3f4f6;font:14px system-ui,sans-serif;display:grid;gap:12px}
    #lgsync-senha h2{margin:0;font-size:18px;color:#fff}#lgsync-senha label{display:grid;gap:6px;color:#b4b8be;font-size:13px}
    #lgsync-senha input{background:#141517;border:1px solid #2c2f34;color:#fff;border-radius:9px;padding:10px 12px;font:inherit}
    #lgsync-senha .erro{color:#fca5a5;margin:0}#lgsync-senha .acoes{display:flex;gap:8px;justify-content:flex-end}
    #lgsync-senha button{border-radius:9px;padding:9px 14px;border:1px solid #2c2f34;background:transparent;color:#e5e7eb;font-weight:600;cursor:pointer}#lgsync-senha button.pri{background:#f2f3f5;color:#0b0c0e;border:0}
    .lgsync-trocar{margin-top:6px}
    .lgsync-camara select{width:100%}.lgsync-lembrar{display:flex!important;align-items:center;gap:8px;margin-top:8px;font-weight:500;cursor:pointer}.lgsync-lembrar input{width:18px;height:18px;margin:0;accent-color:#2457c5}`;
    document.head.appendChild(s);
  }
  if (PAINEL) {
    document.addEventListener('DOMContentLoaded', () => {
      estilos();
      // trocam as funções de entrar/sair do painel (antes os outros módulos se acoplam a elas)
      window.fazerLogin = entrar;
      window.fazerLogout = sair;
      window.lgSeed = function () { };   // usuários iniciais agora são criados no servidor
      const demo = document.querySelector('#auth-screen .demo-alert');
      if (demo && SYNC.entrada) demo.remove();   // entrada única: cada Câmara tem o seu banco; aviso de teste não se aplica
      else if (demo) demo.textContent = 'AMBIENTE DE TESTES · Os dados ficam no servidor da Câmara e todos os usuários veem as mesmas informações.';
      // entrada única: quem cria os usuários é a Procuradoria (Painel da Procuradoria › Vereadores e usuários)
      if (SYNC.entrada) { const t = document.getElementById('tab-register'); if (t) { t.remove(); const l = document.getElementById('tab-login'); if (l && l.parentNode) l.parentNode.style.display = 'none'; } }
      const hint = document.querySelector('#register-form .auth-hint');
      if (hint) hint.textContent = 'Seu cadastro fica aguardando a liberação do administrador. O Presidente da Câmara é escolhido pela Procuradoria entre os vereadores.';
      // "Trocar senha" no menu lateral, junto do Sair
      const poe = () => { if (document.querySelector('.lgsync-trocar')) return;
        const sair_ = [...document.querySelectorAll('button, a')].find(b => /^\s*Sair\s*$/.test(b.textContent || '') && b.offsetParent);
        if (!sair_) return; const b = sair_.cloneNode(true); b.removeAttribute('onclick'); b.removeAttribute('href'); b.classList.add('lgsync-trocar');
        b.querySelectorAll('svg').forEach(s => s.remove()); b.textContent = 'Minha conta'; b.onclick = e => { e.preventDefault(); if (window.lgctAbrir) lgctAbrir(); else trocarSenha(); };
        sair_.parentNode.insertBefore(b, sair_); };
      setInterval(poe, 2000);
      status();
      if (SYNC.entrada) escolhaDaCamara();
      if (eu && eu.trocarSenha) setTimeout(() => avisoSenha(true), 900);
      nomeDaCamara();
    });
  }
})();
