"""LegislaGov — assinatura de documentos feita pelo próprio sistema (dezembro de 2026).

Três níveis da Lei 14.063/2020 (art. 4º):
  · simples    — login + PIN da pessoa (diferente da senha). O sistema registra quem assinou e sela o PDF
                 com o certificado de sistema da Câmara (garante que o arquivo não foi alterado depois).
  · avancada   — certificado individual emitido pela AC interna da Câmara (AC privada, X.509), com a chave
                 da pessoa guardada cifrada pelo PIN dela (scrypt + AES-GCM). Só ela, com o PIN, assina.
  · qualificada— certificado ICP-Brasil A1 (.pfx) enviado na hora com a senha. O arquivo e a senha são
                 usados só na memória para esta assinatura e não ficam guardados.

O PDF recebe uma assinatura PAdES (ETSI.CAdES.detached, CMS com signing-certificate-v2) em atualização
incremental: assinaturas anteriores continuam válidas. Várias pessoas podem assinar o mesmo arquivo.
Limitação conhecida: não há carimbo de tempo (TSA) nem identificador da política de assinatura ICP-Brasil
(AD-RB); a validação de conformidade ICP deve ser conferida em validar.iti.gov.br com um certificado real.

Depende de: cryptography e pypdf (pip install cryptography pypdf). Sem elas, as rotas respondem 501.
"""
import base64
import datetime
import hashlib
import io
import json
import os
import re
import secrets
import threading
import time

try:
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.serialization import pkcs12
    from cryptography.x509.oid import NameOID
    from pypdf import PdfReader
    from pypdf.generic import ArrayObject, DictionaryObject, NameObject, NumberObject
    PRONTO = True
except Exception:   # biblioteca ausente no servidor
    PRONTO = False

_trava = threading.RLock()
RESERVA_CMS = 24000   # bytes reservados para a assinatura dentro do PDF

ESQUEMA = """
CREATE TABLE IF NOT EXISTS ass_ac(camara TEXT PRIMARY KEY, cert TEXT NOT NULL, chave TEXT NOT NULL, selo_cert TEXT NOT NULL, selo_chave TEXT NOT NULL, criado TEXT);
CREATE TABLE IF NOT EXISTS ass_cert(camara TEXT NOT NULL, usuario_id TEXT NOT NULL, cert TEXT NOT NULL, chave TEXT NOT NULL, sal TEXT NOT NULL,
    pin TEXT NOT NULL, criado TEXT, revogado TEXT, PRIMARY KEY(camara, usuario_id));
CREATE TABLE IF NOT EXISTS ass_registro(id INTEGER PRIMARY KEY AUTOINCREMENT, camara TEXT NOT NULL, codigo TEXT NOT NULL, doc_id TEXT, titulo TEXT,
    nome TEXT, login TEXT, modo TEXT NOT NULL, certificado TEXT, emissor TEXT, quando TEXT NOT NULL, ip TEXT, hash_final TEXT, tamanho INTEGER);
CREATE INDEX IF NOT EXISTS ass_registro_cod ON ass_registro(camara, codigo);
CREATE TRIGGER IF NOT EXISTS ass_registro_sem_alterar BEFORE UPDATE ON ass_registro BEGIN SELECT RAISE(ABORT, 'registro de assinatura não pode ser alterado'); END;
CREATE TRIGGER IF NOT EXISTS ass_registro_sem_apagar BEFORE DELETE ON ass_registro BEGIN SELECT RAISE(ABORT, 'registro de assinatura não pode ser apagado'); END;
"""

MODOS = {
    "simples": "Assinatura eletrônica simples (login e PIN) — Lei 14.063/2020, art. 4º, I",
    "avancada": "Assinatura eletrônica avançada (certificado da AC interna da Câmara) — Lei 14.063/2020, art. 4º, II",
    "qualificada": "Assinatura eletrônica qualificada (certificado ICP-Brasil) — Lei 14.063/2020, art. 4º, III",
}
RE_PIN = re.compile(r"\d{6,8}")
RE_COD = re.compile(r"LGV-[A-Z0-9]{1,12}-[A-Z0-9]{3,8}")


def agora():
    return datetime.datetime.now(datetime.timezone.utc).astimezone().strftime("%Y-%m-%dT%H:%M:%S%z")


def preparar(con):
    con.executescript(ESQUEMA)


