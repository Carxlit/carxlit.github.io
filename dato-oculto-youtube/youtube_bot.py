#!/usr/bin/env python3
"""Bot YouTube largo Dato Oculto — autónomo, sin Muse en el ciclo.

Ciclo semanal (GitHub Actions): toma el próximo episodio de episodios.json
(o expande la cola futura con GLM gratis desde dossiers verificados),
valida cifras contra el dossier (freno duro), baja B-roll Commons lista
blanca PD/CC0/CC BY, renderiza 1920x1080 8-12 min con voz edge-tts,
música propia con ducking y subtítulos karaoke, y deja video+miniatura+
descripción+registro de derechos como artefacto. Si hay secretos de
YouTube, sube en PRIVADO para revisión; solo pasa a público si el
episodio está marcado aprobado (Carlos supervisa, no produce).

Secretos Actions: GLM_API_KEY (ya existe), opcionales YOUTUBE_CLIENT_ID,
YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN.
Uso: youtube_bot.py producir [ep_id] | semanal | estado | tests
Nunca publica en público sin aprobación registrada en episodios.json.
"""
import asyncio, hashlib, json, os, re, ssl, subprocess, sys, time
import unicodedata, urllib.parse, urllib.request
from datetime import datetime
from difflib import SequenceMatcher
from pathlib import Path
from zoneinfo import ZoneInfo

BASE = Path(__file__).parent
BOT = BASE.parent / "dato-oculto-bot"
sys.path.insert(0, str(BOT))
import broll_commons  # lista blanca Commons del bot de Reels

from PIL import Image, ImageDraw, ImageFont

W, H, FPS = 1920, 1080, 30
PETROLEO, AMBAR, BLANCO, MENTA = (7,51,46), (255,184,0), (255,255,255), (159,216,207)
VOZ, RATE = "es-MX-JorgeNeural", "-6%"
GAP = 0.35
_FUENTES = [os.environ.get("FONT_PATH"),
            "/usr/share/fonts/truetype/noto/NotoSansDisplay-Black.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"]
FB = next((p for p in _FUENTES if p and os.path.exists(p)), _FUENTES[2])
BOGOTA = ZoneInfo("America/Bogota")

def log(m):
    linea = f"{datetime.now(BOGOTA).isoformat(timespec='seconds')} {m}"
    print(linea, flush=True)
    with open(BASE / "youtube.log", "a") as f: f.write(linea + "\n")

def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode: raise RuntimeError(" ".join(map(str, cmd)) + "\n" + r.stderr[-1800:])
    return r

def duracion(ruta):
    return float(subprocess.check_output(
        ["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",str(ruta)], text=True))

def font(sz): return ImageFont.truetype(FB, int(sz))

# ------------------------------------------------------------------ GLM
def chat_glm(modelo, messages, max_tokens=6000):
    key = os.environ.get("GLM_API_KEY", "").strip()
    if not key:  # local: bóveda Muse; en Actions siempre env
        sys.path.insert(0, str(Path.home()/"workspace/custom-connectors/custom.zhipu-glm/bin"))
        from glm import chat as _c
        return _c(modelo, messages, max_tokens, 0.4)
    body = json.dumps({"model": modelo, "messages": messages,
        "max_tokens": max_tokens, "temperature": 0.4,
        "thinking": {"type": "disabled"}}).encode()
    req = urllib.request.Request("https://api.z.ai/api/paas/v4/chat/completions",
        data=body, headers={"Content-Type": "application/json",
                            "Authorization": f"Bearer {key}"})
    try:
        with urllib.request.urlopen(req, timeout=180) as r: return json.load(r)
    except urllib.error.HTTPError as e:
        return {"error_http": e.code, "body": e.read().decode(errors="replace")[:400]}

def numeros(txt):
    txt = unicodedata.normalize("NFKD", txt.lower())
    out = set()
    for n in re.findall(r"\d[\d.,]*", txt):
        out.add(n.strip(".,").replace(".", "").replace(",", "."))
        out.add(n.strip(".,"))
    return out

