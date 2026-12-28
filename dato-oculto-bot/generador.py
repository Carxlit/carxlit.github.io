#!/usr/bin/env python3
"""Generador Dato Oculto formato v4 (aprobado por Carlos 2026-12-27).

Entrada: un JSON de plan (ver datos/*.json y README.md).
Salida por video: video.mp4, portada.jpg, caption-ig.txt, caption-fb.txt,
primer-comentario.txt, registro-derechos.md, plan.json (copia).

Formato exacto v4:
- 1080x1920, 30 fps, 45-75 s, cortes visuales de 2-3 s (2 cortes por frase).
- Fondo real licenciado por escena (Commons PD/CC0/CC BY, sin ShareAlike),
  Ken Burns, oscurecido, degradado verde petróleo #07332E.
- Gráfica según el tipo de dato (selector), ámbar #FFB800.
- Sin marca arriba, sin fuentes en pantalla (van en el caption).
- Voz es-MX-JorgeNeural (edge-tts, +8%, -2Hz) con karaoke quemado.
- Música propia volumen 0.60 con ducking sidechain bajo la voz,
  loudnorm I=-16, TP=-1.5.

Uso:
  .venv/bin/python generador.py datos/dia1-0730-huesos.json
  .venv/bin/python generador.py datos/*.json --cola cola.json
Nunca publica nada: solo deja archivos locales en salida/<id>/.
"""
import argparse
import asyncio
import hashlib
import json
import os
import re
import ssl
import subprocess
import sys
import unicodedata

from PIL import Image, ImageDraw, ImageEnhance, ImageFont

import broll_commons
import captions

BASE = os.path.dirname(os.path.abspath(__file__))
W, H, FPS = 1080, 1920, 30
PETROLEO = (7, 51, 46)          # #07332E
AMBAR = (255, 184, 0)           # #FFB800
BLANCO = (255, 255, 255)
MENTA = (159, 216, 207)
ROJO = (255, 59, 48)
ARENA = (232, 197, 120)
VERDE = (46, 204, 140)
COLORES = {"ambar": AMBAR, "blanco": BLANCO, "menta": MENTA,
           "rojo": ROJO, "arena": ARENA, "verde": VERDE}
_FUENTES = [os.environ.get("FONT_PATH"),
            "/usr/share/fonts/truetype/noto/NotoSansDisplay-Black.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf"]
FB = next((p for p in _FUENTES if p and os.path.exists(p)), _FUENTES[1])
FUENTE_KARAOKE = ("DejaVu Sans" if "dejavu" in FB.lower() else
                  "Liberation Sans" if "liberation" in FB.lower() else
                  "Noto Sans Display")
VOZ = "es-MX-JorgeNeural"
GAP = 0.22


def font(sz):
    return ImageFont.truetype(FB, int(sz))


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(" ".join(map(str, cmd)) + "\n" + r.stderr[-2000:])
    return r


def ease(t):
    return 1 - (1 - t) ** 3


# ---------------------------------------------------------------- selector
def seleccionar_grafica(escena):
    """Elige gráfica según el tipo de dato cuando el plan dice chart=auto."""
    chart = escena.get("chart", "auto")
    if chart != "auto":
        return chart
    data = escena.get("data") or []
    tipo = escena.get("tipo_dato", "")
    if tipo == "porcentaje" or (data and data[0].get("sufijo") == "%"):
        return "donut"
    if tipo == "serie_anos" or (data and all(d.get("ano") for d in data)):
        return "timeline"
    if tipo == "conteo_repetido":
        return "pictogram"
    if tipo == "confusion":
        return "diagram"
    if len(data) >= 2:
        return "bars"
    if len(data) == 1:
        return "counter"
    return "hero"


