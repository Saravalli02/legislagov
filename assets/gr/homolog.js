/* GR Software — faixa da HOMOLOGAÇÃO (24/12/2026). Só aparece em homolog.*: ambiente, ramo e commit em uso.
   Na produção não faz nada (nem consulta o servidor). */
(function () {
  if (!/^homolog\./.test(location.hostname) && !/[?&]homolog=1/.test(location.search)) return;
  if (window.__grHomolog) return; window.__grHomolog = 1;
  const por = (v) => { const d = document.createElement('div'); d.id = 'gr-homolog'; d.setAttribute('role', 'status');
    d.innerHTML = '<b>Homologação</b><span>dados fictícios · não é produção</span>' + (v ? `<span>ramo ${v.ramo} · commit ${v.commit} · ${v.data}</span>` : '');
    const s = document.createElement('style'); s.textContent = '#gr-homolog{position:fixed;left:8px;bottom:8px;z-index:2147483000;display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;max-width:calc(100vw - 16px);padding:6px 12px;border-radius:9px;background:#7a2e0e;color:#fff;font:600 12px/1.35 Inter,system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.25);pointer-events:none}#gr-homolog b{font-weight:800;letter-spacing:.01em}#gr-homolog span{font-weight:500;opacity:.95}@media print{#gr-homolog{display:none}}';
    document.head.appendChild(s); (document.body || document.documentElement).appendChild(d); };
  const ir = () => fetch('/_homolog/versao', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : null).catch(() => null).then(v => por(v && v.commit ? v : null));
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', ir) : ir();
})();
