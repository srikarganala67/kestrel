import { feature, mesh } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { FeatureCollection, MultiLineString } from 'geojson';
import countriesAtlas from 'world-atlas/countries-110m.json';

interface AtlasCache {
  countries: FeatureCollection;
  borders: MultiLineString;
}

let cache: AtlasCache | null = null;

/**
 * Load bundled offline Natural Earth 110m country geometry & internal borders
 * for the 2D ground-track overlay (zero external CDN requests).
 */
export function getWorldAtlas(): AtlasCache {
  if (cache) return cache;
  const topo = countriesAtlas as unknown as Topology<{ countries: GeometryCollection }>;
  const countries = feature(topo, topo.objects.countries) as FeatureCollection;
  const borders = mesh(topo, topo.objects.countries, (a, b) => a !== b) as MultiLineString;
  cache = { countries, borders };
  return cache;
}