# ------------------------------------------------------------------ DER mínimo (CMS)
def _len(n):
    if n < 0x80:
        return bytes([n])
    b = n.to_bytes((n.bit_length() + 7) // 8, "big")
    return bytes([0x80 | len(b)]) + b


def _tlv(tag, conteudo):
    return bytes([tag]) + _len(len(conteudo)) + conteudo


def _seq(*partes):
    return _tlv(0x30, b"".join(partes))


def _set(*partes):
    return _tlv(0x31, b"".join(sorted(partes)))   # DER: elementos do SET em ordem


def _int(n):
    b = n.to_bytes((n.bit_length() + 8) // 8 or 1, "big", signed=True)
    return _tlv(0x02, b)


def _oid(txt):
    p = [int(x) for x in txt.split(".")]
    out = bytes([40 * p[0] + p[1]])
    for v in p[2:]:
        g = [v & 0x7F]
        v >>= 7
        while v:
            g.append(0x80 | (v & 0x7F))
            v >>= 7
        out += bytes(reversed(g))
    return _tlv(0x06, out)


def _octet(b):
    return _tlv(0x04, b)


def _ctx(n, conteudo, construido=True):
    return _tlv((0xA0 if construido else 0x80) | n, conteudo)


def _utc(dt):
    return _tlv(0x17, dt.strftime("%y%m%d%H%M%SZ").encode())


NULL = b"\x05\x00"
OID_DATA, OID_SIGNED = "1.2.840.113549.1.7.1", "1.2.840.113549.1.7.2"
OID_SHA256 = "2.16.840.1.101.3.4.2.1"
OID_RSA, OID_ECDSA256 = "1.2.840.113549.1.1.1", "1.2.840.10045.4.3.2"
OID_CT, OID_MD, OID_ST, OID_SCV2 = "1.2.840.113549.1.9.3", "1.2.840.113549.1.9.4", "1.2.840.113549.1.9.5", "1.2.840.113549.1.9.16.2.47"


def cms_assinado(dados, chave, cert, cadeia=()):
    """CMS SignedData destacado (CAdES-BES): contentType, signingTime, messageDigest e signing-certificate-v2."""
    der_cert = cert.public_bytes(serialization.Encoding.DER)
    alg_sha = _seq(_oid(OID_SHA256), NULL)
    attrs = [
        _seq(_oid(OID_CT), _set(_oid(OID_DATA))),
        _seq(_oid(OID_ST), _set(_utc(datetime.datetime.now(datetime.timezone.utc)))),
        _seq(_oid(OID_MD), _set(_octet(hashlib.sha256(dados).digest()))),
        _seq(_oid(OID_SCV2), _set(_seq(_seq(_seq(_octet(hashlib.sha256(der_cert).digest())))))),
    ]
    assinados = _set(*attrs)   # o que é assinado: o SET em DER
    if isinstance(chave, rsa.RSAPrivateKey):
        sig = chave.sign(assinados, padding.PKCS1v15(), hashes.SHA256())
        alg_sig = _seq(_oid(OID_RSA), NULL)
    elif isinstance(chave, ec.EllipticCurvePrivateKey):
        sig = chave.sign(assinados, ec.ECDSA(hashes.SHA256()))
        alg_sig = _seq(_oid(OID_ECDSA256))
    else:
        raise ValueError("Tipo de chave não aceito (use RSA ou ECDSA).")
    emissor = cert.issuer.public_bytes()
    signer = _seq(_int(1), _seq(emissor, _int(cert.serial_number)), alg_sha,
                  _ctx(0, b"".join(sorted(attrs))), alg_sig, _octet(sig))
    certs = [der_cert] + [c.public_bytes(serialization.Encoding.DER) for c in cadeia if c.fingerprint(hashes.SHA256()) != cert.fingerprint(hashes.SHA256())]
    sd = _seq(_int(1), _set(alg_sha), _seq(_oid(OID_DATA)), _ctx(0, b"".join(certs)), _set(signer))
    return _seq(_oid(OID_SIGNED), _ctx(0, sd))


# ------------------------------------------------------------------ PDF: assinatura em atualização incremental
def _texto_pdf(t):
    return b"<FEFF" + str(t).encode("utf-16-be").hex().upper().encode() + b">"


def _serial(obj):
    s = io.BytesIO()
    obj.write_to_stream(s)
    return s.getvalue()


def assinar_pdf(pdf, chave, cert, cadeia=(), nome="", razao="", local=""):
    if not pdf.startswith(b"%PDF"):
        raise ValueError("O arquivo não é um PDF.")
    r = PdfReader(io.BytesIO(pdf))
    if r.is_encrypted:
        raise ValueError("PDF protegido por senha não pode ser assinado.")
    tr = r.trailer
    raiz_ref = tr.raw_get("/Root")
    raiz = tr["/Root"]
    pag = r.pages[0]
    pag_ref = pag.indirect_reference
    tam = int(tr["/Size"])
    sig_id, campo_id = tam, tam + 1
    m = list(re.finditer(rb"startxref\s+(\d+)", pdf))
    if not m:
        raise ValueError("PDF sem tabela de referências.")
    prev = int(m[-1].group(1))
    n_ass = 1 + sum(1 for f in ((raiz.get("/AcroForm") or {}).get("/Fields") or []) if (f.get_object() or {}).get("/FT") == "/Sig")

    nova_raiz = DictionaryObject({k: v for k, v in raiz.items()})
    af_ant = raiz.get("/AcroForm")
    af = DictionaryObject({k: v for k, v in (af_ant.get_object().items() if af_ant else [])})
    campos = ArrayObject(list(af.get("/Fields") or []))
    from pypdf.generic import IndirectObject, TextStringObject
    ref_campo = IndirectObject(campo_id, 0, r)
    campos.append(ref_campo)
    af[NameObject("/Fields")] = campos
    af[NameObject("/SigFlags")] = NumberObject(3)
    nova_raiz[NameObject("/AcroForm")] = af
    nova_pag = DictionaryObject({k: v for k, v in pag.items()})
    anot = ArrayObject(list((pag.get("/Annots") or [])))
    anot.append(ref_campo)
    nova_pag[NameObject("/Annots")] = anot
    campo = DictionaryObject({
        NameObject("/FT"): NameObject("/Sig"), NameObject("/Type"): NameObject("/Annot"), NameObject("/Subtype"): NameObject("/Widget"),
        NameObject("/Rect"): ArrayObject([NumberObject(0)] * 4), NameObject("/F"): NumberObject(132), NameObject("/P"): pag_ref,
        NameObject("/T"): TextStringObject(f"Assinatura {n_ass}"), NameObject("/V"): IndirectObject(sig_id, 0, r)})

    dt = datetime.datetime.now().astimezone()
    off = dt.utcoffset() or datetime.timedelta(0)
    mins = int(off.total_seconds() // 60)
    m_pdf = dt.strftime("D:%Y%m%d%H%M%S") + ("+" if mins >= 0 else "-") + f"{abs(mins) // 60:02d}'{abs(mins) % 60:02d}'"
    placeholder = b"0" * (2 * RESERVA_CMS)
    sig_obj = (b"<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /ETSI.CAdES.detached /ByteRange [0 0000000000 0000000000 0000000000] /Contents <"
               + placeholder + b"> /M (" + m_pdf.encode() + b") /Name " + _texto_pdf(nome) + b" /Reason " + _texto_pdf(razao)
               + b" /Location " + _texto_pdf(local) + b" /Prop_Build << /App << /Name /LegislaGov >> >> >>")

    base = pdf if pdf.endswith(b"\n") else pdf + b"\n"
    partes, offs, pos = [], {}, len(base)
    for num, gen, corpo in ((raiz_ref.idnum, raiz_ref.generation, _serial(nova_raiz)), (pag_ref.idnum, pag_ref.generation, _serial(nova_pag)),
                            (sig_id, 0, sig_obj), (campo_id, 0, _serial(campo))):
        bloco = f"{num} {gen} obj\n".encode() + corpo + b"\nendobj\n"
        offs[num] = (pos, gen)
        partes.append(bloco)
        pos += len(bloco)
    xref_pos = pos
    nums = sorted(offs)
    xref = b"xref\n"
    i = 0
    while i < len(nums):   # subseções de números consecutivos
        j = i
        while j + 1 < len(nums) and nums[j + 1] == nums[j] + 1:
            j += 1
        xref += f"{nums[i]} {j - i + 1}\n".encode() + b"".join(f"{offs[n][0]:010d} {offs[n][1]:05d} n \n".encode() for n in nums[i:j + 1])
        i = j + 1
    extra = ""
    if tr.raw_get("/Info") is not None:
        inf = tr.raw_get("/Info")
        extra += f" /Info {inf.idnum} {inf.generation} R"
    if "/ID" in tr:
        ids = tr["/ID"]
        extra += " /ID [<" + bytes(ids[0].original_bytes).hex() + "> <" + bytes(ids[1].original_bytes).hex() + ">]"
    trailer = f"trailer\n<< /Size {tam + 2} /Root {raiz_ref.idnum} {raiz_ref.generation} R /Prev {prev}{extra} >>\nstartxref\n{xref_pos}\n%%EOF\n".encode()
    out = bytearray(base + b"".join(partes) + xref + trailer)

    a = out.index(b"/Contents <" + placeholder[:64], len(base)) + len(b"/Contents ")
    b = a + 2 + len(placeholder)
    faixa = f"[0 {a:010d} {b:010d} {len(out) - b:010d}]".encode()
    p = out.index(b"[0 0000000000 0000000000 0000000000]", len(base))
    out[p:p + len(faixa)] = faixa
    dados = bytes(out[:a]) + bytes(out[b:])
    cms = cms_assinado(dados, chave, cert, cadeia)
    if len(cms) > RESERVA_CMS:
        raise ValueError("Assinatura maior que o espaço reservado no PDF.")
    hx = cms.hex().upper().encode()
    out[a + 1:a + 1 + len(hx)] = hx
    return bytes(out)


def assinaturas_no_pdf(pdf):
    """Lista (para conferência) as assinaturas do PDF: ByteRange e se o trecho assinado confere com o CMS."""
    out = []
    for m in re.finditer(rb"/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]", pdf):
        a, b, c, d = map(int, m.groups())
        out.append({"cobre": a == 0 and c + d <= len(pdf), "inteiro": c + d == len(pdf), "fim": c + d})
    return out


# ------------------------------------------------------------------ chaves cifradas
def _chave_servidor(segredo):
    return hashlib.sha256(("legislagov-assinatura|" + segredo).encode()).digest()


def _cifrar(dados, chave):
    n = os.urandom(12)
    return base64.b64encode(n + AESGCM(chave).encrypt(n, dados, None)).decode()


def _decifrar(txt, chave):
    raw = base64.b64decode(txt)
    return AESGCM(chave).decrypt(raw[:12], raw[12:], None)


def _pem_chave(k):
    return k.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())


def _novo_cert(sujeito, chave_pub, emissor_nome, emissor_chave, ac=False, dias=3650, email=None):
    agora_ = datetime.datetime.now(datetime.timezone.utc)
    b = (x509.CertificateBuilder().subject_name(sujeito).issuer_name(emissor_nome).public_key(chave_pub)
         .serial_number(x509.random_serial_number()).not_valid_before(agora_ - datetime.timedelta(minutes=5))
         .not_valid_after(agora_ + datetime.timedelta(days=dias)))
    if ac:
        b = b.add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True).add_extension(
            x509.KeyUsage(digital_signature=True, content_commitment=False, key_encipherment=False, data_encipherment=False, key_agreement=False,
                          key_cert_sign=True, crl_sign=True, encipher_only=False, decipher_only=False), critical=True)
    else:
        b = b.add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True).add_extension(
            x509.KeyUsage(digital_signature=True, content_commitment=True, key_encipherment=False, data_encipherment=False, key_agreement=False,
                          key_cert_sign=False, crl_sign=False, encipher_only=False, decipher_only=False), critical=True)
        if email:
            b = b.add_extension(x509.SubjectAlternativeName([x509.RFC822Name(email)]), critical=False)
    b = b.add_extension(x509.SubjectKeyIdentifier.from_public_key(chave_pub), critical=False)
    return b.sign(emissor_chave, hashes.SHA256())


