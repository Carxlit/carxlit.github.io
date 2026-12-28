#!/usr/bin/env python3
"""Dato Oculto producción autónoma punta a punta.

Flujo: dossier verificado (banco 30 + refresco estructurado Banco
Mundial/Wikidata) -> GLM redacta plan -> validador de cifras (freno duro)
-> B-roll Commons lista blanca -> render v4 -> cola -> publicación Graph
IG+FB idempotente. Si GLM falla o inventa cifra, cae al guion verificado
del banco (nunca publica cifra no validada). En GitHub Actions (igual que Punto Ciego): secretos del repo
GLM_API_KEY y DATO_OCULTO_PAGE_TOKEN por entorno, cron 3/día, subida
binaria resumable a Meta (sin URL pública, sin tarjetas, sin Muse).
Local sin env: claves de bóveda como antes. Solo Dato Oculto; no OSD.

REGLA CARLOS 2026-12-27: publicación SOLO por el bot (Actions/cron).
Uso:
  produccion.py ciclo 07:30|16:00|19:30   # produce y publica franja de hoy
  produccion.py sombra [n]                # produce n sin publicar
  produccion.py estado
"""
import hashlib, json, os, re, subprocess, sys, time, unicodedata, urllib.parse, urllib.request
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

BASE = Path(__file__).parent
sys.path.insert(0, str(BASE))
import generador

# --- clientes: env (GitHub Actions) o bóveda Muse (local) ---
def chat(modelo, messages, max_tokens=1200, temperature=0.4):
    key=os.environ.get("GLM_API_KEY","").strip()
    if not key:
        sys.path.insert(0,str(Path.home()/"workspace/custom-connectors/custom.zhipu-glm/bin"))
        from glm import chat as _c; return _c(modelo,messages,max_tokens,temperature)
    body=json.dumps({"model":modelo,"messages":messages,"max_tokens":max_tokens,
        "temperature":temperature,"thinking":{"type":"disabled"}}).encode()
    req=urllib.request.Request("https://api.z.ai/api/paas/v4/chat/completions",data=body,
        headers={"Content-Type":"application/json","Authorization":f"Bearer {key}"})
    try:
        with urllib.request.urlopen(req,timeout=90) as r: return json.load(r)
    except urllib.error.HTTPError as e:
        return {"error_http":e.code,"body":e.read().decode(errors="replace")[:500]}

META_TOKEN=os.environ.get("DATO_OCULTO_PAGE_TOKEN","").strip()
def call(method, path, data=None, token=None, version="v21.0"):
    tok=token or META_TOKEN
    if not tok:
        sys.path.insert(0,str(Path.home()/"workspace/custom-connectors/custom.dato-oculto-meta/bin"))
        from graph import call as _c; return _c(method,path,data)
    url=f"https://graph.facebook.com/{version}/"+path.lstrip("/")
    body=json.dumps(data).encode() if data is not None else None
    req=urllib.request.Request(url,data=body,method=method,
        headers={"Authorization":f"Bearer {tok}","Content-Type":"application/json"})
    try:
        with urllib.request.urlopen(req,timeout=120) as r: return json.load(r)
    except urllib.error.HTTPError as e:
        return {"error_http":e.code,"body":e.read().decode(errors="replace")[:800]}

def page_token():
    """Token de la Page Dato Oculto desde el token del sistema (en memoria)."""
    if not META_TOKEN: return None
    cuentas=call("GET","me/accounts?fields=id,name,access_token")
    for c in cuentas.get("data",[]):
        if c.get("id")==PAGE: return c.get("access_token")
    raise SystemExit(f"token no alcanza la Page Dato Oculto: {str(cuentas)[:200]}")

def subir_binario(url, path, token, oauth=False):
    datos=Path(path).read_bytes()
    req=urllib.request.Request(url,data=datos,method="POST",headers={
        "Authorization":f"{'OAuth' if oauth else 'Bearer'} {token}",
        "offset":"0","file_size":str(len(datos)),
        "Content-Type":"application/octet-stream"})
    try:
        with urllib.request.urlopen(req,timeout=300) as r: return json.load(r)
    except urllib.error.HTTPError as e:
        return {"error_http":e.code,"body":e.read().decode(errors="replace")[:500]}
from autonomo import validar, numeros

