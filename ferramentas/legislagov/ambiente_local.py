#!/usr/bin/env python3
"""Ambiente LOCAL de teste do LegislaGov: Câmara fictícia "Vila Esperança" com um usuário de cada cargo.

Uso:
  export LG_DADOS=/caminho/para/dados-de-teste      (pasta descartável, nunca a de produção)
  export LG_SENHA_TESTE='uma senha só para testes'
  python3 ferramentas/legislagov/ambiente_local.py   (cria a Câmara e os usuários; pode rodar de novo)
  bash ferramentas/legislagov/servidor_local.sh       (sobe o servidor em http://127.0.0.1:8780)
Depois, entre como "Ricardo" e rode dados_ficticios.js no console (ou ferramentas/legislagov/telas.py semear).
Nenhum dado real; nenhuma senha fica gravada no repositório.
"""
import os, sys
RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, RAIZ)
os.environ.setdefault("LG_BANCO", "1")
if not os.environ.get("LG_DADOS"):
    sys.exit("Defina LG_DADOS com uma pasta de TESTE.")
if "dados_servidor" in os.environ["LG_DADOS"] or os.environ["LG_DADOS"].startswith("/var/lib/legislagov"):
    sys.exit("LG_DADOS parece ser a pasta de produção. Use uma pasta de teste.")
SENHA = os.environ.get("LG_SENHA_TESTE") or sys.exit("Defina LG_SENHA_TESTE.")
import lgapi, lgacesso, lgseg

CAM = os.environ.get("LG_CAMARA_TESTE", "vila-esperanca-sp")
USUARIOS = [('presidente', 'Carlos Andrade', 'vereador'), ('vereadora', 'Lúcia Martins', 'vereador'), ('vereador2', 'Paulo Ribeiro', 'vereador'),
            ('procuradora', 'Helena Duarte', 'procurador'), ('diretora', 'Érika Santos', 'diretora'), ('contador', 'Márcio Lopes', 'contabil'),
            ('tesoureira', 'Sandra Costa', 'tesoureira'), ('ouvidora', 'Marta Souza', 'ouvidor'), ('pregoeiro', 'Renato Alves', 'licitacao'),
            ('servidor', 'João Lima', 'servidor')]
g = lgapi._geral()
g.execute("INSERT OR IGNORE INTO camaras(id,nome,cidade,uf,cnpj,ativo,criado,por) VALUES(?,?,?,?,?,1,?,?)",
          (CAM, 'Câmara Municipal de Vila Esperança', 'Vila Esperança', 'SP', '', lgapi.agora(), 'ambiente_local'))
with lgapi._trava:
    lgapi.semear(CAM)
    cargos = {c['id']: c for c in lgacesso.CARGOS_CAMARA}
    existentes = {u['usuario'] for u in lgapi.usuarios(CAM)}
    for login, nome, cg in USUARIOS:
        if login in existentes:
            continue
        c = cargos[cg]
        lgapi._criar_usuario(CAM, {'usuario': login, 'nome': nome, 'cargoId': c['id'], 'cargo': c['nome'], 'setor': c['setor'], 'perfil': c['perfil'],
                                   'orgao': 'cam', 'municipio': 'Vila Esperança — SP', 'ativo': True, 'pendente': False}, SENHA)
    for u in lgapi.usuarios(CAM):   # as contas da GR que a Câmara já cria também recebem a senha de teste
        if u['usuario'] in ('Ricardo', 'Geraldo'):
            lgapi._cam(CAM).execute("UPDATE usuarios SET senha=? WHERE id=?", (lgapi.hash_senha(SENHA), u['id']))
        lgseg.termos_porta('camara', 'camara:' + u['id'], lgseg.TERMOS_VERSAO, '127.0.0.1', 'ambiente_local')
print("Câmara de teste:", CAM, "· usuários:", ", ".join(u['usuario'] for u in lgapi.usuarios(CAM)))
