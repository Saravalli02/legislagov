// dados fictícios da Câmara de Vila Esperança (rodar no painel, logado como administrador)
(() => {
  const V = [['v1','Carlos Andrade','PSD','presidente'],['v2','Lúcia Martins','MDB','vereadora'],['v3','Paulo Ribeiro','PT','vereador2'],
             ['v4','Ana Beatriz Rocha','PL',''],['v5','José Carvalho','União',''],['v6','Fernanda Lima','PSB',''],['v7','Rogério Nunes','Republicanos',''],
             ['v8','Tânia Moreira','PP',''],['v9','Wagner Prado','PSDB','']];
  localStorage.setItem('lgv_camara_v1', JSON.stringify({ vereadores: V.map(([id, nome, partido, usuario]) => ({ id, nome, completo: nome, partido, usuario })), presidente: 'v1', historico: [] }));
  const d = n => { const x = new Date(); x.setDate(x.getDate() - n); return x; };
  const br = x => x.toLocaleDateString('pt-BR'), tl = x => x.toLocaleString('pt-BR');
  const P = [
    ['PL', '012', 'Institui o programa municipal de hortas comunitárias nas escolas', 'v2', 'protocolado', 1, ''],
    ['PL', '011', 'Dispõe sobre a denominação de via pública no Jardim das Flores', 'v3', 'analise', 6, ''],
    ['PL', '010', 'Autoriza o Poder Executivo a firmar convênio para transporte escolar rural', 'v1', 'comissao', 12, 'Justiça e Redação'],
    ['PL', '009', 'Altera a Lei nº 1.245/2019, que trata do horário de funcionamento do comércio', 'v5', 'comissao', 20, 'Finanças e Orçamento'],
    ['PL', '008', 'Cria o Conselho Municipal da Juventude', 'v6', 'votacao', 25, ''],
    ['PL', '007', 'Dispõe sobre a coleta seletiva em prédios públicos municipais', 'v4', 'aguardando_exec', 33, ''],
    ['PL', '006', 'Declara de utilidade pública a Associação de Pais e Amigos dos Excepcionais', 'v7', 'concluido', 48, ''],
    ['REQ', '031', 'Requer informações sobre a manutenção das estradas rurais do bairro Água Limpa', 'v3', 'enviado', 0, ''],
    ['REQ', '030', 'Requer cópia do contrato de iluminação pública vigente', 'v8', 'concluido', 15, ''],
    ['IND', '044', 'Indica a instalação de lombada na Rua São Paulo, em frente à escola estadual', 'v2', 'protocolado', 2, ''],
    ['IND', '043', 'Indica a poda de árvores na Praça da Matriz', 'v9', 'concluido', 9, ''],
    ['MOC', '005', 'Moção de aplausos à equipe de saúde da família do bairro Santa Rita', 'v6', 'votacao', 4, ''],
    ['PL', '005', 'Proíbe o uso de fogos de artifício com estampido no Município', 'v5', 'rejeitado', 60, ''],
    ['PL', '004', 'Dispõe sobre a obrigatoriedade de placas em obras públicas', 'v4', 'devolvido', 18, ''],
  ];
  const nomeV = id => (V.find(v => v[0] === id) || [])[1];
  // pareceres jurídicos fictícios (para a pesquisa de pareceres anteriores)
  const PARECER = {
    PL010: 'Pela constitucionalidade e legalidade. Matéria de interesse local (CF, art. 30, I); a autorização para convênio não cria despesa sem dotação. Recomenda-se emenda para indicar a fonte de recursos.',
    PL009: 'Pela legalidade, com ressalva: a alteração de horário do comércio é de competência municipal (Súmula Vinculante 38), mas o texto deve preservar as regras de feriados previstas em lei federal.',
    PL008: 'Pela constitucionalidade. A criação de conselho consultivo por iniciativa parlamentar é admitida quando não interfere na estrutura administrativa do Executivo nem cria cargos.',
    PL007: 'Pela legalidade. A obrigação de coleta seletiva em prédios públicos atende à Política Nacional de Resíduos Sólidos (Lei 12.305/2010) e não gera despesa nova relevante.',
    PL006: 'Pela legalidade. A entidade comprovou funcionamento regular há mais de um ano e finalidade não lucrativa, conforme exige a lei municipal de utilidade pública.' };
  const TL = { protocolado: ['Protocolado', 'Encaminhado ao Presidente para despacho'], enviado: ['Enviado à Câmara'],
    analise: ['Protocolado', 'Despachado pelo Presidente', 'Encaminhado à Procuradoria para parecer'],
    comissao: ['Protocolado', 'Despachado pelo Presidente', 'Parecer da Procuradoria anexado', 'Encaminhado à Comissão'],
    votacao: ['Protocolado', 'Parecer da Procuradoria anexado', 'Parecer da Comissão anexado', 'Incluído na Ordem do Dia'],
    aguardando_exec: ['Protocolado', 'Parecer da Comissão anexado', 'Aprovado em votação (9 a 0)', 'Encaminhado ao Poder Executivo'],
    concluido: ['Protocolado', 'Aprovado em votação', 'Sancionado'], rejeitado: ['Protocolado', 'Rejeitado em votação (3 a 6)'],
    devolvido: ['Protocolado', 'Devolvido ao autor para correção'] };
  const novos = P.map(([t, n, em, aut, st, dias, com], i) => {
    const ano = new Date().getFullYear(), ev = TL[st] || ['Protocolado'];
    return { id: 'demo-' + t + n, numero: `${t} ${n}/${ano}`, full: `${t}-${ano}-${n.padStart(5, '0')}`, autor: 'Ver. ' + nomeV(aut), autorId: aut, ementa: em,
      unidade: 'Gabinete do Vereador ' + nomeV(aut), comissao: com, status: st, resultado: st === 'votacao' && i === 4 ? '' : (st === 'concluido' ? 'aprovado' : ''),
      data: br(d(dias)), tipo: t, tipoNome: { PL: 'Projeto de Lei', REQ: 'Requerimento', IND: 'Indicação', MOC: 'Moção' }[t], docs: [],
      timeline: ev.map((label, k) => ({ date: tl(d(Math.max(0, dias - k * 2))), label: label === 'Parecer da Procuradoria anexado' && PARECER[t + n] ? 'Parecer jurídico da Procuradoria Legislativa: ' + PARECER[t + n] : label })),
      ...(PARECER[t + n] ? { parecerJuridico: PARECER[t + n] } : {}) };
  });
  protocolos = [...novos, ...protocolos.filter(p => !String(p.id).startsWith('demo-'))];
  salvarProtocolos(); try { renderAll(); } catch (e) { }
  return protocolos.length;
})()