BOGOTA = ZoneInfo("America/Bogota")
PAGE, IG = "1598953349960847", "17841429783305453"
GUIONES = BASE/"guiones-30.md" if (BASE/"guiones-30.md").exists() else BASE.parent/"dato-oculto/guiones-30.md"
LOG = BASE/"produccion.log"
LOCK = BASE/".produccion.lock"

BROLL = {2:["human heart anatomy","heartbeat monitor","blood circulation"],
3:["DNA double helix","cell nucleus microscope","chromosome"],
4:["human brain anatomy","brain scan","neurons"],
6:["Pluto planet NASA","Russia map satellite","dwarf planet"],
7:["Australia outback aerial","full moon","Australia landscape"],
8:["octopus underwater","octopus arms","ocean octopus"],
9:["Greenland shark","arctic ocean ice","shark underwater"],
10:["koala tree","koala close up","eucalyptus forest"],
12:["Oxford university building","ancient university","Mexico city ruins"],
13:["woolly mammoth","pyramids of Giza","Wrangel island"],
14:["guillotine museum","cinema film","Paris history"],
15:["US penny coin","coin mint","copper coins"],
16:["stock market graph","compound interest","investor"],
17:["bitcoin coin","pizza oven","cryptocurrency"],
18:["old computer email","internet network","vintage computer"],
19:["hanafuda cards","Kyoto street","playing cards Japan"],
20:["mobile phones crowd","smartphone network","cell tower"],
21:["Venus planet NASA","Venus surface","solar system"],
22:["Saturn planet NASA","Saturn rings","gas giant"],
23:["full moon earth","lunar surface","moon telescope"],
24:["neutron star","supernova remnant","star space telescope"],
25:["freediving underwater","diver breath","swimming pool underwater"],
26:["plank exercise","fitness training","gym workout"],
27:["scuba diver deep","Red Sea diving","diver underwater"],
28:["honey jar","bees honeycomb","beekeeper"],
29:["strawberry close up","strawberry field","strawberries"],
30:["WD-40 can","Atlas missile","workshop tools"]}

def log(msg):
    linea = f"{datetime.now(BOGOTA).isoformat(timespec='seconds')} {msg}"
    print(linea, flush=True)
    with open(LOG, "a") as f: f.write(linea+"\n")

def cola_load(): return json.loads((BASE/"cola.json").read_text())
def cola_save(c): (BASE/"cola.json").write_text(json.dumps(c, ensure_ascii=False, indent=1))

def dossiers():
    txt = GUIONES.read_text(); out=[]; categoria=""
    for bloque in re.split(r"\n(?=###? )", txt):
        m = re.match(r"## (.+)", bloque)
        if m and not bloque.startswith("###"): categoria=m.group(1).strip(); continue
        m = re.match(r"### (\d+)\. (.+)", bloque)
        if not m: continue
        def campo(nombre):
            mm = re.search(rf"\*\*{nombre}:\*\* (.+)", bloque); return mm.group(1).strip() if mm else ""
        fuente = campo("Fuente")
        url = re.search(r"https?://\S+", fuente)
        out.append({"guion_numero":int(m.group(1)),"titulo":m.group(2).strip(),
          "categoria":categoria,"gancho":campo("Gancho").strip("«»"),
          "cifra_heroe":campo("Cifra en pantalla"),
          "desarrollo":campo("Desarrollo").strip("«»"),
          "fuente_nombre":fuente.split(" — ")[0],"fuente_url":url.group(0) if url else "",
          "valores":sorted(numeros(campo("Cifra en pantalla")+" "+campo("Desarrollo")))})
    return out

def refresco_estructurado(d):
    """Re-consulta fuente estructurada cuando aplica; devuelve nota o None si contradice."""
    try:
        if d["guion_numero"]==20:
            url="https://api.worldbank.org/v2/country/WLD/indicator/IT.CEL.SETS.P2?format=json&per_page=5"
            with urllib.request.urlopen(url,timeout=30) as r: data=json.load(r)
            row=next(x for x in data[1] if x["value"])
            d["refresco"]={"fuente":"Banco Mundial WDI IT.CEL.SETS.P2","valor":round(row["value"],1),"anio":int(row["date"])}
            if abs(row["value"]-112)>8: return f"Banco Mundial da {row['value']:.1f}, dossier 112: freno"
        if d["guion_numero"] in (5,6,7):
            q="SELECT ?item ?area WHERE { VALUES ?item {wd:Q15 wd:Q159 wd:Q408} ?item wdt:P2046 ?area. }"
            url="https://query.wikidata.org/sparql?format=json&query="+urllib.parse.quote(q)
            req=urllib.request.Request(url,headers={"User-Agent":"DatoOculto/1.0"})
            with urllib.request.urlopen(req,timeout=30) as r: wd=json.load(r)
            d["refresco"]={"fuente":"Wikidata P2046","areas":{b["item"]["value"].rsplit("/",1)[-1]:float(b["area"]["value"]) for b in wd["results"]["bindings"]}}
    except Exception as e:
        log(f"refresco estructurado no disponible guion {d['guion_numero']}: {e} (sigue banco verificado)")
    return None

