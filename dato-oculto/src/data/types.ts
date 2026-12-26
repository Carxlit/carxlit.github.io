export type DataSourceName =
  | 'Wikidata/Wikipedia ES'
  | 'Banco Mundial'
  | 'NASA'
  | 'Our World in Data'
  | 'GBIF/iNaturalist'
  | 'USGS';

export interface VerifiedFact {
  id: string;
  tema: string;
  valor: number;
  valorSecundario?: number;
  unidad: string;
  anio: number;
  fuente: DataSourceName;
  url: string;
  resumenVerificado: string;
  fetchedAt: string;
}

export interface VerificationResult {
  ok: boolean;
  reason?: string;
  original: VerifiedFact;
  rechecked?: VerifiedFact;
}
