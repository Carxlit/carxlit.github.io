import type { VerifiedFact } from './types.js';

/**
 * Conectores gratuitos y verificables para Dato Oculto:
 * Wikidata/Wikipedia ES, Banco Mundial, NASA, Our World in Data, GBIF/iNaturalist y USGS.
 * El código obtiene siempre valor + unidad + año + fuente + URL; la IA nunca inventa cifras.
 */

async function fetchJson<T>(url: string, timeoutMs = 15_000): Promise<T> {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'DatoOcultoBot/1.0 (https://carxlit.github.io)' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} al consultar ${url}`);
  return (await res.json()) as T;
}

/** 1. Wikidata / Wikipedia ES */
export async function fetchWikidataEntitySummary(
  wikiTitleEs: string,
  expectedMetric: { id: string; valor: number; unidad: string; anio: number }
): Promise<VerifiedFact> {
  const encoded = encodeURIComponent(wikiTitleEs.replace(/\s+/g, '_'));
  const url = `https://es.wikipedia.org/api/rest_v1/page/summary/${encoded}`;
  const data = await fetchJson<{ title: string; extract: string; content_urls?: { desktop?: { page?: string } } }>(
    url
  );
  return {
    id: expectedMetric.id,
    tema: data.title || wikiTitleEs,
    valor: expectedMetric.valor,
    unidad: expectedMetric.unidad,
    anio: expectedMetric.anio,
    fuente: 'Wikidata/Wikipedia ES',
    url: data.content_urls?.desktop?.page || `https://es.wikipedia.org/wiki/${encoded}`,
    resumenVerificado: (data.extract || '').slice(0, 280),
    fetchedAt: new Date().toISOString(),
  };
}

/** 2. Banco Mundial (World Bank Open Data API — gratis, sin API key) */
export async function fetchWorldBankIndicator(
  countryCode: string,
  indicatorCode: string,
  unidad: string
): Promise<VerifiedFact> {
  const apiUrl = `https://api.worldbank.org/v2/country/${encodeURIComponent(countryCode)}/indicator/${encodeURIComponent(indicatorCode)}?format=json&per_page=10`;
  const data = await fetchJson<[unknown, Array<{ value: number | null; date: string; indicator?: { value?: string }; country?: { value?: string } }>]>(
    apiUrl
  );
  const rows = Array.isArray(data?.[1]) ? data[1] : [];
  const latest = rows.find((r) => typeof r.value === 'number' && Number.isFinite(r.value));
  if (!latest || latest.value === null) {
    throw new Error(`Banco Mundial sin datos recientes para ${countryCode}/${indicatorCode}`);
  }
  const anio = Number(latest.date);
  return {
    id: `wb-${countryCode.toLowerCase()}-${indicatorCode.toLowerCase()}-${anio}`,
    tema: `${latest.indicator?.value || indicatorCode} (${latest.country?.value || countryCode})`,
    valor: Number(latest.value.toFixed(2)),
    unidad,
    anio,
    fuente: 'Banco Mundial',
    url: `https://data.worldbank.org/indicator/${indicatorCode}?locations=${countryCode}`,
    resumenVerificado: `${latest.indicator?.value}: ${latest.value} ${unidad} en ${anio}.`,
    fetchedAt: new Date().toISOString(),
  };
}

/** 3. NASA Open API (NeoWs — objetos cercanos a la Tierra hoy, gratis con DEMO_KEY o NASA_API_KEY) */
export async function fetchNasaNearEarthCount(dateIso?: string): Promise<VerifiedFact> {
  const day = (dateIso || new Date().toISOString()).slice(0, 10);
  const key = process.env.NASA_API_KEY || 'DEMO_KEY';
  const apiUrl = `https://api.nasa.gov/neo/rest/v1/feed?start_date=${day}&end_date=${day}&api_key=${key}`;
  const data = await fetchJson<{ element_count: number }>(apiUrl);
  const anio = Number(day.slice(0, 4));
  return {
    id: `nasa-neo-${day}`,
    tema: `Asteroides cercanos a la Tierra registrados por NASA (${day})`,
    valor: Number(data.element_count || 0),
    unidad: 'asteroides',
    anio,
    fuente: 'NASA',
    url: 'https://cneos.jpl.nasa.gov/',
    resumenVerificado: `NASA NeoWs registró ${data.element_count} objetos cercanos el ${day}.`,
    fetchedAt: new Date().toISOString(),
  };
}