def _tokens(texto):
    t=unicodedata.normalize("NFKD",str(texto).lower())
    t="".join(c for c in t if not unicodedata.combining(c))
    return set(re.findall(r"[a-z0-9]+",t))

def validar_guion(g):
    """Freno anti-repetición (Litros 2026-12-28 se repetía a la mitad):
    escenas únicas, cierre presente, duración hablada suficiente."""
    escenas=g.get("escenas") or []
    if not 7<=len(escenas)<=10: return f"escenas={len(escenas)} fuera de 7-10"
    textos=[str(e.get("narracion","")).strip() for e in escenas]
    if any(len(t.split())<5 for t in textos): return "escena demasiado corta"
    total=sum(len(t.split()) for t in textos)
    if not 85<=total<=145: return f"palabras={total} fuera de 85-145"
    if "siguenos" not in " ".join(_tokens(textos[-1])): return "falta cierre Síguenos"
    toks=[_tokens(t) for t in textos]
    for i in range(len(toks)):
        for j in range(i+1,len(toks)):
            union=toks[i]|toks[j]
            sim=len(toks[i]&toks[j])/len(union) if union else 1
            if sim>=0.55: return f"escenas {i} y {j} repetidas sim={sim:.2f}"
    return None

def redactar_glm(d):
    prompt=("Eres redactor de Dato Oculto. SOLO con este dossier verificado devuelve JSON estricto sin markdown: "
      '{"escenas":[{"narracion":"frase hablada 12-20 palabras","titulo":["MAX 3 PALABRAS","MAX 3 PALABRAS"]}],'
      '"pregunta":"binaria sí o no","caption_ig":"2-3 frases con gancho","caption_fb":"3-4 frases",'
      '"portada":["LINEA 1","LINEA 2","LINEA 3"]} '
      "Exactamente 8 escenas de 13-17 palabras cada una (104-136 en total), TODAS distintas: prohibido repetir o parafrasear una escena anterior. Gancho con la cifra, desarrollo con ángulos nuevos, cierre exacto 'Síguenos: mañana, otra cifra que no viste.' "
      "PROHIBIDO cualquier número que no esté en el dossier. Números hablados en palabras. Dossier: "
      +json.dumps(d,ensure_ascii=False))
    for modelo in ("glm-4.7-flash","glm-4.5-flash"):
        for intento in range(2):
            try:
                r=chat(modelo,[{"role":"user","content":prompt}],max_tokens=1600)
            except Exception as e:
                log(f"GLM {modelo} error de red: {type(e).__name__}: {e}"); time.sleep(4); continue
            if "choices" in r:
                txt=r["choices"][0]["message"]["content"].strip()
                txt=re.sub(r"^```(?:json)?|```$","",txt,flags=re.M).strip()
                try:
                    g=json.loads(txt)
                    malos=validar(g,d)
                    if malos: log(f"GLM {modelo} cifra no permitida {malos}: descartado"); continue
                    error=validar_guion(g)
                    if error: log(f"GLM {modelo} guion rechazado: {error}"); continue
                    return modelo,g
                except Exception as e: log(f"GLM {modelo} JSON inválido: {e}")
            else: log(f"GLM {modelo} sin respuesta: {str(r)[:160]}")
            time.sleep(4)
    return None,None

