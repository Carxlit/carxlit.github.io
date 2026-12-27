# Dato Oculto bot — GitHub Actions (igual que Punto Ciego)

Publica solo, sin Muse, sin tarjetas y sin intervención de Carlos:
cron 07:30 / 16:00 / 19:30 America/Bogota en
`.github/workflows/dato-oculto.yml` ejecuta `produccion.py ciclo <hora>`:
dossier verificado (`guiones-30.md`) → GLM redacta → validador frena
cifras fuera del dossier → B-roll Commons lista blanca PD/CC0/CC BY →
render v4 1080×1920 → doble subida binaria resumable a Instagram
@datooculto.global y Page Facebook Dato Oculto (sin URL pública).
Máx 3/día, idempotente por plataforma, estado en `cola.json` commiteado
de vuelta por el propio workflow. Solo Dato Oculto; nunca OSD.

## Secretos del repo (una sola vez, Settings → Secrets → Actions)

- `GLM_API_KEY`: clave Z.ai (z.ai → Manage API Key). Gratis.
- `DATO_OCULTO_PAGE_TOKEN`: token del usuario del sistema
  `dato-oculto-publisher` (Meta Business Suite → portfolio Dato Oculto →
  Usuarios del sistema → Generar token, sin vencimiento, permisos de
  publicación IG/FB). Nunca pegar ninguno en chat ni en archivos.

## Prueba manual

Actions → «Dato Oculto bot» → Run workflow → hora y modo `ciclo`
(publica de verdad) o `sombra` (solo produce). Los enlaces quedan en
`cola.json` y en el log del run.

Banco de guiones: 30 verificados; al agotarse el bot frena con aviso
en vez de inventar. Ampliar `guiones-30.md` antes.
