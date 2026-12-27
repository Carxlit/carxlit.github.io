#!/usr/bin/env python3
"""Caption builder Dato Oculto: IG y FB separados, fuentes y créditos
siempre en el caption (nunca en pantalla), primer comentario con pregunta."""

URL_LICENCIA = {
    "CC BY 2.0": "https://creativecommons.org/licenses/by/2.0",
    "CC BY 2.5": "https://creativecommons.org/licenses/by/2.5",
    "CC BY 3.0": "https://creativecommons.org/licenses/by/3.0",
    "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0",
}


def bloque_fuentes(plan):
    lineas = []
    for f in plan.get("fuentes", []):
        linea = f"Fuente: {f['nombre']}"
        if f.get("detalle"):
            linea += f", {f['detalle']}"
        if f.get("url"):
            linea += f" ({f['url']})"
        lineas.append(linea + ".")
    if plan.get("calculo"):
        lineas.append(f"Cálculo propio: {plan['calculo']}")
    return "\n".join(lineas)


def bloque_creditos(registros):
    """Créditos de imágenes desde el registro de derechos (sin duplicados)."""
    vistos, partes = set(), []
    for r in registros:
        if r["titulo_commons"] in vistos:
            continue
        vistos.add(r["titulo_commons"])
        parte = f"{r['obra']}, {r['autor']}, {r['licencia']}"
        if r["licencia"] in URL_LICENCIA:
            parte += f" ({URL_LICENCIA[r['licencia']]})"
        partes.append(parte)
    if not partes:
        return "Gráficas, voz y música propias."
    return ("Imágenes de fondo (Wikimedia Commons, recortadas y oscurecidas): "
            + "; ".join(partes) + ". Música y gráficas propias.")


def caption_ig(plan, registros):
    cuerpo = plan["caption_ig"].strip()
    partes = [cuerpo, bloque_fuentes(plan), bloque_creditos(registros)]
    if plan.get("hashtags"):
        partes.append(" ".join(plan["hashtags"]))
    return "\n\n".join(p for p in partes if p) + "\n"


def caption_fb(plan, registros):
    # FB: más contexto y pregunta de comentarios; sin enlace pelado arriba.
    cuerpo = plan.get("caption_fb", plan["caption_ig"]).strip()
    partes = [cuerpo, bloque_fuentes(plan), bloque_creditos(registros)]
    if plan.get("hashtags"):
        partes.append(" ".join(plan["hashtags"][:5]))
    return "\n\n".join(p for p in partes if p) + "\n"


def primer_comentario(plan):
    if plan.get("primer_comentario"):
        return plan["primer_comentario"].strip() + "\n"
    return (f"{plan.get('pregunta', '¿Te lo imaginabas?')} 👁️ "
            "Mañana, otra cifra que no viste.\n")