def guion_banco(d):
    frases=[f for f in re.split(r"(?<=[.!?]) ", d["gancho"]+". "+d["desarrollo"]) if f.strip()]
    unidas=[]
    for f in frases:  # fusiona frases cortas con la siguiente
        if unidas and len(unidas[-1].split())<5: unidas[-1]+=" "+f
        else: unidas.append(f)
    escenas=[{"narracion":f,"titulo":d["titulo"].upper().split()[:2]} for f in unidas]
    # Relleno SIN repetir el dossier: ángulos de reflexión sin cifras nuevas.
    extras=[
      "Detente un segundo y piensa en lo que esa cifra significa para ti, en tu vida de todos los días.",
      "No es un truco de pantalla ni una exageración: es un dato verificado que casi nadie se detiene a mirar.",
      "La próxima vez que lo veas, ya no va a parecerte un número más entre tantos otros números sueltos.",
      "Y eso es justamente lo que buscamos aquí: la cifra que estaba escondida a plena vista todo este tiempo."]
    for extra in extras:
        if sum(len(e["narracion"].split()) for e in escenas)>=92: break
        escenas.append({"narracion":extra,"titulo":["PIÉNSALO","OTRA VEZ"]})
    escenas.append({"narracion":"Síguenos: mañana, otra cifra que no viste.","titulo":["OTRA CIFRA","QUE NO VISTE"]})
    return {"escenas":escenas,"pregunta":"¿Te lo imaginabas? Sí o no.",
      "caption_ig":f"{d['gancho']}. {d['desarrollo']} Síguenos: mañana, otra cifra que no viste.",
      "caption_fb":f"{d['gancho']}. {d['desarrollo']} ¿Te lo imaginabas? Sí o no, te leemos. Síguenos: mañana, otra cifra que no viste.",
      "portada":d["titulo"].upper().split()[:3]}

CHARTS=["hero","counter","bars","diagram","hero","bars","question"]
def plan_desde(d,g,fecha,hora):
    slug=re.sub(r"[^a-z0-9]+","-",d["titulo"].lower().encode("ascii","ignore").decode()).strip("-")[:36]
    vid=f"{fecha}-{hora.replace(':','')}-{slug}"
    queries=BROLL.get(d["guion_numero"],["science curiosity","planet earth space","human anatomy"])
    escenas=[]
    for i,e in enumerate(g["escenas"][:11]):
        titulo=e.get("titulo") or [d["titulo"].upper()]
        if isinstance(titulo,str): titulo=[titulo]
        cortes=[]
        for j in range(2):
            chart=CHARTS[(i+j)%len(CHARTS)] if i<len(g["escenas"])-1 else ("question" if j==0 else "cierre")
            corte={"broll_query":queries[(i*2+j)%len(queries)],"chart":chart,
              "titulo":[{"texto":str(t).upper()[:26],"color":"ambar" if k==0 else "blanco"} for k,t in enumerate(titulo[:2])]}
            if chart=="hero" and i==0 and j==0: corte["cifra"]=d["cifra_heroe"][:24]
            if chart in ("counter","bars") and d["valores"]:
                vals=d["valores"][-2:] if chart=="bars" else d["valores"][-1:]
                corte["data"]=[{"label":"DATO","value":v,"color":"ambar" if k else "arena"} for k,v in enumerate(vals)]
            if chart=="diagram":
                corte["data"]=[{"label":"ANTES","value":0,"color":"arena"},{"label":"AHORA","value":0,"color":"ambar"}]; corte["relacion"]="↓"
            cortes.append(corte)
        escenas.append({"narracion":e["narracion"],"cortes":cortes})
    return {"id":vid,"titulo":d["titulo"],"tema":d["titulo"].lower(),"categoria":d["categoria"],
      "guion_numero":d["guion_numero"],"cifra_heroe":d["cifra_heroe"],"horario_bogota":hora,
      "escenas":escenas,"caption_ig":g["caption_ig"],"caption_fb":g["caption_fb"],
      "pregunta":g.get("pregunta","¿Te lo imaginabas?"),
      "primer_comentario":(g.get("pregunta","¿Te lo imaginabas?")+" 👁️ Mañana, otra cifra que no viste."),
      "portada_titulo":[{"texto":str(t).upper()[:24],"color":"ambar" if k==1 else "blanco"} for k,t in enumerate((g.get("portada") or [d["titulo"]])[:3])],
      "fuentes":[{"nombre":d["fuente_nombre"],"url":d["fuente_url"]}],
      "hashtags":["#DatoOculto","#DatosCuriosos","#SabiasQue","#Ciencia"]}