def validar_episodio(ep, dossier_txt=""):
    """Freno duro: duración/palabras, anti-repetición y cifras del dossier."""
    bloques = ep.get("bloques") or []
    if not 7 <= len(bloques) <= 12: return f"bloques={len(bloques)}"
    palabras = sum(len(b["narracion"].split()) for b in bloques)
    if not 1050 <= palabras <= 1650: return f"palabras={palabras}"
    textos = [b["narracion"].lower() for b in bloques]
    for i in range(len(textos)):
        for j in range(i+1, len(textos)):
            if SequenceMatcher(None, textos[i], textos[j]).ratio() >= 0.55:
                return f"repetición bloques {i}/{j}"
    if dossier_txt:
        permitidos = numeros(dossier_txt)
        usados = numeros(" ".join(textos))
        malos = {n for n in usados if n not in permitidos and len(n) > 1}
        if malos: return f"cifras fuera del dossier: {sorted(malos)[:8]}"
    return None

def dossiers_texto(ids):
    for ruta in (BOT/"guiones-30.md", BASE.parent/"dato-oculto"/"guiones-30.md",
                 BASE/"guiones-30.md"):
        if ruta.exists():
            md = ruta.read_text(); break
    else:
        return ""
    partes = re.split(r"\n### (\d+)\. ", md)
    mapa = {int(partes[i]): partes[i+1] for i in range(1, len(partes)-1, 2)}
    return "\n\n".join(f"DOSSIER {i}:\n{mapa[i]}" for i in ids if i in mapa)

def expandir_con_glm(futuro):
    dossier = dossiers_texto(futuro["dossiers"])
    if not dossier: raise SystemExit("sin dossiers verificados: no se inventa episodio")
    prompt = f"""Eres el guionista de Dato Oculto (YouTube, español).
Tema del episodio: {futuro['tema']}
Usa SOLO las cifras y hechos de estos dossiers verificados. Prohibido
añadir cualquier número que no aparezca literal en los dossiers.
{dossier}
Devuelve SOLO JSON válido:
{{"titulo":"...","miniatura_texto":"3-5 palabras","miniatura_cifra":"...",
"descripcion":"...","bloques":[{{"titulo":"...","narracion":"...",
"cifra":"...","broll":["query commons en inglés","otra","otra"]}}]}}
8-10 bloques, narración total 1200-1500 palabras, gancho en el bloque 1,
cada bloque: cifra, evidencia, qué significa. Cierre: newsletter
https://datooculto.beehiiv.com/ y suscripción. Sin repetir frases."""
    for modelo in ("glm-4.7-flash", "glm-4.5-flash"):
        r = chat_glm(modelo, [{"role": "user", "content": prompt}])
        try:
            txt = r["choices"][0]["message"]["content"]
            ep = json.loads(re.search(r"\{.*\}", txt, re.S).group(0))
        except Exception as e:
            log(f"GLM {modelo} inválido: {e} {str(r)[:160]}"); continue
        ep.update({"id": f"ep{futuro['numero']:02d}-glm", "numero": futuro["numero"],
                   "estado": "pendiente", "fuentes": []})
        error = validar_episodio(ep, dossier)
        if error:
            log(f"GLM {modelo} rechazado: {error}"); continue
        log(f"episodio expandido con {modelo} (gratis)")
        return ep
    raise SystemExit("GLM no produjo episodio válido: se para, no se inventa")

# ------------------------------------------------------------------ voz
async def _tts(texto, ruta):
    import edge_tts, edge_tts.communicate as ec, edge_tts.network as en
    ctx = ssl.create_default_context(cafile=os.environ.get("SSL_CERT_FILE"))
    en.SSL_CTX = ctx; ec.SSL_CTX = ctx
    palabras = []
    comm = edge_tts.Communicate(texto, VOZ, rate=RATE, pitch="-2Hz",
        proxy=os.environ.get("https_proxy"), boundary="WordBoundary")
    with open(ruta, "wb") as f:
        async for ch in comm.stream():
            if ch["type"] == "audio": f.write(ch["data"])
            elif ch["type"] == "WordBoundary":
                palabras.append({"off": ch["offset"]/1e7,
                                 "dur": ch["duration"]/1e7, "text": ch["text"]})
    return palabras

def trocear(texto, max_palabras=36):
    frases = re.split(r"(?<=[.!?])\s+", texto)
    trozos, actual = [], ""
    for fr in frases:
        if len((actual + " " + fr).split()) <= max_palabras:
            actual = (actual + " " + fr).strip()
        else:
            if actual: trozos.append(actual)
            actual = fr
    if actual: trozos.append(actual)
    return trozos

