/* GR Software / LegislaGov — peças comuns de todos os sistemas (30/11/2026)
   • LGSEG.trata(resposta do login): mostra o aceite dos Termos de uso ou o "não sou um robô" (CAPTCHA) quando o servidor pedir.
     Uso: corpo do login = {...dados, ...LGSEG.extra};  se (await LGSEG.trata(d)) → enviar o login de novo.  Depois de entrar: LGSEG.limpar().
   • LGSEG.botao({sistema, cliente, nome, contato}) → botão verde "Fale com o desenvolvedor" (as mensagens caem na Central).
     As opções podem ser uma função (lida na hora do clique).  LGSEG.fale(opts) abre a janela direto. */
(function () {
  if (window.LGSEG) return;
  const API = 'https://central.grsoftware.com.br/api/central/';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const css = `
.lgs-bg{position:fixed;inset:0;z-index:2147483000;background:rgba(10,12,18,.62);display:flex;align-items:center;justify-content:center;padding:14px;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
.lgs-box{background:#fff;color:#1b1f27;border-radius:20px;width:min(520px,100%);max-height:calc(100vh - 28px);overflow:auto;box-shadow:0 24px 70px rgba(0,0,0,.45);padding:22px 22px 18px;line-height:1.45;font-size:15px}
.lgs-box h3{margin:0 0 6px;font-size:1.25rem;display:flex;gap:8px;align-items:center}
.lgs-box p{margin:6px 0}.lgs-mut{color:#5d6472;font-size:.9rem}
.lgs-box ul{margin:10px 0;padding:12px 14px 12px 30px;background:#fff8e6;border:1px solid #f1d58a;border-radius:12px}
.lgs-box li{margin:5px 0}.lgs-box li b{color:#7a4b00}
.lgs-box a{color:#0b65c2;font-weight:600}
.lgs-row{display:flex;gap:10px;margin-top:16px;flex-wrap:wrap}.lgs-row>*{flex:1 1 140px}
.lgs-bt{appearance:none;border:1px solid #d7dbe3;background:#fff;color:#1b1f27;border-radius:12px;padding:12px 16px;font:600 15px system-ui,sans-serif;cursor:pointer;text-align:center;text-decoration:none}
.lgs-bt.ok{background:#16a34a;border-color:#16a34a;color:#fff}.lgs-bt.ok:disabled{opacity:.45;cursor:not-allowed}
.lgs-bt:hover{filter:brightness(.96)}
.lgs-chk{display:flex;gap:10px;align-items:flex-start;margin-top:12px;font-weight:600;cursor:pointer}.lgs-chk input{width:20px;height:20px;margin-top:2px;flex:none;accent-color:#16a34a}
.lgs-cap{display:flex;flex-direction:column;align-items:center;gap:10px;margin-top:10px}
.lgs-cap .lgs-img{background:#f4f1ea;border-radius:12px;line-height:0;border:1px solid #e2ddd0}
.lgs-cap .lgs-img svg{width:240px;height:auto;max-width:100%}
.lgs-in{width:100%;box-sizing:border-box;border:1.5px solid #cfd5df;border-radius:12px;padding:12px 14px;font:500 16px system-ui,sans-serif;color:#1b1f27;background:#fff}
.lgs-in:focus{outline:none;border-color:#16a34a;box-shadow:0 0 0 3px rgba(22,163,74,.18)}
.lgs-cap .lgs-in{text-align:center;font:800 1.5rem ui-monospace,Consolas,monospace;letter-spacing:.35em;max-width:240px}
.lgs-lk{background:none;border:0;color:#0b65c2;font-weight:600;cursor:pointer;font-size:.9rem;padding:4px}
.lgs-err{color:#b42318;font-weight:600;font-size:.92rem;min-height:1.2em;margin-top:6px}
.lgs-lb{display:block;font-weight:700;font-size:.85rem;margin:12px 0 5px;color:#3a4150}
.lgs-tipos{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.lgs-tipo{border:1.5px solid #d7dbe3;background:#fff;border-radius:12px;padding:10px;font:600 14px system-ui,sans-serif;color:#1b1f27;cursor:pointer;text-align:left}
.lgs-tipo.on{border-color:#16a34a;background:#ecfdf3;color:#0f5f2c}
textarea.lgs-in{min-height:110px;resize:vertical}
.lgs-fab{position:fixed;z-index:2147482000;bottom:16px;display:flex;align-items:center;gap:8px;background:#16a34a;color:#fff;border:0;border-radius:999px;padding:11px 16px 11px 13px;font:700 14px system-ui,-apple-system,sans-serif;box-shadow:0 8px 22px rgba(22,163,74,.38),0 2px 6px rgba(0,0,0,.18);cursor:pointer;transition:transform .15s,box-shadow .15s}
.lgs-fab:hover{transform:translateY(-2px);box-shadow:0 12px 26px rgba(22,163,74,.45)}
.lgs-fab svg{width:22px;height:22px;flex:none}
.lgs-fab.esq{left:16px}.lgs-fab.dir{right:16px}
@media(max-width:760px){.lgs-fab{padding:12px;bottom:12px}.lgs-fab span{display:none}}
@media print{.lgs-fab,.lgs-bg{display:none!important}}
.lgs-ok{font-size:3rem;text-align:center;line-height:1}`;
  function estilo() { if (document.getElementById('lgs-css')) return; const s = document.createElement('style'); s.id = 'lgs-css'; s.textContent = css; document.head.appendChild(s) }
  function janela(html) {
    estilo(); fechar();
    const bg = document.createElement('div'); bg.className = 'lgs-bg'; bg.id = 'lgs-bg';
    bg.innerHTML = `<div class="lgs-box" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(bg); return bg
  }
  function fechar() { const b = document.getElementById('lgs-bg'); if (b) b.remove() }

  /* ---------- Termos de uso ---------- */
  function termos(t) {
    t = t || {};
    return new Promise(res => {
      const bg = janela(`<h3>📄 Termos de uso</h3>
        <p>Antes de entrar pela primeira vez, leia os pontos principais. Eles fazem parte dos <a href="${esc(t.url || 'https://grsoftware.com.br/termos/')}" target="_blank" rel="noopener">Termos de uso</a> e da <a href="${esc(t.privacidade || 'https://grsoftware.com.br/privacidade/')}" target="_blank" rel="noopener">Política de privacidade</a>:</p>
        <ul>${(t.resumo || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
        <label class="lgs-chk"><input type="checkbox" id="lgs-ac"><span>Li e aceito os Termos de uso e a Política de privacidade.</span></label>
        <p class="lgs-mut">Guardamos a data, a hora, o endereço (IP) e a versão aceita (${esc(t.versao || '')}).</p>
        <div class="lgs-row"><button class="lgs-bt" id="lgs-nao">Não aceito</button><button class="lgs-bt ok" id="lgs-sim" disabled>Aceitar e entrar</button></div>`);
      const ac = bg.querySelector('#lgs-ac'), sim = bg.querySelector('#lgs-sim');
      ac.onchange = () => { sim.disabled = !ac.checked };
      bg.querySelector('#lgs-nao').onclick = () => { fechar(); res(false) };
      sim.onclick = () => { LGSEG.extra.aceite = t.versao; fechar(); res(true) };
    })
  }
  /* ---------- CAPTCHA ---------- */
  function captcha(cap, msg) {
    return new Promise(res => {
      const bg = janela(`<h3>🛡️ Confirme que você não é um robô</h3>
        <p class="lgs-mut">${esc(msg || 'Por segurança, depois de algumas tentativas erradas, digite os números da imagem.')}</p>
        <div class="lgs-cap"><div class="lgs-img" id="lgs-img">${(cap && cap.svg) || ''}</div>
        <button class="lgs-lk" id="lgs-troca" type="button">↻ Trocar imagem</button>
        <input class="lgs-in" id="lgs-cv" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="•••••"></div>
        <div class="lgs-err" id="lgs-ce"></div>
        <div class="lgs-row"><button class="lgs-bt" id="lgs-nao">Cancelar</button><button class="lgs-bt ok" id="lgs-sim">Confirmar</button></div>`);
      let id = cap && cap.id;
      const inp = bg.querySelector('#lgs-cv');
      setTimeout(() => inp.focus(), 50);
      bg.querySelector('#lgs-troca').onclick = async () => {
        try { const r = await fetch(API + 'captcha', { cache: 'no-store' }); const d = await r.json(); if (d.captcha) { id = d.captcha.id; bg.querySelector('#lgs-img').innerHTML = d.captcha.svg; inp.value = ''; inp.focus() } }
        catch (e) { bg.querySelector('#lgs-ce').textContent = 'Sem internet para trocar a imagem.' }
      };
      const ok = () => { const v = inp.value.replace(/\D/g, ''); if (v.length < 5) { bg.querySelector('#lgs-ce').textContent = 'Digite os 5 números.'; return }
        LGSEG.extra.captchaId = id; LGSEG.extra.captcha = v; fechar(); res(true) };
      inp.onkeydown = e => { if (e.key === 'Enter') ok() };
      bg.querySelector('#lgs-sim').onclick = ok;
      bg.querySelector('#lgs-nao').onclick = () => { fechar(); res(false) };
    })
  }
  async function trata(d) {
    if (!d) return false;
    if (d.precisaCaptcha && d.captcha) {   /* repetir: a senha ainda não foi conferida → envia de novo sozinho; senão a pessoa corrige a senha */
      delete LGSEG.extra.captchaId; delete LGSEG.extra.captcha;
      const ok = await captcha(d.captcha, d.repetir ? d.erro : (d.erro ? d.erro + ' ' : '') + 'Digite os números da imagem e depois confira a senha.');
      return ok && !!d.repetir }
    if (d.precisaTermos) return termos(d.termos);
    return false
  }

  /* ---------- Fale com o desenvolvedor ---------- */
  const TIPOS = [['ajuda', '🙋 Preciso de ajuda'], ['erro', '🐞 Encontrei um erro'], ['sugestao', '💡 Tenho uma sugestão'], ['outro', '💬 Outro assunto']];
  const ICO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8.5 8.5 0 0 1-12.6 7.4L3 21l1.6-5.2A8.5 8.5 0 1 1 21 12z"/><path d="M8.5 10.5h7M8.5 14h4.5"/></svg>';
  const ler = k => { try { return localStorage.getItem(k) || '' } catch (e) { return '' } };
  const grava = (k, v) => { try { localStorage.setItem(k, v) } catch (e) { } };
  function fale(o) {
    o = (typeof o === 'function' ? o() : o) || {};
    let tipo = o.tipo || 'ajuda';
    const bg = janela(`<h3>💬 Fale com o desenvolvedor</h3>
      <p class="lgs-mut">A sua mensagem chega direto para a equipe da GR Software. Respondemos pelo WhatsApp ou e-mail que você informar.</p>
      <span class="lgs-lb">Sobre o quê?</span><div class="lgs-tipos">${TIPOS.map(([k, t]) => `<button type="button" class="lgs-tipo${k === tipo ? ' on' : ''}" data-k="${k}">${t}</button>`).join('')}</div>
      <label class="lgs-lb" for="lgs-msg">Mensagem</label><textarea class="lgs-in" id="lgs-msg" maxlength="3000" placeholder="Conte com detalhes: o que aconteceu, em qual tela, o que você esperava…"></textarea>
      <label class="lgs-lb" for="lgs-nome">Seu nome</label><input class="lgs-in" id="lgs-nome" maxlength="80" value="${esc(o.nome || ler('lgs-nome'))}">
      <label class="lgs-lb" for="lgs-ct">Seu WhatsApp (com DDD) ou e-mail</label><input class="lgs-in" id="lgs-ct" maxlength="120" value="${esc(o.contato || ler('lgs-ct'))}" placeholder="(17) 99999-9999 ou nome@email.com">
      <input id="lgs-site" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px;opacity:0" aria-hidden="true">
      <div class="lgs-err" id="lgs-fe"></div>
      <div class="lgs-row"><button class="lgs-bt" id="lgs-nao">Fechar</button><button class="lgs-bt ok" id="lgs-env">Enviar mensagem</button></div>`);
    bg.querySelectorAll('.lgs-tipo').forEach(b => b.onclick = () => { tipo = b.dataset.k; bg.querySelectorAll('.lgs-tipo').forEach(x => x.classList.toggle('on', x === b)) });
    bg.querySelector('#lgs-nao').onclick = fechar;
    bg.onclick = e => { if (e.target === bg) fechar() };
    setTimeout(() => bg.querySelector('#lgs-msg').focus(), 60);
    bg.querySelector('#lgs-env').onclick = async ev => {
      const b = ev.currentTarget, er = bg.querySelector('#lgs-fe');
      const d = { sistema: o.sistema || 'outro', cliente: o.cliente || '', tipo, mensagem: bg.querySelector('#lgs-msg').value.trim(),
        nome: bg.querySelector('#lgs-nome').value.trim(), contato: bg.querySelector('#lgs-ct').value.trim(), site: bg.querySelector('#lgs-site').value,
        pagina: (o.pagina || location.href).slice(0, 300) };
      if (d.mensagem.length < 5) { er.textContent = 'Escreva a sua mensagem.'; return }
      if (!d.nome) { er.textContent = 'Diga o seu nome.'; return }
      if (!/@/.test(d.contato) && d.contato.replace(/\D/g, '').length < 10) { er.textContent = 'Informe o seu WhatsApp com DDD ou o seu e-mail, para podermos responder.'; return }
      b.disabled = true; b.textContent = 'Enviando…'; er.textContent = '';
      try {
        const r = await fetch(API + 'fale', { method: 'POST', headers: { 'content-type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(d) });
        const x = await r.json().catch(() => ({}));
        if (!r.ok || !x.ok) { er.textContent = x.erro || 'Não foi possível enviar agora. Tente de novo.'; b.disabled = false; b.textContent = 'Enviar mensagem'; return }
        grava('lgs-nome', d.nome); grava('lgs-ct', d.contato);
        bg.querySelector('.lgs-box').innerHTML = `<div class="lgs-ok">✅</div><h3 style="justify-content:center">Mensagem enviada!</h3>
          <p style="text-align:center">${esc(x.texto || 'Obrigado pela mensagem! Já recebemos e logo vamos analisar. Em breve entraremos em contato para te responder.')}</p>
          <div class="lgs-row"><button class="lgs-bt ok" id="lgs-fim">OK</button></div>`;
        bg.querySelector('#lgs-fim').onclick = fechar;
      } catch (e) { er.textContent = 'Sem internet. Tente de novo quando conectar.'; b.disabled = false; b.textContent = 'Enviar mensagem' }
    }
  }
  function botao(o, pos) {
    estilo();
    let b = document.getElementById('lgs-fab');
    if (!b) { b = document.createElement('button'); b.id = 'lgs-fab'; b.type = 'button'; document.body.appendChild(b) }
    pos = pos || {};
    b.className = 'lgs-fab ' + (pos.lado === 'dir' ? 'dir' : 'esq');
    if (pos.baixo != null) b.style.bottom = pos.baixo + 'px';
    b.title = 'Fale com o desenvolvedor';
    b.innerHTML = ICO + '<span>Fale com o desenvolvedor</span>';
    b.onclick = () => fale(o);
    return b
  }
  window.LGSEG = { extra: {}, trata, termos, captcha, fale, botao, fechar, limpar() { LGSEG.extra = {} } };
  document.dispatchEvent(new Event('lgseg-pronto'));
})();

/* "Siga a GR Software" (Instagram, Facebook e site) embaixo das telas de entrada de todos os sistemas — 04/12/2026 */
(function () {
  if (window.__grSiga) return; window.__grSiga = 1;
  if (/^central\./.test(location.hostname)) return;
  const IG = '<svg width="15" height="15" viewBox="0 0 64 64" style="vertical-align:-3px"><defs><linearGradient id="grsg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#feda75"/><stop offset=".35" stop-color="#fa7e1e"/><stop offset=".65" stop-color="#d62976"/><stop offset="1" stop-color="#4f5bd5"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#grsg)"/><rect x="14" y="14" width="36" height="36" rx="11" fill="none" stroke="#fff" stroke-width="5"/><circle cx="32" cy="32" r="8.5" fill="none" stroke="#fff" stroke-width="5"/><circle cx="43.5" cy="20.5" r="3" fill="#fff"/></svg>';
  const FB = '<svg width="15" height="15" viewBox="0 0 64 64" style="vertical-align:-3px"><rect width="64" height="64" rx="16" fill="#1877f2"/><path d="M36 54V36h6l1-7h-7v-4c0-2 1-4 4-4h3v-6c-1 0-3-.3-5.5-.3-5.5 0-8.5 3.3-8.5 9v5.3h-6v7h6v18z" fill="#fff"/></svg>';
  const WEB = '<svg width="15" height="15" viewBox="0 0 64 64" style="vertical-align:-3px"><rect width="64" height="64" rx="16" fill="#7c3aed"/><circle cx="32" cy="32" r="17" fill="none" stroke="#fff" stroke-width="4"/><ellipse cx="32" cy="32" rx="7.5" ry="17" fill="none" stroke="#fff" stroke-width="4"/><path d="M15 32h34M18 23h28M18 41h28" stroke="#fff" stroke-width="3.5"/></svg>';
  const A = 'target="_blank" rel="noopener" style="color:inherit;font-weight:700;text-decoration:none;white-space:nowrap;margin:0 5px"';
  const HTML = 'Siga a GR Software:<br><a ' + A + ' href="https://www.instagram.com/grsoftwarebr/">' + IG + ' @grsoftwarebr</a><a ' + A + ' href="https://www.facebook.com/profile.php?id=61597049309067">' + FB + ' Facebook</a><a ' + A + ' href="https://grsoftware.com.br/">' + WEB + ' grsoftware.com.br</a>';
  function bloco() { const d = document.createElement('div'); d.className = 'gr-siga'; d.style.cssText = 'margin:16px auto 4px;text-align:center;font:500 12.5px/2 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;opacity:.88;max-width:420px'; d.innerHTML = HTML; return d }
  function poe() {
    document.querySelectorAll('input[type=password][autocomplete="current-password"]').forEach(function (i) {
      if (i.closest('.gre-cartao')) return;   // tela no padrão novo (gr-entrar.js) já mostra as redes como ícones
      const f = i.closest('form'); if (!f || f.dataset.grSiga) return; f.dataset.grSiga = 1;
      const alvo = f.nextElementSibling && f.nextElementSibling.classList && f.nextElementSibling.classList.contains('gr-siga') ? null : f;
      if (alvo) alvo.insertAdjacentElement('afterend', bloco());
    });
    document.querySelectorAll('#lgLogin .lgl-rod').forEach(function (p) {
      if (p.closest('.gre-cartao')) return;
      if (p.dataset.grSiga || /Carregando/.test(p.textContent)) return; p.dataset.grSiga = 1;
      const sib = p.parentNode && p.parentNode.querySelector('.gr-siga'); if (sib) return;
      p.insertAdjacentElement('beforebegin', bloco());
    });
  }
  let t = 0; const agenda = () => { if (t) return; t = setTimeout(() => { t = 0; poe() }, 120) };
  const ini = () => { poe(); new MutationObserver(agenda).observe(document.body, { childList: true, subtree: true }) };
  if (document.body) ini(); else document.addEventListener('DOMContentLoaded', ini);
})();

/* 👁 Esconder valores (R$ •••••) nas telas de dinheiro de todos os sistemas — 06/12/2026
   Uso no sistema: marcar a área com data-ocultavel (ex.: <main id="view" data-ocultavel>) e pôr o botão
   <button class="gr-olho" onclick="LGOLHO.alternar()"></button>. Dentro de [data-mostrar] nada é escondido.
   A escolha fica guardada no aparelho (localStorage "gr-ocultar-valores"). Impressões e campos de digitar não mudam. */
window.LGOLHO = window.LGOLHO || (function () {
  const K = 'gr-ocultar-valores', MASC = 'R$ •••••';
  let on = false; try { on = localStorage.getItem(K) === '1' } catch (e) {}
  const RE = /(?:[−-]\s?)?R\$[\s ]?[−-]?[\s ]?\d[\d.]*(?:,\d+)?(?:[\s ]?(?:mil|mi)\b)?/g;
  const PULA = /^(INPUT|TEXTAREA|SELECT|OPTION|SCRIPT|STYLE|NOSCRIPT)$/;
  const OLHO = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const FECH = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6C3.8 8.5 2 12 2 12s3.6 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  let mexendo = false, tmr = 0;
  function estilo() {
    if (document.getElementById('gr-olho-css')) return;
    const s = document.createElement('style'); s.id = 'gr-olho-css';
    s.textContent = '.gr-v{white-space:nowrap}html.gr-ocultando .gr-v{letter-spacing:.06em;opacity:.85}.gr-olho{cursor:pointer}.gr-olho[aria-pressed="true"]{color:#f59e0b!important}';
    (document.head || document.documentElement).appendChild(s);
  }
  function embrulha(raiz) {
    const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentNode; if (!p || !n.nodeValue || n.nodeValue.indexOf('R$') < 0) return NodeFilter.FILTER_REJECT;
        if (PULA.test(p.nodeName) || p.closest('.gr-v,[data-mostrar],[contenteditable="true"]')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const lista = []; let n; while ((n = w.nextNode())) lista.push(n);
    lista.forEach(t => {
      const p = t.parentNode;
      if (p.namespaceURI === 'http://www.w3.org/2000/svg') {        // texto de gráfico (svg): troca o texto todo
        if (!p.hasAttribute('data-gr-orig')) p.setAttribute('data-gr-orig', p.textContent);
        p.classList.add('gr-vs'); return;
      }
      const txt = t.nodeValue; RE.lastIndex = 0; if (!RE.test(txt)) return; RE.lastIndex = 0;
      const fr = document.createDocumentFragment(); let i = 0, m;
      while ((m = RE.exec(txt))) {
        if (m.index > i) fr.appendChild(document.createTextNode(txt.slice(i, m.index)));
        const sp = document.createElement('span'); sp.className = 'gr-v'; sp.dataset.v = m[0]; sp.textContent = m[0]; fr.appendChild(sp); i = m.index + m[0].length;
      }
      if (i < txt.length) fr.appendChild(document.createTextNode(txt.slice(i)));
      p.replaceChild(fr, t);
    });
  }
  function aplicar() {
    mexendo = true;
    try {
      estilo();
      document.documentElement.classList.toggle('gr-ocultando', on);
      if (on) document.querySelectorAll('[data-ocultavel]').forEach(embrulha);
      document.querySelectorAll('.gr-v').forEach(s => { const v = on && s.closest('[data-ocultavel]') ? MASC : s.dataset.v; if (s.textContent !== v) s.textContent = v });
      document.querySelectorAll('.gr-vs').forEach(s => { const o = s.getAttribute('data-gr-orig'), v = on && s.closest('[data-ocultavel]') ? MASC : o; if (s.textContent !== v) s.textContent = v });
      document.querySelectorAll('.gr-olho').forEach(b => {
        const h = on ? FECH : OLHO; if (b.dataset.olho !== (on ? '1' : '0')) { b.innerHTML = h; b.dataset.olho = on ? '1' : '0' }
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.title = on ? 'Mostrar os valores' : 'Esconder os valores (R$ •••••)'; b.setAttribute('aria-label', b.title);
      });
    } finally { setTimeout(() => { mexendo = false }, 0) }
  }
  function alternar() { on = !on; try { localStorage.setItem(K, on ? '1' : '0') } catch (e) {} aplicar() }
  const ini = () => {
    aplicar();
    new MutationObserver(() => { if (mexendo || tmr) return; tmr = setTimeout(() => { tmr = 0; aplicar() }, 40) })
      .observe(document.body, { childList: true, subtree: true, characterData: true });
  };
  if (document.body) ini(); else document.addEventListener('DOMContentLoaded', ini);
  return { alternar, aplicar, ligado: () => on };
})();
