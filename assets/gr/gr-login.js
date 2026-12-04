/* GR Software — tela de login com o banner da GR à direita.
   GRLogin({ alvo: '#tela-de-login', sistema: 'LegislaGov', frase: '...', selo: '#onde-por-o-selo', banner: '<html próprio do banner>' })
   - alvo: o elemento da tela de login; enquanto ele estiver visível, <html> ganha a classe grl-on e o banner aparece.
   - selo: onde colocar o selo "Conexão segura" (pode ser recriado pela página: o selo volta sozinho).
   Cada sistema ajusta o próprio formulário com html.grl-on (o banner ocupa a largura var(--grl-w) à direita). */
(function () {
  const SIS = [['LegislaGov', '#22b8e6'], ['GR Restaurante', '#e53935'], ['GR Açougue', '#f0b000'], ['GR Rural', '#3fae4f'], ['GR Clínica', '#7a4fd6'], ['GR Central', '#19e3d0']];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CADEADO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="10.5" width="16" height="10" rx="2.2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>';

  function selo() {
    if (location.protocol !== 'https:') return '';
    const host = location.hostname.split('.').slice(-3).join('.');
    return `<div class="grl-selo"><span class="grl-cad">${CADEADO}Conexão segura · certificado SSL</span>
      <a href="https://transparencyreport.google.com/safe-browsing/search?url=${encodeURIComponent(host)}" target="_blank" rel="noopener">Ver a análise do Google para este site</a></div>`;
  }

  window.GRLogin = function (o) {
    o = o || {};
    if (document.getElementById('grl-banner')) return;
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/_gr/gr-login.css?v=2'; document.head.appendChild(css);
    const ban = document.createElement('aside'); ban.id = 'grl-banner'; ban.className = 'grl-banner'; ban.setAttribute('aria-hidden', 'true');
    ban.innerHTML = `<div class="grl-meio"><img class="grl-emb" src="/_gr/gr-emblema.webp" alt="" width="560" height="349" decoding="async">
      <p class="grl-marca">GR SOFTWARE</p><p class="grl-frase">${esc(o.frase || 'Sistemas que trabalham do jeito que você trabalha.')}</p>
      <ul class="grl-sis">${SIS.map(([n, c]) => `<li style="--c:${c}" class="${n === o.sistema ? 'este' : ''}">${esc(n)}</li>`).join('')}</ul></div>
      <p class="grl-pe">grsoftware.com.br</p>`;
    if (o.banner) { ban.classList.add('grl-proprio'); if (o.bannerClasse) ban.classList.add(o.bannerClasse); ban.innerHTML = o.banner; }   // sistema com arte própria (ex.: LegislaGov)
    const pronto = () => document.body.appendChild(ban);
    document.body ? pronto() : document.addEventListener('DOMContentLoaded', pronto);

    const alvo = () => typeof o.alvo === 'function' ? o.alvo() : document.querySelector(o.alvo);
    const visivel = el => !!el && el.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    let ant = null;
    function conferir() {
      const el = alvo(); const on = visivel(el);
      if (on !== ant) { document.documentElement.classList.toggle('grl-on', on); ant = on; }
      if (on) {
        const z = parseInt(getComputedStyle(el).zIndex, 10), zz = isNaN(z) ? '' : String(z + 1); if (ban.style.zIndex !== zz) ban.style.zIndex = zz;
        if (o.selo) { const s = document.querySelector(o.selo); if (s && !s.querySelector('.grl-selo')) s.insertAdjacentHTML(o.seloOnde || 'beforeend', selo()); }
        if (o.depois) try { o.depois(el); } catch (e) { }
      }
    }
    let t = null; const agendar = () => { if (!t) t = requestAnimationFrame(() => { t = null; conferir(); }); };
    const iniciar = () => { new MutationObserver(agendar).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] }); conferir(); setInterval(conferir, 1500); };
    document.body ? iniciar() : document.addEventListener('DOMContentLoaded', iniciar);
  };
  window.GRLogin.selo = selo;
})();
