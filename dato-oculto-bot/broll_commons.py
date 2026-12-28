#!/usr/bin/env python3
"""B-roll licenciado desde Wikimedia Commons con lista blanca dura.

Solo se aceptan: dominio público, CC0 y CC BY (cualquier versión).
Se rechazan ShareAlike (CC BY-SA), NoComercial (NC) y SinDerivadas (ND):
el video recorta/oscurece la imagen y busca monetizar.
Cada descarga queda registrada con obra, autor, licencia y URL para el
registro de derechos y los créditos del caption.
"""
import hashlib
import json
import os
import re
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request

API = "https://commons.wikimedia.org/w/api.php"
UA = "DatoOcultoBot/1.0 (generador local de videos; creditos en caption)"
LICENCIA_OK = re.compile(r"^(cc0|public domain|cc by( \d\.\d)?)$", re.I)
_CTX = ssl.create_default_context(cafile=os.environ.get("SSL_CERT_FILE"))


_CACHE = {}
_ULTIMA = [0.0]

def _espera_429(e, intento):
    ra = None
    try: ra = float(e.headers.get("Retry-After"))
    except Exception: pass
    return min(ra if ra else 5 * (2 ** intento), 90)

def _get(url, timeout=40):
    """GET con throttle >=1.1s y backoff ante 429/5xx (Retry-After)."""
    ultimo = None
    for intento in range(6):
        falta = 1.1 - (time.time() - _ULTIMA[0])
        if falta > 0: time.sleep(falta)
        _ULTIMA[0] = time.time()
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, context=_CTX, timeout=timeout) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            ultimo = e
            if e.code == 429 or e.code >= 500:
                if intento < 5: time.sleep(_espera_429(e, intento)); continue
            raise
        except (urllib.error.URLError, TimeoutError) as e:
            ultimo = e
            if intento < 5: time.sleep(min(5 * (2 ** intento), 60)); continue
            raise
    raise ultimo

def _api(params):
    url = API + "?" + urllib.parse.urlencode(params)
    if url in _CACHE: return _CACHE[url]
    for intento in range(5):
        datos = json.loads(_get(url))
        # CirrusSearch a veces responde "too busy": reintentar con espera.
        if "error" not in datos:
            _CACHE[url] = datos
            return datos
        time.sleep(2 + intento * 3)
    return datos


def _limpiar_html(txt):
    return re.sub(r"<[^>]+>", "", txt or "").strip()


def _candidato(pagina):
    ii = (pagina.get("imageinfo") or [{}])[0]
    em = ii.get("extmetadata") or {}
    licencia = ((em.get("LicenseShortName") or {}).get("value") or "").strip()
    if not LICENCIA_OK.match(licencia):
        return None
    if ii.get("mime") not in ("image/jpeg", "image/png"):
        return None
    ancho, alto = ii.get("width") or 0, ii.get("height") or 0
    if ancho < 1000 or alto < 700:
        return None
    # Evitar panoramas extremos o tiras imposibles de recortar a vertical.
    if ancho / max(alto, 1) > 2.6 or alto / max(ancho, 1) > 2.6:
        return None
    autor = _limpiar_html((em.get("Artist") or {}).get("value"))
    autor = (autor.replace("Unknown authorUnknown author", "autor desconocido")
                  .replace("AnonymousUnknown author", "Anónimo")
                  .replace("Unknown author", "autor desconocido"))
    return {
        "titulo_commons": pagina["title"],
        "obra": pagina["title"].removeprefix("File:").rsplit(".", 1)[0],
        "autor": autor or "autor no indicado en Commons",
        "licencia": "Dominio público" if licencia.lower() == "public domain" else licencia,
        "pagina": "https://commons.wikimedia.org/wiki/" + urllib.parse.quote(
            pagina["title"].replace(" ", "_")),
        "url_descarga": ii.get("thumburl") or ii.get("url"),
        "ancho": ancho, "alto": alto,
    }