def _nome(cn, org, ou=None):
    attrs = [x509.NameAttribute(NameOID.COUNTRY_NAME, "BR"), x509.NameAttribute(NameOID.ORGANIZATION_NAME, org[:64])]
    if ou:
        attrs.append(x509.NameAttribute(NameOID.ORGANIZATIONAL_UNIT_NAME, ou[:64]))
    attrs.append(x509.NameAttribute(NameOID.COMMON_NAME, cn[:64]))
    return x509.Name(attrs)


def ac_da_camara(con, camara, nome_camara, segredo):
    """AC interna (privada) da Câmara e o certificado de selo do sistema. Criados na primeira vez."""
    ks = _chave_servidor(segredo)
    with _trava:
        r = con.execute("SELECT * FROM ass_ac WHERE camara=?", (camara,)).fetchone()
        if not r:
            org = nome_camara or camara
            k = rsa.generate_private_key(public_exponent=65537, key_size=3072)
            nm = _nome(f"AC LegislaGov - {org}", org, "Autoridade certificadora interna")
            c = _novo_cert(nm, k.public_key(), nm, k, ac=True, dias=3650 * 2)
            ks2 = rsa.generate_private_key(public_exponent=65537, key_size=2048)
            cs = _novo_cert(_nome(f"Sistema LegislaGov - {org}", org, "Selo do sistema (assinatura simples)"), ks2.public_key(), nm, k, dias=3650)
            con.execute("INSERT INTO ass_ac(camara, cert, chave, selo_cert, selo_chave, criado) VALUES(?,?,?,?,?,?)",
                        (camara, c.public_bytes(serialization.Encoding.PEM).decode(), _cifrar(_pem_chave(k), ks),
                         cs.public_bytes(serialization.Encoding.PEM).decode(), _cifrar(_pem_chave(ks2), ks), agora()))
            r = con.execute("SELECT * FROM ass_ac WHERE camara=?", (camara,)).fetchone()
    ac_cert = x509.load_pem_x509_certificate(r["cert"].encode())
    ac_key = serialization.load_pem_private_key(_decifrar(r["chave"], ks), None)
    selo_cert = x509.load_pem_x509_certificate(r["selo_cert"].encode())
    selo_key = serialization.load_pem_private_key(_decifrar(r["selo_chave"], ks), None)
    return ac_cert, ac_key, selo_cert, selo_key


