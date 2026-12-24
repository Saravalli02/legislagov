/* =====================================================================
   LegislaGov — PAINEL DE LICITAÇÕES E CONTRATOS (Lei 14.133/2021)
   · Plano de Contratações Anual (art. 12, VII).
   · Processos: licitação (fases do art. 17: preparatória, divulgação, propostas e lances, julgamento,
     habilitação, recursal, homologação), contratação direta (dispensa, art. 75; inexigibilidade, art. 74;
     instrução do art. 72) e adesão a ata (art. 86). Cada etapa tem documento anexado, data e responsável.
   · Prazos: propostas (art. 55, dias úteis), recurso (art. 165, 3 dias úteis), aviso de dispensa (art. 75,
     § 3º, 3 dias úteis), divulgação do contrato no PNCP (art. 94: 20 dias úteis licitação / 10 contratação direta).
   · Limites de dispensa por valor de 2026 (Decreto 12.807/2025): art. 75, I = R$ 130.984,20; II = R$ 65.492,11,
     somados no exercício por ramo de atividade (art. 75, § 1º) — o sistema avisa o fracionamento.
   · Contratos: gestor e fiscal (art. 117), garantia (art. 96), aditivos com limite de 25% (art. 125),
     apostilamentos (art. 136), recebimento provisório/definitivo (art. 140), pagamentos em ordem cronológica
     (art. 141), vigência e prorrogação (arts. 105 a 107), sanções (art. 156).
   · Atas de registro de preços (arts. 82 a 86: vigência de 1 ano, prorrogável por igual período).
   · Fornecedores: certidões com validade (habilitação fiscal, social e trabalhista, art. 68).
   Dados: lglc_v1 (área "licitacoes"; a Procuradoria grava os pareceres) e lglc_fiscal_v1 (anotações dos
   fiscais e gestores de contrato, que não precisam ter o painel).
   ===================================================================== */
