# Motor de Animación 2D — Dato Oculto (`@datooculto.global`)

Motor reutilizable de animación 2D en TypeScript para generar y publicar **1 Reel diario animado** para `@datooculto.global` (familia **Punto Ciego**), 100% gratuito, sin GPU y montable directamente en `Carxlit/carxlit.github.io` con GitHub Actions.

## Identidad visual
- **Paleta:** Verde petróleo `#07332E`, ámbar `#FFB800` y blanco `#FFFFFF`.
- **Personaje original riggeado por capas SVG:** Joven explorador con hoodie verde petróleo y linterna ámbar:
  - Boca con 6 visemas (`closed`, `A`, `E`, `O`, `FV`, `smile`) sincronizados a la amplitud de audio (RMS) y sílabas.
  - Parpadeo automático, cejas expresivas (`sorpresa`, `duda`, `risa`, `asombro`, `serio`, `neutral`), inclinación de cabeza y gestos de brazos (`senalar`, `encogerse`, `contar`, `linterna`, `neutral`).
- **Props con pop & rebote (`easeOutBack`):** `piramide`, `smartphone`, `reloj`, `linea_tiempo`, `globo`, `cerebro`, `animal`, `grafico_barras`.
- **Logo:** Ojo blanco con pupila ámbar sobre verde petróleo.
- **Cierre fijo:** *«Síguenos: mañana, otra cifra que no viste»* + `@datooculto.global`.

## Arquitectura del motor
- **Entrada JSON validada (`src/parser/scene-parser.ts`):** El motor recibe `escenas: [{ texto, emocion, gesto, prop, fondo, cifraHeroe }]` validado con `zod`. **Nunca inventa datos.**
- **Normalizador de cifras (`src/normalizer/number-normalizer.ts`):** Convierte cifras para Edge TTS (`28.000` → `28 mil`, `2.491` → `2 mil 491`, `1.500.000` → `1,5 millones`) sin tocar años (`en 2007`, `2560 a. C.`) ni porcentajes (`85%`, `12,5%`).
- **Voz + Karaoke (`src/audio/edge-tts.ts`):** Edge TTS `es-MX-JorgeNeural` a velocidad `+20%` a `+28%` con eventos `WordBoundary` por escena + envolvente RMS por fotograma. Subtítulos karaoke palabra por palabra en tercio inferior (mayúsculas, blanco con palabra activa en ámbar, borde negro).
- **Render rápido sin GPU (`src/engine/video-pipeline.ts`):** Renderiza SVG → RGBA en memoria con `@resvg/resvg-js` y lo envía por pipe directo a `ffmpeg` H.264 (`1080×1920`, `30 fps`, `yuv420p`, `+faststart`), generando:
  - `reel.mp4`
  - `cover.jpg`
  - `caption.txt`
- **Fuentes gratuitas y flujo anti-invención (`src/data/`):** Conectores para Wikidata/Wikipedia ES, Banco Mundial, NASA, Our World in Data, GBIF/iNaturalist y USGS, con re-consulta y comparación previa (`verifyFactBeforeScript`) y registro anti-repetición (`FactHistoryRegistry`).
- **Clips IA opcionales (`src/ai-clips/hero-clip-provider.ts`):** Interfaz para Hugging Face ZeroGPU (Wan) o Modal créditos gratis, **desactivada por defecto** (`HERO_CLIP_ENABLED=false`) y no bloqueante.

## Comandos locales

```bash
npm install
npm test
npm run render:example
```

Esto genera el ejemplo completo de Cleopatra vs. iPhone (`2.491 vs 2.075 años`) en:
- `output/cleopatra-iphone/reel.mp4`
- `output/cleopatra-iphone/cover.jpg`
- `output/cleopatra-iphone/caption.txt`

## Cómo montarlo en `Carxlit/carxlit.github.io`

1. Copia esta carpeta dentro de `Carxlit/carxlit.github.io/dato-oculto/` (no modifica nada de OSD ni de la redacción de Punto Ciego).
2. Copia `.github/workflows/dato-oculto.yml` a `.github/workflows/dato-oculto.yml` en el repo del bot.
3. Añade `@resvg/resvg-js` a `package.json` del repo (ya tiene `zod`, `typescript`, `edge-tts` y `ffmpeg`).
4. Configura en GitHub Secrets/Variables (sin secretos en el código):
   - Secret `DATO_OCULTO_IG_ACCESS_TOKEN`: token de página para `@datooculto.global`
   - Variable `DATO_OCULTO_IG_USER_ID`: ID de cuenta profesional de `@datooculto.global`
   - Variable `DATO_OCULTO_AUTO_PUBLISH`: dejar en `false` al inicio (queda en cola `pending_carlos` y sube artefacto para revisión de Carlos). Cambiar a `true` solo tras su aprobación.
5. `src/integration/queue-adapter.ts` reutiliza las reglas de `src/lib/agents/queue-dispatcher.ts` (franja `18:00–21:00` Bogotá, cupo `1 Reel/día`, dedupe) y llama a `publishInstagramReel` de `src/lib/news/extra-publishers.ts`.