# --------------------------------------------------------------- render
def overlay_png(bloque, primero, destino):
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # velo inferior para subtítulos
    for y in range(H-260, H):
        d.line([(0, y), (W, y)], fill=(7, 51, 46, int(190*(y-(H-260))/260)))
    titulo = re.sub(r"^Bloque \d+ — ", "", bloque["titulo"]).upper()
    cifra = bloque.get("cifra", "")
    if primero:
        sz = 96
        while d.textlength(cifra, font=font(sz)) > 1500 and sz > 48: sz -= 6
        ancho = int(max(d.textlength(titulo, font=font(54)),
                        d.textlength(cifra, font=font(sz)))) + 90
        d.rounded_rectangle([70, 60, 70+ancho, 300], 28, fill=(7, 51, 46, 215))
        d.text((110, 92), titulo[:44], font=font(54), fill=MENTA)
        d.text((110, 165), cifra, font=font(sz), fill=AMBAR)
    else:
        sz = 52
        while d.textlength(cifra, font=font(sz)) > 1500 and sz > 34: sz -= 4
        ancho = int(d.textlength(cifra, font=font(sz))) + 80
        d.rounded_rectangle([70, 56, 70+ancho, 150], 22, fill=(7, 51, 46, 185))
        d.text((105, 78), cifra, font=font(sz), fill=AMBAR)
    im.save(destino)

def segmento(img, overlay, dur, destino, zoom_in=True):
    frames = max(1, int(round(dur * FPS)))
    z = f"min(1+0.0009*on,1.13)" if zoom_in else f"max(1.13-0.0009*on,1.0)"
    vf = (f"scale=2560:1440:force_original_aspect_ratio=increase,crop=2560:1440,"
          f"zoompan=z='{z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':"
          f"d={frames}:s={W}x{H}:fps={FPS},eq=brightness=-0.16:saturation=0.92,"
          f"fade=t=in:st=0:d=0.3,fade=t=out:st={max(0,dur-0.3):.2f}:d=0.3[bg];"
          f"[bg][1:v]overlay=0:0[v]")
    run(["ffmpeg","-y","-loop","1","-i",str(img),"-i",str(overlay),
         "-filter_complex",vf,"-map","[v]","-t",f"{dur:.3f}","-r",str(FPS),
         "-c:v","libx264","-pix_fmt","yuv420p","-crf","21","-preset","veryfast",
         "-an",str(destino)])

def ass_subtitulos(frases, destino):
    def ts(x): return f"{int(x//3600)}:{int(x%3600//60):02d}:{x%60:05.2f}"
    nombre = "DejaVu Sans" if "dejavu" in FB.lower() else "Noto Sans Display"
    lineas = ["[Script Info]","ScriptType: v4.00+",f"PlayResX: {W}",f"PlayResY: {H}","",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        f"Style: Karaoke,{nombre},58,&H00FFFFFF,&H0000B8FF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,5,2,2,90,90,64,1",
        "","[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"]
    for f in frases:
        ws = f["words"]
        for i in range(0, len(ws), 3):
            ch = ws[i:i+3]
            if not ch: continue
            ini, fin = f["start"]+ch[0]["off"], f["start"]+ch[-1]["off"]+ch[-1]["dur"]
            texto = " ".join(w["text"] for w in ch).upper().replace("{","").replace("}","")
            lineas.append(f"Dialogue: 0,{ts(ini)},{ts(fin)},Karaoke,,0,0,0,,{texto}")
    Path(destino).write_text("\n".join(lineas))

def mezclar(frases, total, destino):
    musica = BOT / "musica.wav"
    if not musica.exists(): musica = BASE / "musica.wav"
    inputs, filt = [], []
    for f in frases:
        inputs += ["-i", str(f["ruta"])]
        ms = int(f["start"]*1000)
        filt.append(f"[{f['i']}]adelay={ms}|{ms},aresample=48000[v{f['i']}]")
    inputs += ["-stream_loop","-1","-i",str(musica)]
    mix = "".join(f"[v{f['i']}]" for f in frases)
    filt += [f"{mix}amix=inputs={len(frases)}:normalize=0[voz]",
             "[voz]asplit=2[vozmain][vozsc]",
             f"[{len(frases)}]volume=0.55,aresample=48000,atrim=0:{total},"
             f"afade=t=in:st=0:d=0.8,afade=t=out:st={max(0,total-2.5):.2f}:d=2.5[mus]",
             "[mus][vozsc]sidechaincompress=threshold=0.012:ratio=8:attack=15:release=350[musd]",
             "[vozmain][musd]amix=inputs=2:normalize=0,loudnorm=I=-16:TP=-1.5[a]"]
    run(["ffmpeg","-y"]+inputs+["-filter_complex",";".join(filt),"-map","[a]",
         "-t",f"{total:.3f}","-c:a","aac","-b:a","160k","-ar","48000","-ac","2",str(destino)])