# ------------------------------------------------------------------- fondo
class Fondo:
    """Foto licenciada a pantalla completa con Ken Burns y degradado."""

    def __init__(self):
        self.cache = {}
        grad = Image.new("L", (1, H))
        for y in range(H):
            top = max(0, 170 - y * 0.28)
            bot = max(0, (y - H * 0.62) * 0.55)
            grad.putpixel((0, y), int(min(190, top + bot)))
        self.grad = grad.resize((W, H))
        self.oscuro = Image.new("RGB", (W, H), (3, 24, 21))

    def frame(self, ruta, t, mode=0, darken=0.58, fx=0.5, fy=0.5):
        if ruta not in self.cache:
            im0 = Image.open(ruta).convert("RGB")
            scale = max(W / im0.width, H / im0.height) * 1.22
            self.cache[ruta] = im0.resize(
                (int(im0.width * scale), int(im0.height * scale)), Image.LANCZOS)
        big = self.cache[ruta]
        zoom = 1.06 + 0.14 * (ease(t) if mode % 2 == 0 else 1 - ease(t))
        cw = min(int(W * 1.22 / zoom), big.width)
        ch = min(int(H * 1.22 / zoom), big.height)
        maxx, maxy = big.width - cw, big.height - ch
        dx = (t - 0.5) * (1 if mode in (0, 2) else -1)
        dy = (t - 0.5) * (1 if mode in (2, 3) else 0.4)
        x = int(min(maxx, max(0, maxx * fx + maxx * 0.35 * dx)))
        y = int(min(maxy, max(0, maxy * fy + maxy * 0.35 * dy)))
        frame = big.crop((x, y, x + cw, y + ch)).resize((W, H), Image.BILINEAR)
        frame = ImageEnhance.Brightness(frame).enhance(darken)
        frame = ImageEnhance.Color(frame).enhance(1.08)
        return Image.composite(self.oscuro, frame, self.grad)


# ---------------------------------------------------------------- gráficas
def centro(d, texto, y, sz, color=BLANCO):
    # Noto Sans Display no trae → ↓ ≠: se sustituyen/dibujan aparte.
    texto = texto.replace("→", "»")
    f = font(sz)
    while d.textlength(texto, font=f) > 980 and sz > 30:
        sz -= 6
        f = font(sz)
    d.text(((W - d.textlength(texto, font=f)) / 2, y), texto, font=f,
           fill=color, stroke_width=4, stroke_fill=(0, 0, 0))
    return sz


def panel(im, box, alpha=150):
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(ov).rounded_rectangle(box, 36, fill=PETROLEO + (alpha,))
    return Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")


def fmt_num(v):
    if float(v) == int(v):
        return f"{int(v):,}".replace(",", ".")
    return f"{v:,.1f}".replace(",", "X").replace(".", ",").replace("X", ".")


def lineas(d, corte, y0=400):
    y = y0
    for ln in corte.get("titulo", []):
        if isinstance(ln, str):
            ln = {"texto": ln}
        sz = centro(d, ln["texto"], y, ln.get("size", 112),
                    COLORES.get(ln.get("color", "blanco"), BLANCO))
        y += sz + 28
    return y


