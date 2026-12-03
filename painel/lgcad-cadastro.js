/* =====================================================================
   LegislaGov — ENTRAR COM CPF, CADASTRO COM CPF E E-MAIL (com confirmação) e ENTRAR COM GOOGLE
   · Login: o campo aceita o usuário ou o CPF.
   · Cadastro: pede CPF e e-mail; o servidor manda um link que confirma o e-mail. Depois disso,
     o administrador libera o acesso (como antes).
   · ?confirmar=… (link do e-mail): confirma e mostra o aviso na tela de login.
   · Entrada única (painel.legislagov.com.br): o cadastro também pede a Câmara.
   · Google: botão "Entrar com Google" (só aparece quando a GR liga a chave do Google no servidor).
   ===================================================================== */
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SYNC = () => window.LG_SYNC && LG_SYNC.ativo ? LG_SYNC : null;
  const soDig = s => String(s || '').replace(/\D/g, '');
  function cpfValido(c) {
    c = soDig(c); if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
    const dv = n => { let s = 0; for (let i = 0; i < n; i++) s += +c[i] * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
    return dv(9) === +c[9] && dv(10) === +c[10];
  }
  const mascaraCPF = v => { const d = soDig(v).slice(0, 11); return d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2'); };
  async function post(url, corpo) {
    const r = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-LG': '1' }, body: JSON.stringify(corpo || {}) });
    let d = {}; try { d = await r.json(); } catch (e) { } return d;
  }
  const sucesso = t => { const ok = $('login-success'); if (ok) { ok.textContent = t; ok.style.display = 'block'; } };
  const erroLogin = t => { const e = $('login-error'); if (e) { e.textContent = t; e.style.display = 'block'; } };

  /* ---------- login: usuário ou CPF ---------- */
  function ajustarLogin() {
    const u = $('login-email'); if (!u || u.dataset.lgcad) return; u.dataset.lgcad = '1';
    const l = u.closest('.field-group') && u.closest('.field-group').querySelector('label');
    if (l) { l.textContent = 'Usuário ou CPF'; l.setAttribute('for', 'login-email'); }
    u.placeholder = 'Seu usuário ou CPF'; u.autocapitalize = 'none'; u.spellcheck = false;
  }

  /* ---------- cadastro: CPF e e-mail ---------- */
  function ajustarCadastro() {
    const f = $('register-form'); if (!f || f.dataset.lgcad) return; f.dataset.lgcad = '1';
    const gNome = $('reg-nome') && $('reg-nome').closest('.field-group'); if (!gNome) return;
    // o CPF que estava escondido vira campo obrigatório, ao lado do e-mail
    const cpfAntigo = $('reg-cpf'); if (cpfAntigo) { const g = cpfAntigo.closest('.field-group'); if (g) g.remove(); }
    gNome.insertAdjacentHTML('afterend', `<div class="field-row lgcad-row">
      <div class="field-group"><label for="reg-cpf">CPF</label><input type="text" id="reg-cpf" placeholder="000.000.000-00" inputmode="numeric" maxlength="14" autocomplete="off"></div>
      <div class="field-group"><label for="reg-mail">E-mail</label><input type="email" id="reg-mail" placeholder="voce@exemplo.com" autocomplete="email" autocapitalize="none" spellcheck="false"></div></div>
      <small class="lgcg-ajuda lgcad-ajuda">Com o CPF você também pode entrar no lugar do usuário. Mandamos um link para o e-mail: o cadastro só segue depois que você confirmar.</small>`);
    const cpf = $('reg-cpf'); cpf.addEventListener('input', () => { cpf.value = mascaraCPF(cpf.value); });
    if (SYNC() && SYNC().entrada) camaraNoCadastro(f);
  }

  /* entrada única: o cadastro precisa saber a Câmara (cargos ocupados e vereadores sem usuário vêm do servidor) */
  function camaraNoCadastro(f) {
    if ($('reg-camara')) return;
    const l = (SYNC().camaras || []);
    const lembrada = ($('login-camara') || {}).value || '';
    f.insertAdjacentHTML('afterbegin', `<div class="field-group"><label for="reg-camara">Câmara</label><select id="reg-camara" required><option value="">Escolha a sua Câmara</option>${l.map(c => `<option value="${esc(c.id)}" ${c.id === lembrada ? 'selected' : ''}>${esc(c.nome)}${c.cidade ? ' — ' + esc(c.cidade) + (c.uf ? '/' + esc(c.uf) : '') : ''}</option>`).join('')}</select></div>`);
    const sel = $('reg-camara');
    const carregar = async () => {
      if (!sel.value) return;
      const d = await post('/api/cadastro/info', { camara: sel.value });
      if (!d.ok) return;
      SYNC().ocupados = d.ocupados || [];
      try { localStorage.setItem('lgv_camara_v1', JSON.stringify({ vereadores: (d.vereadores || []).map(v => ({ ...v })) })); } catch (e) { }
      if (window.atualizarCargos) atualizarCargos();
    };
    sel.addEventListener('change', carregar); if (sel.value) carregar();
  }

  function embrulharCadastro() {
    const antes = window.fazerCadastro; if (!antes || antes.lgcad) return;
    const novo = async function (ev) {
      ev && ev.preventDefault && ev.preventDefault();
      const e = m => { const x = $('register-error'); if (x) { x.textContent = m; x.style.display = 'block'; } return false; };
      if (!SYNC()) return antes(ev);
      const cpf = soDig(($('reg-cpf') || {}).value), mail = String(($('reg-mail') || {}).value || '').trim();
      if (SYNC().entrada && !($('reg-camara') || {}).value) return e('Escolha a sua Câmara.');
      if (!cpfValido(cpf)) return e('Confira o CPF: os números não conferem.');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return e('Informe um e-mail válido: é para ele que mandamos o link de confirmação.');
      // o cadastro de lgcg-cargos.js chama /api/cadastro: junta CPF, e-mail e a Câmara no mesmo pedido
      const api0 = SYNC().api;
      SYNC().api = (url, corpo, ...r) => url === '/api/cadastro' ? api0(url, { ...corpo, cpf, email: mail, ...(SYNC().entrada ? { camara: $('reg-camara').value } : {}) }, ...r) : api0(url, corpo, ...r);
      try { await antes(ev); } finally { SYNC().api = api0; }
      const ok = $('login-success');
      if (ok && ok.style.display === 'block' && /Cadastro enviado/.test(ok.textContent)) {
        ok.innerHTML = `<b>Falta um passo:</b> mandamos um link para <b>${esc(mail)}</b>. Abra o e-mail e confirme. Depois, o administrador da Câmara libera o seu acesso. <button type="button" class="link-btn" id="lgcad-reenviar">Não chegou? Mandar de novo</button>`;
        const usu = ($('login-email') || {}).value || '';
        $('lgcad-reenviar').onclick = async ev2 => { ev2.target.disabled = true; await post('/api/cadastro/reenviar', { usuario: usu, ...(SYNC().entrada ? { camara: ($('reg-camara') || {}).value } : {}) }); ev2.target.textContent = 'Pronto. Confira também a pasta de spam (o reenvio é liberado a cada 10 minutos).'; };
      }
      return false;
    };
    novo.lgcad = true; window.fazerCadastro = novo;
    const f = $('register-form'); if (f) f.onsubmit = ev => novo(ev);
  }

  /* ---------- link do e-mail: ?confirmar=… ---------- */
  async function confirmarPeloLink() {
    const q = new URLSearchParams(location.search); const t = q.get('confirmar'); if (!t) return;
    history.replaceState(null, '', location.pathname);
    const d = await post('/api/confirmar-email', { token: t, ...(q.get('c') ? { camara: q.get('c') } : {}) });
    if (d.ok) sucesso(`E-mail confirmado${d.nome ? ', ' + d.nome : ''}! Agora é só aguardar o administrador da Câmara liberar o seu acesso.`);
    else erroLogin(d.erro || 'Não foi possível confirmar o e-mail.');
  }

  /* ---------- Google ---------- */
  const G_SVG = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
  window.lgcadGoogle = function (modo) {
    const cam = SYNC() && SYNC().entrada ? (($('login-camara') || {}).value || '') : '';
    if (SYNC() && SYNC().entrada && !cam && modo !== 'vincular') { erroLogin('Escolha a sua Câmara antes de entrar com o Google.'); return; }
    location.href = '/api/google/entrar?modo=' + encodeURIComponent(modo || 'entrar') + (cam ? '&camara=' + encodeURIComponent(cam) : '');
  };
  function botaoGoogle() {
    const f = $('login-form'); if (!f || $('lgcad-google') || !(SYNC() && SYNC().google)) return;
    f.insertAdjacentHTML('beforeend', `<div id="lgcad-google"><div class="grl-ou">OU ENTRE COM</div><div class="grl-alt"><button type="button" class="so" onclick="lgcadGoogle('entrar')">${G_SVG}Conta Google</button></div>
      <small class="lgcg-ajuda" style="display:block;text-align:center;margin-top:8px">Funciona depois que você liga a sua conta Google em <b>Minha conta</b>.</small></div>`);
  }
  // o login pela tela de login ou a volta do Google (?google=…)
  function voltaDoGoogle() {
    const q = new URLSearchParams(location.search); const g = q.get('google'); if (!g) return;
    history.replaceState(null, '', location.pathname);
    const msgs = { naoligada: 'Esta conta Google ainda não está ligada a nenhum usuário desta Câmara. Entre com usuário e senha e ligue em Minha conta › Entrar com Google.', ligada: 'Pronto: a sua conta Google foi ligada. Da próxima vez, é só tocar em “Conta Google”.', erro: 'Não foi possível entrar com o Google. Tente de novo.', email: 'O Google não confirmou o e-mail desta conta.', jaligada: 'Esta conta Google já está ligada a outro usuário desta Câmara.', desligada: 'A conta Google foi desligada do seu usuário.', termos: 'Os Termos de uso mudaram: entre uma vez com usuário e senha para ler e aceitar. Depois, o Google volta a funcionar.' };
    const m = msgs[g] || ''; if (!m) return;
    if (g === 'ligada' || g === 'desligada') { setTimeout(() => { try { window.lgtUI ? lgtUI().aviso(m) : alert(m); } catch (e) { } }, 1500); sucesso(m); } else erroLogin(m);
  }

  if (!document.getElementById('lgcad-css')) { const st = document.createElement('style'); st.id = 'lgcad-css'; st.textContent = '.lgcad-ajuda{display:block;margin:-6px 0 16px;line-height:1.45}#lgcad-google{margin-top:4px}'; document.head.appendChild(st); }
  function tudo() { ajustarLogin(); ajustarCadastro(); embrulharCadastro(); botaoGoogle(); }
  const iniciar = () => { tudo(); confirmarPeloLink(); voltaDoGoogle(); setTimeout(tudo, 800); setTimeout(tudo, 2500); };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', iniciar) : iniciar();
})();