def miniatura(ep, img_fondo, destino):
    im = Image.open(img_fondo).convert("RGB")
    im.thumbnail((1600, 1600))
    fondo = Image.new("RGB", (1280, 720), PETROLEO)
    escala = max(1280/im.width, 720/im.height)
    im = im.resize((int(im.width*escala)+1, int(im.height*escala)+1))
    fondo.paste(im, ((1280-im.width)//2, (720-im.height)//2))
    velo = Image.new("RGBA", (1280, 720), (7, 51, 46, 150))
    fondo = Image.alpha_composite(fondo.convert("RGBA"), velo).convert("RGB")
    d = ImageDraw.Draw(fondo)
    d.text((60, 70), ep.get("miniatura_cifra","")[:26], font=font(118), fill=AMBAR,
           stroke_width=4, stroke_fill=(0,0,0))
    palabras, lineas, actual = ep.get("miniatura_texto","").split(), [], ""
    for p in palabras:
        if len(actual+" "+p) > 16: lineas.append(actual); actual = p
        else: actual = (actual+" "+p).strip()
    if actual: lineas.append(actual)
    y = 250
    for ln in lineas[:3]:
        d.text((60, y), ln, font=font(104), fill=BLANCO, stroke_width=4, stroke_fill=(0,0,0))
        y += 122
    d.text((60, 640), "@datooculto.global", font=font(44), fill=MENTA)
    fondo.save(destino, quality=92)

def producir(ep):
    error = validar_episodio(ep)
    if error: raise SystemExit(f"episodio rechazado: {error}")
    salida = BASE / "salida" / ep["id"]; trabajo = salida / "trabajo"
    assets = salida / "assets"
    for d in (salida, trabajo, assets): d.mkdir(parents=True, exist_ok=True)
    # B-roll por bloque (lista blanca, anti-repetición)
    usados, registros, fondos = set(), [], {}
    ultimo = None
    cache_reg = salida / "registros.json"
    if cache_reg.exists() and list(assets.glob("b*")):
        registros = json.loads(cache_reg.read_text())
        for bi in range(len(ep["bloques"])):
            fondos[bi] = sorted(str(x) for x in assets.glob(f"b{bi}-*"))
            if fondos[bi]: ultimo = fondos[bi][0]
        log(f"fondos desde caché local: {len(registros)}")
    for bi, bloque in enumerate(ep["bloques"]):
        if fondos.get(bi): continue
        rutas = []
        for q in bloque.get("broll", []):
            try:
                cands = broll_commons.buscar(q, excluir_titulos=usados)
            except Exception as e:
                log(f"broll {q}: {e}"); continue
            if not cands: continue
            cand = cands[0]; usados.add(cand["titulo_commons"])
            try:
                ruta, reg = broll_commons.descargar(cand, str(assets), f"b{bi}")
            except Exception as e:
                log(f"descarga broll: {e}"); continue
            rutas.append(ruta); registros.append(reg)
            if len(rutas) >= 3: break
        if not rutas and ultimo: rutas = [ultimo]
        if rutas: ultimo = rutas[0]
        fondos[bi] = rutas
        log(f"bloque {bi} {bloque['titulo']}: {len(rutas)} fondos")
    if not ultimo: raise SystemExit("sin B-roll licenciado: no se produce")
    cache_reg.write_text(json.dumps(registros, ensure_ascii=False, indent=1))
    # Voz por trozo
    frases, t, capitulos = [], 0.0, []
    for bi, bloque in enumerate(ep["bloques"]):
        capitulos.append((t, bloque["titulo"]))
        for ti, trozo in enumerate(trocear(bloque["narracion"])):
            i = len(frases); ruta = trabajo / f"voz{i}.mp3"
            if ruta.exists() and Path(str(ruta)+".json").exists():
                palabras = json.loads(Path(str(ruta)+".json").read_text())
            else:
                palabras = asyncio.run(_tts(trozo, str(ruta)))
                Path(str(ruta)+".json").write_text(json.dumps(palabras, ensure_ascii=False))
            dur = duracion(ruta)
            frases.append({"i": i, "bi": bi, "ti": ti, "text": trozo,
                           "start": t, "dur": dur, "words": palabras, "ruta": ruta})
            t += dur + GAP
    total = t - GAP + 1.2
    log(f"narración {len(frases)} trozos, total {total:.1f}s ({total/60:.2f} min)")
    if not 480 <= total <= 720:
        log(f"AVISO duración fuera de 8-12 min: {total/60:.2f}")
    # Segmentos
    segs = []
    for f in frases:
        dur_seg = f["dur"] + (GAP if f is not frases[-1] else 1.2)
        rutas = fondos[f["bi"]] or [ultimo]
        img = rutas[f["ti"] % len(rutas)]
        ov = trabajo / f"ov{f['i']}.png"
        overlay_png(ep["bloques"][f["bi"]], f["ti"] == 0, ov)
        seg = trabajo / f"seg{f['i']}.mp4"
        if not seg.exists():
            segmento(img, ov, dur_seg, seg, zoom_in=(f["i"] % 2 == 0))
        segs.append(seg)
    lista = trabajo / "lista.txt"
    lista.write_text("\n".join(f"file '{s.name}'" for s in segs))
    sin_audio = trabajo / "video_sin_audio.mp4"
    run(["ffmpeg","-y","-f","concat","-safe","0","-i",str(lista),
         "-c","copy",str(sin_audio)])
    audio = trabajo / "audio.m4a"; mezclar(frases, total, audio)
    subs = trabajo / "subtitulos.ass"; ass_subtitulos(frases, subs)
    video = salida / "video.mp4"
    run(["ffmpeg","-y","-i",str(sin_audio),"-i",str(audio),
         "-vf",f"ass={subs}","-map","0:v","-map","1:a",
         "-c:v","libx264","-pix_fmt","yuv420p","-crf","22","-maxrate","8000k",
         "-bufsize","16000k","-preset","veryfast","-profile:v","high","-level","4.1",
         "-c:a","copy","-movflags","+faststart","-t",f"{total:.3f}",str(video)])
    miniatura(ep, fondos[0][0], salida / "miniatura.jpg")
    # Descripción, capítulos, derechos, QA
    caps = "\n".join(f"{int(s//60):02d}:{int(s%60):02d} {titulo}" for s, titulo in capitulos)
    fuentes = "\n".join(f"- {f['nombre']}: {f['url']}" for f in ep.get("fuentes", []))
    creditos = "\n".join(f"- {r['obra']} — {r['autor']} ({r['licencia']}): {r['pagina']}"
                         for r in registros)
    (salida/"descripcion.txt").write_text(
        f"{ep.get('descripcion','')}\n\nCapítulos:\n{caps}\n\nFuentes:\n{fuentes}\n\n"
        f"Créditos B-roll (Wikimedia Commons, con cambios: recorte 16:9, zoom, velo):\n{creditos}\n\n"
        "#DatoOculto #Historia #DatosCuriosos\n")
    (salida/"registro-derechos.md").write_text(
        f"# Derechos — {ep['titulo']}\n\nB-roll Commons PD/CC0/CC BY (sin SA/NC/ND), "
        f"verificado por API al descargar. Cambios: recorte 16:9, Ken Burns, velo, texto.\n\n"
        + "\n".join(f"| {r['archivo_local']} | {r['obra']} | {r['autor']} | {r['licencia']} | {r['pagina']} |"
                    for r in registros)
        + f"\n\n- Voz edge-tts {VOZ} {RATE}. Música pad propio con ducking.\n")
    qa = {"id": ep["id"], "titulo": ep["titulo"], "duracion_s": round(duracion(video), 2),
          "minutos": round(duracion(video)/60, 2), "trozos": len(frases),
          "fondos_licenciados": len(registros),
          "palabras": sum(len(b['narracion'].split()) for b in ep['bloques']),
          "capitulos": caps, "publicado": False}
    (salida/"qa.json").write_text(json.dumps(qa, ensure_ascii=False, indent=1))
    for s in (5, total*0.35, total*0.65, total-8):
        run(["ffmpeg","-y","-ss",f"{s:.1f}","-i",str(video),"-frames:v","1",
             "-q:v","3",str(salida/f"frame-{int(s)}s.jpg")])
    log(f"producido {video} {qa['minutos']} min")
    return salida, qa

# ------------------------------------------------------------- YouTube
def youtube_token():
    cid, sec, ref = (os.environ.get(k, "") for k in
                     ("YOUTUBE_CLIENT_ID","YOUTUBE_CLIENT_SECRET","YOUTUBE_REFRESH_TOKEN"))
    if not (cid and sec and ref): return None
    body = urllib.parse.urlencode({"client_id": cid, "client_secret": sec,
        "refresh_token": ref, "grant_type": "refresh_token"}).encode()
    req = urllib.request.Request("https://oauth2.googleapis.com/token", data=body)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)["access_token"]

def subir_privado(ep, salida):
    token = youtube_token()
    if not token:
        log("sin secretos YouTube: queda artefacto para revisión"); return None
    meta = {"snippet": {"title": ep["titulo"][:100],
            "description": (salida/"descripcion.txt").read_text()[:4900],
            "tags": ["dato oculto","historia","datos curiosos"],
            "categoryId": "27", "defaultLanguage": "es"},
            "status": {"privacyStatus": "private", "selfDeclaredMadeForKids": False}}
    req = urllib.request.Request(
        "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
        data=json.dumps(meta).encode(), method="POST",
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json",
                 "X-Upload-Content-Type": "video/mp4",
                 "X-Upload-Content-Length": str((salida/'video.mp4').stat().st_size)})
    with urllib.request.urlopen(req, timeout=60) as r:
        url = r.headers["Location"]
    datos = (salida/"video.mp4").read_bytes()
    req = urllib.request.Request(url, data=datos, method="PUT",
        headers={"Content-Type": "video/mp4", "Content-Length": str(len(datos))})
    with urllib.request.urlopen(req, timeout=900) as r:
        vid = json.load(r)["id"]
    log(f"subido PRIVADO https://youtu.be/{vid} (espera aprobación Carlos)")
    return vid