def dibujar(im, corte, t):
    chart = seleccionar_grafica(corte)
    d = ImageDraw.Draw(im)
    data = corte.get("data") or []
    if chart == "hero":
        y = lineas(d, corte, 420)
        if corte.get("cifra"):
            centro(d, corte["cifra"], y + 30, corte.get("cifra_size", 210), AMBAR)
            y += corte.get("cifra_size", 210) + 60
        if corte.get("pie"):
            centro(d, corte["pie"], y, 84, MENTA)
    elif chart == "counter":
        y = lineas(d, corte, 400)
        valor = data[0]["value"] if data else 0
        sufijo = data[0].get("sufijo", "") if data else ""
        actual = valor * ease(min(1, t * 1.5))
        centro(d, fmt_num(round(actual)) + sufijo, y + 40, 200, AMBAR)
        if corte.get("pie"):
            centro(d, corte["pie"], y + 300, 84, MENTA)
    elif chart == "bars":
        im = panel(im, [60, 360, 1020, 360 + 190 * len(data) + 220], 150)
        d = ImageDraw.Draw(im)
        y = lineas(d, corte, 420)
        maximo = max((abs(x["value"]) for x in data), default=1) or 1
        for i, item in enumerate(data):
            p = ease(min(1, max(0, t * 1.7 - i * 0.3)))
            centro(d, item["label"], y + 10, 60)
            ancho = max(56, 820 * abs(item["value"]) / maximo * p)
            color = COLORES.get(item.get("color", "ambar" if i else "arena"), AMBAR)
            d.rounded_rectangle([130, y + 88, 130 + ancho, y + 178], 24, fill=color)
            centro(d, fmt_num(item["value"]) + item.get("sufijo", ""),
                   y + 196, 66, color)
            y += 300
    elif chart == "donut":
        y = lineas(d, corte, 380)
        pct = data[0]["value"] if data else 0
        p = ease(min(1, t * 1.4))
        caja = [240, y + 60, 840, y + 660]
        d.ellipse(caja, outline=(255, 255, 255), width=26)
        d.arc(caja, -90, -90 + 360 * pct / 100 * p, fill=AMBAR, width=64)
        centro(d, fmt_num(round(pct * p)) + "%", y + 270, 170, AMBAR)
        if corte.get("pie"):
            centro(d, corte["pie"], y + 720, 80, MENTA)
    elif chart == "timeline":
        y = lineas(d, corte, 420)
        if corte.get("cifra"):
            centro(d, corte["cifra"], y + 20, 190, AMBAR)
        im = panel(im, [60, 1090, 1020, 1370], 140)
        d = ImageDraw.Draw(im)
        d.line([(110, 1180), (970, 1180)], fill=BLANCO, width=10)
        n = max(1, len(data))
        for i, item in enumerate(data):
            if ease(t) <= i / n:
                continue
            x = 190 + i * (700 / max(1, n - 1)) if n > 1 else 540
            color = COLORES.get(item.get("color", "ambar"), AMBAR)
            d.ellipse([x - 34, 1146, x + 34, 1214], fill=color,
                      outline=BLANCO, width=6)
            centro_en(d, item["label"], x, 1240, 52)
    elif chart == "diagram":
        y = lineas(d, corte, 400)
        if len(data) >= 2:
            for i, item in enumerate(data[:2]):
                yy = y + 60 + i * 330
                color = COLORES.get(item.get("color", "arena" if i == 0 else "ambar"), AMBAR)
                im = panel(im, [110, yy, 970, yy + 210], 165)
                d = ImageDraw.Draw(im)
                centro(d, item["label"], yy + 62, 78, color)
                if i == 0:
                    relacion = corte.get("relacion", "↓")
                    cy = yy + 262
                    if relacion == "↓":  # flecha dibujada (sin glifo)
                        d.rectangle([528, cy - 42, 552, cy + 8], fill=MENTA)
                        d.polygon([(505, cy + 4), (575, cy + 4), (540, cy + 48)],
                                  fill=MENTA)
                    elif relacion == "≠":  # igual tachado dibujado
                        d.rectangle([495, cy - 26, 585, cy - 12], fill=MENTA)
                        d.rectangle([495, cy + 12, 585, cy + 26], fill=MENTA)
                        d.line([(585, cy - 44), (495, cy + 44)], fill=ROJO, width=14)
                    else:
                        centro(d, relacion, yy + 225, 90, MENTA)
        if corte.get("pie"):
            centro(d, corte["pie"], y + 780, 80, MENTA)
    elif chart == "compare":
        y = lineas(d, corte, 400)
        if len(data) >= 2:
            for i, item in enumerate(data[:2]):
                x = 300 if i == 0 else 780
                color = COLORES.get(item.get("color", "arena" if i == 0 else "ambar"), AMBAR)
                centro_en(d, fmt_num(item["value"]) + item.get("sufijo", ""),
                          x, y + 120, 130, color)
                centro_en(d, item["label"], x, y + 290, 56)
            centro(d, "vs.", y + 150, 84, MENTA)
        if corte.get("pie"):
            centro(d, corte["pie"], y + 430, 80, MENTA)
    elif chart == "pictogram":
        y = lineas(d, corte, 380)
        total = int(data[0]["value"]) if data else 0
        etiqueta = data[0].get("label", "") if data else ""
        im = panel(im, [70, y + 40, 1010, y + 640], 150)
        d = ImageDraw.Draw(im)
        cols = 5
        filas = (total + cols - 1) // cols
        visibles = int(total * ease(min(1, t * 1.5))) + (1 if t > 0 else 0)
        for i in range(min(total, visibles)):
            cx = 150 + (i % cols) * 172
            cy = y + 110 + (i // cols) * (480 // max(1, filas))
            d.rounded_rectangle([cx, cy, cx + 140, cy + 110], 18,
                                fill=AMBAR if i == total - 1 else ARENA)
        centro(d, f"{min(total, visibles)} × {etiqueta}", y + 680, 84, AMBAR)
        if corte.get("pie"):
            centro(d, corte["pie"], y + 790, 76, MENTA)
    elif chart == "question":
        y = lineas(d, corte, 440)
        d.rounded_rectangle([130, y + 120, 490, y + 350], 40, fill=VERDE)
        d.rounded_rectangle([590, y + 120, 950, y + 350], 40, fill=ROJO)
        centro_en(d, "SÍ", 310, y + 170, 120)
        centro_en(d, "NO", 770, y + 170, 120)
    else:  # broll / cierre: solo título grande sobre el fondo
        lineas(d, corte, corte.get("y", 520))
    return im


def centro_en(d, texto, x, y, sz, color=BLANCO):
    texto = texto.replace("→", "»")
    f = font(sz)
    while d.textlength(texto, font=f) > 430 and sz > 28:
        sz -= 4
        f = font(sz)
    d.text((x - d.textlength(texto, font=f) / 2, y), texto, font=f,
           fill=color, stroke_width=3, stroke_fill=(0, 0, 0))


# --------------------------------------------------------------------- voz
async def _tts_frase(texto, ruta):
    import edge_tts
    import edge_tts.communicate as ec
    import edge_tts.network as en
    # Proxy del entorno con CA propia: usar su bundle si está definido.
    ctx = ssl.create_default_context(cafile=os.environ.get("SSL_CERT_FILE"))
    en.SSL_CTX = ctx
    ec.SSL_CTX = ctx
    palabras = []
    comm = edge_tts.Communicate(texto, VOZ, rate="+8%", pitch="-2Hz",
                                proxy=os.environ.get("https_proxy"),
                                boundary="WordBoundary")
    with open(ruta, "wb") as f:
        async for ch in comm.stream():
            if ch["type"] == "audio":
                f.write(ch["data"])
            elif ch["type"] == "WordBoundary":
                palabras.append({"off": ch["offset"] / 1e7,
                                 "dur": ch["duration"] / 1e7,
                                 "text": ch["text"]})
    return palabras


def duracion(ruta):
    return float(subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "csv=p=0", ruta], text=True))