def siguiente_dossier(cola):
    usados={v.get("guion_numero") for v in cola["videos"]}
    ultima_cat=cola["videos"][-1].get("categoria") if cola["videos"] else ""
    cand=[d for d in dossiers() if d["guion_numero"] not in usados]
    cand.sort(key=lambda d:(d["categoria"]==ultima_cat,d["guion_numero"]))
    return cand[0] if cand else None

def producir(fecha,hora):
    cola=cola_load()
    existente=[v for v in cola["videos"] if v.get("fecha")==fecha and v.get("hora_bogota")==hora]
    if existente and (BASE/existente[0]["archivos"]["video"]).exists():
        log(f"franja {fecha} {hora} ya existe: {existente[0]['id']}"); return existente[0]["id"]
    if existente:  # ready sin archivo (render local no viaja al repo): re-producir
        log(f"franja {fecha} {hora} ready sin video en repo: se re-produce")
        previo={k:existente[0].get(k) for k in ("enlaces","progreso_graph") if existente[0].get(k)}
        cola["videos"]=[v for v in cola["videos"] if v is not existente[0]]; cola_save(cola)
        globals()["_PREVIO"]=previo
    d=siguiente_dossier(cola)
    if not d: raise SystemExit("banco agotado: toca ampliar dossiers verificados")
    freno=refresco_estructurado(d)
    if freno: raise SystemExit(freno)
    modelo,g=redactar_glm(d)
    if not g: modelo,g="banco-verificado",guion_banco(d); log(f"fallback banco guion {d['guion_numero']}")
    # NUNCA rellenar repitiendo frases del dossier (causa Litros 2026-12-28).
    error=validar_guion(g)
    if error:
        log(f"guion {modelo} rechazado ({error}): fallback banco sin repetición")
        modelo,g="banco-verificado",guion_banco(d)
        error=validar_guion(g)
        if error: raise SystemExit(f"guion banco también inválido: {error}")
    plan=plan_desde(d,g,fecha,hora)
    malos=validar({"escenas":[e["narracion"] for e in plan["escenas"]],"caption":plan["caption_ig"]},d)
    if malos: raise SystemExit(f"validador frenó plan {plan['id']}: {malos}")
    (BASE/"datos").mkdir(exist_ok=True)
    (BASE/"datos"/f"{plan['id']}.json").write_text(json.dumps(plan,ensure_ascii=False,indent=1))
    destino,registros,total=generador.generar(plan,str(BASE/"salida"))
    # captions publicar adaptados a límites, fuentes/créditos completos en comentario
    cap_ig=(Path(destino)/"caption-ig.txt").read_text(); cap_fb=(Path(destino)/"caption-fb.txt").read_text()
    comentario=(plan["primer_comentario"]+"\n\n"+cap_ig)
    # IG admite 2.200 caracteres: cortar en límite de párrafo/palabra,
    # nunca a mitad de un crédito.
    cap_ig_pub=cap_ig[:2180]
    if len(cap_ig)>2180:
        corte=max(cap_ig_pub.rfind("\n\n"),cap_ig_pub.rfind(" "))
        if corte>1500: cap_ig_pub=cap_ig_pub[:corte].rstrip()
    (Path(destino)/"caption-ig-publicar.txt").write_text(cap_ig_pub)
    (Path(destino)/"caption-fb-publicar.txt").write_text(cap_fb[:1000])
    (Path(destino)/"primer-comentario-fb-publicar.txt").write_text(comentario[:7900])
    cola=cola_load()
    cola["videos"].append({"id":plan["id"],"fecha":fecha,"hora_bogota":hora,"estado":"ready",
      "titulo":plan["titulo"],"categoria":plan["categoria"],"guion_numero":plan["guion_numero"],
      "cifra_heroe":plan["cifra_heroe"],"duracion_s":round(total,1),"modelo":modelo,
      "huella":hashlib.sha1(f"{plan['tema']}|{plan['cifra_heroe']}".encode()).hexdigest()[:16],
      "archivos":{"video":f"salida/{plan['id']}/video.mp4","portada":f"salida/{plan['id']}/portada.jpg",
        "caption_ig_publicar":f"salida/{plan['id']}/caption-ig-publicar.txt",
        "caption_fb_publicar":f"salida/{plan['id']}/caption-fb-publicar.txt",
        "primer_comentario_fb_publicar":f"salida/{plan['id']}/primer-comentario-fb-publicar.txt",
        "registro_derechos":f"salida/{plan['id']}/registro-derechos.md"},
      "enlaces":globals().get("_PREVIO",{}).get("enlaces",{}),
      "progreso_graph":globals().get("_PREVIO",{}).get("progreso_graph",{})})
    cola_save(cola); log(f"producido {plan['id']} modelo={modelo} dur={total:.1f}s")
    return plan["id"]