# La relevancia de Commons es inestable: sin este filtro salen ballenas,
# dinosaurios o Venus en búsquedas de esqueleto/polo. Se rechaza si el
# título trae una de estas palabras y la búsqueda no la pidió.
RECHAZO = ("whale", "dinosaur", "allosaurus", "mammoth", "venus",
           "flat earth", "flat-earth", "illustration", "engraving",
           "diagram", "drawing", "painting", "cartoon", "logo", "icon",
           "chart", "graph", "jug", "school", "museum interior",
           "fish", "bird", "seagull", "larus", "megatherium", "animal",
           "saturn", "wellcome", "demonstrations", "lincoln",
           "washington", "modis", "outline", "cast of", "drawn",
           "endeavor", "communications", "dolly", "stone skull", "print",
           "title-page", "chasse", "châsse", "saint", "reliquary",
           "mammut", "mastodon", "ritual", "inkwell", "pewter", "tibetan",
           "spectre", "mitsukuni", "woodblock")


def buscar(query, excluir_titulos=(), limite=20):
    """Candidatos válidos (lista blanca) ordenados por relevancia:
    palabras de la búsqueda presentes en el título, menos rechazos."""
    d = _api({
        "action": "query", "format": "json", "generator": "search",
        "gsrsearch": query + " filetype:bitmap", "gsrnamespace": 6,
        "gsrlimit": limite, "prop": "imageinfo",
        "iiprop": "url|size|mime|extmetadata", "iiurlwidth": 1600,
    })
    paginas = list((d.get("query") or {}).get("pages", {}).values())
    paginas.sort(key=lambda p: p.get("index", 999))
    palabras = [w for w in re.findall(r"[a-záéíóúñ]+", query.lower())
                if len(w) > 3]
    out = []
    for pos, p in enumerate(paginas):
        if p["title"] in excluir_titulos:
            continue
        titulo = p["title"].lower()
        if any(r in titulo and r not in query.lower() for r in RECHAZO):
            continue
        if "map" in titulo and "map" not in query.lower():
            continue
        c = _candidato(p)
        if c:
            c["_score"] = sum(2 for w in palabras if w in titulo) - pos * 0.05
            out.append(c)
    out.sort(key=lambda c: -c["_score"])
    for c in out:
        c.pop("_score", None)
    return out


def por_titulo(titulo_commons):
    """Trae un archivo exacto de Commons y valida su licencia."""
    d = _api({
        "action": "query", "format": "json", "titles": titulo_commons,
        "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata",
        "iiurlwidth": 1600,
    })
    for p in (d.get("query") or {}).get("pages", {}).values():
        c = _candidato(p)
        if c:
            return c
    raise ValueError(f"Sin licencia en lista blanca o no existe: {titulo_commons}")


def descargar(candidato, destino_dir, nombre_base):
    os.makedirs(destino_dir, exist_ok=True)
    ext = ".png" if candidato["url_descarga"].lower().split("?")[0].endswith(".png") else ".jpg"
    # El hash del título evita reutilizar un archivo viejo si el plan
    # cambia el fondo de una escena (registro y archivo siempre coinciden).
    huella = hashlib.sha1(candidato["titulo_commons"].encode()).hexdigest()[:8]
    ruta = os.path.join(destino_dir, f"{nombre_base}-{huella}{ext}")
    if not os.path.exists(ruta):
        datos = _get(candidato["url_descarga"], timeout=60)
        with open(ruta, "wb") as f:
            f.write(datos)
    registro = dict(candidato)
    registro["archivo_local"] = os.path.basename(ruta)
    registro["sha256"] = hashlib.sha256(open(ruta, "rb").read()).hexdigest()[:16]
    registro["cambios"] = ("recorte vertical 1080x1920, zoom/pan Ken Burns, "
                            "oscurecido y degradado, gráficas y texto encima")
    return ruta, registro
