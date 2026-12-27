#!/usr/bin/env python3
"""Dato Oculto autónomo Fase 1-2: buscador estructurado + redactor GLM + validador.
El código manda, la IA redacta, el código verifica. Nada publica.
Uso: autonomo.py buscar | prueba10
"""
import json, re, sys, time, urllib.request, urllib.parse, pathlib
def chat(*a, **k):  # solo para prueba10 local; produccion.py trae su cliente
    sys.path.insert(0, str(pathlib.Path.home()/"workspace/custom-connectors/custom.zhipu-glm/bin"))
    from glm import chat as _c; return _c(*a, **k)

BASE = pathlib.Path(__file__).parent
NUM = re.compile(r"\d+(?:[.,]\d+)?")

def numeros(texto):
    out=set()
    for m in NUM.findall(str(texto)):
        v=m.replace(".","").replace(",",".") if re.search(r"\d\.\d{3}",m) else m.replace(",",".")
        try: out.add(float(v))
        except: pass
    return out

def validar(guion, dossier):
    """Todo número del guion debe estar en dossier o ser resta/división de dos del dossier."""
    permitidos = numeros(json.dumps(dossier, ensure_ascii=False))
    derivados=set()
    for a in permitidos:
        for b in permitidos:
            derivados.add(round(abs(a-b),4)); 
            if b: derivados.add(round(a/b,4))
    malos=[n for n in numeros(json.dumps(guion,ensure_ascii=False))
           if n not in permitidos and round(n,4) not in derivados and n not in (1.0,2.0,3.0)]
    return malos

def redactar(dossier):
    prompt=("Eres redactor de Dato Oculto. Con SOLO este dossier, devuelve JSON estricto "
      '{"gancho":"max 10 palabras","desarrollo":"60-90 palabras en español","cifra_heroe":"",'
      '"pregunta":"binaria","caption":"con fuente"} sin markdown. '
      "PROHIBIDO cualquier número que no esté en el dossier. Dossier: "+json.dumps(dossier,ensure_ascii=False))
    for modelo in ("glm-4.7-flash","glm-4.5-flash"):
        for intento in range(2):
            r=chat(modelo,[{"role":"user","content":prompt}],max_tokens=700)
            if "choices" in r:
                txt=r["choices"][0]["message"]["content"].strip()
                txt=re.sub(r"^```(?:json)?|```$","",txt,flags=re.M).strip()
                try: return modelo, json.loads(txt)
                except Exception: pass
            time.sleep(4)
    return None, None

def buscar():
    """Fase 2 v1: Banco Mundial (suscripciones móviles) + Wikidata (áreas). Sin IA."""
    cand=[]
    url="https://api.worldbank.org/v2/country/WLD/indicator/IT.CEL.SETS.P2?format=json&per_page=5"
    with urllib.request.urlopen(url,timeout=30) as r: data=json.load(r)
    for row in data[1]:
        if row["value"]:
            cand.append({"tema":"suscripciones móviles por 100 personas en el mundo",
              "valor":round(row["value"],1),"unidad":"por 100 personas","anio":int(row["date"]),
              "fuente":"Banco Mundial WDI IT.CEL.SETS.P2","url":url}); break
    q="SELECT ?pais ?area WHERE { ?pais wdt:P31 wd:Q6256; wdt:P2046 ?area. } ORDER BY DESC(?area) LIMIT 5"
    url2="https://query.wikidata.org/sparql?format=json&query="+urllib.parse.quote(q)
    req=urllib.request.Request(url2,headers={"User-Agent":"DatoOculto/1.0"})
    with urllib.request.urlopen(req,timeout=30) as r: wd=json.load(r)
    for b in wd["results"]["bindings"]:
        cand.append({"tema":"área país Wikidata","entidad":b["pais"]["value"].rsplit("/",1)[-1],
          "valor":float(b["area"]["value"]),"unidad":"km2","fuente":"Wikidata P2046","url":url2})
    return cand

DOSSIERS=[
 {"tema":"corazón litros día","valores":[5,1440,7200,100800],"unidad":"litros/día","fuente":"Gaceta Fac. Medicina UNAM","url":"https://gaceta.facmed.unam.mx/index.php/2024/10/04/como-proteger-tu-corazon/"},
 {"tema":"ADN célula","valores":[2,10],"unidad":"metros / micrómetros","fuente":"Ojo Científico","url":"https://ojocientifico.com/cuanto-mide-el-adn-de-una-celula/"},
 {"tema":"cerebro peso energía","valores":[2,20],"unidad":"% peso / % energía","fuente":"Gaceta UNAM","url":"https://www.gaceta.unam.mx/el-cerebro-consume-20-por-ciento-de-la-energia-y-oxigeno-que-respiramos-luis-tovar-y-romo/"},
 {"tema":"Australia vs Luna ancho","valores":[4000,3475,525],"unidad":"km","fuente":"Tidumi","url":"https://tidumi.app/es/blog/es-australia-mas-ancha-que-la-luna/"},
 {"tema":"pulpo corazones neuronas","valores":[3,500],"unidad":"corazones / millones neuronas","fuente":"Gizmodo ES","url":"https://es.gizmodo.com/los-pulpos-tienen-tres-corazones-y-ocho-brazos-que-pueden-actuar-por-separado-la-sorprendente-explicacion-cientifica-de-sus-nueve-cerebros-2000263953"},
 {"tema":"Oxford vs Tenochtitlan","valores":[1096,1325,229],"unidad":"años","fuente":"Universidad de Oxford","url":"https://www.ox.ac.uk/about/the-university/history"},
 {"tema":"correo vs web","valores":[1971,1989,18],"unidad":"años","fuente":"Marketing Museum","url":"https://marketing.museum/ray-tomlinson-and-the-first-network-email-in-1971-how-computer-mail-became-communication-infrastructure/"},
 {"tema":"Venus día año","valores":[243,225],"unidad":"días terrestres","fuente":"NASA StarChild","url":"https://starchild.gsfc.nasa.gov/docs/StarChild_Spanish/docs/StarChild/solar_system_level2/venus.html"},
 {"tema":"Saturno densidad","valores":[687,1000],"unidad":"kg/m3","fuente":"NASA Science","url":"https://science.nasa.gov/saturn/facts/"},
 {"tema":"Luna se aleja","valores":[3.8],"unidad":"cm/año","fuente":"The Conversation vía Fast Company MX","url":"https://fastcompany.mx/2025/09/17/luna-aleja-tierra-cada-ano-por-que-como-sabemos/"},
]

def prueba10():
    resultados=[]
    for d in DOSSIERS:
        modelo,guion=redactar(d)
        malos=validar(guion,d) if guion else ["sin_guion"]
        resultados.append({"tema":d["tema"],"modelo":modelo,"ok":bool(guion) and not malos,
                           "numeros_no_permitidos":malos,"guion":guion})
        print(d["tema"], modelo, "OK" if resultados[-1]["ok"] else f"FALLA {malos}", flush=True)
        time.sleep(2)
    out=BASE/"sombra"; out.mkdir(exist_ok=True)
    (out/"prueba10-glm.json").write_text(json.dumps(resultados,ensure_ascii=False,indent=1))
    print(f"TOTAL {sum(r['ok'] for r in resultados)}/10")

if __name__=="__main__":
    if sys.argv[1:]==["buscar"]: print(json.dumps(buscar(),ensure_ascii=False,indent=1))
    elif sys.argv[1:]==["prueba10"]: prueba10()
    else: print(__doc__)