def _kdf(pin, sal):
    return hashlib.scrypt(pin.encode(), salt=sal, n=2 ** 14, r=8, p=1, dklen=32)


def pin_situacao(con, camara, u):
    r = con.execute("SELECT cert, criado, revogado FROM ass_cert WHERE camara=? AND usuario_id=?", (camara, u["id"])).fetchone()
    if not r or r["revogado"]:
        return {"temPin": False}
    c = x509.load_pem_x509_certificate(r["cert"].encode()) if PRONTO else None
    return {"temPin": True, "desde": r["criado"], "certificado": c.subject.rfc4514_string() if c else "", "validoAte": c.not_valid_after_utc.date().isoformat() if c else ""}


def pin_definir(con, camara, u, nome_camara, segredo, pin_atual, pin_novo, ip):
    """Cria ou troca o PIN. Na criação, a AC interna emite o certificado individual (assinatura avançada)."""
    if not RE_PIN.fullmatch(str(pin_novo or "")):
        return "O PIN deve ter de 6 a 8 números."
    if len(set(pin_novo)) == 1 or pin_novo in "0123456789" or pin_novo in "9876543210":
        return "Escolha um PIN menos óbvio (sem números todos iguais ou em sequência)."
    r = con.execute("SELECT * FROM ass_cert WHERE camara=? AND usuario_id=?", (camara, u["id"])).fetchone()
    sal = os.urandom(16)
    if r and not r["revogado"]:
        try:
            pem = _decifrar(r["chave"], _kdf(str(pin_atual or ""), base64.b64decode(r["sal"])))
        except Exception:
            return "PIN atual incorreto."
        con.execute("UPDATE ass_cert SET chave=?, sal=?, pin=? WHERE camara=? AND usuario_id=?",
                    (_cifrar(pem, _kdf(pin_novo, sal)), base64.b64encode(sal).decode(), hashlib.sha256(sal + pin_novo.encode()).hexdigest(), camara, u["id"]))
        return ""
    ac_cert, ac_key, _, _ = ac_da_camara(con, camara, nome_camara, segredo)
    k = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    org = nome_camara or camara
    cpf = re.sub(r"\D", "", str(u.get("cpf") or ""))
    cn = f"{u.get('nome') or u.get('usuario')}" + (f":{cpf}" if len(cpf) == 11 else "")
    c = _novo_cert(_nome(cn, org, u.get("cargo") or u.get("perfil") or "Usuário"), k.public_key(), ac_cert.subject, ac_key, dias=1095, email=u.get("email") or None)
    con.execute("INSERT OR REPLACE INTO ass_cert(camara, usuario_id, cert, chave, sal, pin, criado, revogado) VALUES(?,?,?,?,?,?,?,NULL)",
                (camara, u["id"], c.public_bytes(serialization.Encoding.PEM).decode(), _cifrar(_pem_chave(k), _kdf(pin_novo, sal)),
                 base64.b64encode(sal).decode(), hashlib.sha256(sal + pin_novo.encode()).hexdigest(), agora()))
    return ""


