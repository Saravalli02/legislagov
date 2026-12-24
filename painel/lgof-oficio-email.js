/* =====================================================================
   LegislaGov — OFÍCIO ELETRÔNICO COM RASTREIO e TRANSMISSÃO PRÓPRIA (dezembro de 2026)
   Os dois estão prontos e DESLIGADOS no servidor (usam serviços pagos da Amazon: SES e IVS).
   Enquanto desligados, as telas mostram o aviso e nada é enviado nem contratado.
   · Ofício: envia o PDF do ofício por e-mail e acompanha enviado → entregue → aberto → clicado
     (e devolvido / marcado como spam). Fica no botão “E-mail” da tela Ofícios e respostas.
   · Transmissão própria: cartão na tela TV Câmara (criar canal, ver endereço e chave para o OBS, situação ao vivo).
   ===================================================================== */
(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const UI = () => window.lgtUI;
  const quando = iso => { const d = new Date(String(iso).replace(/([+-]\d{2})(\d{2})$/, '$1:$2')); return isNaN(d) ? '' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }); };
  const api = async (url, corpo) => {
    try { const r = await fetch(url, corpo ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-LG': '1' }, body: JSON.stringify(corpo) } : { credentials: 'same-origin', headers: { 'X-LG': '1' } }); const d = await r.json().catch(() => ({})); return { ok: r.ok && d.ok, ...d, status: r.status }; }
    catch (e) { return { ok: false, erro: 'Sem conexão com o servidor.' }; }
  };
  const ST = { enviado: ['Enviado', ''], entregue: ['Entregue', 'azul'], aberto: ['Aberto', 'verde'], clicado: ['Documento aberto', 'verde'], devolvido: ['Devolvido', 'verm'], spam: ['Marcado como spam', 'verm'], falhou: ['Não saiu', 'verm'] };
  const chip = s => { const [n, c] = ST[s] || [s, '']; return `<span class="lgof-st ${c}">${esc(n)}</span>`; };

  /* ---------------- ofício por e-mail ---------------- */
  window.lgofEnviar = async function (pid) {
    const p = (window.lgvrAPI ? lgvrAPI.listaProt() : []).find(x => x.id === pid); if (!p) return;
    const anexos = (p.anexos || []).filter(a => /^\/api\/arquivo\//.test(a.url || ''));
    UI().abrirModal(`<div class="lgt-form"><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Ofício por e-mail · ${esc(p.numero)}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div><div id="lgof-corpo"><p class="lgt-p">Consultando…</p></div></div>`);
    const d = await api('/api/oficio/lista?ref=' + encodeURIComponent(pid)), el = $('#lgof-corpo'); if (!el) return;
    const hist = (d.envios || []).length ? `<h3 class="lgof-h3">Envios deste ofício</h3><ul class="lgof-lista">${d.envios.map(e => `<li><div><b>${esc(e.para)}</b> ${chip(e.status)}<small>Enviado em ${quando(e.criado)} por ${esc(e.por)}</small></div>
      <ol class="lgof-ev">${e.eventos.map(v => `<li>${esc((ST[v.tipo] || [v.tipo])[0])} · ${quando(v.quando)}${v.detalhe ? ' · ' + esc(v.detalhe) : ''}</li>`).join('')}</ol></li>`).join('')}</ul>` : '';
    if (!d.ligado) {
      el.innerHTML = `<div class="lgt-campos"><p class="lgof-aviso cheio" role="status">${esc(d.aviso || d.erro || 'Envio por e-mail desligado.')}</p>
        <p class="lgt-p cheio">Quando ligado, o ofício sai do e-mail da Câmara com o PDF por link, e esta tela mostra se foi entregue, aberto e se o documento foi lido.</p>${hist}</div>
        <div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Fechar</button></div>`;
      return;
    }
    el.innerHTML = `<form id="lgof-f" novalidate><div class="lgt-campos">
      <label class="cheio"><span>Para (até 5 e-mails, separados por vírgula) *</span><input name="para" type="text" inputmode="email" autocomplete="off" placeholder="gabinete@prefeitura.sp.gov.br"></label>
      <label class="cheio"><span>Assunto *</span><input name="assunto" maxlength="200" value="${esc(`Ofício nº ${(p.oficio && p.oficio.numero) || ''} — ${p.numero}`)}"></label>
      <label class="cheio"><span>Mensagem</span><textarea name="texto" rows="5" maxlength="6000">Excelentíssimo(a) Senhor(a),\n\nEncaminhamos o ofício referente à ${esc(p.numero)} (${esc(String(p.ementa || '').slice(0, 160))}).\n\nAtenciosamente,</textarea></label>
      <label class="cheio"><span>PDF do ofício *</span><select name="doc">${anexos.map(a => `<option value="${esc(a.url)}">${esc(a.nome)}</option>`).join('') || '<option value="">Nenhum PDF anexado a esta matéria</option>'}</select></label>
      ${hist}</div><p class="lgt-erro" role="alert"></p><div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="submit" class="lgt-btn primario">Enviar</button></div></form>`;
    const f = $('#lgof-f'); f.onsubmit = async ev => {
      ev.preventDefault(); const er = f.querySelector('.lgt-erro');
      if (!f.para.value.trim()) { er.textContent = 'Informe o e-mail do destinatário.'; f.para.focus(); return; }
      if (!f.doc.value) { er.textContent = 'Anexe o PDF do ofício à matéria antes de enviar.'; return; }
      const bt = f.querySelector('[type=submit]'); bt.disabled = true; bt.textContent = 'Enviando…';
      const r = await api('/api/oficio/enviar', { ref: pid, titulo: `Ofício nº ${(p.oficio && p.oficio.numero) || ''}`, para: f.para.value, assunto: f.assunto.value, texto: f.texto.value, documento: f.doc.value });
      if (!r.ok) { er.textContent = r.erro || 'Não foi possível enviar.'; bt.disabled = false; bt.textContent = 'Enviar'; return; }
      p.timeline = p.timeline || []; p.timeline.push({ date: lgvrAPI.agoraTL(), label: `Ofício enviado por e-mail a ${r.envios.map(x => x.para).join(', ')}` }); lgvrAPI.persistirProt('Ofício enviado por e-mail', p);
      UI().aviso(r.envios.every(x => x.ok) ? 'Ofício enviado. Acompanhe a entrega por aqui.' : 'Parte dos envios não saiu: confira a lista.', r.envios.every(x => x.ok) ? 'ok' : 'erro'); lgofEnviar(pid);
    };
  };

  /* ---------------- transmissão própria (TV Câmara) ---------------- */
  window.lgofAoVivoCartao = async function (alvo) {
    const el = typeof alvo === 'string' ? $(alvo) : alvo; if (!el) return;
    const d = await api('/api/aovivo'); if (d.status === 403) { el.remove(); return; }
    const adm = window.lgPerfil && lgPerfil() === 'adm';
    el.innerHTML = `<div class="lgt-card lgof-av"><div><b>Transmissão própria ${d.aoVivo ? '<span class="lgof-st verm">AO VIVO</span>' : ''}</b>
      <small>${!d.ligado ? esc(d.aviso) : !d.canal ? 'Canal ainda não criado.' : d.aoVivo ? `${d.espectadores || 0} pessoa(s) assistindo agora. O site mostra o player na TV Câmara.` : 'Fora do ar. Comece a transmitir pelo OBS para o site mostrar o player.'}</small>
      ${d.canal ? `<small>Endereço de envio (OBS › Transmissão › Personalizado): <code>${esc(d.envio)}</code></small>` : ''}</div>
      <div class="lgt-acoes">${d.ligado && adm && !d.canal ? '<button class="lgt-btn primario" type="button" data-av="criar">Criar canal</button>' : ''}${d.ligado && adm && d.canal ? '<button class="lgt-btn" type="button" data-av="chave">Ver chave de transmissão</button>' : ''}${d.ligado && adm && d.aoVivo ? '<button class="lgt-btn" type="button" data-av="encerrar">Encerrar transmissão</button>' : ''}</div></div>`;
    el.querySelectorAll('[data-av]').forEach(b => b.onclick = async () => {
      const acao = b.dataset.av;
      if (acao !== 'chave' && window.lgConfirmar && !(await lgConfirmar({ titulo: acao === 'criar' ? 'Criar canal na Amazon IVS' : 'Encerrar transmissão', texto: acao === 'criar' ? 'O canal é cobrado por hora transmitida e assistida. Criar agora?' : 'A transmissão sai do ar para todos. Encerrar?', ok: acao === 'criar' ? 'Criar canal' : 'Encerrar', perigo: acao === 'encerrar' }))) return;
      const r = await api('/api/aovivo', { acao }); if (!r.ok) return UI().aviso(r.erro || 'Não foi possível.', 'erro');
      if (r.chave) UI().abrirModal(`<div class="lgt-form"><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Dados para o OBS</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div><div class="lgt-campos">
        <label class="cheio"><span>Servidor</span><input readonly value="${esc(r.envio)}"></label><label class="cheio"><span>Chave de transmissão (não compartilhe)</span><input readonly value="${esc(r.chave)}"></label></div>
        <div class="lgt-modal-rod"><button type="button" class="lgt-btn primario" onclick="lgtFechar()">Fechar</button></div></div>`);
      else UI().aviso('Feito.', 'ok');
      lgofAoVivoCartao(el);
    });
  };

  const css = document.createElement('style'); css.textContent = `
    .lgof-st{display:inline-block;padding:1px 8px;border-radius:999px;font-size:var(--ds-fs-1,12px);font-weight:600;background:var(--ds-superficie-2,#eef1f4);margin-left:6px}
    .lgof-st.azul{background:var(--ds-info-bg,#e6effa);color:var(--ds-info,#1d4f91)}.lgof-st.verde{background:#e3f4ea;color:#17603a}.lgof-st.verm{background:#fde7e5;color:var(--ds-erro,#b42318)}
    .lgof-aviso{background:var(--ds-aviso-bg,#fff6dd);color:var(--ds-aviso,#6a4b00);border-radius:var(--ds-raio,10px);padding:10px 12px}
    .lgof-h3{font-size:var(--ds-fs-3,15px);margin:10px 0 6px;grid-column:1/-1}.lgof-lista{list-style:none;padding:0;margin:0;grid-column:1/-1;display:grid;gap:8px}
    .lgof-lista>li{border:1px solid var(--ds-borda-campo,#d6dce2);border-radius:var(--ds-raio,10px);padding:8px 10px}.lgof-lista small{display:block;color:var(--ds-texto-2,#5b6570)}
    .lgof-ev{margin:6px 0 0;padding-left:18px;font-size:var(--ds-fs-1,12.5px)}.lgof-av{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:0 0 14px}.lgof-av small{display:block}`;
  document.head.appendChild(css);
})();
