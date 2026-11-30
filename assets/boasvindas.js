/* LegislaGov — boas-vindas do AMBIENTE DE TESTE (camara 'teste' ou demonstração sem servidor).
   Aparece quando a pessoa entra no painel; fecha com o botão, Esc ou clicando fora.
   "Não mostrar de novo" fica guardado neste aparelho. window.lgBoasVindas() abre de novo. */
(function () {
  'use strict';
  const NAO = 'lg_bv_teste_nao', VISTO = 'lg_bv_teste_visto';
  const ehTeste = () => { const S = window.LG_SYNC; return !S || !S.ativo || S.camara === 'teste'; };
  const ls = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch (e) { return null; } };
  const ss = (k, v) => { try { return v === undefined ? sessionStorage.getItem(k) : sessionStorage.setItem(k, v); } catch (e) { return null; } };
  const logado = () => { const a = document.getElementById('auth-screen'); return !a || a.offsetParent === null || getComputedStyle(a).display === 'none'; };

  const CSS = `
#lgbv-fundo{position:fixed;inset:0;z-index:99990;background:rgba(4,12,24,.62);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:16px;animation:lgbvF .25s ease}
#lgbv{width:min(720px,100%);max-height:calc(100dvh - 32px);overflow:auto;border-radius:24px;background:#fff;color:#10233a;box-shadow:0 30px 90px rgba(0,0,0,.45);font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;animation:lgbvS .35s cubic-bezier(.2,.9,.3,1.2)}
#lgbv .topo{position:relative;padding:30px 32px 26px;color:#fff;background:radial-gradient(120% 140% at 100% 0%,#0fb5ef 0%,#0a5ea8 38%,#0b2341 78%);overflow:hidden;border-radius:24px 24px 0 0}
#lgbv .topo:before,#lgbv .topo:after{content:"";position:absolute;border-radius:50%;border:2px solid rgba(255,255,255,.12)}
#lgbv .topo:before{width:280px;height:280px;right:-90px;top:-120px}#lgbv .topo:after{width:180px;height:180px;right:40px;top:60px;border-color:rgba(255,255,255,.08)}
#lgbv .marcas{display:flex;align-items:center;gap:12px;position:relative;z-index:1}
#lgbv .marcas img{height:34px;width:auto}#lgbv .marcas .x{opacity:.6;font-weight:300}
#lgbv .selo{display:inline-flex;align-items:center;gap:8px;margin-top:20px;background:#ffd54f;color:#3b2a00;font-weight:800;font-size:.75rem;letter-spacing:.12em;padding:6px 12px;border-radius:999px;position:relative;z-index:1}
#lgbv .selo i{width:8px;height:8px;border-radius:50%;background:#c77800;animation:lgbvP 1.4s infinite}
#lgbv h2{font-size:1.9rem;line-height:1.15;margin:12px 0 6px;font-weight:800;position:relative;z-index:1;color:#fff}
#lgbv .topo p{margin:0;font-size:1.02rem;opacity:.92;max-width:520px;position:relative;z-index:1}
#lgbv .corpo{padding:22px 32px 8px}
#lgbv .dicas{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
#lgbv .dica{background:#f3f8fd;border:1px solid #dcebf7;border-radius:16px;padding:14px}
#lgbv .dica b{display:block;font-size:.95rem;margin:6px 0 2px}#lgbv .dica span{font-size:.85rem;color:#4b6178;line-height:1.4}#lgbv .dica .ic{font-size:1.5rem}
#lgbv .sob{display:flex;gap:14px;align-items:center;margin-top:16px;padding:16px;border-radius:16px;background:linear-gradient(90deg,#eef9ff,#f6f1ff);border:1px solid #dfe9f5}
#lgbv .sob .ic{font-size:2rem}#lgbv .sob b{display:block;font-size:1rem}#lgbv .sob span{font-size:.88rem;color:#3f566d;line-height:1.45}
#lgbv .rod{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:16px 32px 24px}
#lgbv .rod label{display:flex;align-items:center;gap:8px;font-size:.85rem;color:#5b7086;cursor:pointer;margin-right:auto}
#lgbv .rod input{width:17px;height:17px;accent-color:#0a7cc4}
#lgbv .ok{border:0;border-radius:14px;padding:13px 26px;font-weight:800;font-size:1rem;color:#fff;background:linear-gradient(90deg,#0a7cc4,#0fb5ef);cursor:pointer;box-shadow:0 8px 20px rgba(15,140,220,.35)}
#lgbv .ok:hover{filter:brightness(1.06)}#lgbv .fechar{position:absolute;right:14px;top:12px;z-index:2;border:0;background:rgba(255,255,255,.16);color:#fff;width:34px;height:34px;border-radius:50%;font-size:1.2rem;cursor:pointer}
@keyframes lgbvF{from{opacity:0}}@keyframes lgbvS{from{opacity:0;transform:translateY(18px) scale(.97)}}@keyframes lgbvP{50%{opacity:.25}}
@media(max-width:640px){#lgbv .dicas{grid-template-columns:1fr}#lgbv .topo{padding:24px 20px 20px}#lgbv h2{font-size:1.5rem}#lgbv .corpo{padding:18px 20px 4px}#lgbv .rod{padding:14px 20px 20px}#lgbv .ok{width:100%}}
@media(max-height:700px){#lgbv .topo{padding-top:20px;padding-bottom:18px}#lgbv h2{font-size:1.5rem}#lgbv .dica{padding:10px}#lgbv .selo{margin-top:12px}}`;

  function abrir() {
    if (document.getElementById('lgbv-fundo')) return;
    if (!document.getElementById('lgbv-css')) { const st = document.createElement('style'); st.id = 'lgbv-css'; st.textContent = CSS; document.head.appendChild(st); }
    const base = /\/painel\//.test(location.pathname) ? '' : 'painel/';
    const f = document.createElement('div'); f.id = 'lgbv-fundo';
    f.innerHTML = `<div id="lgbv" role="dialog" aria-modal="true" aria-labelledby="lgbv-t">
      <div class="topo"><button class="fechar" type="button" aria-label="Fechar">×</button>
        <div class="marcas"><img src="${base}logo-legislagov.png" alt="LegislaGov" onerror="this.style.display='none'"><span class="x">por</span><img src="https://grsoftware.com.br/gr-emblema.webp" alt="GR Software" onerror="this.style.display='none'"></div>
        <span class="selo"><i></i>AMBIENTE DE TESTE</span>
        <h2 id="lgbv-t">Bem-vindo ao LegislaGov!</h2>
        <p>O sistema da GR Software feito para Câmaras Municipais: protocolo, sessões e votação, documentos, transparência e site — tudo num lugar só.</p></div>
      <div class="corpo"><div class="dicas">
        <div class="dica"><div class="ic">🧪</div><b>Pode mexer à vontade</b><span>Aqui é tudo de teste. Nada vale como documento oficial.</span></div>
        <div class="dica"><div class="ic">🧭</div><b>Comece pelo menu</b><span>Protocole uma matéria, monte a pauta e faça uma votação.</span></div>
        <div class="dica"><div class="ic">📱</div><b>No celular também</b><span>Os vereadores votam e acompanham tudo pelo celular.</span></div></div>
        <div class="sob"><div class="ic">🛠️</div><div><b>Do jeito da sua Câmara</b><span>Criado por quem vive o dia a dia da administração pública. O LegislaGov é ajustado ao Regimento, aos fluxos e aos documentos de cada Câmara.</span></div></div></div>
      <div class="rod"><label><input type="checkbox" id="lgbv-nao"> Não mostrar de novo</label><button class="ok" type="button">Começar a explorar</button></div></div>`;
    const fechar = () => { if (f.querySelector('#lgbv-nao').checked) ls(NAO, '1'); f.remove(); document.removeEventListener('keydown', esc); };
    const esc = e => { if (e.key === 'Escape') fechar(); };
    f.addEventListener('click', e => { if (e.target === f) fechar(); });
    f.querySelector('.fechar').onclick = fechar; f.querySelector('.ok').onclick = fechar;
    document.addEventListener('keydown', esc);
    document.body.appendChild(f); setTimeout(() => f.querySelector('.ok').focus(), 50);
  }
  window.lgBoasVindas = abrir;

  let tent = 0;
  const vigia = setInterval(() => {
    if (++tent > 600) return clearInterval(vigia);   // 10 minutos esperando o login
    if (!ehTeste() || ls(NAO) || ss(VISTO)) return clearInterval(vigia);
    if (!logado() || document.querySelector('.modal.open,[aria-modal="true"]:not(#lgbv)')) return;
    clearInterval(vigia); ss(VISTO, '1'); setTimeout(abrir, 700);
  }, 1000);
})();