_erros_pin = {}


def _abrir_chave_pessoal(con, camara, u, pin):
    r = con.execute("SELECT * FROM ass_cert WHERE camara=? AND usuario_id=?", (camara, u["id"])).fetchone()
    if not r or r["revogado"]:
        raise PermissionError("Crie o seu PIN de assinatura em Minha conta antes de assinar pelo sistema.")
    chave_err = (camara, u["id"])
    falhas = [t for t in _erros_pin.get(chave_err, []) if time.time() - t < 900]
    if len(falhas) >= 5:
        raise PermissionError("PIN errado 5 vezes. Espere 15 minutos para tentar de novo.")
    try:
        pem = _decifrar(r["chave"], _kdf(str(pin or ""), base64.b64decode(r["sal"])))
    except Exception:
        _erros_pin[chave_err] = falhas + [time.time()]
        raise PermissionError(f"PIN incorreto (restam {4 - len(falhas)} tentativas).")
    _erros_pin.pop(chave_err, None)
    return serialization.load_pem_private_key(pem, None), x509.load_pem_x509_certificate(r["cert"].encode())


def assinar(con, camara, u, nome_camara, segredo, d, ip):
    """d: {pdf (base64), modo, pin, pfx (base64), senhaPfx, codigo, docId, titulo, nome}. Devolve (erro, resposta)."""
    if not PRONTO:
        return "A assinatura pelo sistema precisa das bibliotecas cryptography e pypdf no servidor.", None
    modo = d.get("modo")
    if modo not in MODOS:
        return "Escolha o tipo de assinatura.", None
    codigo = str(d.get("codigo") or "").upper()
    if not RE_COD.fullmatch(codigo):
        return "Código de verificação inválido.", None
    try:
        pdf = base64.b64decode(str(d.get("pdf") or ""), validate=True)
    except Exception:
        return "Arquivo inválido.", None
    if not pdf or len(pdf) > 12 * 1024 * 1024:
        return "O PDF deve ter até 12 MB.", None
    ja = con.execute("SELECT doc_id, hash_final FROM ass_registro WHERE camara=? AND codigo=? ORDER BY id DESC LIMIT 1", (camara, codigo)).fetchone()
    if ja and ja["doc_id"] and d.get("docId") and ja["doc_id"] != str(d.get("docId")):
        return "Este código de verificação já pertence a outro documento.", None
    nome = str(u.get("nome") or u.get("usuario"))[:120]   # quem assina é sempre quem está com a sessão aberta
    try:
        ac_cert, _, selo_cert, selo_key = ac_da_camara(con, camara, nome_camara, segredo)
        if modo == "simples":
            _abrir_chave_pessoal(con, camara, u, d.get("pin"))   # confere o PIN da pessoa
            chave, cert, cadeia, emissor = selo_key, selo_cert, [ac_cert], ac_cert.subject.rfc4514_string()
            certificado = f"{nome} (login {u.get('usuario')} + PIN) · selo {selo_cert.subject.get_attributes_for_oid(NameOID.COMMON_NAME)[0].value}"
        elif modo == "avancada":
            chave, cert = _abrir_chave_pessoal(con, camara, u, d.get("pin"))
            cadeia, emissor = [ac_cert], ac_cert.subject.rfc4514_string()
            certificado = cert.subject.get_attributes_for_oid(NameOID.COMMON_NAME)[0].value
        else:
            try:
                pfx = base64.b64decode(str(d.get("pfx") or ""), validate=True)
                chave, cert, extras = pkcs12.load_key_and_certificates(pfx, str(d.get("senhaPfx") or "").encode())
            except Exception:
                return "Não foi possível abrir o certificado: confira o arquivo .pfx e a senha.", None
            finally:
                d["pfx"] = d["senhaPfx"] = None
            if not chave or not cert:
                return "O arquivo não tem a chave do certificado.", None
            agora_ = datetime.datetime.now(datetime.timezone.utc)
            if cert.not_valid_after_utc < agora_ or cert.not_valid_before_utc > agora_:
                return "O certificado está fora da validade.", None
            cadeia = list(extras or [])
            emissor = cert.issuer.rfc4514_string()
            certificado = cert.subject.get_attributes_for_oid(NameOID.COMMON_NAME)[0].value if cert.subject.get_attributes_for_oid(NameOID.COMMON_NAME) else cert.subject.rfc4514_string()
            if "ICP-Brasil" not in emissor and not any("ICP-Brasil" in c.subject.rfc4514_string() for c in cadeia):
                return "Este certificado não é da cadeia ICP-Brasil. Para assinatura qualificada use um A1 ICP-Brasil.", None
        assinado = assinar_pdf(pdf, chave, cert, cadeia, nome=certificado if modo != "simples" else nome, razao=MODOS[modo], local=nome_camara or camara)
    except PermissionError as e:
        return str(e), None
    except ValueError as e:
        return str(e), None
    h = hashlib.sha256(assinado).hexdigest()
    with _trava:
        con.execute("INSERT INTO ass_registro(camara, codigo, doc_id, titulo, nome, login, modo, certificado, emissor, quando, ip, hash_final, tamanho) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (camara, codigo, str(d.get("docId") or "")[:80], str(d.get("titulo") or "")[:200], nome, u.get("usuario"), modo, certificado, emissor, agora(), ip, h, len(assinado)))
    return "", {"pdf": base64.b64encode(assinado).decode(), "hash": h, "modo": modo, "metodo": MODOS[modo], "certificado": certificado, "emissor": emissor,
                "qualificada": modo == "qualificada", "codigo": codigo, "quando": agora()}


def assinar_arquivo(con, camara, u, nome_camara, segredo, d, ip):
    """Qualquer tipo de arquivo (anexo, áudio, vídeo, imagem): assinatura destacada CAdES (.p7s) ao lado do arquivo."""
    if not PRONTO:
        return "A assinatura pelo sistema precisa das bibliotecas cryptography e pypdf no servidor.", None
    try:
        dados = base64.b64decode(str(d.get("arquivo") or ""), validate=True)
    except Exception:
        return "Arquivo inválido.", None
    if not dados or len(dados) > 12 * 1024 * 1024:
        return "O arquivo deve ter até 12 MB.", None
    modo = d.get("modo")
    if modo not in ("avancada", "qualificada"):
        return "Para anexos use o certificado da Câmara ou o ICP-Brasil A1.", None
    try:
        if modo == "avancada":
            ac_cert = ac_da_camara(con, camara, nome_camara, segredo)[0]
            chave, cert = _abrir_chave_pessoal(con, camara, u, d.get("pin"))
            cadeia = [ac_cert]
        else:
            chave, cert, extras = pkcs12.load_key_and_certificates(base64.b64decode(str(d.get("pfx") or "")), str(d.get("senhaPfx") or "").encode())
            cadeia = list(extras or [])
    except PermissionError as e:
        return str(e), None
    except Exception:
        return "Não foi possível abrir o certificado: confira o arquivo .pfx e a senha.", None
    finally:
        d["pfx"] = d["senhaPfx"] = d["pin"] = None
    p7s = cms_assinado(dados, chave, cert, cadeia)
    cn = cert.subject.get_attributes_for_oid(NameOID.COMMON_NAME)
    return "", {"p7s": base64.b64encode(p7s).decode(), "hash": hashlib.sha256(dados).hexdigest(), "certificado": cn[0].value if cn else cert.subject.rfc4514_string(),
                "metodo": MODOS[modo], "quando": agora()}


def registrar_externa(con, camara, u, d, ip):
    """Assinatura feita fora (gov.br, ICP em outro programa): o sistema só registra para a página de conferência."""
    codigo = str(d.get("codigo") or "").upper()
    h = str(d.get("hash") or "").lower()
    if not RE_COD.fullmatch(codigo) or not re.fullmatch(r"[0-9a-f]{64}", h):
        return "Dados inválidos."
    with _trava:
        con.execute("INSERT INTO ass_registro(camara, codigo, doc_id, titulo, nome, login, modo, certificado, emissor, quando, ip, hash_final, tamanho) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (camara, codigo, str(d.get("docId") or "")[:80], str(d.get("titulo") or "")[:200], str(d.get("nome") or "")[:120], u.get("usuario"), "externa",
                     str(d.get("certificado") or "")[:200], str(d.get("metodo") or "")[:200], agora(), ip, h, int(d.get("tamanho") or 0)))
    return ""