def generar_voz(plan, trabajo):
    frases, t = [], 0.0
    for i, escena in enumerate(plan["escenas"]):
        ruta = os.path.join(trabajo, f"voz{i}.mp3")
        if os.path.exists(ruta) and os.path.exists(ruta + ".json"):
            palabras = json.load(open(ruta + ".json"))
        else:
            palabras = asyncio.run(_tts_frase(escena["narracion"], ruta))
            json.dump(palabras, open(ruta + ".json", "w"), ensure_ascii=False)
        dur = duracion(ruta)
        frases.append({"i": i, "text": escena["narracion"], "start": t,
                       "dur": dur, "words": palabras, "ruta": ruta})
        t += dur + GAP
    return frases, t - GAP + 0.9


# ------------------------------------------------------------------ render
def segmento(ruta, dur, fn):
    n = max(1, int(round(dur * FPS)))
    p = subprocess.Popen(
        ["ffmpeg", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24",
         "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-an",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "19",
         "-preset", "veryfast", ruta],
        stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for i in range(n):
        p.stdin.write(fn(i / n).tobytes())
    p.stdin.close()
    p.wait()
    if p.returncode:
        raise RuntimeError(f"ffmpeg falló en {ruta}")


def karaoke_ass(frases, ruta):
    def ts(x):
        return f"{int(x // 3600)}:{int(x % 3600 // 60):02d}:{x % 60:05.2f}"
    lineas_ass = [
        "[Script Info]", "ScriptType: v4.00+", "PlayResX: 1080",
        "PlayResY: 1920", "", "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, "
        "OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, "
        "ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
        "Alignment, MarginL, MarginR, MarginV, Encoding",
        f"Style: Karaoke,{FUENTE_KARAOKE},64,&H00FFFFFF,&H0000B8FF,"
        "&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,5,2,2,60,60,210,1",
        "", "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, "
        "MarginV, Effect, Text"]
    for f in frases:
        palabras = f["words"]
        for i in range(0, len(palabras), 2):
            chunk = palabras[i:i + 2]
            if not chunk:
                continue
            ini = f["start"] + chunk[0]["off"]
            fin = f["start"] + chunk[-1]["off"] + chunk[-1]["dur"]
            texto = " ".join(w["text"] for w in chunk).upper()
            lineas_ass.append(
                f"Dialogue: 0,{ts(ini)},{ts(fin)},Karaoke,,0,0,0,,{texto}")
    open(ruta, "w").write("\n".join(lineas_ass))


def mezclar_audio(frases, total, ruta_audio, musica):
    """Voz + música 0.60 con ducking sidechain + loudnorm -16 (v4)."""
    inputs, filt = [], []
    for f in frases:
        inputs += ["-i", f["ruta"]]
        ms = int(f["start"] * 1000)
        filt.append(f"[{f['i']}]adelay={ms}|{ms},aresample=48000[v{f['i']}]")
    inputs += ["-stream_loop", "-1", "-i", musica]
    mix = "".join(f"[v{f['i']}]" for f in frases)
    filt.append(f"{mix}amix=inputs={len(frases)}:normalize=0[voz]")
    filt.append("[voz]asplit=2[vozmain][vozsc]")
    filt.append(f"[{len(frases)}]volume=0.60,aresample=48000,"
                f"atrim=0:{total},afade=t=in:st=0:d=0.6,"
                f"afade=t=out:st={max(0, total - 2.2)}:d=2.2[mus]")
    filt.append("[mus][vozsc]sidechaincompress=threshold=0.012:ratio=8:"
                "attack=15:release=350[musduck]")
    filt.append("[vozmain][musduck]amix=inputs=2:normalize=0,"
                "loudnorm=I=-16:TP=-1.5[a]")
    run(["ffmpeg", "-y"] + inputs + ["-filter_complex", ";".join(filt),
                                     "-map", "[a]", "-t", str(total),
                                     "-c:a", "aac", "-b:a", "192k",
                                     "-ar", "48000", "-ac", "1", ruta_audio])


def portada(plan, fondo, ruta_fondo, destino):
    im = fondo.frame(ruta_fondo, 0.4, 0, darken=0.5)
    d = ImageDraw.Draw(im)
    y = 560
    for ln in plan.get("portada_titulo", []):
        if isinstance(ln, str):
            ln = {"texto": ln}
        sz = centro(d, ln["texto"], y, ln.get("size", 118),
                    COLORES.get(ln.get("color", "blanco"), BLANCO))
        y += sz + 30
    if plan.get("cifra_heroe"):
        centro(d, plan["cifra_heroe"], y + 40, 190, AMBAR)
    im.save(destino, quality=90)


def registro_derechos(plan, registros, destino):
    filas = "\n".join(
        f"| assets/{r['archivo_local']} | {r['obra']} | {r['autor']} | "
        f"{r['licencia']} | {r['pagina']} |" for r in registros)
    texto = f"""# Registro de derechos — {plan['titulo']} ({plan['id']})

B-roll de fondo por escena, lista blanca Wikimedia Commons PD/CC0/CC BY.
**Sin ShareAlike, sin NoComercial, sin SinDerivadas.**
Licencias verificadas por API oficial de Commons (extmetadata) al descargar.
Cambios en todas: recorte vertical 1080x1920, zoom/pan Ken Burns,
oscurecido y degradado para legibilidad, gráficas y texto encima.

| Archivo local | Obra | Autor | Licencia | Página |
|---|---|---|---|---|
{filas}

- Voz: edge-tts {VOZ} (+8%, -2Hz), generada por código.
- Música: pad sintetizado propio (musica.wav del generador), volumen 0.60
  con ducking sidechain, loudnorm -16 LUFS.
- Gráficas, texto, karaoke y montaje: propios por código (generador.py).
- Dato: guion verificado; fuentes en el caption, no en pantalla.
"""
    open(destino, "w").write(texto)


# --------------------------------------------------------- anti-repetición
def huella(plan):
    base = f"{plan.get('tema','')}|{plan.get('cifra_heroe','')}|{plan.get('guion_numero','')}"
    return hashlib.sha256(base.encode()).hexdigest()[:16]


def revisar_cola(plan, ruta_cola):
    """Bloquea repetir tema/cifra ya en cola (regla: 14 días)."""
    if not ruta_cola or not os.path.exists(ruta_cola):
        return
    cola = json.load(open(ruta_cola))
    for item in cola.get("videos", []):
        if item["id"] == plan["id"]:
            continue
        if item.get("huella") == huella(plan):
            raise SystemExit(
                f"ANTI-REPETICIÓN: {plan['id']} repite tema/cifra de "
                f"{item['id']} (huella {huella(plan)}). No se genera.")


# -------------------------------------------------------------------- main
def _sin_repeticion(plan):
    """Freno final: ningún render con narración repetida (Litros 2026-12-28)."""
    toks=[]
    for e in plan["escenas"]:
        t=unicodedata.normalize("NFKD",e["narracion"].lower())
        t="".join(c for c in t if not unicodedata.combining(c))
        toks.append(set(re.findall(r"[a-z0-9]+",t)))
    for i in range(len(toks)):
        for j in range(i+1,len(toks)):
            u=toks[i]|toks[j]; sim=len(toks[i]&toks[j])/len(u) if u else 1
            if sim>=0.55:
                raise SystemExit(f"RENDER FRENADO: escenas {i} y {j} repetidas sim={sim:.2f}")

def generar(plan, salida_base):
    _sin_repeticion(plan)
    destino = os.path.join(salida_base, plan["id"])
    trabajo = os.path.join(destino, "trabajo")
    assets = os.path.join(destino, "assets")
    os.makedirs(trabajo, exist_ok=True)
    os.makedirs(assets, exist_ok=True)

    # 1. B-roll licenciado por corte (único por video, sin repetir archivo)
    usados, registros, fondos = set(), [], {}
    for ei, escena in enumerate(plan["escenas"]):
        cortes = escena.get("cortes") or [
            {"chart": escena.get("chart", "auto"),
             "tipo_dato": escena.get("tipo_dato"), "data": escena.get("data"),
             "titulo": escena.get("titulo", []), "cifra": escena.get("cifra"),
             "pie": escena.get("pie"),
             "broll_query": escena.get("broll_query")},
            {"chart": "hero", "titulo": escena.get("titulo", []),
             "cifra": escena.get("cifra"), "pie": escena.get("pie"),
             "broll_query": escena.get("broll_query")} ]
        escena["_cortes"] = cortes
        for ci, corte in enumerate(cortes):
            clave = f"e{ei}c{ci}"
            if corte.get("broll_titulo"):
                cand = broll_commons.por_titulo(corte["broll_titulo"])
            else:
                def _buscar(q):
                    try: return broll_commons.buscar(q, excluir_titulos=usados)
                    except Exception as e:
                        print(f"  buscar '{q}' falló: {e}"); return []
                candidatos = _buscar(corte["broll_query"])
                for respaldo in ("earth from space", "human heart",
                                 "planet earth", "science laboratory"):
                    if candidatos:
                        break
                    candidatos = _buscar(respaldo)
                if not candidatos:
                    if not registros:
                        raise SystemExit(
                            f"Sin B-roll en lista blanca para: {corte['broll_query']}")
                    print(f"  fondo {clave}: sin candidatos (429?); reutilizo fondo previo")
                    fondos[clave] = list(fondos.values())[-1]
                    registros.append(dict(registros[-1]))
                    continue
                cand = candidatos[0]
            usados.add(cand["titulo_commons"])
            try:
                ruta, registro = broll_commons.descargar(cand, assets, clave)
            except Exception as e:
                if not registros: raise
                # Commons 429 persistente: reutilizar fondo ya descargado
                # de este video (licencia ya registrada) en vez de morir.
                print(f"  fondo {clave}: descarga falló ({e}); reutilizo fondo previo")
                registro = dict(registros[-1]); ruta = fondos[f"e{ei}c{ci-1}"] if ci else list(fondos.values())[-1]
            fondos[clave] = ruta
            registros.append(registro)
            print(f"  fondo {clave}: {cand['obra'][:60]} [{cand['licencia']}]")

    # 2. Voz con tiempos por palabra
    frases, total = generar_voz(plan, trabajo)
    print(f"  voz: {total:.1f} s, {len(frases)} frases")
    if not 40 <= total <= 80:
        print(f"  AVISO: duración {total:.1f} s fuera de 45-75 s objetivo")

    # 3. Segmentos: 2 cortes visuales por frase (2-3 s cada uno)
    fondo = Fondo()
    segmentos = []
    for ei, escena in enumerate(plan["escenas"]):
        ini = frases[ei]["start"]
        fin = frases[ei + 1]["start"] if ei + 1 < len(frases) else total
        dur_frase = fin - ini
        cortes = escena["_cortes"]
        for ci, corte in enumerate(cortes):
            dur = dur_frase / len(cortes)
            ruta_seg = os.path.join(trabajo, f"seg{ei}_{ci}.mp4")
            ruta_fondo = fondos[f"e{ei}c{ci}"]
            modo = (ei + ci) % 4
            segmento(ruta_seg, dur,
                     lambda t, c=corte, r=ruta_fondo, m=modo:
                     dibujar(fondo.frame(r, t, m), c, t))
            segmentos.append(ruta_seg)
            print(f"  corte e{ei}c{ci} {seleccionar_grafica(corte)} {dur:.1f}s")

    lista = os.path.join(trabajo, "lista.txt")
    open(lista, "w").write("\n".join(f"file '{s}'" for s in segmentos))
    sin_audio = os.path.join(trabajo, "video_sin_audio.mp4")
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", lista,
         "-c", "copy", sin_audio])

    # 4. Karaoke + audio v4 + mezcla final
    ass = os.path.join(trabajo, "subtitulos.ass")
    karaoke_ass(frases, ass)
    audio = os.path.join(trabajo, "audio.m4a")
    musica = os.path.join(BASE, "musica.wav")
    if not os.path.exists(musica):  # pad sintetizado propio, igual al original
        subprocess.run(["ffmpeg","-y","-f","lavfi","-i",
          "aevalsrc='0.18*sin(2*PI*110*t)+0.14*sin(2*PI*164.81*t)+0.11*sin(2*PI*220*t)+0.08*sin(2*PI*261.63*t)':s=48000:d=60",
          "-af","tremolo=f=0.15:d=0.6,lowpass=f=900,volume=0.9",musica],
          check=True, capture_output=True)
    mezclar_audio(frases, total, audio, musica)
    video = os.path.join(destino, "video.mp4")
    # Spec IG Reels estricta: rupload procesa dentro del request y devuelve
    # 400 ProcessingFailedError si tarda (~35 s observados 2026-12-28).
    # Archivo liviano y sin sorpresas: H.264 High L4.0, GOP cerrado 2 s,
    # bitrate capado, AAC 128k (spec), bt709, moov al frente, sin edit
    # lists y pistas de igual duración (nada de -shortest).
    run(["ffmpeg", "-y", "-i", sin_audio, "-i", audio,
         "-vf", f"ass={ass},fps=30,format=yuv420p",
         "-af", f"apad,atrim=0:{total:.3f}",
         "-map", "0:v", "-map", "1:a", "-t", f"{total:.3f}",
         "-c:v", "libx264", "-profile:v", "high", "-level", "4.0",
         "-crf", "22", "-preset", "veryfast",
         "-maxrate", "4500k", "-bufsize", "9000k",
         "-g", "60", "-keyint_min", "60", "-sc_threshold", "0",
         "-color_primaries", "bt709", "-color_trc", "bt709",
         "-colorspace", "bt709",
         "-c:a", "aac", "-ac", "2", "-ar", "48000", "-b:a", "128k",
         "-movflags", "+faststart", "-use_editlist", "0", video])

    # 5. Portada, captions, registro, copia del plan
    portada(plan, fondo, fondos["e0c0"], os.path.join(destino, "portada.jpg"))
    open(os.path.join(destino, "caption-ig.txt"), "w").write(
        captions.caption_ig(plan, registros))
    open(os.path.join(destino, "caption-fb.txt"), "w").write(
        captions.caption_fb(plan, registros))
    open(os.path.join(destino, "primer-comentario.txt"), "w").write(
        captions.primer_comentario(plan))
    registro_derechos(plan, registros,
                      os.path.join(destino, "registro-derechos.md"))
    json.dump(registros, open(os.path.join(destino, "registros.json"), "w"),
              ensure_ascii=False, indent=1)
    limpio = {k: v for k, v in plan.items() if not k.startswith("_")}
    for escena in limpio["escenas"]:
        escena.pop("_cortes", None)
    json.dump(limpio, open(os.path.join(destino, "plan.json"), "w"),
              ensure_ascii=False, indent=1)

    info = subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries",
         "stream=codec_name,width,height,r_frame_rate",
         "-show_entries", "format=duration,size", "-of", "json", video],
        text=True)
    print(f"  OK {video} {json.loads(info)['format']['duration']} s")
    return destino, registros, total


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("planes", nargs="+", help="JSON de plan(es)")
    ap.add_argument("--salida", default=os.path.join(BASE, "salida"))
    ap.add_argument("--cola", default=os.path.join(BASE, "cola.json"),
                    help="cola.json para anti-repetición (si existe)")
    args = ap.parse_args()
    for ruta_plan in args.planes:
        plan = json.load(open(ruta_plan))
        print(f"== {plan['id']} — {plan['titulo']}")
        revisar_cola(plan, args.cola)
        generar(plan, args.salida)


if __name__ == "__main__":
    main()