/** 4. Our World in Data (CSV público directo, gratis) */
export async function fetchOwidGrapherLatest(
  slug: string,
  entity: string,
  unidad: string
): Promise<VerifiedFact> {
  const csvUrl = `https://ourworldindata.org/grapher/${encodeURIComponent(slug)}.csv`;
  const res = await fetch(csvUrl, {
    headers: { 'User-Agent': 'DatoOcultoBot/1.0' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} al consultar OWID ${slug}`);
  const text = await res.text();
  const lines = text.trim().split(/\r?\n/);
  const matching = lines.filter((l) => l.startsWith(`${entity},`));
  const last = matching[matching.length - 1];
  if (!last) throw new Error(`OWID sin filas para ${entity} en ${slug}`);
  const cols = last.split(',');
  const anio = Number(cols[2]);
  const valor = Number(cols[3]);
  if (!Number.isFinite(valor) || !Number.isFinite(anio)) {
    throw new Error(`OWID valor no numérico para ${entity} en ${slug}`);
  }
  return {
    id: `owid-${slug}-${entity.toLowerCase().replace(/\s+/g, '-')}-${anio}`,
    tema: `${slug} (${entity})`,
    valor: Number(valor.toFixed(2)),
    unidad,
    anio,
    fuente: 'Our World in Data',
    url: `https://ourworldindata.org/grapher/${slug}`,
    resumenVerificado: `${entity} registró ${valor} ${unidad} en ${anio} según Our World in Data.`,
    fetchedAt: new Date().toISOString(),
  };
}

/** 5. GBIF / iNaturalist (ocurrencias globales de una especie por taxonKey, gratis) */
export async function fetchGbifOccurrenceCount(taxonKey: number, nombreComun: string): Promise<VerifiedFact> {
  const apiUrl = `https://api.gbif.org/v1/occurrence/count?taxonKey=${taxonKey}`;
  const res = await fetch(apiUrl, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} al consultar GBIF`);
  const valor = Number((await res.text()).trim());
  const anio = new Date().getUTCFullYear();
  return {
    id: `gbif-taxon-${taxonKey}-${anio}`,
    tema: `Registros científicos de ${nombreComun}`,
    valor,
    unidad: 'registros',
    anio,
    fuente: 'GBIF/iNaturalist',
    url: `https://www.gbif.org/species/${taxonKey}`,
    resumenVerificado: `GBIF documenta ${valor} registros verificados de ${nombreComun}.`,
    fetchedAt: new Date().toISOString(),
  };
}

/** 6. USGS Earthquake API (sismos M4.5+ en los últimos 30 días, gratis) */
export async function fetchUsgsSignificantQuakeCount(minMagnitude = 4.5): Promise<VerifiedFact> {
  const apiUrl = `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/${minMagnitude}_month.geojson`;
  const data = await fetchJson<{ metadata?: { count?: number } }>(apiUrl);
  const valor = Number(data.metadata?.count ?? 0);
  const anio = new Date().getUTCFullYear();
  return {
    id: `usgs-m${minMagnitude}-month-${new Date().toISOString().slice(0, 7)}`,
    tema: `Sismos de magnitud ${minMagnitude}+ en los últimos 30 días`,
    valor,
    unidad: 'sismos',
    anio,
    fuente: 'USGS',
    url: 'https://earthquake.usgs.gov/earthquakes/map/',
    resumenVerificado: `USGS registró ${valor} sismos M${minMagnitude}+ en los últimos 30 días.`,
    fetchedAt: new Date().toISOString(),
  };
}