def publicar(vid):
    """Doble subida IG+FB por binario resumable, sin URL pública ni tarjetas.
    Requiere DATO_OCULTO_PAGE_TOKEN (Actions). Idempotente por plataforma."""
    if not META_TOKEN:
        raise SystemExit("falta DATO_OCULTO_PAGE_TOKEN: el bot publica solo desde GitHub Actions")
    cola=cola_load(); v=next(x for x in cola["videos"] if x["id"]==vid)
    enlaces=v.setdefault("enlaces",{}); prog=v.setdefault("progreso_graph",{})
    if enlaces.get("instagram") and enlaces.get("facebook"):
        log(f"{vid} ya publicado {enlaces}"); return enlaces
    cap_ig=(BASE/v["archivos"]["caption_ig_publicar"]).read_text()
    cap_fb=(BASE/v["archivos"]["caption_fb_publicar"]).read_text()
    comentario=(BASE/v["archivos"]["primer_comentario_fb_publicar"]).read_text()
    video=BASE/v["archivos"]["video"]; ptok=page_token()
    if not enlaces.get("instagram"):
        # Antes de crear contenedor: si ya salió (cola no guardada), no duplicar.
        media=call("GET",f"{IG}/media?fields=id,permalink,caption&limit=10",token=ptok)
        hit=next((m for m in media.get("data",[]) if cap_ig[:40] in (m.get("caption") or "")),None)
        if hit:
            enlaces["instagram"]=hit.get("permalink",""); prog["ig_media_id"]=hit["id"]; cola_save(cola)
            log(f"IG ya estaba publicado, no duplico: {enlaces['instagram']}")
        else:
            ultimo=None
            for intento in range(5):
                cont=call("POST",f"{IG}/media",{"media_type":"REELS","upload_type":"resumable",
                  "caption":cap_ig,"share_to_feed":True},token=ptok,version="v23.0")
                if not cont.get("id"): ultimo=cont; time.sleep(10); continue
                prog["ig_container"]=cont["id"]; cola_save(cola)
                # rupload exige Authorization: OAuth (no Bearer); con Bearer
                # Meta devuelve 400 ProcessingFailedError "unauthorized".
                up=subir_binario(cont.get("uri") or
                    f"https://rupload.facebook.com/ig-api-upload/v23.0/{cont['id']}",video,ptok,oauth=True)
                cid=cont["id"]; listo=False
                if up.get("success") is False or up.get("error_http"):
                    # rupload procesa dentro del request: si Meta tarda,
                    # devuelve 400 ProcessingFailedError (~35 s) aunque el
                    # contenedor siga procesando. Antes de descartarlo,
                    # sondear su estado: si llega a FINISHED se publica ese.
                    ultimo=up; log(f"IG subida intento {intento+1} falló {up}; sondeando contenedor")
                    for _ in range(12):
                        st=call("GET",f"{cid}?fields=status_code,status",token=ptok)
                        if st.get("status_code")=="FINISHED": listo=True; break
                        if st.get("status_code") in ("ERROR","EXPIRED"): ultimo=st; break
                        time.sleep(10)
                    if not listo:
                        log(f"IG contenedor no rescatable intento {intento+1}: {ultimo}; contenedor fresco")
                        prog.pop("ig_container",None); cola_save(cola)
                        time.sleep(30*(intento+1)); continue
                    log(f"IG contenedor rescatado tras ProcessingFailedError intento {intento+1}")
                for _ in range(90 if not listo else 0):
                    st=call("GET",f"{cid}?fields=status_code,status",token=ptok)
                    if st.get("status_code")=="FINISHED": listo=True; break
                    if st.get("status_code") in ("ERROR","EXPIRED"): ultimo=st; break
                    time.sleep(10)
                if not listo:
                    log(f"IG contenedor no listo intento {intento+1}: {ultimo}; contenedor fresco")
                    prog.pop("ig_container",None); cola_save(cola); time.sleep(15); continue
                pub=call("POST",f"{IG}/media_publish",{"creation_id":cid},token=ptok,version="v23.0")
                if not pub.get("id"):
                    media=call("GET",f"{IG}/media?fields=id,permalink,caption&limit=10",token=ptok)
                    hit=next((m for m in media.get("data",[]) if cap_ig[:40] in (m.get("caption") or "")),None)
                    if not hit: ultimo=pub; time.sleep(15); continue
                    pub=hit
                enlaces["instagram"]=call("GET",f"{pub['id']}?fields=permalink",token=ptok).get("permalink") or pub.get("permalink","")
                prog["ig_media_id"]=pub["id"]; cola_save(cola)
                c=call("POST",f"{pub['id']}/comments",{"message":comentario},token=ptok)
                prog["ig_comentario"]=c.get("id",""); cola_save(cola)
                break
            else:
                raise SystemExit(f"IG falló tras 5 contenedores frescos: {ultimo}")
    if not enlaces.get("facebook"):
        start=call("POST",f"{PAGE}/video_reels",{"upload_phase":"start"},token=ptok)
        if not start.get("video_id"): raise SystemExit(f"FB video_reels start falló {start}")
        up=subir_binario(start.get("upload_url") or
            f"https://rupload.facebook.com/video-upload/v19.0/{start['video_id']}",video,ptok,oauth=True)
        if up.get("success") is False or up.get("error_http"):
            raise SystemExit(f"FB subida binaria falló {up}")
        fin=call("POST",f"{PAGE}/video_reels",{"upload_phase":"finish",
            "video_id":start["video_id"],"video_state":"PUBLISHED","description":cap_fb},token=ptok)
        if fin.get("error") or fin.get("error_http"): raise SystemExit(f"FB finish falló {fin}")
        prog["fb_video_id"]=start["video_id"]
        enlaces["facebook"]=f"https://www.facebook.com/reel/{start['video_id']}/"; cola_save(cola)
    if prog.get("fb_video_id") and not prog.get("fb_comentario"):
        c=call("POST",f"{prog['fb_video_id']}/comments",{"message":comentario},token=ptok)
        if c.get("id"): prog["fb_comentario"]=c["id"]
        cola_save(cola)
    fbv=call("GET",f"{prog.get('fb_video_id')}?fields=id,permalink_url,published",token=ptok)
    if fbv.get("permalink_url"):
        enlaces["facebook"]="https://www.facebook.com"+fbv["permalink_url"] if fbv["permalink_url"].startswith("/") else fbv["permalink_url"]
    v["estado"]="published"; v["fecha_publicada"]=datetime.now(BOGOTA).date().isoformat(); cola_save(cola)
    log(f"publicado {vid} {json.dumps(enlaces,ensure_ascii=False)}")
    return enlaces