(function () {
  const UI = () => window.lgtUI;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = n => (window.lgv31Icon ? lgv31Icon(n) : '');
  const ler = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); setTimeout(redesenhar, 30); return true; } catch (e) { UI() && UI().aviso('Não foi possível salvar (arquivo grande demais?).', 'erro'); return false; } };
  const usuario = () => { try { return typeof usuarioAtual !== 'undefined' ? usuarioAtual : null; } catch (e) { return null; } };
  const meuNome = () => (usuario() || {}).nome || '';
  const meuLogin = () => String((usuario() || {}).usuario || '').toLowerCase();
  const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const dBR = iso => iso ? new Date(String(iso).length === 10 ? iso + 'T12:00' : iso).toLocaleDateString('pt-BR') : '—';
  const hojeISO = () => new Date().toISOString().slice(0, 10);
  const R$ = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const num = t => { if (typeof t === 'number') return t; const s = String(t || '').replace(/[^\d,.-]/g, ''); if (!s) return 0; return Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s) || 0; };
  const diasAte = iso => Math.ceil((new Date(String(iso).length === 10 ? iso + 'T12:00' : iso) - new Date()) / 864e5);
  const addDias = (iso, n) => { const d = new Date(String(iso).length === 10 ? iso + 'T12:00' : iso); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const addUteis = (iso, n) => { const d = new Date(String(iso).length === 10 ? iso + 'T12:00' : iso); let k = 0; while (k < n) { d.setDate(d.getDate() + 1); if (d.getDay() % 6) k++; } return d.toISOString().slice(0, 10); };
  const cab = (t, sub, acoes = '') => `<div class="letterhead"><div><h1>${t}</h1><div class="date">${sub}</div></div><div class="lgt-acoes">${acoes}</div></div>`;
  const regra = t => `<p class="lgvr-regra">${ic('ajuda')}<span>${t}</span></p>`;
  const chip = (cor, txt) => `<span class="lgav-chip c-${cor}">${esc(txt)}</span>`;
  const corDias = d => d < 0 ? 'vermelho' : d <= 15 ? 'amarelo' : 'verde';
  const lerArq = f => new Promise((ok, er) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = er; r.readAsDataURL(f); });

  const LC = 'lglc_v1', FISC = 'lglc_fiscal_v1';
  const LIMITE_2026 = { obras: 130984.20, outros: 65492.11, fonte: 'Decreto 12.807/2025 (valores de 2026)' };
  const CATEGORIAS = { compras: 'Compras (bens)', servicos: 'Serviços comuns', obras: 'Obras e serviços de engenharia', manut: 'Manutenção de veículos', tic: 'Tecnologia da informação' };
  const MODALIDADES = { pregao: 'Pregão eletrônico', concorrencia: 'Concorrência', concurso: 'Concurso', leilao: 'Leilão', dialogo: 'Diálogo competitivo', dispensa: 'Dispensa de licitação', inexig: 'Inexigibilidade', adesao: 'Adesão a ata de registro de preços' };
  const DIRETA = ['dispensa', 'inexig', 'adesao'];
  const CRITERIOS = ['Menor preço', 'Maior desconto', 'Melhor técnica ou conteúdo artístico', 'Técnica e preço', 'Maior lance (leilão)', 'Maior retorno econômico'];
  // prazos mínimos para propostas (art. 55), em dias úteis
  function prazoPropostas(p) {
    const bens = p.categoria === 'compras', baixo = /Menor preço|Maior desconto/.test(p.criterio || 'Menor preço');
    if (p.modalidade === 'leilao') return 15;
    if (/técnica/i.test(p.criterio || '')) return 35;
    if (bens) return baixo ? 8 : 15;
    if (p.categoria === 'obras') return baixo ? 10 : 25;
    return baixo ? 10 : 25;
  }

  /* ---------- etapas de cada tipo de processo ---------- */
  const E = (id, fase, nome, base, opc) => ({ id, fase, nome, base, opc: !!opc });
  const ETAPAS_LIC = [
    E('dfd', 'Preparatória', 'Documento de formalização da demanda (DFD)', 'art. 12, VII e art. 18'),
    E('etp', 'Preparatória', 'Estudo técnico preliminar (ETP)', 'art. 18, I e § 1º'),
    E('riscos', 'Preparatória', 'Análise / matriz de riscos', 'art. 18, X', true),
    E('tr', 'Preparatória', 'Termo de referência ou projeto básico', 'art. 6º, XXIII e XXV'),
    E('precos', 'Preparatória', 'Pesquisa de preços e orçamento estimado', 'art. 23'),
    E('dotacao', 'Preparatória', 'Indicação da dotação orçamentária', 'art. 150'),
    E('minutas', 'Preparatória', 'Minutas do edital e do contrato', 'art. 18, VI e art. 25'),
    E('parecer', 'Preparatória', 'Parecer jurídico (Procuradoria)', 'art. 53'),
    E('autorizacao', 'Preparatória', 'Autorização da autoridade competente', 'art. 18'),
    E('edital', 'Divulgação', 'Edital publicado no PNCP', 'art. 54'),
    E('divulga', 'Divulgação', 'Aviso no Diário Oficial / site da Câmara', 'art. 54, § 1º'),
    E('sessao', 'Propostas e lances', 'Sessão pública: propostas e lances', 'art. 17, III e art. 56'),
    E('julgamento', 'Julgamento', 'Julgamento e aceitação da proposta', 'arts. 33 a 36 e 59'),
    E('habilitacao', 'Habilitação', 'Habilitação do vencedor', 'arts. 62 a 70'),
    E('recurso', 'Recursal', 'Prazo de recurso encerrado (3 dias úteis)', 'art. 165'),
    E('homologacao', 'Homologação', 'Adjudicação e homologação', 'art. 71'),
    E('contrato', 'Contrato', 'Contrato assinado (ou ata de registro de preços)', 'arts. 89 a 95'),
    E('pncp', 'Contrato', 'Contrato divulgado no PNCP (20 dias úteis)', 'art. 94, II'),
  ];
  const ETAPAS_DIRETA = [
    E('dfd', 'Instrução', 'Documento de formalização da demanda (DFD)', 'art. 72, I'),
    E('etp', 'Instrução', 'ETP, análise de riscos, TR ou projeto (se for o caso)', 'art. 72, I', true),
    E('precos', 'Instrução', 'Estimativa de despesa (pesquisa de preços)', 'art. 72, II e art. 23'),
    E('parecer', 'Instrução', 'Parecer jurídico e pareceres técnicos', 'art. 72, III'),
    E('dotacao', 'Instrução', 'Recursos orçamentários (dotação)', 'art. 72, IV'),
    E('habilitacao', 'Instrução', 'Habilitação e qualificação mínima do contratado', 'art. 72, V'),
    E('escolha', 'Instrução', 'Razão da escolha do contratado', 'art. 72, VI'),
    E('justpreco', 'Instrução', 'Justificativa de preço', 'art. 72, VII'),
    E('aviso', 'Instrução', 'Aviso de dispensa no site/PNCP (mínimo 3 dias úteis)', 'art. 75, § 3º', true),
    E('autorizacao', 'Autorização', 'Autorização da autoridade competente', 'art. 72, VIII'),
    E('publicacao', 'Autorização', 'Ato de autorização divulgado no site oficial', 'art. 72, parágrafo único'),
    E('contrato', 'Contrato', 'Contrato assinado (ou instrumento substitutivo)', 'art. 95'),
    E('pncp', 'Contrato', 'Contrato divulgado no PNCP (10 dias úteis)', 'art. 94, I'),
  ];
  const ETAPAS_ADESAO = [
    E('dfd', 'Instrução', 'Documento de formalização da demanda (DFD)', 'art. 72, I'),
    E('vantagem', 'Instrução', 'Justificativa da vantagem da adesão', 'art. 86, § 2º, I'),
    E('precos', 'Instrução', 'Demonstração de preços compatíveis com o mercado', 'art. 86, § 2º, II'),
    E('gerenciador', 'Instrução', 'Consulta e aceite do órgão gerenciador e do fornecedor', 'art. 86, § 2º, III'),
    E('parecer', 'Instrução', 'Parecer jurídico', 'art. 53'),
    E('dotacao', 'Instrução', 'Dotação orçamentária', 'art. 150'),
    E('autorizacao', 'Autorização', 'Autorização da autoridade competente', 'art. 72, VIII'),
    E('contrato', 'Contrato', 'Contrato assinado', 'art. 95'),
    E('pncp', 'Contrato', 'Contrato divulgado no PNCP', 'art. 94'),
  ];
  const etapasDe = p => p.modalidade === 'adesao' ? ETAPAS_ADESAO : DIRETA.includes(p.modalidade) ? ETAPAS_DIRETA : ETAPAS_LIC;
  const STATUS_P = { andamento: ['Em andamento', 'an'], homologado: ['Homologado', 'ok'], contratado: ['Contratado', 'ok'], deserto: ['Deserto', 'er'], fracassado: ['Fracassado', 'er'], revogado: ['Revogado', 'er'], anulado: ['Anulado', 'er'], suspenso: ['Suspenso', 'av'] };

  const dados = () => { const d = ler(LC, {}) || {}; ['processos', 'contratos', 'atas', 'fornecedores'].forEach(k => d[k] = Array.isArray(d[k]) ? d[k] : []); d.pca = d.pca || {}; d.seq = d.seq || {}; d.cfg = d.cfg || {}; return d; };
  const fiscal = () => { const l = ler(FISC, []); return Array.isArray(l) ? l : []; };
  const nivel = () => (window.lgNivelArea ? lgNivelArea('licitacoes') : 'nenhum');
  const pode = () => nivel() === 'edicao';
  const ehProc = () => (window.lgPerfil ? lgPerfil() : '') === 'procurador';
  const seq = (d, tipo) => { const ano = new Date().getFullYear(); d.seq[tipo] = d.seq[tipo] || {}; d.seq[tipo][ano] = (d.seq[tipo][ano] || 0) + 1; return `${String(d.seq[tipo][ano]).padStart(3, '0')}/${ano}`; };
  const pessoas = () => (window.lgtUsuariosLista ? lgtUsuariosLista() : []);
  const nomeDe = login => { const u = pessoas().find(x => String(x.usuario || '').toLowerCase() === String(login || '').toLowerCase()); return u ? u.nome : (login || '—'); };
  const optPessoas = sel => `<option value="">—</option>${pessoas().map(u => `<option value="${esc(u.usuario)}" ${String(sel || '').toLowerCase() === String(u.usuario).toLowerCase() ? 'selected' : ''}>${esc(u.nome)}${u.cargo ? ' · ' + esc(u.cargo) : ''}</option>`).join('')}`;

  /* ---------- cálculos ---------- */
  function progresso(p) { const l = etapasDe(p).filter(e => !e.opc || (p.etapas || {})[e.id]); const f = l.filter(e => ((p.etapas || {})[e.id] || {}).feito).length; return { feitas: f, total: l.length, pct: l.length ? Math.round(f / l.length * 100) : 0 }; }
  function faseAtual(p) { const e = etapasDe(p).find(x => !x.opc && !((p.etapas || {})[x.id] || {}).feito); return e ? e.fase : 'Concluído'; }
  function prazosProcesso(p) {
    const out = []; const et = p.etapas || {};
    if (et.edital && et.edital.feito && !DIRETA.includes(p.modalidade)) { const min = addUteis(et.edital.data, prazoPropostas(p)); out.push({ txt: `Propostas: sessão a partir de ${dBR(min)} (art. 55: ${prazoPropostas(p)} dias úteis)`, data: min, info: true }); }
    if (et.aviso && et.aviso.feito) { const min = addUteis(et.aviso.data, 3); out.push({ txt: `Aviso de dispensa: escolher o fornecedor a partir de ${dBR(min)}`, data: min, info: true }); }
    if (et.homologacao && et.homologacao.feito && !(et.recurso && et.recurso.feito)) { }
    if (et.habilitacao && et.habilitacao.feito && !(et.recurso && et.recurso.feito)) { const fim = addUteis(et.habilitacao.data, 3); out.push({ txt: `Intenção/razões de recurso até ${dBR(fim)} (art. 165)`, data: fim }); }
    if (et.contrato && et.contrato.feito && !(et.pncp && et.pncp.feito)) { const fim = addUteis(et.contrato.data, DIRETA.includes(p.modalidade) ? 10 : 20); out.push({ txt: `Divulgar o contrato no PNCP até ${dBR(fim)} (art. 94 — condição de eficácia)`, data: fim, alerta: true }); }
    return out;
  }
  function somaDispensas(d, categoria, ano, excetoId) {
    return d.processos.filter(p => p.modalidade === 'dispensa' && /75, ?(I|II)\b/.test(p.fundamento || 'art. 75, II') && p.categoria === categoria && !['revogado', 'anulado', 'fracassado', 'deserto'].includes(p.status) && String(p.criadoEm || '').slice(0, 4) === String(ano) && p.id !== excetoId)
      .reduce((s, p) => s + num(p.valorHomologado || p.valorEstimado), 0);
  }
  const limiteDe = cat => ['obras', 'manut'].includes(cat) ? LIMITE_2026.obras : LIMITE_2026.outros;
  function aditivoPct(c) { const ac = (c.aditivos || []).reduce((s, a) => s + num(a.acrescimo), 0), su = (c.aditivos || []).reduce((s, a) => s + num(a.supressao), 0); const base = num(c.valor) || 1; return { ac, su, pAc: ac / base * 100, pSu: su / base * 100 }; }
  const fimContrato = c => (c.aditivos || []).reduce((f, a) => a.novoFim && a.novoFim > f ? a.novoFim : f, c.fim || '');
  const vigente = c => c.status !== 'encerrado' && c.status !== 'rescindido';

  /* ---------- telas ---------- */
  const VIEWS = { inicio: 'lcInicio', pca: 'lcPca', processos: 'lcProcessos', contratos: 'lcContratos', atas: 'lcAtas', fornecedores: 'lcFornecedores', relatorios: 'lcRelatorios', fiscalizar: 'lcFiscalizar', pareceres: 'lcPareceres' };
  let tela = '', filtroP = { q: '', st: 'andamento' }, filtroC = { q: '', st: 'vigentes' }, anoPca = new Date().getFullYear();
  function criarView(id) {
    const main = document.querySelector('#app main') || document.querySelector('main'); if (!main || document.getElementById('view-lglc-' + id)) return;
    main.insertAdjacentHTML('beforeend', `<section class="view lgt lgvr lgfx lglc" id="view-lglc-${id}" style="display:none"></section>`);
    const antigo = document.querySelector('aside.sidebar nav.primary-nav') || document.querySelector('aside.sidebar');
    const b = document.createElement('button'); b.className = 'nav-item'; b.dataset.nav = 'lglc-' + id; b.hidden = true; b.style.display = 'none'; antigo.appendChild(b);
  }
  window.lglcAbrir = function (k) { if (!VIEWS[k]) return; criarView(k); tela = k; gotoShared('lglc-' + k); if (window.lgv31Mark) lgv31Mark(VIEWS[k]); scrollTo(0, 0); desenhar(); };
  function desenhar() { const el = $('#view-lglc-' + tela); if (!el) return; ({ inicio: tInicio, pca: tPca, processos: tProcessos, contratos: tContratos, atas: tAtas, fornecedores: tFornecedores, relatorios: tRelatorios, fiscalizar: tFiscalizar, pareceres: tPareceres }[tela])(el); }
  function redesenhar() { if (tela && $('#view-lglc-' + tela)?.style.display === 'block' && !(document.getElementById('lgt-modal') || {}).open && !document.querySelector('#lgt-modal.aberto')) desenhar(); }
  const somente = () => pode() ? '' : regra('Você está em modo de consulta. Quem libera a edição é a Procuradoria ou o administrador, em Áreas e acessos (Painel de Licitações e Contratos).');

  function tInicio(el) {
    const d = dados(); const ab = d.processos.filter(p => p.status === 'andamento'); const vig = d.contratos.filter(vigente);
    const vence = vig.map(c => ({ c, dias: diasAte(fimContrato(c)) })).filter(x => x.dias <= 90).sort((a, b) => a.dias - b.dias);
    const pncp = d.processos.flatMap(p => prazosProcesso(p).filter(x => x.alerta).map(x => ({ p, x })));
    const ano = new Date().getFullYear();
    const docs = d.fornecedores.flatMap(f => (f.docs || []).filter(x => x.validade && diasAte(x.validade) <= 15).map(x => ({ f, x })));
    const fases = {}; ab.forEach(p => { const f = faseAtual(p); fases[f] = (fases[f] || 0) + 1; });
    el.innerHTML = cab('Licitações e Contratos', 'Lei 14.133/2021 · planejamento, processos, contratos, atas e fornecedores', pode() ? `<button class="lgt-btn" type="button" onclick="lglcNovoContrato()">${ic('mais')} Contrato</button><button class="lgt-btn primario" type="button" onclick="lglcNovoProcesso()">${ic('mais')} Novo processo</button>` : '') + somente() +
      `<div class="lgvr-kpis"><button type="button" onclick="lglcKpi('andamento')" title="Ver os processos em andamento"><b>${ab.length}</b><span>processos em andamento</span></button><button type="button" onclick="lglcKpi('vigentes')" title="Ver os contratos vigentes"><b>${vig.length}</b><span>contratos vigentes</span></button><button type="button" class="${vence.length ? 'k-alerta' : ''}" onclick="lglcKpi('vence90')" title="Ver os contratos que vencem em até 90 dias"><b>${vence.length}</b><span>contratos vencendo em 90 dias</span></button><button type="button" onclick="lglcKpi('vigentes')" title="Ver os contratos vigentes"><b>${R$(vig.reduce((s, c) => s + num(c.valor) + aditivoPct(c).ac - aditivoPct(c).su, 0))}</b><span>em contratos vigentes</span></button></div>
      <div class="lgvr-grade">
        <div class="lgt-card"><h3>Precisa de atenção</h3>${[
          ...pncp.map(({ p, x }) => `<li><button type="button" onclick="lglcProcesso('${p.id}')"><b>${esc(p.numero)}</b> · PNCP<small>${esc(x.txt)}</small></button>${chip(corDias(diasAte(x.data)), dBR(x.data))}</li>`),
          ...vence.slice(0, 8).map(({ c, dias }) => `<li><button type="button" onclick="lglcContrato('${c.id}')"><b>Contrato ${esc(c.numero)}</b> · ${esc(c.contratado.nome || '')}<small>${esc(c.objeto || '')}</small></button>${chip(corDias(dias), dias < 0 ? 'vencido' : `vence em ${dias} dias`)}</li>`),
          ...docs.slice(0, 6).map(({ f, x }) => `<li><button type="button" onclick="lglcAbrir('fornecedores')"><b>${esc(f.nome)}</b><small>${esc(x.tipo)}</small></button>${chip(corDias(diasAte(x.validade)), diasAte(x.validade) < 0 ? 'certidão vencida' : 'vence ' + dBR(x.validade))}</li>`)
        ].join('') ? `<ul class="lgou-lista">${[...pncp.map(({ p, x }) => `<li><button type="button" onclick="lglcProcesso('${p.id}')"><b>${esc(p.numero)}</b> · PNCP<small>${esc(x.txt)}</small></button>${chip(corDias(diasAte(x.data)), dBR(x.data))}</li>`), ...vence.slice(0, 8).map(({ c, dias }) => `<li><button type="button" onclick="lglcContrato('${c.id}')"><b>Contrato ${esc(c.numero)}</b> · ${esc((c.contratado || {}).nome || '')}<small>${esc(c.objeto || '')}</small></button>${chip(corDias(dias), dias < 0 ? 'vencido' : `vence em ${dias} dias`)}</li>`), ...docs.slice(0, 6).map(({ f, x }) => `<li><button type="button" onclick="lglcAbrir('fornecedores')"><b>${esc(f.nome)}</b><small>${esc(x.tipo)}</small></button>${chip(corDias(diasAte(x.validade)), diasAte(x.validade) < 0 ? 'certidão vencida' : 'vence ' + dBR(x.validade))}</li>`)].join('')}</ul>` : '<p class="lgt-p">Nada vencendo. 👍</p>'}</div>
        <div class="lgt-card"><h3>Processos por fase</h3>${Object.keys(fases).length ? Object.entries(fases).map(([f, n]) => `<div class="lgou-barra"><span>${esc(f)}</span><i style="--w:${Math.round(n / Math.max(...Object.values(fases)) * 100)}%"></i><b>${n}</b></div>`).join('') : '<p class="lgt-p">Nenhum processo em andamento.</p>'}
          <h3 style="margin-top:16px">Dispensas por valor em ${ano}</h3>${['compras', 'servicos', 'obras'].map(cat => { const s = somaDispensas(d, cat, ano); const lim = limiteDe(cat); return `<div class="lgou-barra"><span>${esc(CATEGORIAS[cat])}</span><i style="--w:${Math.min(100, Math.round(s / lim * 100))}%;${s > lim * .8 ? 'background:#e2aa1c' : ''}"></i><b>${Math.round(s / lim * 100)}%</b></div>`; }).join('')}<small class="lglc-nota">${R$(LIMITE_2026.outros)} compras e serviços · ${R$(LIMITE_2026.obras)} obras e engenharia (${LIMITE_2026.fonte}), somados no ano por ramo de atividade (art. 75, § 1º).</small></div>
      </div>` + regra('Fluxo da Lei 14.133/2021: planejamento (PCA, DFD, ETP, termo de referência, pesquisa de preços) → parecer jurídico (art. 53) → edital no PNCP → propostas e lances → julgamento → habilitação → recursos → homologação → contrato divulgado no PNCP (art. 94) → gestão e fiscalização (art. 117). Contratação direta segue o art. 72.');
  }

  /* ---------- PCA ---------- */
  function tPca(el) {
    const d = dados(); const l = (d.pca[anoPca] || []);
    el.innerHTML = cab(`Plano de Contratações Anual ${anoPca}`, 'O que a Câmara pretende contratar no ano (art. 12, VII) — publicar no site e no PNCP', `<label class="lgpl-sel"><span class="lgt-rot">Ano</span><select onchange="lglcAnoPca(this.value)" style="height:38px;border-radius:9px">${[1, 0, -1].map(k => new Date().getFullYear() + k).map(a => `<option ${a === anoPca ? 'selected' : ''}>${a}</option>`).join('')}</select></label>${pode() ? `<button class="lgt-btn" type="button" onclick="lglcPublicarPca()">Publicar na Transparência</button><button class="lgt-btn primario" type="button" onclick="lglcItemPca()">${ic('mais')} Item</button>` : ''}`) + somente() +
      `<div class="lgvr-kpis"><div><b>${l.length}</b><span>itens planejados</span></div><div><b>${R$(l.reduce((s, i) => s + num(i.valor), 0))}</b><span>valor estimado</span></div><div><b>${l.filter(i => i.processoId).length}</b><span>com processo aberto</span></div></div>
      <div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Objeto</th><th>Categoria</th><th>Mês previsto</th><th style="text-align:right">Valor estimado</th><th>Situação</th><th class="acoes-col"></th></tr></thead><tbody>${l.map(i => { const p = i.processoId && d.processos.find(x => x.id === i.processoId); return `<tr><td><b>${esc(i.objeto)}</b><small>${esc(i.justificativa || '')}</small></td><td>${esc(CATEGORIAS[i.categoria] || '')}</td><td>${esc(i.mes || '—')}</td><td style="text-align:right">${R$(i.valor)}</td><td>${p ? `<a href="#" onclick="lglcProcesso('${p.id}');return false">Processo ${esc(p.numero)}</a>` : '<small>Planejado</small>'}</td><td class="acoes-col">${pode() ? `<button class="lgt-mini" type="button" onclick="lglcItemPca('${i.id}')">Editar</button>${p ? '' : ` <button class="lgt-mini primario" type="button" onclick="lglcNovoProcesso('${i.id}')">Abrir processo</button>`}` : ''}</td></tr>`; }).join('') || '<tr><td colspan="6" class="lgt-vazio"><b>Nenhum item no plano deste ano.</b><span>O PCA ajuda a evitar fracionamento e é avaliado no PNTP (critério 8.6).</span></td></tr>'}</tbody></table></div>`;
  }
  window.lglcAnoPca = a => { anoPca = +a; desenhar(); };
  window.lglcItemPca = function (id) {
    const d = dados(); const it = id ? (d.pca[anoPca] || []).find(x => x.id === id) : {};
    form(`${id ? 'Editar' : 'Novo'} item do PCA ${anoPca}`, `
      <label class="cheio"><span>Objeto *</span><input name="objeto" maxlength="200" value="${esc(it.objeto || '')}" placeholder="Ex.: Material de escritório e papel A4"></label>
      <label><span>Categoria</span><select name="categoria">${Object.entries(CATEGORIAS).map(([k, n]) => `<option value="${k}" ${it.categoria === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label><span>Mês previsto</span><select name="mes">${['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'].map(m => `<option ${it.mes === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
      <label><span>Valor estimado (R$)</span><input name="valor" inputmode="decimal" value="${it.valor ? esc(String(it.valor).replace('.', ',')) : ''}"></label>
      <label class="cheio"><span>Justificativa / setor que pediu</span><textarea name="just" rows="3">${esc(it.justificativa || '')}</textarea></label>`, 'Salvar', f => {
        if (!f.objeto.value.trim()) return 'Informe o objeto.';
        const dd = dados(); dd.pca[anoPca] = dd.pca[anoPca] || []; const x = id ? dd.pca[anoPca].find(y => y.id === id) : { id: uid('pca') };
        Object.assign(x, { objeto: f.objeto.value.trim(), categoria: f.categoria.value, mes: f.mes.value, valor: num(f.valor.value), justificativa: f.just.value.trim() });
        if (!id) dd.pca[anoPca].push(x); gravar(LC, dd); UI().aviso('Item salvo.');
      });
  };
  window.lglcPublicarPca = function () {
    const l = (dados().pca[anoPca] || []); if (!l.length) return UI().aviso('O plano está vazio.', 'erro');
    const txt = `PLANO DE CONTRATAÇÕES ANUAL ${anoPca}\n(Lei nº 14.133/2021, art. 12, VII)\n\n` + l.map((i, k) => `${k + 1}. ${i.objeto} — ${CATEGORIAS[i.categoria] || ''} — ${i.mes || ''} — ${R$(i.valor)}`).join('\n') + `\n\nTotal estimado: ${R$(l.reduce((s, i) => s + num(i.valor), 0))}`;
    publicar({ id: 'pca-' + anoPca, sub: 'Plano de Contratações Anual', titulo: `Plano de Contratações Anual ${anoPca}`, descricao: `${l.length} itens · ${R$(l.reduce((s, i) => s + num(i.valor), 0))}`, texto: txt, data: hojeISO(), valor: l.reduce((s, i) => s + num(i.valor), 0) });
  };

  /* ---------- processos ---------- */
  function tProcessos(el) {
    const d = dados(); const q = filtroP.q.toLowerCase();
    const l = d.processos.filter(p => filtroP.st === 'todos' ? true : filtroP.st === 'andamento' ? p.status === 'andamento' : p.status !== 'andamento')
      .filter(p => !q || [p.numero, p.objeto, MODALIDADES[p.modalidade], p.contratado].join(' ').toLowerCase().includes(q)).sort((a, b) => String(b.criadoEm).localeCompare(String(a.criadoEm)));
    el.innerHTML = cab('Processos de contratação', 'Licitações, dispensas, inexigibilidades e adesões a ata', pode() ? `<button class="lgt-btn primario" type="button" onclick="lglcNovoProcesso()">${ic('mais')} Novo processo</button>` : '') + somente() +
      `<div class="lgf-abas" role="tablist">${[['andamento', 'Em andamento'], ['encerrados', 'Encerrados'], ['todos', 'Todos']].map(([k, n]) => `<button type="button" role="tab" aria-selected="${filtroP.st === k}" onclick="lglcFP('st','${k}')">${n}</button>`).join('')}</div>
      <div class="lgou-filtros"><input type="search" placeholder="Buscar número, objeto, fornecedor…" value="${esc(filtroP.q)}" oninput="lglcFP('q',this.value)" aria-label="Buscar"></div>
      <div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Processo</th><th>Objeto</th><th style="text-align:right">Valor</th><th>Fase</th><th>Andamento</th></tr></thead><tbody>${l.map(p => { const pr = progresso(p); const st = STATUS_P[p.status] || STATUS_P.andamento; const pz = prazosProcesso(p).find(x => x.alerta);
        return `<tr class="lgou-linha" tabindex="0" onclick="lglcProcesso('${p.id}')" onkeydown="if(event.key==='Enter')lglcProcesso('${p.id}')"><td><b>${esc(p.numero)}</b><small>${esc(MODALIDADES[p.modalidade] || '')}${p.fundamento ? ' · ' + esc(p.fundamento) : ''}</small></td><td>${esc(p.objeto)}<small>${esc(CATEGORIAS[p.categoria] || '')}${p.contratado ? ' · ' + esc(p.contratado) : ''}</small></td><td style="text-align:right">${R$(p.valorHomologado || p.valorEstimado)}</td><td><span class="lgvr-tag t-${st[1]}">${p.status === 'andamento' ? esc(faseAtual(p)) : st[0]}</span>${pz ? '<br>' + chip(corDias(diasAte(pz.data)), 'PNCP até ' + dBR(pz.data)) : ''}</td><td><div class="lglc-prog"><i style="--w:${pr.pct}%"></i></div><small>${pr.feitas} de ${pr.total} etapas</small></td></tr>`; }).join('') || '<tr><td colspan="5" class="lgt-vazio"><b>Nenhum processo aqui.</b></td></tr>'}</tbody></table></div>`;
  }
  window.lglcFP = (k, v) => { filtroP[k] = v; desenhar(); if (k === 'q') { const i = $('#view-lglc-processos .lgou-filtros input'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } } };

  window.lglcNovoProcesso = function (pcaId) {
    if (!pode()) return UI().aviso('Sem permissão para abrir processos.', 'erro');
    const d = dados(); const it = pcaId ? (d.pca[anoPca] || []).find(x => x.id === pcaId) : null;
    const f = form('Novo processo de contratação', `
      <label class="cheio"><span>Objeto *</span><input name="objeto" maxlength="250" value="${esc(it ? it.objeto : '')}" placeholder="Ex.: Contratação de empresa para manutenção do ar-condicionado"></label>
      <label><span>Forma de contratação *</span><select name="modalidade">${Object.entries(MODALIDADES).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
      <label><span>Categoria</span><select name="categoria">${Object.entries(CATEGORIAS).map(([k, n]) => `<option value="${k}" ${it && it.categoria === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="lglc-fund"><span>Fundamento</span><select name="fundamento"></select></label>
      <label class="lglc-crit"><span>Critério de julgamento</span><select name="criterio">${CRITERIOS.map(c => `<option>${c}</option>`).join('')}</select></label>
      <label><span>Valor estimado (R$)</span><input name="valor" inputmode="decimal" value="${it && it.valor ? esc(String(it.valor).replace('.', ',')) : ''}"></label>
      <label><span>Nº do processo administrativo</span><input name="numero" maxlength="30" placeholder="Automático se vazio"></label>
      <label><span>Agente de contratação / pregoeiro (art. 8º)</span><select name="agente">${optPessoas(meuLogin())}</select></label>
      <label><span>Setor que pediu</span><input name="setor" maxlength="80" list="lglc-dl-setores" autocomplete="off" value="${esc(it && it.justificativa ? '' : '')}" placeholder="Ex.: Secretaria"></label><datalist id="lglc-dl-setores">${[...new Set([...(typeof lgUsers === 'function' ? lgUsers().map(u => u.setor) : []), ...dados().processos.map(p => p.setor)].map(x => String(x || '').trim()).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'pt-BR')).map(x => `<option value="${esc(x)}">`).join('')}</datalist>
      <p class="lglc-aviso cheio" id="lglc-frac"></p>`, 'Abrir processo', f => {
        if (!f.objeto.value.trim()) return 'Informe o objeto.';
        const dd = dados(); const p = { id: uid('pc'), numero: f.numero.value.trim() || seq(dd, 'processo'), objeto: f.objeto.value.trim(), modalidade: f.modalidade.value, categoria: f.categoria.value,
          fundamento: f.fundamento.value, criterio: DIRETA.includes(f.modalidade.value) ? '' : f.criterio.value, valorEstimado: num(f.valor.value), agente: f.agente.value, setor: f.setor.value.trim(),
          pcaId: pcaId || '', status: 'andamento', etapas: {}, historico: [{ data: new Date().toISOString(), por: meuNome(), texto: 'Processo aberto.' }], criadoEm: new Date().toISOString() };
        dd.processos.push(p); if (pcaId) { const x = (dd.pca[anoPca] || []).find(y => y.id === pcaId); if (x) x.processoId = p.id; }
        gravar(LC, dd); UI().aviso(`Processo ${p.numero} aberto.`); setTimeout(() => lglcProcesso(p.id), 60);
      });
    const fund = () => { const m = f.modalidade.value; const o = m === 'dispensa' ? ['art. 75, II — compras e outros serviços (valor)', 'art. 75, I — obras, engenharia e manutenção de veículos (valor)', 'art. 75, III — licitação deserta ou fracassada', 'art. 75, VIII — emergência ou calamidade', 'art. 75, IV — outras hipóteses do art. 75'] : m === 'inexig' ? ['art. 74, I — fornecedor exclusivo', 'art. 74, II — artista consagrado', 'art. 74, III — serviço técnico especializado de natureza intelectual (notória especialização)', 'art. 74, IV — credenciamento', 'art. 74, V — aquisição ou locação de imóvel'] : m === 'adesao' ? ['art. 86, § 2º — adesão a ata de outro órgão'] : ['art. 28 — ' + MODALIDADES[m]];
      f.fundamento.innerHTML = o.map(x => `<option>${x}</option>`).join(''); f.querySelector('.lglc-crit').hidden = DIRETA.includes(m); frac(); };
    const frac = () => { const el = $('#lglc-frac'); if (!el) return; if (f.modalidade.value !== 'dispensa' || !/75, (I|II) /.test(f.fundamento.value)) { el.textContent = ''; return; }
      const cat = /75, I /.test(f.fundamento.value) ? 'obras' : f.categoria.value; const ja = somaDispensas(dados(), f.categoria.value, new Date().getFullYear()); const lim = /75, I /.test(f.fundamento.value) ? LIMITE_2026.obras : LIMITE_2026.outros; const tot = ja + num(f.valor.value);
      el.innerHTML = `Dispensas desta categoria em ${new Date().getFullYear()}: ${R$(ja)} + este processo = <b>${R$(tot)}</b> de ${R$(lim)} (${LIMITE_2026.fonte}).${tot > lim ? ' <b>Passa do limite: risco de fracionamento (art. 75, § 1º). Avalie licitar.</b>' : ''}`; el.classList.toggle('erro', tot > lim); };
    f.modalidade.onchange = fund; f.fundamento.onchange = frac; f.categoria.onchange = frac; f.valor.oninput = frac; fund();
  };

  window.lglcProcesso = function (id) {
    const d = dados(); const p = d.processos.find(x => x.id === id); if (!p) return;
    const et = p.etapas || {}; const fases = []; etapasDe(p).forEach(e => { let g = fases.find(x => x[0] === e.fase); if (!g) fases.push(g = [e.fase, []]); g[1].push(e); });
    const ed = pode() && p.status === 'andamento'; const pr = progresso(p); const pz = prazosProcesso(p); const contr = d.contratos.filter(c => c.processoId === p.id);
    UI().abrirModal(`<div class="lgt-form lglc-ficha"><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Processo ${esc(p.numero)} · ${esc(MODALIDADES[p.modalidade] || '')}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgvr-det"><p class="lgvr-tipo-l"><span class="lgvr-tag t-${(STATUS_P[p.status] || STATUS_P.andamento)[1]}">${(STATUS_P[p.status] || STATUS_P.andamento)[0]}</span> ${esc(p.fundamento || '')}${p.criterio ? ' · ' + esc(p.criterio) : ''} · ${esc(CATEGORIAS[p.categoria] || '')}</p>
        <h3>${esc(p.objeto)}</h3>
        <p class="lgt-p"><small>Estimado ${R$(p.valorEstimado)}${p.valorHomologado ? ` · homologado ${R$(p.valorHomologado)}` : ''}${p.contratado ? ' · contratado: ' + esc(p.contratado) : ''} · agente: ${esc(nomeDe(p.agente))}${p.setor ? ' · pedido por ' + esc(p.setor) : ''}</small></p>
        <div class="lglc-prog grande"><i style="--w:${pr.pct}%"></i></div><small>${pr.feitas} de ${pr.total} etapas concluídas</small>
        ${pz.length ? `<div class="lgou-bloco">${pz.map(x => `<p>${x.info ? '' : chip(corDias(diasAte(x.data)), dBR(x.data))} ${esc(x.txt)}</p>`).join('')}</div>` : ''}
        ${fases.map(([fase, l]) => `<div class="lglc-fase"><h4>${esc(fase)}</h4>${l.map(e => { const x = et[e.id] || {}; return `<div class="lglc-etapa ${x.feito ? 'ok' : ''}"><span class="lglc-ck" aria-hidden="true">${x.feito ? '✓' : ''}</span><div><b>${esc(e.nome)}</b>${e.opc ? ' <small>(se for o caso)</small>' : ''}<small>Lei 14.133/2021, ${esc(e.base)}${x.feito ? ` · ${dBR(x.data)} · ${esc(x.por || '')}` : ''}${e.id === 'parecer' && x.pedido && !x.feito ? ' · <b>pedido à Procuradoria em ' + dBR(x.pedido) + '</b>' : ''}</small>${x.obs ? `<small class="lglc-obs">${esc(x.obs)}</small>` : ''}${(x.anexos || []).map(a => `<a class="lglc-anexo" href="${esc(a.dados)}" download="${esc(a.nome)}" target="_blank" rel="noopener">${ic('pdf')}${esc(a.nome)}</a>`).join('')}</div>${ed || (e.id === 'parecer' && ehProc()) ? `<button type="button" class="lgt-mini" onclick="lglcEtapa('${p.id}','${e.id}')">${x.feito ? 'Editar' : e.id === 'parecer' && ehProc() ? 'Dar parecer' : 'Registrar'}</button>` : ''}</div>`; }).join('')}</div>`).join('')}
        ${contr.length ? `<div class="lgou-bloco ok"><b>Contratos</b>${contr.map(c => `<p><a href="#" onclick="lglcContrato('${c.id}');return false">Contrato ${esc(c.numero)}</a> · ${esc((c.contratado || {}).nome || '')} · ${R$(c.valor)}</p>`).join('')}</div>` : ''}
        <details class="lgou-hist"><summary>Histórico (${(p.historico || []).length})</summary><ol>${[...(p.historico || [])].reverse().map(h => `<li><small>${dBR(h.data)} · ${esc(h.por || '')}</small> ${esc(h.texto)}</li>`).join('')}</ol></details>
      </div>
      <div class="lgou-acoes">${pode() ? `<button type="button" class="lgt-mini" onclick="lglcEditarProcesso('${p.id}')">Dados do processo</button>
        ${p.status === 'andamento' && !(et.parecer || {}).feito && !(et.parecer || {}).pedido ? `<button type="button" class="lgt-mini" onclick="lglcPedirParecer('${p.id}')">Pedir parecer à Procuradoria</button>` : ''}
        ${p.status === 'andamento' ? `<button type="button" class="lgt-mini" onclick="lglcSituacao('${p.id}')">Mudar situação</button>` : ''}
        <button type="button" class="lgt-mini" onclick="lglcPublicarProcesso('${p.id}')">Publicar na Transparência</button>
        <button type="button" class="lgt-btn primario" onclick="lglcNovoContrato('${p.id}')">Registrar contrato</button>` : ''}<button type="button" class="lgt-mini" onclick="lglcImprimirProcesso('${p.id}')">Imprimir checklist</button></div></div>`);
  };
  function salvarProc(id, fn, aviso) { const d = dados(); const p = d.processos.find(x => x.id === id); if (!p) return; p.historico = p.historico || []; p.etapas = p.etapas || {}; const nota = fn(p, d); if (nota) p.historico.push({ data: new Date().toISOString(), por: meuNome(), texto: nota }); gravar(LC, d); if (aviso) UI().aviso(aviso); window.lgavAtualizar && lgavAtualizar(); }
  window.lglcEtapa = function (pid, eid) {
    const p = dados().processos.find(x => x.id === pid); const e = etapasDe(p).find(x => x.id === eid); const x = (p.etapas || {})[eid] || {};
    const f = form(e.nome, `${regra(`Lei 14.133/2021, ${e.base}.`)}
      <label class="cheio lgou-anon"><input type="checkbox" name="feito" ${x.feito || !x.data ? 'checked' : ''}> Etapa concluída</label>
      <label><span>Data</span><input name="data" type="date" value="${esc((x.data || hojeISO()).slice(0, 10))}"></label>
      ${eid === 'homologacao' ? `<label><span>Valor homologado (R$)</span><input name="valorH" inputmode="decimal" value="${p.valorHomologado ? esc(String(p.valorHomologado).replace('.', ',')) : ''}"></label><label class="cheio"><span>Vencedor / contratado</span><input name="contratado" maxlength="160" value="${esc(p.contratado || '')}"></label>` : ''}
      ${eid === 'pncp' || eid === 'edital' ? `<label class="cheio"><span>Link ou número no PNCP</span><input name="link" maxlength="300" value="${esc(x.link || '')}" placeholder="https://pncp.gov.br/app/editais/…"></label>` : ''}
      <label class="cheio"><span>${eid === 'parecer' ? 'Conclusão do parecer' : 'Observação'}</span><textarea name="obs" rows="3">${esc(x.obs || '')}</textarea></label>
      <label class="cheio"><span>Anexar documento (PDF, até 15 MB)</span><input name="arq" type="file" multiple accept=".pdf,.doc,.docx,.odt,.xls,.xlsx,.jpg,.jpeg,.png"></label>
      ${(x.anexos || []).length ? `<p class="cheio lglc-nota">Já anexados: ${x.anexos.map(a => esc(a.nome)).join(', ')}</p>` : ''}`, 'Salvar etapa', async ff => {
        const novos = []; for (const fl of ff.arq.files) { if (fl.size > 15 * 1048576) return `${fl.name} passa de 15 MB.`; novos.push({ nome: fl.name, tam: fl.size, dados: await lerArq(fl), data: new Date().toISOString(), por: meuNome() }); }
        salvarProc(pid, pp => { const y = pp.etapas[eid] = { ...(pp.etapas[eid] || {}) }; y.feito = ff.feito.checked; y.data = ff.data.value; y.por = meuNome(); y.obs = ff.obs.value.trim(); if (ff.link) y.link = ff.link.value.trim(); y.anexos = [...(y.anexos || []), ...novos];
          if (eid === 'homologacao') { pp.valorHomologado = num(ff.valorH.value) || pp.valorHomologado; pp.contratado = ff.contratado.value.trim() || pp.contratado; if (y.feito) pp.status = 'homologado'; }
          if (eid === 'contrato' && y.feito && pp.status === 'homologado') pp.status = 'contratado';
          if (eid === 'pncp' && y.feito && pp.status !== 'andamento' && (pp.etapas.contrato || {}).feito) pp.status = 'contratado';
          return `${y.feito ? 'Concluiu' : 'Atualizou'}: ${e.nome}${novos.length ? ` (${novos.length} anexo(s))` : ''}${y.obs ? ' — ' + y.obs : ''}`; }, 'Etapa registrada.');
        return { reabrir: () => lglcProcesso(pid) };
      });
  };
  window.lglcPedirParecer = function (pid) {
    salvarProc(pid, p => { p.etapas.parecer = { ...(p.etapas.parecer || {}), pedido: new Date().toISOString(), pedidoPor: meuNome() }; return 'Pediu parecer jurídico à Procuradoria (art. 53).'; }, 'Pedido enviado: aparece em “Minhas pendências” da Procuradoria.');
    lglcProcesso(pid);
  };
  window.lglcSituacao = function (pid) {
    form('Mudar a situação do processo', `<label class="cheio"><span>Situação</span><select name="st"><option value="andamento">Em andamento</option><option value="suspenso">Suspenso</option><option value="deserto">Deserto (ninguém apareceu)</option><option value="fracassado">Fracassado (nenhuma proposta válida)</option><option value="revogado">Revogado (art. 71, II)</option><option value="anulado">Anulado (art. 71, III)</option></select></label><label class="cheio"><span>Motivo *</span><textarea name="m" rows="3"></textarea></label>`, 'Salvar', f => {
      if (!f.m.value.trim()) return 'Informe o motivo.'; salvarProc(pid, p => { p.status = f.st.value; return `Situação: ${(STATUS_P[f.st.value] || ['Em andamento'])[0]} — ${f.m.value.trim()}`; }, 'Situação alterada.'); return { reabrir: () => lglcProcesso(pid) }; });
  };
  window.lglcEditarProcesso = function (pid) {
    const p = dados().processos.find(x => x.id === pid);
    form(`Dados do processo ${esc(p.numero)}`, `<label class="cheio"><span>Objeto</span><input name="objeto" value="${esc(p.objeto)}"></label><label><span>Nº do processo</span><input name="numero" value="${esc(p.numero)}"></label><label><span>Valor estimado (R$)</span><input name="valor" inputmode="decimal" value="${esc(String(p.valorEstimado || '').replace('.', ','))}"></label><label><span>Agente / pregoeiro</span><select name="agente">${optPessoas(p.agente)}</select></label><label><span>Setor que pediu</span><input name="setor" value="${esc(p.setor || '')}"></label>`, 'Salvar', f => {
      salvarProc(pid, x => { x.objeto = f.objeto.value.trim() || x.objeto; x.numero = f.numero.value.trim() || x.numero; x.valorEstimado = num(f.valor.value); x.agente = f.agente.value; x.setor = f.setor.value.trim(); return 'Dados do processo atualizados.'; }, 'Salvo.'); return { reabrir: () => lglcProcesso(pid) }; });
  };
  window.lglcPublicarProcesso = function (pid) {
    const p = dados().processos.find(x => x.id === pid); const et = p.etapas || {};
    const sub = p.modalidade === 'dispensa' ? 'Dispensas' : p.modalidade === 'inexig' ? 'Inexigibilidades' : p.status === 'homologado' || p.status === 'contratado' ? 'Resultados e homologações' : 'Editais e avisos';
    const arq = ['edital', 'publicacao', 'aviso', 'homologacao', 'autorizacao'].map(k => ((et[k] || {}).anexos || [])[0]).find(Boolean);
    publicar({ id: 'lc-' + p.id + '-' + sub.slice(0, 4), sub, titulo: `${MODALIDADES[p.modalidade]} nº ${p.numero} — ${p.objeto}`, descricao: `${p.fundamento || ''}${p.criterio ? ' · ' + p.criterio : ''} · situação: ${(STATUS_P[p.status] || STATUS_P.andamento)[0]}`, numero: p.numero, valor: p.valorHomologado || p.valorEstimado, fornecedor: p.contratado || '', data: hojeISO(), arquivo: arq ? { nome: arq.nome, tamanho: arq.tam, dados: arq.dados } : null, link: (et.edital || {}).link || (et.pncp || {}).link || '' });
  };
  window.lglcImprimirProcesso = function (pid) {
    const p = dados().processos.find(x => x.id === pid); const et = p.etapas || {};
    janela(`Processo ${p.numero}`, `<h2>${esc(MODALIDADES[p.modalidade])} · Processo nº ${esc(p.numero)}</h2><p><b>Objeto:</b> ${esc(p.objeto)}<br><b>Fundamento:</b> ${esc(p.fundamento || '')}<br><b>Valor estimado:</b> ${R$(p.valorEstimado)}${p.valorHomologado ? ` · <b>homologado:</b> ${R$(p.valorHomologado)}` : ''}${p.contratado ? `<br><b>Contratado:</b> ${esc(p.contratado)}` : ''}</p>
      <table><thead><tr><th>Etapa</th><th>Base legal</th><th>Situação</th></tr></thead><tbody>${etapasDe(p).map(e => { const x = et[e.id] || {}; return `<tr><td>${esc(e.fase)} — ${esc(e.nome)}</td><td>${esc(e.base)}</td><td>${x.feito ? '✓ ' + dBR(x.data) + (x.anexos && x.anexos.length ? ' · ' + x.anexos.length + ' doc.' : '') : e.opc ? 'se for o caso' : 'pendente'}</td></tr>`; }).join('')}</tbody></table>`);
  };

  /* ---------- contratos ---------- */
  function tContratos(el) {
    const d = dados(); const q = filtroC.q.toLowerCase();
    const l = d.contratos.filter(c => filtroC.st === 'vigentes' ? vigente(c) : filtroC.st === 'encerrados' ? !vigente(c) : filtroC.st === 'vence90' ? vigente(c) && diasAte(fimContrato(c)) <= 90 : true).filter(c => !q || [c.numero, c.objeto, (c.contratado || {}).nome, (c.contratado || {}).cnpj].join(' ').toLowerCase().includes(q))
      .sort((a, b) => String(fimContrato(a)).localeCompare(String(fimContrato(b))));
    el.innerHTML = cab('Contratos', 'Vigência, aditivos, gestor e fiscal, pagamentos e documentos', pode() ? `<button class="lgt-btn primario" type="button" onclick="lglcNovoContrato()">${ic('mais')} Contrato</button>` : '') + somente() +
      `<div class="lgf-abas" role="tablist">${[['vigentes', 'Vigentes'], ['vence90', 'Vencendo em 90 dias'], ['encerrados', 'Encerrados'], ['todos', 'Todos']].map(([k, n]) => `<button type="button" role="tab" aria-selected="${filtroC.st === k}" onclick="lglcFC('st','${k}')">${n}</button>`).join('')}</div>
      <div class="lgou-filtros"><input type="search" placeholder="Buscar número, objeto, empresa, CNPJ…" value="${esc(filtroC.q)}" oninput="lglcFC('q',this.value)" aria-label="Buscar"></div>
      <div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Contrato</th><th>Contratado</th><th style="text-align:right">Valor atual</th><th>Vigência</th><th>Gestor / fiscal</th></tr></thead><tbody>${l.map(c => { const fim = fimContrato(c); const dias = diasAte(fim); const ad = aditivoPct(c);
        return `<tr class="lgou-linha" tabindex="0" onclick="lglcContrato('${c.id}')" onkeydown="if(event.key==='Enter')lglcContrato('${c.id}')"><td><b>${esc(c.numero)}</b><small>${esc(c.objeto)}</small></td><td>${esc((c.contratado || {}).nome || '')}<small>${esc((c.contratado || {}).cnpj || '')}</small></td><td style="text-align:right">${R$(num(c.valor) + ad.ac - ad.su)}${(c.aditivos || []).length ? `<small>${c.aditivos.length} aditivo(s)</small>` : ''}</td><td>${dBR(c.inicio)} a ${dBR(fim)}<br>${vigente(c) ? chip(dias < 0 ? 'vermelho' : dias <= 90 ? 'amarelo' : 'verde', dias < 0 ? 'vencido' : `${dias} dias`) : `<small>${esc(c.status)}</small>`}</td><td><small>${esc(nomeDe(c.gestor))}<br>${esc(nomeDe(c.fiscal))}</small></td></tr>`; }).join('') || '<tr><td colspan="5" class="lgt-vazio"><b>Nenhum contrato aqui.</b></td></tr>'}</tbody></table></div>`;
  }
  /* 24/12/2026: ao escolher o processo, o objeto do contrato vem do processo se ainda estiver em branco (a pessoa pode mudar) */
  window.lglcProcObjeto = function (sel) {
    const f = sel.form, pr = dados().processos.find(y => y.id === sel.value); if (!f || !pr || !f.objeto || f.objeto.value.trim()) return;
    f.objeto.value = pr.objeto || ''; f.objeto.dispatchEvent(new Event('input', { bubbles: true }));
    let n = f.querySelector('.lglc-veio'); if (!n) { n = document.createElement('small'); n.className = 'lglc-veio'; n.style.cssText = 'display:block;color:var(--lg28-muted,#667085);margin-top:4px'; f.objeto.insertAdjacentElement('afterend', n); }
    n.textContent = 'Copiado do processo ' + (pr.numero || '') + '. Confira e ajuste se precisar.';
  };
  window.lglcKpi = function (k) {   /* indicador do painel inicial → lista filtrada (24/12/2026) */
    if (k === 'andamento') { filtroP.st = 'andamento'; filtroP.q = ''; lglcAbrir('processos'); }
    else { filtroC.st = k; filtroC.q = ''; lglcAbrir('contratos'); }
  };
  window.lglcFC = (k, v) => { filtroC[k] = v; desenhar(); if (k === 'q') { const i = $('#view-lglc-contratos .lgou-filtros input'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } } };
  window.lglcNovoContrato = function (pid, cid) {
    if (!pode()) return UI().aviso('Sem permissão.', 'erro');
    const d = dados(); const p = pid ? d.processos.find(x => x.id === pid) : null; const c = cid ? d.contratos.find(x => x.id === cid) : null; const x = c || {};
    form(c ? `Editar contrato ${esc(c.numero)}` : 'Registrar contrato', `
      <label><span>Nº do contrato</span><input name="numero" maxlength="30" value="${esc(x.numero || '')}" placeholder="Automático se vazio"></label>
      <label><span>Processo</span><select name="proc" onchange="lglcProcObjeto(this)"><option value="">— sem processo no sistema —</option>${d.processos.map(y => `<option value="${y.id}" ${(x.processoId || (p && p.id)) === y.id ? 'selected' : ''}>${esc(y.numero)} · ${esc(y.objeto.slice(0, 60))}</option>`).join('')}</select></label>
      <label class="cheio"><span>Objeto *</span><input name="objeto" maxlength="250" value="${esc(x.objeto || (p ? p.objeto : ''))}"></label>
      <label><span>Contratado (razão social) *</span><input name="nome" maxlength="160" value="${esc((x.contratado || {}).nome || (p ? p.contratado || '' : ''))}" list="lglc-forn"><datalist id="lglc-forn">${d.fornecedores.map(fo => `<option value="${esc(fo.nome)}">`).join('')}</datalist></label>
      <label><span>CNPJ / CPF</span><input name="cnpj" maxlength="20" value="${esc((x.contratado || {}).cnpj || '')}"></label>
      <label><span>Valor global (R$) *</span><input name="valor" inputmode="decimal" value="${esc(String(x.valor || (p ? p.valorHomologado || '' : '')).replace('.', ','))}"></label>
      <label><span>Assinatura</span><input name="assin" type="date" value="${esc((x.assinatura || hojeISO()).slice(0, 10))}"></label>
      <label><span>Início da vigência *</span><input name="inicio" type="date" value="${esc(x.inicio || hojeISO())}"></label>
      <label><span>Fim da vigência *</span><input name="fim" type="date" value="${esc(x.fim || addDias(hojeISO(), 365))}"></label>
      <label><span>Gestor do contrato (art. 117)</span><select name="gestor">${optPessoas(x.gestor)}</select></label>
      <label><span>Fiscal do contrato (art. 117)</span><select name="fiscal">${optPessoas(x.fiscal)}</select></label>
      <label><span>Garantia (art. 96)</span><select name="gtipo">${['Sem garantia', 'Caução em dinheiro', 'Seguro-garantia', 'Fiança bancária', 'Título da dívida pública'].map(g => `<option ${((x.garantia || {}).tipo || 'Sem garantia') === g ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
      <label><span>Valor / validade da garantia</span><input name="gval" maxlength="60" value="${esc((x.garantia || {}).texto || '')}" placeholder="Ex.: R$ 2.500,00 até 31/12/2027"></label>
      <label class="cheio lgou-anon"><input type="checkbox" name="continuo" ${x.continuo ? 'checked' : ''}> Serviço contínuo (pode ser prorrogado até 10 anos — arts. 106 e 107)</label>
      <label class="cheio"><span>Contrato assinado (PDF)</span><input name="arq" type="file" accept=".pdf,.doc,.docx,.jpg,.png"></label>`, c ? 'Salvar' : 'Registrar contrato', async f => {
        if (!f.objeto.value.trim() || !f.nome.value.trim() || !num(f.valor.value) || !f.inicio.value || !f.fim.value) return 'Preencha objeto, contratado, valor e vigência.';
        if (f.fim.value < f.inicio.value) return 'O fim da vigência é antes do início.';
        let arq = null; const fl = f.arq.files[0]; if (fl) { if (fl.size > 15 * 1048576) return 'O arquivo passa de 15 MB.'; arq = { nome: fl.name, tam: fl.size, dados: await lerArq(fl), data: new Date().toISOString(), por: meuNome() }; }
        const dd = dados(); const y = c ? dd.contratos.find(z => z.id === c.id) : { id: uid('ct'), aditivos: [], apostilas: [], pagamentos: [], ocorrencias: [], anexos: [], status: 'vigente', historico: [], criadoEm: new Date().toISOString() };
        Object.assign(y, { numero: f.numero.value.trim() || y.numero || seq(dd, 'contrato'), processoId: f.proc.value, objeto: f.objeto.value.trim(), contratado: { nome: f.nome.value.trim(), cnpj: f.cnpj.value.trim() }, valor: num(f.valor.value), assinatura: f.assin.value, inicio: f.inicio.value, fim: f.fim.value, gestor: f.gestor.value, fiscal: f.fiscal.value, garantia: { tipo: f.gtipo.value, texto: f.gval.value.trim() }, continuo: f.continuo.checked });
        if (arq) y.anexos = [...(y.anexos || []), arq]; y.historico = y.historico || []; y.historico.push({ data: new Date().toISOString(), por: meuNome(), texto: c ? 'Dados do contrato alterados.' : 'Contrato registrado.' });
        if (!c) dd.contratos.push(y);
        const pp = y.processoId && dd.processos.find(z => z.id === y.processoId); if (pp && !c) { pp.etapas = pp.etapas || {}; pp.etapas.contrato = { feito: true, data: f.assin.value, por: meuNome(), obs: 'Contrato ' + y.numero, anexos: arq ? [arq] : [] }; pp.contratado = pp.contratado || y.contratado.nome; if (['homologado', 'andamento'].includes(pp.status)) pp.status = 'contratado'; }
        if (!dd.fornecedores.some(fo => fo.nome.toLowerCase() === y.contratado.nome.toLowerCase())) dd.fornecedores.push({ id: uid('fo'), nome: y.contratado.nome, cnpj: y.contratado.cnpj, docs: [] });
        gravar(LC, dd); UI().aviso(c ? 'Contrato salvo.' : `Contrato ${y.numero} registrado. Lembre de divulgar no PNCP (art. 94).`); return { reabrir: () => lglcContrato(y.id) };
      });
  };
  window.lglcContrato = function (cid) {
    const d = dados(); const c = d.contratos.find(x => x.id === cid); if (!c) return; const fim = fimContrato(c); const ad = aditivoPct(c); const p = c.processoId && d.processos.find(x => x.id === c.processoId);
    const notas = fiscal().filter(n => n.contrato === cid); const ed = pode();
    const minhaFunc = [c.gestor, c.fiscal].map(x => String(x || '').toLowerCase()).includes(meuLogin());
    const pagos = (c.pagamentos || []).reduce((s, x) => s + num(x.valor), 0);
    UI().abrirModal(`<div class="lgt-form lglc-ficha"><div class="lgt-modal-cab"><h2 id="lgt-modal-t">Contrato ${esc(c.numero)} · ${esc((c.contratado || {}).nome || '')}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div>
      <div class="lgvr-det"><p class="lgvr-tipo-l">${vigente(c) ? chip(diasAte(fim) < 0 ? 'vermelho' : diasAte(fim) <= 90 ? 'amarelo' : 'verde', diasAte(fim) < 0 ? 'vencido' : `vence em ${diasAte(fim)} dias`) : `<span class="lgvr-tag t-er">${esc(c.status)}</span>`} ${dBR(c.inicio)} a ${dBR(fim)}${c.continuo ? ' · serviço contínuo' : ''}${p ? ` · <a href="#" onclick="lglcProcesso('${p.id}');return false">processo ${esc(p.numero)}</a>` : ''}</p>
        <h3>${esc(c.objeto)}</h3>
        <div class="lglc-num"><div><small>Valor original</small><b>${R$(c.valor)}</b></div><div><small>Acréscimos / supressões</small><b>${R$(ad.ac)} / ${R$(ad.su)}</b><small class="${ad.pAc > 25 ? 'erro' : ''}">${ad.pAc.toFixed(1).replace('.', ',')}% de 25% (art. 125)</small></div><div><small>Valor atual</small><b>${R$(num(c.valor) + ad.ac - ad.su)}</b></div><div><small>Pago</small><b>${R$(pagos)}</b></div></div>
        <p class="lgt-p"><small>CNPJ ${esc((c.contratado || {}).cnpj || '—')} · gestor: ${esc(nomeDe(c.gestor))} · fiscal: ${esc(nomeDe(c.fiscal))} · garantia: ${esc((c.garantia || {}).tipo || 'sem')} ${esc((c.garantia || {}).texto || '')}${(c.pncp || {}).data ? ` · PNCP em ${dBR(c.pncp.data)}` : ` · <b>divulgação no PNCP: até ${dBR(addUteis(c.assinatura || c.inicio, p && !DIRETA.includes(p.modalidade) ? 20 : 10))}</b>`}</small></p>
        ${(c.anexos || []).length ? `<p>${c.anexos.map(a => `<a class="lglc-anexo" href="${esc(a.dados)}" download="${esc(a.nome)}" target="_blank" rel="noopener">${ic('pdf')}${esc(a.nome)}</a>`).join(' ')}</p>` : ''}
        ${(c.aditivos || []).length ? `<div class="lgou-bloco"><b>Termos aditivos</b>${c.aditivos.map(a => `<p>${esc(a.numero)}º · ${dBR(a.data)} · ${esc(a.tipo)}${num(a.acrescimo) ? ' · +' + R$(a.acrescimo) : ''}${num(a.supressao) ? ' · −' + R$(a.supressao) : ''}${a.novoFim ? ' · nova vigência até ' + dBR(a.novoFim) : ''}<br><small>${esc(a.justificativa || '')}</small>${a.anexo ? ` <a class="lglc-anexo" href="${esc(a.anexo.dados)}" download="${esc(a.anexo.nome)}" target="_blank">${esc(a.anexo.nome)}</a>` : ''}</p>`).join('')}</div>` : ''}
        ${(c.apostilas || []).length ? `<div class="lgou-bloco"><b>Apostilamentos (art. 136)</b>${c.apostilas.map(a => `<p>${dBR(a.data)} · ${esc(a.texto)}${num(a.valor) ? ' · ' + R$(a.valor) : ''}</p>`).join('')}</div>` : ''}
        ${(c.pagamentos || []).length ? `<div class="lgou-bloco"><b>Medições e pagamentos</b><table class="lgt-tabela"><thead><tr><th>Competência</th><th>NF</th><th>Recebimento (art. 140)</th><th style="text-align:right">Valor</th><th>Pago</th></tr></thead><tbody>${c.pagamentos.map(x => `<tr><td>${esc(x.competencia || '')}</td><td>${esc(x.nf || '')}</td><td>${esc(x.recebimento || '')}</td><td style="text-align:right">${R$(x.valor)}</td><td>${x.pago ? dBR(x.pago) : '—'}</td></tr>`).join('')}</tbody></table></div>` : ''}
        ${(c.ocorrencias || []).concat(notas.map(n => ({ ...n, fiscal: true }))).length ? `<div class="lgou-bloco"><b>Registro de ocorrências (art. 117, § 1º)</b>${(c.ocorrencias || []).concat(notas.map(n => ({ ...n, fiscal: true }))).sort((a, b) => String(a.data).localeCompare(String(b.data))).map(o => `<p><small>${dBR(o.data)} · ${esc(o.por || '')}${o.tipo ? ' · ' + esc(o.tipo) : ''}</small><br>${esc(o.texto)}</p>`).join('')}</div>` : ''}
        <details class="lgou-hist"><summary>Histórico (${(c.historico || []).length})</summary><ol>${[...(c.historico || [])].reverse().map(h => `<li><small>${dBR(h.data)} · ${esc(h.por || '')}</small> ${esc(h.texto)}</li>`).join('')}</ol></details>
      </div>
      <div class="lgou-acoes">${ed ? `<button type="button" class="lgt-mini" onclick="lglcNovoContrato('','${c.id}')">Editar dados</button>
        <button type="button" class="lgt-mini" onclick="lglcAditivo('${c.id}')">Termo aditivo</button><button type="button" class="lgt-mini" onclick="lglcApostila('${c.id}')">Apostilamento</button>
        <button type="button" class="lgt-mini" onclick="lglcPagamento('${c.id}')">Medição / pagamento</button><button type="button" class="lgt-mini" onclick="lglcPncpContrato('${c.id}')">Divulgado no PNCP</button>
        ${vigente(c) ? `<button type="button" class="lgt-mini" onclick="lglcEncerrar('${c.id}')">Encerrar / rescindir</button>` : ''}<button type="button" class="lgt-mini" onclick="lglcPublicarContrato('${c.id}')">Publicar na Transparência</button>` : ''}
        ${ed || minhaFunc ? `<button type="button" class="lgt-btn primario" onclick="lglcOcorrencia('${c.id}')">Registrar ocorrência</button>` : ''}</div></div>`);
  };
  function salvarCt(id, fn, aviso) { const d = dados(); const c = d.contratos.find(x => x.id === id); if (!c) return; c.historico = c.historico || []; const nota = fn(c, d); if (nota) c.historico.push({ data: new Date().toISOString(), por: meuNome(), texto: nota }); gravar(LC, d); if (aviso) UI().aviso(aviso); window.lgavAtualizar && lgavAtualizar(); }
  window.lglcAditivo = function (cid) {
    const c = dados().contratos.find(x => x.id === cid); const ad = aditivoPct(c);
    form(`Termo aditivo · contrato ${esc(c.numero)}`, `${regra(`Acréscimos e supressões até 25% do valor inicial atualizado (art. 125; 50% só para acréscimos em reforma de edifício ou equipamento). Já usado: ${ad.pAc.toFixed(1).replace('.', ',')}% de acréscimo. Prorrogação de serviço contínuo: arts. 106 e 107 (até 10 anos).`)}
      <label><span>Tipo</span><select name="tipo"><option>Prorrogação de prazo</option><option>Acréscimo de valor</option><option>Supressão de valor</option><option>Prazo e valor</option><option>Alteração qualitativa</option></select></label>
      <label><span>Data</span><input name="data" type="date" value="${hojeISO()}"></label>
      <label><span>Nova vigência até</span><input name="fim" type="date"></label>
      <label><span>Acréscimo (R$)</span><input name="ac" inputmode="decimal"></label><label><span>Supressão (R$)</span><input name="su" inputmode="decimal"></label>
      <label class="cheio"><span>Justificativa *</span><textarea name="just" rows="3"></textarea></label>
      <label class="cheio"><span>Termo assinado (PDF)</span><input name="arq" type="file" accept=".pdf,.doc,.docx"></label><p class="lglc-aviso cheio" id="lglc-pct"></p>`, 'Registrar aditivo', async f => {
        if (!f.just.value.trim()) return 'A justificativa é obrigatória.';
        const nAc = ad.ac + num(f.ac.value); if (nAc / (num(c.valor) || 1) > .5) return 'Acréscimo acima de 50%: não permitido (art. 125).';
        let arq = null; const fl = f.arq.files[0]; if (fl) arq = { nome: fl.name, tam: fl.size, dados: await lerArq(fl) };
        salvarCt(cid, x => { x.aditivos = x.aditivos || []; const n = x.aditivos.length + 1; x.aditivos.push({ id: uid('ad'), numero: n, tipo: f.tipo.value, data: f.data.value, novoFim: f.fim.value, acrescimo: num(f.ac.value), supressao: num(f.su.value), justificativa: f.just.value.trim(), anexo: arq }); return `${n}º termo aditivo: ${f.tipo.value}.`; }, 'Aditivo registrado. Divulgue no PNCP.');
        return { reabrir: () => lglcContrato(cid) };
      });
    const pct = () => { const el = $('#lglc-pct'); const v = (ad.ac + num($('#lgt-modal [name=ac]').value)) / (num(c.valor) || 1) * 100; el.textContent = `Acréscimos somados: ${v.toFixed(1).replace('.', ',')}% do valor inicial.`; el.classList.toggle('erro', v > 25); };
    $('#lgt-modal [name=ac]').oninput = pct;
  };
  window.lglcApostila = cid => form('Apostilamento (art. 136)', `${regra('Para reajuste previsto no contrato, atualização de dotação, compensações e penalidades financeiras: não precisa de termo aditivo.')}<label><span>Data</span><input name="data" type="date" value="${hojeISO()}"></label><label><span>Novo valor ou diferença (R$)</span><input name="v" inputmode="decimal"></label><label class="cheio"><span>O que foi apostilado *</span><textarea name="t" rows="3" placeholder="Ex.: Reajuste anual pelo IPCA de 4,2%, conforme cláusula 8ª."></textarea></label>`, 'Registrar', f => {
    if (!f.t.value.trim()) return 'Descreva o apostilamento.'; salvarCt(cid, x => { x.apostilas = x.apostilas || []; x.apostilas.push({ data: f.data.value, valor: num(f.v.value), texto: f.t.value.trim() }); return 'Apostilamento: ' + f.t.value.trim(); }, 'Apostilamento registrado.'); return { reabrir: () => lglcContrato(cid) }; });
  window.lglcPagamento = cid => form('Medição e pagamento', `${regra('Recebimento provisório pelo fiscal e definitivo pelo gestor ou comissão (art. 140). Pagamentos em ordem cronológica de exigibilidade (art. 141).')}<label><span>Competência</span><input name="comp" type="month" value="${hojeISO().slice(0, 7)}"></label><label><span>Nota fiscal</span><input name="nf" maxlength="40"></label><label><span>Valor (R$) *</span><input name="v" inputmode="decimal"></label><label><span>Recebimento</span><select name="rec"><option>Provisório (fiscal)</option><option>Definitivo (gestor)</option></select></label><label><span>Pago em</span><input name="pago" type="date"></label>`, 'Registrar', f => {
    if (!num(f.v.value)) return 'Informe o valor.'; salvarCt(cid, x => { x.pagamentos = x.pagamentos || []; x.pagamentos.push({ competencia: f.comp.value, nf: f.nf.value.trim(), valor: num(f.v.value), recebimento: f.rec.value, pago: f.pago.value }); return `Medição ${f.comp.value}: ${R$(num(f.v.value))} (${f.rec.value}).`; }, 'Registrado.'); return { reabrir: () => lglcContrato(cid) }; });
  window.lglcPncpContrato = cid => form('Divulgação no PNCP (art. 94)', `<label><span>Data da divulgação</span><input name="data" type="date" value="${hojeISO()}"></label><label class="cheio"><span>Link no PNCP</span><input name="link" maxlength="300" placeholder="https://pncp.gov.br/app/contratos/…"></label>`, 'Salvar', f => {
    salvarCt(cid, x => { x.pncp = { data: f.data.value, link: f.link.value.trim() }; const p = x.processoId && dados().processos.find(z => z.id === x.processoId); return 'Divulgado no PNCP em ' + dBR(f.data.value); }, 'Divulgação registrada.');
    const dd = dados(); const c = dd.contratos.find(z => z.id === cid); const p = c && c.processoId && dd.processos.find(z => z.id === c.processoId); if (p) { p.etapas = p.etapas || {}; p.etapas.pncp = { feito: true, data: f.data.value, por: meuNome(), link: f.link.value.trim() }; gravar(LC, dd); }
    return { reabrir: () => lglcContrato(cid) }; });
  window.lglcEncerrar = cid => form('Encerrar ou rescindir', `<label class="cheio"><span>Situação</span><select name="st"><option value="encerrado">Encerrado (fim da vigência / objeto entregue)</option><option value="rescindido">Extinto antes do prazo (arts. 137 a 139)</option></select></label><label class="cheio"><span>Motivo / termo</span><textarea name="t" rows="3"></textarea></label>`, 'Confirmar', f => {
    salvarCt(cid, x => { x.status = f.st.value; x.encerradoEm = hojeISO(); return `Contrato ${f.st.value}${f.t.value.trim() ? ': ' + f.t.value.trim() : ''}.`; }, 'Situação do contrato alterada.'); return { reabrir: () => lglcContrato(cid) }; });
  window.lglcOcorrencia = function (cid) {
    form('Registrar ocorrência', `${regra('O fiscal anota tudo o que acontece na execução e determina o que for preciso para corrigir faltas ou defeitos (art. 117, § 1º). O que passar da competência dele vai ao gestor/autoridade (§ 2º).')}<label><span>Tipo</span><select name="tipo"><option>Acompanhamento</option><option>Notificação à contratada</option><option>Atraso</option><option>Defeito / irregularidade</option><option>Recebimento</option><option>Sugestão de sanção (art. 156)</option></select></label><label><span>Data</span><input name="data" type="date" value="${hojeISO()}"></label><label class="cheio"><span>O que aconteceu *</span><textarea name="t" rows="4"></textarea></label>`, 'Registrar', f => {
      if (!f.t.value.trim()) return 'Descreva a ocorrência.';
      if (pode()) salvarCt(cid, x => { x.ocorrencias = x.ocorrencias || []; x.ocorrencias.push({ data: f.data.value, tipo: f.tipo.value, texto: f.t.value.trim(), por: meuNome() }); return 'Ocorrência: ' + f.tipo.value; }, 'Ocorrência registrada.');
      else { const l = fiscal(); l.push({ id: uid('fi'), contrato: cid, data: f.data.value, tipo: f.tipo.value, texto: f.t.value.trim(), por: meuNome(), login: meuLogin() }); gravar(FISC, l); UI().aviso('Ocorrência registrada.'); }
      return { reabrir: () => lglcContrato(cid) };
    });
  };
  window.lglcPublicarContrato = function (cid) {
    const c = dados().contratos.find(x => x.id === cid); const a = (c.anexos || [])[0];
    publicar({ id: 'lc-ct-' + c.id, sub: 'Contratos', titulo: `Contrato nº ${c.numero} — ${c.objeto}`, descricao: `${(c.contratado || {}).nome || ''} · vigência ${dBR(c.inicio)} a ${dBR(fimContrato(c))} · gestor ${nomeDe(c.gestor)} · fiscal ${nomeDe(c.fiscal)}`, numero: c.numero, valor: num(c.valor), fornecedor: (c.contratado || {}).nome || '', data: c.assinatura || c.inicio, arquivo: a ? { nome: a.nome, tamanho: a.tam, dados: a.dados } : null, link: (c.pncp || {}).link || '' });
    (c.aditivos || []).forEach(ad => publicar({ id: 'lc-ad-' + ad.id, sub: 'Termos aditivos', titulo: `${ad.numero}º termo aditivo ao contrato nº ${c.numero}`, descricao: `${ad.tipo}${ad.novoFim ? ' · vigência até ' + dBR(ad.novoFim) : ''}`, numero: c.numero, valor: num(ad.acrescimo) - num(ad.supressao), fornecedor: (c.contratado || {}).nome || '', data: ad.data, arquivo: ad.anexo ? { nome: ad.anexo.nome, tamanho: ad.anexo.tam, dados: ad.anexo.dados } : null }, true));
    if (c.fiscal || c.gestor) publicar({ id: 'lc-fi-' + c.id, sub: 'Fiscais designados', titulo: `Gestor e fiscal do contrato nº ${c.numero}`, descricao: `Gestor: ${nomeDe(c.gestor)} · Fiscal: ${nomeDe(c.fiscal)}`, numero: c.numero, data: c.assinatura || c.inicio }, true);
  };

  /* ---------- atas ---------- */
  function tAtas(el) {
    const d = dados();
    el.innerHTML = cab('Atas de registro de preços', 'Vigência de 1 ano, prorrogável por igual período se o preço continuar vantajoso (art. 84)', pode() ? `<button class="lgt-btn primario" type="button" onclick="lglcAta()">${ic('mais')} Ata</button>` : '') + somente() +
      `<div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Ata</th><th>Fornecedor</th><th>Objeto</th><th>Vigência</th><th class="acoes-col"></th></tr></thead><tbody>${d.atas.map(a => `<tr><td><b>${esc(a.numero)}</b><small>${a.propria ? 'Câmara é gerenciadora' : 'Adesão (carona)'}</small></td><td>${esc(a.fornecedor)}</td><td>${esc(a.objeto)}<small>${esc(a.saldo || '')}</small></td><td>${dBR(a.inicio)} a ${dBR(a.fim)}<br>${chip(corDias(diasAte(a.fim)), diasAte(a.fim) < 0 ? 'vencida' : diasAte(a.fim) + ' dias')}</td><td class="acoes-col">${pode() ? `<button class="lgt-mini" type="button" onclick="lglcAta('${a.id}')">Editar</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="lgt-vazio"><b>Nenhuma ata registrada.</b></td></tr>'}</tbody></table></div>`;
  }
  window.lglcAta = function (id) {
    const d = dados(); const a = id ? d.atas.find(x => x.id === id) : {};
    form(id ? 'Editar ata' : 'Nova ata de registro de preços', `<label><span>Nº da ata</span><input name="numero" value="${esc(a.numero || '')}"></label><label><span>Fornecedor *</span><input name="forn" value="${esc(a.fornecedor || '')}"></label><label class="cheio"><span>Objeto *</span><input name="obj" value="${esc(a.objeto || '')}"></label><label><span>Início</span><input name="ini" type="date" value="${esc(a.inicio || hojeISO())}"></label><label><span>Fim</span><input name="fim" type="date" value="${esc(a.fim || addDias(hojeISO(), 365))}"></label><label class="cheio lgou-anon"><input type="checkbox" name="propria" ${a.propria !== false ? 'checked' : ''}> A Câmara é o órgão gerenciador</label><label class="cheio"><span>Itens e saldo</span><textarea name="saldo" rows="3" placeholder="Ex.: Papel A4: 200 de 500 caixas usadas">${esc(a.saldo || '')}</textarea></label>`, 'Salvar', f => {
      if (!f.forn.value.trim() || !f.obj.value.trim()) return 'Preencha fornecedor e objeto.';
      const dd = dados(); const x = id ? dd.atas.find(z => z.id === id) : { id: uid('at') }; Object.assign(x, { numero: f.numero.value.trim() || x.numero || seq(dd, 'ata'), fornecedor: f.forn.value.trim(), objeto: f.obj.value.trim(), inicio: f.ini.value, fim: f.fim.value, propria: f.propria.checked, saldo: f.saldo.value.trim() });
      if (!id) dd.atas.push(x); gravar(LC, dd); UI().aviso('Ata salva.'); });
  };

  /* ---------- fornecedores ---------- */
  const DOCS = ['CND federal (Receita/PGFN)', 'FGTS (CRF)', 'CNDT trabalhista', 'Certidão estadual', 'Certidão municipal', 'Falência e recuperação judicial', 'Consulta CEIS/CNEP (sanções)'];
  function tFornecedores(el) {
    const d = dados();
    el.innerHTML = cab('Fornecedores', 'Cadastro e validade das certidões (habilitação fiscal, social e trabalhista — art. 68)', pode() ? `<button class="lgt-btn primario" type="button" onclick="lglcFornecedor()">${ic('mais')} Fornecedor</button>` : '') + somente() +
      `<div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Fornecedor</th><th>Certidões</th><th>Contratos</th><th class="acoes-col"></th></tr></thead><tbody>${d.fornecedores.map(f => { const venc = (f.docs || []).filter(x => x.validade && diasAte(x.validade) < 0).length; const ct = d.contratos.filter(c => (c.contratado || {}).nome && c.contratado.nome.toLowerCase() === f.nome.toLowerCase());
        return `<tr><td><b>${esc(f.nome)}</b><small>${esc(f.cnpj || '')}${f.contato ? ' · ' + esc(f.contato) : ''}</small></td><td>${(f.docs || []).map(x => `<span class="lglc-doc ${x.validade && diasAte(x.validade) < 0 ? 'venc' : ''}" title="${esc(x.tipo)}">${esc(x.tipo.split(' ')[0])} ${x.validade ? dBR(x.validade) : ''}</span>`).join(' ') || '<small>—</small>'}${venc ? '<br>' + chip('vermelho', venc + ' vencida(s)') : ''}</td><td>${ct.length ? ct.map(c => `<a href="#" onclick="lglcContrato('${c.id}');return false">${esc(c.numero)}</a>`).join(', ') : '—'}</td><td class="acoes-col">${pode() ? `<button class="lgt-mini" type="button" onclick="lglcFornecedor('${f.id}')">Editar</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="4" class="lgt-vazio"><b>Nenhum fornecedor.</b><span>Os contratados entram aqui sozinhos ao registrar o contrato.</span></td></tr>'}</tbody></table></div>`;
  }
  window.lglcFornecedor = function (id) {
    const d = dados(); const f0 = id ? d.fornecedores.find(x => x.id === id) : { docs: [] };
    form(id ? 'Editar fornecedor' : 'Novo fornecedor', `<label><span>Razão social *</span><input name="nome" value="${esc(f0.nome || '')}"></label><label><span>CNPJ / CPF</span><input name="cnpj" value="${esc(f0.cnpj || '')}"></label><label class="cheio"><span>Contato</span><input name="contato" value="${esc(f0.contato || '')}" placeholder="Telefone, e-mail, representante"></label>
      <div class="cheio"><b>Certidões (validade)</b></div>${DOCS.map((t, k) => { const x = (f0.docs || []).find(z => z.tipo === t) || {}; return `<label><span>${esc(t)}</span><input name="doc${k}" type="date" value="${esc(x.validade || '')}"></label>`; }).join('')}`, 'Salvar', f => {
        if (!f.nome.value.trim()) return 'Informe a razão social.';
        const dd = dados(); const x = id ? dd.fornecedores.find(z => z.id === id) : { id: uid('fo') };
        Object.assign(x, { nome: f.nome.value.trim(), cnpj: f.cnpj.value.trim(), contato: f.contato.value.trim(), docs: DOCS.map((t, k) => ({ tipo: t, validade: f['doc' + k].value })).filter(z => z.validade) });
        if (!id) dd.fornecedores.push(x); gravar(LC, dd); UI().aviso('Fornecedor salvo.'); });
  };

  /* ---------- relatórios ---------- */
  function tRelatorios(el) {
    const d = dados(); const ano = new Date().getFullYear();
    const doAno = d.processos.filter(p => String(p.criadoEm || '').slice(0, 4) === String(ano));
    const porMod = {}; doAno.forEach(p => { const k = MODALIDADES[p.modalidade]; porMod[k] = porMod[k] || { n: 0, v: 0 }; porMod[k].n++; porMod[k].v += num(p.valorHomologado || p.valorEstimado); });
    el.innerHTML = cab('Relatórios de contratações', `Exercício ${ano}`, `<button class="lgt-btn" type="button" onclick="lglcCSV('processos')">Planilha de processos</button><button class="lgt-btn" type="button" onclick="lglcCSV('contratos')">Planilha de contratos</button>`) +
      `<div class="lgvr-kpis"><div><b>${doAno.length}</b><span>processos em ${ano}</span></div><div><b>${R$(doAno.reduce((s, p) => s + num(p.valorHomologado || p.valorEstimado), 0))}</b><span>valor dos processos</span></div><div><b>${doAno.filter(p => DIRETA.includes(p.modalidade)).length}</b><span>contratações diretas</span></div><div><b>${d.contratos.filter(vigente).length}</b><span>contratos vigentes</span></div></div>
      <div class="lgt-card"><h3>Por forma de contratação</h3><table class="lgt-tabela"><thead><tr><th>Forma</th><th style="text-align:right">Processos</th><th style="text-align:right">Valor</th></tr></thead><tbody>${Object.entries(porMod).map(([k, v]) => `<tr><td>${esc(k)}</td><td style="text-align:right">${v.n}</td><td style="text-align:right">${R$(v.v)}</td></tr>`).join('') || '<tr><td colspan="3">—</td></tr>'}</tbody></table></div>`;
  }
  window.lglcCSV = function (tipo) {
    const d = dados(); const lin = tipo === 'processos'
      ? [['Processo', 'Forma', 'Fundamento', 'Objeto', 'Categoria', 'Valor estimado', 'Valor homologado', 'Contratado', 'Situação', 'Fase', 'Aberto em']].concat(d.processos.map(p => [p.numero, MODALIDADES[p.modalidade], p.fundamento || '', p.objeto, CATEGORIAS[p.categoria] || '', p.valorEstimado || '', p.valorHomologado || '', p.contratado || '', (STATUS_P[p.status] || STATUS_P.andamento)[0], faseAtual(p), dBR(p.criadoEm)]))
      : [['Contrato', 'Contratado', 'CNPJ', 'Objeto', 'Valor original', 'Aditivos (+)', 'Supressões (−)', 'Início', 'Fim', 'Gestor', 'Fiscal', 'Situação', 'PNCP']].concat(d.contratos.map(c => { const a = aditivoPct(c); return [c.numero, (c.contratado || {}).nome || '', (c.contratado || {}).cnpj || '', c.objeto, c.valor, a.ac, a.su, dBR(c.inicio), dBR(fimContrato(c)), nomeDe(c.gestor), nomeDe(c.fiscal), c.status, (c.pncp || {}).data ? dBR(c.pncp.data) : '']; }));
    const csv = '﻿' + lin.map(l => l.map(x => `"${String(x).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `${tipo}-${hojeISO()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  /* ---------- quem não tem o painel: fiscais/gestores e Procuradoria ---------- */
  function tFiscalizar(el) {
    const d = dados(); const l = d.contratos.filter(c => [c.gestor, c.fiscal].map(x => String(x || '').toLowerCase()).includes(meuLogin()));
    el.innerHTML = cab('Contratos que acompanho', 'Você foi designado gestor ou fiscal destes contratos (Lei 14.133/2021, art. 117)') + regra('O fiscal acompanha a execução, anota as ocorrências e avisa o gestor sobre o que passar da competência dele. Use “Registrar ocorrência” dentro do contrato.') +
      `<div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Contrato</th><th>Contratado</th><th>Vigência</th><th>Sua função</th></tr></thead><tbody>${l.map(c => `<tr class="lgou-linha" onclick="lglcContrato('${c.id}')"><td><b>${esc(c.numero)}</b><small>${esc(c.objeto)}</small></td><td>${esc((c.contratado || {}).nome || '')}</td><td>${dBR(c.inicio)} a ${dBR(fimContrato(c))}</td><td>${String(c.gestor || '').toLowerCase() === meuLogin() ? 'Gestor' : ''}${String(c.fiscal || '').toLowerCase() === meuLogin() ? ' Fiscal' : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="lgt-vazio"><b>Nenhum contrato com você.</b></td></tr>'}</tbody></table></div>`;
  }
  /* 24/12/2026: painel da Procuradoria — processos com parecer pedido e ainda não dado (só leitura) */
  window.lglcPareceresPendentes = () => dados().processos.filter(p => { const x = (p.etapas || {}).parecer || {}; return x.pedido && !x.feito; })
    .map(p => { const x = p.etapas.parecer; const dias = Math.floor((new Date() - new Date(x.pedido)) / 864e5); return { id: p.id, numero: p.numero, objeto: p.objeto, pedido: x.pedido, por: x.pedidoPor || '', dias, cor: dias > 10 ? 'vermelho' : dias > 5 ? 'amarelo' : 'verde' }; });
  function tPareceres(el) {
    const l = dados().processos.filter(p => ((p.etapas || {}).parecer || {}).pedido);
    el.innerHTML = cab('Pareceres de licitação', 'Análise jurídica dos processos de contratação (Lei 14.133/2021, art. 53 e art. 72, III)') + regra('A Procuradoria analisa a legalidade do processo (edital, minuta de contrato, contratação direta) e registra a conclusão com o parecer anexado. Abra o processo e use “Dar parecer”.') +
      `<div class="lgt-tabela-wrap"><table class="lgt-tabela"><thead><tr><th>Processo</th><th>Objeto</th><th>Pedido em</th><th>Situação</th></tr></thead><tbody>${l.map(p => { const x = p.etapas.parecer; const dias = Math.floor((new Date() - new Date(x.pedido)) / 864e5); return `<tr class="lgou-linha" onclick="lglcProcesso('${p.id}')"><td><b>${esc(p.numero)}</b><small>${esc(MODALIDADES[p.modalidade])}</small></td><td>${esc(p.objeto)}</td><td>${dBR(x.pedido)}<small>${esc(x.pedidoPor || '')}</small></td><td>${x.feito ? `<span class="lgvr-tag t-ok">Parecer dado ${dBR(x.data)}</span>` : chip(dias > 10 ? 'vermelho' : dias > 5 ? 'amarelo' : 'verde', `aguardando há ${dias} dia(s)`)}</td></tr>`; }).join('') || '<tr><td colspan="4" class="lgt-vazio"><b>Nenhum pedido de parecer.</b></td></tr>'}</tbody></table></div>`;
  }

  /* ---------- Portal da Transparência ---------- */
  function publicar(it, quieto) {
    if (typeof transpLer !== 'function' || typeof transpSalvar !== 'function') { if (!quieto) UI().aviso('O Portal da Transparência não está disponível aqui.', 'erro'); return; }
    if (!(window.lgNivelArea && lgNivelArea('transparencia') === 'edicao') && !pode()) { if (!quieto) UI().aviso('Sem permissão para publicar.', 'erro'); return; }
    const agora = new Date().toISOString(); const l = transpLer().filter(x => x.id !== it.id);
    l.push({ cat: 'licitacoes', origem: 'licitacoes', publicado: true, criadoEm: agora, atualizadoEm: agora, competencia: String(it.data || hojeISO()).slice(0, 7), descricao: '', ...it });
    transpSalvar(l); if (!quieto) UI().aviso('Publicado no Portal da Transparência (Licitações › ' + it.sub + ').');
  }

  /* ---------- formulário e impressão ---------- */
  function form(titulo, campos, botao, ok) {
    UI().abrirModal(`<form class="lgt-form" novalidate><div class="lgt-modal-cab"><h2 id="lgt-modal-t">${titulo}</h2><button type="button" class="lgt-x" onclick="lgtFechar()" aria-label="Fechar">×</button></div><div class="lgt-campos">${campos}</div><p class="lgt-erro" role="alert"></p><div class="lgt-modal-rod"><button type="button" class="lgt-btn" onclick="lgtFechar()">Cancelar</button><button type="submit" class="lgt-btn primario">${botao}</button></div></form>`);
    const f = $('#lgt-modal form');
    f.onsubmit = async e => { e.preventDefault(); const b = f.querySelector('button[type=submit]'); b.disabled = true;
      try { const r = await ok(f); if (typeof r === 'string') { f.querySelector('.lgt-erro').textContent = r; b.disabled = false; return; } UI().fecharModal(); if (r && r.reabrir) setTimeout(r.reabrir, 60); desenhar(); }
      catch (x) { f.querySelector('.lgt-erro').textContent = 'Não foi possível salvar: ' + (x.message || x); b.disabled = false; } };
    return f;
  }
  function janela(titulo, corpo) {
    const w = window.open('', '_blank'); if (!w) return UI().aviso('Permita janelas pop-up para imprimir.', 'erro');
    const S = window.LG_SYNC || {};
    w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>@page{size:A4;margin:18mm}body{font:11pt/1.5 Arial,sans-serif;color:#111;max-width:800px;margin:24px auto;padding:0 20px}header{text-align:center;border-bottom:1.5px solid #222;padding-bottom:8px;margin-bottom:18px}header b{display:block;font-size:13pt;text-transform:uppercase}table{width:100%;border-collapse:collapse;font-size:10pt}th,td{border:1px solid #bbb;padding:5px 7px;text-align:left;vertical-align:top}th{background:#f1f1f1}button{position:fixed;top:10px;right:10px}@media print{button{display:none}}</style></head><body><button onclick="print()">Imprimir / PDF</button><header><b>${esc(S.camaraNome || 'Câmara Municipal')}</b>Licitações e Contratos</header>${corpo}</body></html>`);
    w.document.close();
  }

  /* ---------- pendências ---------- */
  const fxAntes = window.lgfxPendencias;
  window.lgfxPendencias = function () {
    let out = []; try { out = fxAntes ? fxAntes() : []; } catch (e) { }
    try {
      const d = dados(); const dest = ['area:licitacoes'];
      d.processos.forEach(p => {
        prazosProcesso(p).filter(x => x.alerta).forEach(x => out.push({ dest, chave: `lc:pncp:${p.id}`, titulo: `Divulgar no PNCP: processo ${p.numero}`, texto: x.txt, prazo: { cor: corDias(diasAte(x.data)), txt: dBR(x.data) }, area: 'licitacoes', abrir: () => { lglcAbrir('processos'); setTimeout(() => lglcProcesso(p.id), 80); } }));
        const pa = (p.etapas || {}).parecer; if (pa && pa.pedido && !pa.feito) out.push({ dest: ['perfil:procurador'], chave: `lc:parecer:${p.id}`, titulo: `Parecer jurídico: processo ${p.numero}`, texto: p.objeto, prazo: { cor: 'amarelo', txt: 'pedido em ' + dBR(pa.pedido) }, abrir: () => { lglcAbrir('pareceres'); setTimeout(() => lglcProcesso(p.id), 80); } });
      });
      d.contratos.filter(vigente).forEach(c => {
        const dias = diasAte(fimContrato(c)); if (dias > 120) return;
        const marco = dias < 0 ? 'vencido' : dias <= 30 ? '30' : dias <= 60 ? '60' : dias <= 90 ? '90' : '120';
        const quem = [...dest, ...[c.gestor].filter(Boolean).map(l => 'u:' + l)];
        out.push({ dest: quem, chave: `lc:venc:${c.id}:${marco}`, titulo: `Contrato ${c.numero} ${dias < 0 ? 'vencido' : 'vence em ' + dias + ' dias'}`, texto: `${(c.contratado || {}).nome || ''} · ${c.objeto}${c.continuo ? ' · avaliar prorrogação (arts. 106/107)' : ' · planejar nova contratação'}`, prazo: { cor: corDias(dias), txt: dBR(fimContrato(c)) }, abrir: () => { lglcAbrir('contratos'); setTimeout(() => lglcContrato(c.id), 80); } });
      });
      d.atas.filter(a => diasAte(a.fim) <= 30 && diasAte(a.fim) >= -5).forEach(a => out.push({ dest, chave: `lc:ata:${a.id}`, titulo: `Ata ${a.numero} vence em ${diasAte(a.fim)} dias`, texto: a.objeto, prazo: { cor: corDias(diasAte(a.fim)), txt: dBR(a.fim) }, abrir: () => lglcAbrir('atas') }));
    } catch (e) { }
    return out;
  };

  /* ---------- estilos ---------- */
  const css = document.createElement('style'); css.id = 'lglc-style'; css.textContent = `
  .lglc-prog{height:7px;border-radius:99px;background:var(--lg28-inset);overflow:hidden;min-width:90px}.lglc-prog i{display:block;height:100%;width:var(--w);background:linear-gradient(90deg,#2fbf71,#19e3d0)}.lglc-prog.grande{height:10px;margin:10px 0 4px}
  .lglc-fase{margin-top:16px}.lglc-fase h4{margin:0 0 6px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--lg28-muted)}
  .lglc-etapa{display:grid;grid-template-columns:24px 1fr auto;gap:10px;align-items:start;padding:9px 10px;border:1px solid var(--lg28-stroke);border-radius:10px;margin-bottom:6px}.lglc-etapa small{display:block;color:var(--lg28-muted);font-size:12px}.lglc-etapa.ok{background:color-mix(in srgb,#2fbf71 8%,transparent);border-color:color-mix(in srgb,#2fbf71 35%,transparent)}
  .lglc-ck{width:22px;height:22px;border-radius:50%;border:2px solid var(--lg28-stroke);display:grid;place-items:center;font-weight:800;color:#fff;font-size:13px}.lglc-etapa.ok .lglc-ck{background:#2fbf71;border-color:#2fbf71}
  .lglc-obs{font-style:italic}.lglc-anexo{display:inline-flex;gap:6px;align-items:center;margin:4px 8px 0 0;font-size:12.5px;font-weight:600}.lglc-anexo .lgv31-ic{width:15px;height:15px}
  .lglc-num{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:10px 0}.lglc-num>div{padding:10px;border-radius:10px;background:var(--lg28-inset)}.lglc-num small{display:block;color:var(--lg28-muted);font-size:11.5px}.lglc-num b{font-size:15px}.lglc-num .erro{color:#e5484d}
  .lglc-aviso{font-size:13px;margin:0;padding:8px 10px;border-radius:8px;background:var(--lg28-inset)}.lglc-aviso:empty{display:none}.lglc-aviso.erro{background:color-mix(in srgb,#e5484d 14%,transparent)}
  .lglc-nota{display:block;font-size:12px;color:var(--lg28-muted);margin-top:8px}
  .lglc-doc{display:inline-block;font-size:11px;padding:2px 6px;border-radius:6px;background:var(--lg28-inset);margin:1px}.lglc-doc.venc{background:color-mix(in srgb,#e5484d 18%,transparent)}
  @media(max-width:700px){.lglc-num{grid-template-columns:1fr 1fr}}`;
  document.head.appendChild(css);
  addEventListener('storage', e => { if (/^(lglc_v1|lglc_fiscal_v1)/.test(e.key || '')) redesenhar(); });
})();