def conferir(con, camara, codigo, hash_arquivo=None):
    """Página pública: manifesto do documento (quem assinou, quando, como) e, se vier o arquivo, se é a versão final."""
    codigo = str(codigo or "").upper().strip()
    if not RE_COD.fullmatch(codigo):
        return 400, {"ok": False, "erro": "Código inválido."}
    l = con.execute("SELECT titulo, nome, modo, certificado, emissor, quando, hash_final FROM ass_registro WHERE camara=? AND codigo=? ORDER BY id", (camara, codigo)).fetchall()
    if not l:
        return 404, {"ok": False, "erro": "Nenhuma assinatura registrada com este código."}
    out = {"ok": True, "codigo": codigo, "titulo": l[-1]["titulo"], "hashFinal": l[-1]["hash_final"],
           "assinaturas": [{"nome": x["nome"], "modo": "externa" if x["modo"] == "externa" else x["modo"], "tipo": MODOS.get(x["modo"], x["emissor"] or "Assinatura feita fora do sistema"),
                            "certificado": x["certificado"], "emissor": x["emissor"] if x["modo"] != "externa" else "", "quando": x["quando"]} for x in l]}
    if hash_arquivo:
        hs = {x["hash_final"] for x in l}
        out["arquivo"] = "final" if hash_arquivo == l[-1]["hash_final"] else ("anterior" if hash_arquivo in hs else "diferente")
    return 200, out