# ---------------------------------------------------------------- main
def cargar(): return json.loads((BASE/"episodios.json").read_text())
def guardar(d): (BASE/"episodios.json").write_text(json.dumps(d, ensure_ascii=False, indent=1))

def main():
    modo = sys.argv[1] if len(sys.argv) > 1 else "estado"
    datos = cargar()
    if modo == "estado":
        for e in datos["episodios"]:
            print(e["numero"], e["id"], e["estado"], e.get("youtube_id", ""))
        print("cola futura:", [f["numero"] for f in datos["cola_futura"]]); return
    if modo == "tests":
        ep = datos["episodios"][0]
        assert validar_episodio(ep) is None
        malo = json.loads(json.dumps(ep)); malo["bloques"][1] = malo["bloques"][0]
        assert validar_episodio(malo)
        assert validar_episodio(ep, "solo 123")  # cifras fuera de dossier
        print("tests ok"); return
    if modo == "producir":
        ep_id = sys.argv[2] if len(sys.argv) > 2 else None
        ep = next((e for e in datos["episodios"] if not ep_id or e["id"] == ep_id), None)
        if not ep: raise SystemExit("episodio no encontrado")
        salida, qa = producir(ep)
        print(json.dumps(qa, ensure_ascii=False)); return
    if modo == "semanal":
        ep = next((e for e in datos["episodios"] if e["estado"] == "pendiente"), None)
        if ep is None and datos["cola_futura"]:
            ep = expandir_con_glm(datos["cola_futura"].pop(0))
            datos["episodios"].append(ep); guardar(datos)
        if ep is None:
            log("sin episodios pendientes ni cola: nada que hacer"); return
        salida, qa = producir(ep)
        vid = subir_privado(ep, salida)
        ep["estado"] = "producido_privado" if vid else "producido_artefacto"
        if vid: ep["youtube_id"] = vid
        ep["qa"] = qa; guardar(datos)
        log(f"semanal listo {ep['id']} estado={ep['estado']}"); return
    raise SystemExit(__doc__)

if __name__ == "__main__":
    main()
