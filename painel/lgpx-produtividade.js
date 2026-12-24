/* =====================================================================
   LegislaGov — PRODUTIVIDADE (dezembro de 2026)
   · Bloqueio por inatividade: depois de X minutos parado, a tela pede a senha de novo
     (cada pessoa escolhe o tempo em Minha conta; padrão 15 minutos).
   · Código de barras (Code 128) e etiqueta do protocolo: número, data, assunto, quem apresentou,
     quem protocolou, código de barras, QR para conferência e espaço para assinatura.
   · Guia de recebimento em lote: vários protocolos numa folha, com assinatura de quem recebe.
   · Ementas prontas: lista por tipo de documento, para escolher em vez de digitar.
   · Parecidos: enquanto digita o assunto, mostra matérias e protocolos com texto semelhante.
   Nada aqui muda numeração, prazos, regras de tramitação ou permissões.
   ===================================================================== */
(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ler = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const UI = () => window.lgtUI;
  const aviso = (m, t, ti) => UI() ? UI().aviso(m, t, ti) : alert(m);
  const eu = () => { try { return typeof usuarioAtual !== 'undefined' ? usuarioAtual : null; } catch (e) { return null; } };
  const municipio = () => { try { return (typeof municipioAtual !== 'undefined' && municipioAtual) ? municipioAtual.replace(/\s[—-]\s[A-Z]{2}$/, '') : 'Neves Paulista'; } catch (e) { return 'Neves Paulista'; } };
  const quando = iso => { if (!iso) return '—'; const d = new Date(iso); return isNaN(d) ? '—' : d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
  const semAcento = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  /* ================= Code 128 (conjunto B) ================= */
  const C128 = ['212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313', '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111', '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412', '211214', '211232', '2331112'];
  function code128(texto) {
    const t = semAcento(texto).replace(/[^\x20-\x7e]/g, '');
    const vals = [104]; for (const ch of t) vals.push(ch.charCodeAt(0) - 32);
    let soma = 104; for (let i = 1; i < vals.length; i++) soma += i * vals[i];
    vals.push(soma % 103, 106);
    return { texto: t, larguras: vals.map(v => C128[v]).join('') };
  }
  // SVG com 10 módulos de margem de cada lado (zona de silêncio)
  window.lgpxBarras = function (texto, alturaPx, comTexto = true, modulo = 1.5) {
    const { texto: t, larguras } = code128(texto); let x = 10, d = '';
    for (let i = 0; i < larguras.length; i++) { const w = +larguras[i]; if (i % 2 === 0) d += `M${x} 0h${w}v10h-${w}z`; x += w; }
    const W = x + 10, svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} 10" preserveAspectRatio="none" width="${(W * modulo).toFixed(1)}" height="${alturaPx || 40}" role="img" aria-label="Código de barras ${esc(t)}" shape-rendering="crispEdges"><rect width="${W}" height="10" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
    return comTexto ? `<span style="display:inline-block;text-align:center;line-height:1">${svg}<br><small style="font:10px Arial;letter-spacing:.5px">${esc(t)}</small></span>` : svg;
  };
  window.lgpxCode128 = code128;

  /* ================= janela de impressão ================= */
  function imprimir(titulo, corpo, pagina) {
    const w = window.open('', '_blank'); if (!w) { aviso('Permita janelas deste site para imprimir.', 'erro'); return; }
    w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>
      @page{${pagina || 'size:A4;margin:14mm'}}
      body{font:12px/1.4 Arial,Helvetica,sans-serif;color:#111;margin:0}
      h1{font-size:15px;margin:0}.p{color:#444;font-size:11px}
      table{width:100%;border-collapse:collapse;margin-top:10px}td,th{border:1px solid #888;padding:5px 6px;text-align:left;vertical-align:top;font-size:11px}th{background:#eee}
      .eti{width:96mm;height:46mm;box-sizing:border-box;padding:3mm 4mm;border:1px dashed #bbb;display:grid;grid-template-columns:1fr 22mm;gap:2mm;page-break-inside:avoid;overflow:hidden}
      .eti>div>b{font-size:13px}.eti small b{font-size:inherit}.eti .num{font-size:17px;font-weight:700}.eti small{display:block;color:#333;font-size:9px;line-height:1.25}
      .eti .ass{border-top:1px solid #111;margin-top:1.5mm;padding-top:1mm;font-size:8.5px;text-align:center}
      .eti svg.qr{width:22mm;height:22mm}.bar{margin-top:1mm}
      .ass2{margin-top:40px;display:flex;gap:40px}.ass2 div{flex:1;border-top:1px solid #111;text-align:center;padding-top:4px;font-size:11px}
      @media print{button{display:none}.eti{border:0}}</style></head><body>${corpo}<p style="margin:10px"><button onclick="print()">Imprimir</button></p></body></html>`);
    w.document.close(); setTimeout(() => { try { w.print(); } catch (e) { } }, 450);
  }

  /* ================= etiqueta do protocolo ================= */
  const regs = () => ler('lgv9_numeracao_v1', []).filter(x => x && x.id);
  window.lgprEtiqueta = async function (id, copias) {
    const r = regs().find(x => x.id === id); if (!r) { aviso('Protocolo não encontrado.', 'erro'); return; }
    let codigo = '';
    try { if (window.lgprCodigo) codigo = (await lgprCodigo(id)).codigo || ''; } catch (e) { }
    const url = codigo ? location.origin + '/conferir.html?c=' + encodeURIComponent(codigo) : '';
    const qr = url && window.LGQR ? LGQR.svg(url, 90).replace('<svg ', '<svg class="qr" ') : '';
    const n = Math.max(1, Math.min(10, +copias || 1));
    const uma = `<div class="eti"><div>
        <b>Câmara Municipal de ${esc(municipio())}</b>
        <div class="num">${esc(r.type)} ${esc(r.number)}</div>
        <small>${esc(quando(r.registradoEm || r.createdAt))} · por ${esc(r.user || '—')}</small>
        <small><b>Assunto:</b> ${esc(String(r.subject || '').slice(0, 110))}</small>
        <small><b>Apresentado por:</b> ${esc(r.pessoa || r.from || '—')}</small>
        <div class="bar">${lgpxBarras(`${r.type.slice(0, 3).toUpperCase()} ${r.number}`, 30, true, 1.3)}</div>
        <div class="ass">Recebido por (assinatura)</div>
      </div><div>${qr}${codigo ? `<small style="text-align:center">${esc(codigo)}</small>` : ''}</div></div>`;
    imprimir('Etiqueta ' + r.type + ' ' + r.number, Array(n).fill(uma).join(''), 'size:100mm 50mm;margin:2mm');
    try { window.registrarLog && registrarLog('Etiqueta de protocolo impressa', r.type + ' ' + r.number); } catch (e) { }
  };

  /* ================= guia de recebimento em lote ================= */
  window.lgprGuia = function () {
    const l = regs().filter(r => ['registrado', 'encaminhado'].includes(r.status)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const setores = [...new Set(l.map(r => r.to).filter(Boolean))].sort();
    UI().abrirModal(`<form class="lgt-form lgpr-form" id="lgpx-guia" novalidate>
      <div class="lgt-modal-cab"><h2 id="lgt-modal-t">Guia de recebimento em lote</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgt-campos lgpr-campos">
        <p class="lgt-p">Escolha os protocolos que vão juntos. A guia sai com os dados de cada um e a linha de assinatura de quem recebe, como confirmação além do recebimento no sistema.</p>
        <label>Setor que vai receber<select name="setor"><option value="">Todos os setores</option>${setores.map(s => `<option>${esc(s)}</option>`).join('')}</select></label>
        <div class="lgpx-lista" id="lgpx-guia-l"></div>
        <p class="lgpr-erro" id="lgpx-guia-e" role="alert"></p>
      </div>
      <div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="submit" class="lgt-btn primario">Imprimir guia</button></div></form>`);
    const f = $('#lgpx-guia');
    const desenhar = () => {
      const s = f.setor.value; const vis = l.filter(r => !s || r.to === s);
      $('#lgpx-guia-l').innerHTML = vis.length ? `<label class="lgpx-todos"><input type="checkbox" id="lgpx-guia-t" checked> Marcar todos (${vis.length})</label>` + vis.map(r => `<label class="lgpx-item"><input type="checkbox" name="g" value="${esc(r.id)}" checked><span><b>${esc(r.type)} ${esc(r.number)}</b> ${esc(r.subject)}<small>${esc(r.pessoa || r.from || '')} → ${esc(r.to || '')} · ${esc(quando(r.createdAt))}</small></span></label>`).join('') : '<p class="lgpr-dica">Nenhum protocolo em andamento para este setor.</p>';
      const t = $('#lgpx-guia-t'); if (t) t.onchange = () => f.querySelectorAll('input[name=g]').forEach(c => c.checked = t.checked);
    };
    f.setor.onchange = desenhar; desenhar();
    f.onsubmit = e => {
      e.preventDefault();
      const ids = [...f.querySelectorAll('input[name=g]:checked')].map(c => c.value);
      if (!ids.length) { $('#lgpx-guia-e').textContent = 'Marque pelo menos um protocolo.'; return; }
      const sel = l.filter(r => ids.includes(r.id)), agora = new Date().toISOString(), nome = (eu() && (eu().nome || eu().usuario)) || '';
      const numGuia = 'G' + agora.slice(2, 10).replace(/-/g, '') + agora.slice(11, 16).replace(':', '');
      imprimir('Guia de recebimento ' + numGuia, `<div style="padding:4mm">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111;padding-bottom:6px">
          <div><h1>Câmara Municipal de ${esc(municipio())}</h1><div class="p">Guia de recebimento de protocolos · emitida em ${esc(quando(agora))} por ${esc(nome)}</div>
          <div class="p">Remetente: ${esc((eu() && (eu().cargo || eu().setor)) || 'Protocolo')} · Destinatário: ${esc(f.setor.value || 'vários setores')}</div></div>
          <div style="text-align:right"><b>Guia ${esc(numGuia)}</b><br>${lgpxBarras(numGuia, 34)}</div></div>
        <table><thead><tr><th>#</th><th>Protocolo</th><th>Data</th><th>Assunto</th><th>De</th><th>Para</th><th>Código</th></tr></thead><tbody>
        ${sel.map((r, i) => `<tr><td>${i + 1}</td><td><b>${esc(r.type)} ${esc(r.number)}</b></td><td>${esc(quando(r.registradoEm || r.createdAt))}</td><td>${esc(r.subject)}</td><td>${esc(r.pessoa || r.from || '')}</td><td>${esc(r.to || '')}${r.toPessoa ? ' — ' + esc(r.toPessoa) : ''}</td><td style="width:42mm">${lgpxBarras(r.type.slice(0, 3).toUpperCase() + ' ' + r.number, 26, false, 1.2)}</td></tr>`).join('')}
        </tbody></table>
        <p class="p">Total: ${sel.length} protocolo(s). O recebimento eletrônico continua sendo feito no sistema, em "Marcar como recebido".</p>
        <div class="ass2"><div>Entregue por</div><div>Recebido por (nome, data e hora)</div></div></div>`);
      try { window.registrarLog && registrarLog('Guia de recebimento emitida', numGuia + ': ' + sel.map(r => r.type + ' ' + r.number).join(', ')); } catch (x) { }
    };
  };

  /* ================= ementas prontas ================= */
  const EM = 'lgpx_ementas_v1';
  const EMENTAS_BASE = [
    { tipo: 'Requerimento', texto: 'Requer informações ao Poder Executivo sobre ' },
    { tipo: 'Indicação', texto: 'Indica ao Poder Executivo a necessidade de ' },
    { tipo: 'Moção', texto: 'Moção de aplauso a ' },
    { tipo: 'Moção', texto: 'Moção de pesar pelo falecimento de ' },
    { tipo: 'Projeto de Lei', texto: 'Dispõe sobre a denominação de via pública ' },
    { tipo: 'Projeto de Lei', texto: 'Declara de utilidade pública a entidade ' },
    { tipo: 'Ofício', texto: 'Encaminha resposta ao requerimento nº ' },
    { tipo: 'Documento recebido', texto: 'Pedido de cópia de documento: ' },
  ];
  const ementas = () => { const l = ler(EM, null); return Array.isArray(l) ? l : EMENTAS_BASE; };
  const gravarEm = l => { try { localStorage.setItem(EM, JSON.stringify(l)); return true; } catch (e) { aviso('Não foi possível gravar.', 'erro'); return false; } };
  // abre a lista de ementas do tipo escolhido; ao escolher, preenche o campo e põe o cursor no fim
  window.lgpxEmentas = function (campo, tipo) {
    const alvo = typeof campo === 'string' ? $(campo) : campo; if (!alvo) return;
    let pop = $('#lgpx-em'); if (pop) pop.remove();
    const doTipo = ementas().map((e, i) => ({ ...e, i })).filter(e => !tipo || e.tipo === tipo || !e.tipo);
    const outros = ementas().map((e, i) => ({ ...e, i })).filter(e => tipo && e.tipo && e.tipo !== tipo);
    pop = document.createElement('div'); pop.id = 'lgpx-em'; pop.className = 'lgpx-em'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Ementas prontas');
    const item = e => `<li><button type="button" data-i="${e.i}"><b>${esc(e.texto)}</b>${e.tipo ? `<small>${esc(e.tipo)}</small>` : ''}</button><button type="button" class="lgpx-em-x" data-x="${e.i}" aria-label="Tirar esta ementa da lista" title="Tirar da lista">×</button></li>`;
    pop.innerHTML = `<div class="lgpx-em-cab"><b>Ementas prontas${tipo ? ' — ' + esc(tipo) : ''}</b><button type="button" class="lgt-x" aria-label="Fechar">×</button></div>
      <ul>${doTipo.map(item).join('') || '<li class="lgpr-dica">Nenhuma ementa pronta para este tipo.</li>'}</ul>
      ${outros.length ? `<details><summary>Outros tipos (${outros.length})</summary><ul>${outros.map(item).join('')}</ul></details>` : ''}
      <div class="lgpx-em-nova"><input type="text" maxlength="200" placeholder="Nova ementa pronta" aria-label="Nova ementa pronta" value="${esc(alvo.value || '')}"><button type="button" class="lgt-mini">Guardar</button></div>`;
    alvo.insertAdjacentElement('afterend', pop);
    pop.querySelector('.lgt-x').onclick = () => pop.remove();
    pop.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { const e = ementas()[+b.dataset.i]; alvo.value = e.texto; alvo.dispatchEvent(new Event('input', { bubbles: true })); pop.remove(); alvo.focus(); try { alvo.setSelectionRange(alvo.value.length, alvo.value.length); } catch (x) { } });
    pop.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { const l = ementas().slice(); const e = l[+b.dataset.x]; UI().confirmar(`Tirar “${e.texto}” das ementas prontas?`, () => { l.splice(+b.dataset.x, 1); gravarEm(l); lgpxEmentas(alvo, tipo); }); });
    const nova = pop.querySelector('.lgpx-em-nova input');
    pop.querySelector('.lgpx-em-nova button').onclick = () => { const t = nova.value.trim(); if (t.length < 5) { aviso('Escreva a ementa (pelo menos 5 letras).', 'erro'); return; } const l = ementas().slice(); if (l.some(e => e.texto === t && e.tipo === (tipo || ''))) { aviso('Essa ementa já está na lista.', 'erro'); return; } l.push({ tipo: tipo || '', texto: t }); if (gravarEm(l)) { aviso('Ementa guardada na lista.'); lgpxEmentas(alvo, tipo); } };
    pop.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); pop.remove(); alvo.focus(); } });
    (pop.querySelector('[data-i]') || nova).focus();
  };

  /* ================= textos parecidos ================= */
  const PARADAS = new Set('para pela pelo pelos pelas como sobre entre desde contra mais menos este esta isso essa esse aquele aquela qual quais seus suas dele dela deles delas com sem nos nas dos das uma umas uns que por municipio municipal poder executivo camara vereador vereadora senhor senhora outras outros providencias dispoe institui autoriza requer indica'.split(' '));
  const raiz = w => w.replace(/(oes|aes|ais|eis|ois|ns|s)$/, '').replace(/(cao|coes)$/, 'c').slice(0, 7);
  const palavras = s => new Set(semAcento(String(s || '').toLowerCase()).split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !PARADAS.has(w)).map(raiz));
  function parecido(a, b) { if (!a.size || !b.size) return 0; let c = 0; a.forEach(w => { if (b.has(w)) c++; }); return c / Math.min(a.size, b.size) * (2 * c / (a.size + b.size)) ** .5; }
  window.lgpxParecidas = function (texto, limite = 4, ignorarId) {
    const a = palavras(texto); if (a.size < 2) return [];
    const fontes = [];
    try { (typeof protocolos !== 'undefined' ? protocolos : []).forEach(p => { if (p && p.id !== ignorarId && p.ementa) fontes.push({ id: p.id, rotulo: p.numero || p.full || 'Matéria', texto: p.ementa, autor: p.autor, abrir: `abrirDetalheCam&&abrirDetalheCam('${p.id}')`, tipo: 'materia' }); }); } catch (e) { }
    regs().forEach(r => { if (r.id !== ignorarId && r.subject && !/^\(/.test(r.subject)) fontes.push({ id: r.id, rotulo: r.type + ' ' + r.number, texto: r.subject, autor: r.pessoa || r.user, abrir: `lgprVer('${r.id}',true)`, tipo: 'protocolo' }); });
    return fontes.map(f => ({ ...f, nota: parecido(a, palavras(f.texto)) })).filter(f => f.nota >= .5).sort((x, y) => y.nota - x.nota).slice(0, limite);
  };
  // liga o aviso de parecidos a um campo de texto; a caixa aparece logo abaixo do campo
  window.lgpxLigarParecidas = function (campo, ignorarId) {
    const el = typeof campo === 'string' ? $(campo) : campo; if (!el || el.__lgpx) return; el.__lgpx = true;
    const box = document.createElement('div'); box.className = 'lgpx-par'; box.setAttribute('aria-live', 'polite'); box.hidden = true; el.insertAdjacentElement('afterend', box);
    let t = 0;
    el.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => {
      const l = lgpxParecidas(el.value, 4, ignorarId);
      box.hidden = !l.length;
      box.innerHTML = l.length ? `<b>Há ${l.length === 1 ? 'um texto parecido' : l.length + ' textos parecidos'} já cadastrado${l.length === 1 ? '' : 's'}:</b><ul>${l.map(x => `<li><span>${esc(x.rotulo)}</span> ${esc(String(x.texto).slice(0, 140))}${x.autor ? ` <small>${esc(x.autor)}</small>` : ''}</li>`).join('')}</ul><small>Só um aviso: confira se não é o mesmo pedido. Você pode continuar normalmente.</small>` : '';
    }, 450); });
  };

  /* ================= rascunho do formulário (recupera o que foi digitado se a página recarregar) ================= */
  window.lgpxRascunho = function (form, chave) {
    const k = 'lgv31_rasc_' + chave; if (!form) return;
    const campos = [...form.querySelectorAll('input[type=text],input:not([type]),textarea')].filter(c => c.name);
    const salvo = ler(k, null);
    if (salvo && salvo.t && Date.now() - salvo.t < 3 * 864e5 && campos.every(c => !c.value) && Object.values(salvo.v || {}).some(Boolean)) {
      const p = document.createElement('p'); p.className = 'lgpx-rasc';
      p.innerHTML = `Há um texto que você digitou em ${esc(quando(new Date(salvo.t).toISOString()))} e não foi salvo. <button type="button" class="lgt-mini">Recuperar</button> <button type="button" class="lgt-mini">Descartar</button>`;
      const [rec, desc] = p.querySelectorAll('button');
      rec.onclick = () => { campos.forEach(c => { if (salvo.v[c.name] != null) { c.value = salvo.v[c.name]; c.dispatchEvent(new Event('input', { bubbles: true })); } }); p.remove(); };
      desc.onclick = () => { localStorage.removeItem(k); p.remove(); };
      (form.querySelector('.lgt-campos') || form).prepend(p);
    }
    let t = 0;
    form.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { const v = {}; campos.forEach(c => v[c.name] = c.value); try { localStorage.setItem(k, JSON.stringify({ t: Date.now(), v })); } catch (e) { } }, 400); });
    return () => localStorage.removeItem(k);
  };

  /* ================= assinar um anexo de qualquer tipo (assinatura destacada .p7s) ================= */
  window.lgpxAssinarAnexo = function (id, k) {
    const r = regs().find(x => x.id === id); const a = r && (r.anexos || []).filter(x => x && x.url)[k]; if (!a) return;
    UI().abrirModal(`<form class="lgt-form" id="lgpx-aa" novalidate><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Assinar anexo</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgt-campos"><p class="lgt-p cheio"><b>${esc(a.nome)}</b><br>O arquivo não muda: a assinatura sai num arquivo à parte (<b>.p7s</b>), anexado ao protocolo. Vale para PDF, imagem, áudio, vídeo ou planilha.</p>
        <label class="cheio"><span>Assinar com</span><select name="modo"><option value="avancada">Certificado da Câmara (PIN)</option><option value="qualificada">Certificado ICP-Brasil A1 (.pfx)</option></select></label>
        <label class="lgpx-aa-pin"><span>PIN de assinatura</span><input type="password" name="pin" inputmode="numeric" maxlength="8" autocomplete="off"></label>
        <label class="lgpx-aa-pfx" hidden><span>Arquivo .pfx</span><input type="file" name="pfx" accept=".pfx,.p12"></label>
        <label class="lgpx-aa-pfx" hidden><span>Senha do certificado</span><input type="password" name="senha" autocomplete="off"></label></div>
      <p class="lgt-erro" role="alert"></p><div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="submit" class="lgt-btn primario">Assinar</button></div></form>`);
    const f = $('#lgpx-aa'), er = f.querySelector('.lgt-erro');
    f.modo.onchange = () => { const q = f.modo.value === 'qualificada'; f.querySelector('.lgpx-aa-pin').hidden = q; f.querySelectorAll('.lgpx-aa-pfx').forEach(x => x.hidden = !q); };
    const b64 = async blob => String(await new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(blob); })).split(',')[1];
    f.onsubmit = async e => {
      e.preventDefault(); er.textContent = ''; const bt = f.querySelector('[type=submit]');
      const corpo = { modo: f.modo.value };
      if (corpo.modo === 'avancada') { if (!/^\d{6,8}$/.test(f.pin.value)) { er.textContent = 'Digite o seu PIN (6 a 8 números).'; return; } corpo.pin = f.pin.value; }
      else { const fx = f.pfx.files[0]; if (!fx) { er.textContent = 'Escolha o arquivo do certificado.'; return; } corpo.pfx = await b64(fx); corpo.senhaPfx = f.senha.value; }
      bt.disabled = true; bt.textContent = 'Assinando…';
      try {
        corpo.arquivo = await b64(await (await fetch(a.url, { credentials: 'same-origin' })).blob());
        const resp = await fetch('/api/assinatura/arquivo', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-LG': '1' }, body: JSON.stringify(corpo) });
        const d = await resp.json().catch(() => ({}));
        if (!resp.ok || !d.ok) { er.textContent = d.erro || 'Não foi possível assinar.'; bt.disabled = false; bt.textContent = 'Assinar'; return; }
        const nome = a.nome + '.p7s', url = 'data:application/pkcs7-signature;base64,' + d.p7s;
        const l = regs(); const x = l.find(y => y.id === id); x.anexos = (x.anexos || []).concat([{ nome, tipo: 'application/pkcs7-signature', tamanho: Math.round(d.p7s.length * .75), url }]);
        x.andamento = (x.andamento || []).concat([{ em: new Date().toISOString(), por: (eu() && (eu().nome || eu().usuario)) || '', acao: `Anexo ${a.nome} assinado (${d.certificado}) — ${d.metodo}`, nota: 'SHA-256 ' + d.hash }]);
        localStorage.setItem('lgv9_numeracao_v1', JSON.stringify(l));
        UI().fecharModal(); aviso('Anexo assinado. A assinatura (.p7s) foi anexada ao protocolo.'); window.lgprVer && lgprVer(id);
      } catch (x) { er.textContent = 'Sem conexão com o servidor.'; bt.disabled = false; bt.textContent = 'Assinar'; }
    };
  };

  /* ================= bloqueio por inatividade ================= */
  const BLQ = 'lgv31_bloqueio_min';
  window.lgpxBloqueioMin = () => { const v = +localStorage.getItem(BLQ); return isNaN(v) || !localStorage.getItem(BLQ) ? 15 : v; };
  window.lgpxBloqueioDefinir = m => { localStorage.setItem(BLQ, String(+m || 0)); armar(); };
  let ultimo = Date.now(), travado = false, timer = 0;
  const logado = () => { try { return !!(typeof usuarioAtual !== 'undefined' && usuarioAtual); } catch (e) { return false; } };
  function armar() { clearInterval(timer); timer = setInterval(conferir, 20000); }
  function conferir() {
    const m = lgpxBloqueioMin(); if (!m || travado || !logado() || /telao\.html/.test(location.pathname)) return;
    if (Date.now() - ultimo >= m * 60000) travar();
  }
  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove'].forEach(ev => document.addEventListener(ev, () => { if (!travado) ultimo = Date.now(); }, { passive: true, capture: true }));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') conferir(); });
  function travar() {
    travado = true;
    const u = eu() || {}, foco = document.activeElement;
    const el = document.createElement('div'); el.id = 'lgpx-trava'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'lgpx-trava-t');
    el.innerHTML = `<form class="lgpx-trava-caixa" novalidate>
      <h2 id="lgpx-trava-t">Tela bloqueada</h2>
      <p>Ficou ${lgpxBloqueioMin()} minutos sem uso. Para continuar, digite a senha de <b>${esc(u.nome || u.usuario || 'sua conta')}</b>.</p>
      <label><span>Senha</span><input type="password" name="senha" autocomplete="current-password" required></label>
      <p class="lgpr-erro" role="alert"></p>
      <div class="lgpx-trava-bt"><button type="button" class="lgt-btn" data-sair>Sair</button><button type="submit" class="lgt-btn primario">Desbloquear</button></div>
      <small>O que estava aberto continua na tela depois de desbloquear. Para mudar o tempo, vá em Minha conta.</small></form>`;
    document.body.appendChild(el); document.documentElement.classList.add('lgpx-travado');
    const f = el.querySelector('form'), erro = el.querySelector('.lgpr-erro'), inp = f.senha;
    // o Tab fica preso dentro da caixa
    el.addEventListener('keydown', e => { if (e.key !== 'Tab') return; const fs = [...f.querySelectorAll('input,button')]; const i = fs.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); fs[fs.length - 1].focus(); } else if (!e.shiftKey && i === fs.length - 1) { e.preventDefault(); fs[0].focus(); } });
    setTimeout(() => inp.focus(), 30);
    el.querySelector('[data-sair]').onclick = () => { try { typeof logout === 'function' ? logout() : (window.lgSair ? lgSair() : location.reload()); } catch (e) { location.reload(); } };
    f.onsubmit = async e => {
      e.preventDefault(); erro.textContent = '';
      if (!inp.value) { erro.textContent = 'Digite a senha.'; return; }
      const bt = f.querySelector('[type=submit]'); bt.disabled = true; bt.textContent = 'Conferindo…';
      try {
        const r = await fetch('/api/conferir-senha', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-LG': '1' }, body: JSON.stringify({ senha: inp.value }) });
        const d = await r.json().catch(() => ({}));
        if (r.ok && d.ok) { travado = false; ultimo = Date.now(); el.remove(); document.documentElement.classList.remove('lgpx-travado'); try { foco && foco.focus && foco.focus(); } catch (x) { } try { window.registrarLog && registrarLog('Tela desbloqueada', 'Depois de inatividade'); } catch (x) { } return; }
        if (d.sair) { erro.textContent = d.erro || 'Por segurança, entre de novo.'; setTimeout(() => el.querySelector('[data-sair]').click(), 1800); return; }
        erro.textContent = d.erro || (r.status === 404 ? 'Esta cópia não está ligada ao servidor: saia e entre de novo.' : 'Senha incorreta.');
      } catch (x) { erro.textContent = 'Sem conexão com o servidor. Confira a internet e tente de novo.'; }
      bt.disabled = false; bt.textContent = 'Desbloquear'; inp.select();
    };
  }
  window.lgpxTravarAgora = travar;
  armar();

  /* ================= estilos (tokens do Design System) ================= */
  const css = document.createElement('style'); css.id = 'lgpx-style'; css.textContent = `
    #lgpx-trava{position:fixed;inset:0;z-index:100000;background:color-mix(in srgb,var(--ds-fundo,#f4f6f8) 82%,transparent);backdrop-filter:blur(10px);display:grid;place-items:center;padding:16px}
    html.lgpx-travado body>*:not(#lgpx-trava){filter:blur(2px)}
    .lgpx-trava-caixa{background:var(--ds-superficie,#fff);color:var(--ds-texto,#1f2933);border:1px solid var(--ds-borda,#dde2e7);border-radius:var(--ds-raio-g,12px);box-shadow:var(--ds-sombra-2,0 10px 30px rgba(0,0,0,.18));padding:24px;max-width:400px;width:100%;display:grid;gap:10px}
    .lgpx-trava-caixa h2{margin:0;font-size:var(--ds-fs-4,20px)}.lgpx-trava-caixa p{margin:0}.lgpx-trava-caixa label{display:grid;gap:4px;font-weight:600}
    .lgpx-trava-caixa input{height:var(--ds-alt-campo,40px);border:1px solid var(--ds-borda-campo,#8b95a1);border-radius:var(--ds-raio-p,6px);padding:0 10px;font:inherit;background:var(--ds-superficie,#fff);color:inherit}
    .lgpx-trava-bt{display:flex;justify-content:flex-end;gap:8px}.lgpx-trava-caixa small{color:var(--ds-texto-2,#5b6670)}
    .lgpx-lista{max-height:46vh;overflow:auto;border:1px solid var(--ds-borda,#dde2e7);border-radius:var(--ds-raio-p,6px)}
    .lgpx-item,.lgpx-todos{display:flex;gap:10px;align-items:flex-start;padding:8px 10px;border-bottom:1px solid var(--ds-borda,#dde2e7);font-weight:400}
    .lgpx-item small{display:block;color:var(--ds-texto-2,#5b6670)}.lgpx-todos{font-weight:600;background:var(--ds-superficie-2,#f8f9fb);position:sticky;top:0}
    .lgpx-em{border:1px solid var(--ds-borda,#dde2e7);border-radius:var(--ds-raio,9px);background:var(--ds-superficie,#fff);box-shadow:var(--ds-sombra-1,0 2px 8px rgba(0,0,0,.08));margin-top:6px;padding:8px;display:grid;gap:6px;max-height:50vh;overflow:auto}
    .lgpx-em-cab{display:flex;justify-content:space-between;align-items:center}.lgpx-em ul{list-style:none;margin:0;padding:0;display:grid;gap:2px}
    .lgpx-em li{display:flex;gap:4px}.lgpx-em li>button:first-child{flex:1;text-align:left;border:0;background:none;padding:6px 8px;border-radius:var(--ds-raio-p,6px);cursor:pointer;color:inherit;font:inherit}
    .lgpx-em li>button:first-child:hover,.lgpx-em li>button:first-child:focus-visible{background:var(--ds-selecionado,#e8eff6)}
    .lgpx-em li small{display:block;color:var(--ds-texto-2,#5b6670)}.lgpx-em-x{border:0;background:none;color:var(--ds-texto-2,#5b6670);cursor:pointer;font-size:18px;width:32px}
    .lgpx-em-nova{display:flex;gap:6px}.lgpx-em-nova input{flex:1;height:32px;border:1px solid var(--ds-borda-campo,#8b95a1);border-radius:var(--ds-raio-p,6px);padding:0 8px;font:inherit;background:var(--ds-superficie,#fff);color:inherit}
    .lgpx-par{margin-top:6px;padding:8px 10px;border-radius:var(--ds-raio-p,6px);background:var(--ds-aviso-bg,#fff4d6);color:var(--ds-aviso,#6b4a00);font-size:var(--ds-fs-1,13px)}
    .lgpx-par ul{margin:4px 0;padding-left:18px}.lgpx-par span{font-weight:700}.lgpx-par small{display:block}
    .lgpx-rasc{margin:0 0 10px;padding:8px 10px;border-radius:var(--ds-raio-p,6px);background:var(--ds-info-bg,#e6f0fb);color:var(--ds-info,#123a66);display:flex;gap:8px;flex-wrap:wrap;align-items:center}
    .lgpx-campo-acao{display:flex;justify-content:flex-end;margin-top:4px}`;
  document.head.appendChild(css);
})();