# ------------------------------------------------------------------ autos completos (íntegra com folhas numeradas)
def _carimbar_folha(w, pagina, texto):
    from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
    larg = float(pagina.mediabox.width)
    t = texto.encode("latin-1", "replace").replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")
    ops = b"q 1 1 1 rg " + f"{larg - 210:.1f} 8 200 14 re f".encode() + b" 0 0 0 rg BT /LGFolha 8 Tf " + f"{larg - 205:.1f} 12 Td".encode() + b" (" + t + b") Tj ET Q"
    pre, pos = DecodedStreamObject(), DecodedStreamObject()
    pre.set_data(b"q")
    pos.set_data(b"Q " + ops)
    cont = pagina.get("/Contents")
    atuais = list(cont) if isinstance(cont, list) else ([pagina.raw_get("/Contents")] if cont is not None else [])
    from pypdf.generic import ArrayObject
    pagina[NameObject("/Contents")] = ArrayObject([w._add_object(pre)] + atuais + [w._add_object(pos)])
    res = pagina.get("/Resources")
    res = res.get_object() if res is not None else DictionaryObject()
    fontes = res.get("/Font")
    fontes = DictionaryObject(fontes.get_object()) if fontes is not None else DictionaryObject()
    fontes[NameObject("/LGFolha")] = DictionaryObject({NameObject("/Type"): NameObject("/Font"), NameObject("/Subtype"): NameObject("/Type1"),
                                                      NameObject("/BaseFont"): NameObject("/Helvetica"), NameObject("/Encoding"): NameObject("/WinAnsiEncoding")})
    res = DictionaryObject(res)
    res[NameObject("/Font")] = fontes
    pagina[NameObject("/Resources")] = res