def main():
    if LOCK.exists() and time.time()-LOCK.stat().st_mtime<3600:
        print("otra producción en curso, salgo sin duplicar"); return
    LOCK.write_text(str(os.getpid()))
    try:
        cmd=sys.argv[1] if len(sys.argv)>1 else "estado"
        hoy=datetime.now(BOGOTA).date().isoformat()
        if cmd=="ciclo":
            hora=sys.argv[2]
            cola=cola_load()
            ya=[v for v in cola["videos"] if v.get("fecha_publicada")==hoy and v.get("hora_bogota")==hora]
            if ya: log(f"franja {hora} ya publicada hoy: {ya[0]['id']}"); return
            hoy_pub=[v for v in cola["videos"] if v.get("fecha_publicada")==hoy]
            if len(hoy_pub)>=3: log(f"ya salieron 3 hoy, franja {hora} se salta"); return
            vid=producir(hoy,hora); print(json.dumps(publicar(vid),ensure_ascii=False))
        elif cmd=="sombra":
            n=int(sys.argv[2]) if len(sys.argv)>2 else 1
            for i,hora in enumerate(["07:30","16:00","19:30"][:n]):
                print(producir(f"sombra-{hoy}",hora))
        else:
            cola=cola_load()
            for v in cola["videos"]: print(v["id"],v["estado"],v.get("enlaces",{}))
            print("banco restante:",30-len({v.get('guion_numero') for v in cola['videos']}))
    finally:
        LOCK.unlink(missing_ok=True)

if __name__=="__main__": main()
