// Medição da tela visível do painel (roda dentro da página). Devolve números reais, sem estimativa.
(() => {
  const vis = e => { if (!e.getClientRects().length) return false; const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0) return false;
    const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const mix = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  function fundo(e) {   // cor de fundo efetiva (pilha de fundos); imagens/gradientes contam como "desconhecido"
    const pilha = []; let x = e;
    while (x && x.nodeType === 1) { const s = getComputedStyle(x); if (s.backgroundImage && s.backgroundImage !== 'none') return null;   // imagem ou degradê: não dá para medir
      const c = parse(s.backgroundColor); if (c && c.a > 0) { pilha.push(c); if (c.a >= 1) break; } x = x.parentElement; }
    let base = { r: 255, g: 255, b: 255, a: 1 }; for (let i = pilha.length - 1; i >= 0; i--) base = mix(pilha[i], base); return base;
  }
  const razao = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
  const tamanhos = {}, familias = {}, pequenos = [], contraste = [], fora = [];
  let textos = 0, inline = 0;
  const W = innerWidth;
  for (const e of document.querySelectorAll('body *')) {
    if (!vis(e)) continue;
    if (e.hasAttribute('style') && e.getAttribute('style').trim()) inline++;
    const r = e.getBoundingClientRect();
    if (r.right > W + 1 && getComputedStyle(e).position !== 'fixed') { let p = e.parentElement, cortado = false; while (p) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') { cortado = true; break; } p = p.parentElement; } if (!cortado) fora.push((e.tagName + '.' + [...e.classList].slice(0, 2).join('.')).slice(0, 60)); }
    const tem = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 1);
    if (!tem) continue;
    textos++;
    const s = getComputedStyle(e), fs = parseFloat(s.fontSize);
    tamanhos[s.fontSize] = (tamanhos[s.fontSize] || 0) + 1;
    const fam = s.fontFamily.split(',')[0].replace(/["']/g, '').trim(); familias[fam] = (familias[fam] || 0) + 1;
    const txt = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ').slice(0, 40);
    if (fs < 12) pequenos.push(`${fs}px "${txt}"`);
    const fg = parse(s.color), bg = fundo(e);
    if (fg && bg) { const c = fg.a < 1 ? mix(fg, bg) : fg; const k = razao(c, bg), grande = fs >= 24 || (fs >= 18.66 && +s.fontWeight >= 700);
      if (k < (grande ? 3 : 4.5)) contraste.push(`${k.toFixed(2)} ${fs}px "${txt}"`); }
  }
  const ctrls = [...document.querySelectorAll('input,select,textarea,[contenteditable=true]')].filter(e => vis(e) && e.type !== 'hidden');
  const nomeAcessivel = e => { if (e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.getAttribute('title')) return true;
    if (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`)) return true; if (e.closest('label')) return true; return false; };
  const livres = ctrls.filter(e => (e.tagName === 'TEXTAREA' || e.isContentEditable || (e.tagName === 'INPUT' && ['text', 'search', '', 'email', 'tel', 'url'].includes(e.type))) && !e.getAttribute('list'));
  const semNome = ctrls.filter(e => !nomeAcessivel(e)).map(e => `${e.tagName.toLowerCase()}${e.type ? '[' + e.type + ']' : ''}${e.placeholder ? ' "' + e.placeholder.slice(0, 25) + '"' : ''}`);
  const botoes = [...document.querySelectorAll('button,[role=button],a[href]')].filter(vis);
  const botoesSemNome = botoes.filter(b => !(b.textContent.trim() || b.getAttribute('aria-label') || b.getAttribute('title') || b.getAttribute('aria-labelledby') || b.querySelector('img[alt]:not([alt=""])'))).map(b => (b.tagName + '.' + [...b.classList].slice(0, 2).join('.')).slice(0, 50));
  const svgs = [...document.querySelectorAll('svg')].filter(vis);
  const iconeTam = {}; svgs.forEach(s => { const r = s.getBoundingClientRect(); const k = Math.round(r.width) + 'x' + Math.round(r.height); iconeTam[k] = (iconeTam[k] || 0) + 1; });
  const traco = {}; svgs.forEach(s => { const w = s.getAttribute('stroke-width') || getComputedStyle(s).strokeWidth; traco[w] = (traco[w] || 0) + 1; });
  const emoji = botoes.filter(b => /\p{Extended_Pictographic}/u.test(b.textContent)).length;
  const formularios = [...document.querySelectorAll('form')].filter(vis).length;
  return {
    textos, tamanhos, familias, pequenos: pequenos.length, exPequenos: pequenos.slice(0, 6), contraste: contraste.length, exContraste: contraste.slice(0, 8),
    inline, campos: ctrls.length, livres: livres.length, semNome: semNome.length, exSemNome: semNome.slice(0, 6), botoes: botoes.length, botoesSemNome: botoesSemNome.length,
    exBotoesSemNome: botoesSemNome.slice(0, 6), svgs: svgs.length, iconeTam, traco, emoji, formularios,
    foraDaTela: fora.length, exFora: fora.slice(0, 5), rolagemHorizontal: document.documentElement.scrollWidth > innerWidth + 1
  };
})()