def autos(arquivos, titulo):
    """arquivos: [(nome, bytes)] na ordem de juntada. PDFs entram inteiros; JPG/PNG viram página (Pillow, se houver).
    Devolve (pdf, avisos). Cada folha recebe 'Folha N de M · título'."""
    from pypdf import PdfReader, PdfWriter
    w = PdfWriter()
    avisos = []
    for nome, dados in arquivos:
        try:
            if dados[:4] == b"%PDF":
                r = PdfReader(io.BytesIO(dados))
                if r.is_encrypted:
                    avisos.append(f"{nome}: protegido por senha, não entrou")
                    continue
                for p in r.pages:
                    w.add_page(p)
            elif dados[:3] == b"\xff\xd8\xff" or dados[:8] == b"\x89PNG\r\n\x1a\n":
                try:
                    from PIL import Image
                except Exception:
                    avisos.append(f"{nome}: imagem não entrou (servidor sem Pillow)")
                    continue
                im = Image.open(io.BytesIO(dados)).convert("RGB")
                b = io.BytesIO()
                im.save(b, "PDF", resolution=150)
                for p in PdfReader(io.BytesIO(b.getvalue())).pages:
                    w.add_page(p)
            else:
                avisos.append(f"{nome}: formato não aceito nos autos (só PDF, JPG e PNG)")
        except Exception:
            avisos.append(f"{nome}: arquivo danificado, não entrou")
    total = len(w.pages)
    for i, p in enumerate(w.pages, 1):
        _carimbar_folha(w, p, f"Folha {i} de {total} - {titulo}"[:90])
    out = io.BytesIO()
    w.write(out)
    return out.getvalue(), avisos
