import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let FALLBACK_GROUPS = {};
try {
  FALLBACK_GROUPS = JSON.parse(fs.readFileSync(path.join(__dirname, 'snapshotFallback.json'), 'utf8'));
} catch {
  FALLBACK_GROUPS = {};
}

const PORT = Number(process.env.PORT || 8787);
const CACHE_TTL_SEC = Math.max(60, Number(process.env.CACHE_TTL_SEC || 900)); // 15 min default
const CACHE_TTL_MS = CACHE_TTL_SEC * 1000;
const MAX_BODY_BYTES = 256 * 1024;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 60;

const ALLOWED_GROUPS = {
  stations: { defaultLimit: 18, defaultClass: 'station' },
  visual: { defaultLimit: 30, defaultClass: 'active' },
  'cosmos-1408-debris': { defaultLimit: 30, defaultClass: 'debris' },
  'fengyun-1c-debris': { defaultLimit: 40, defaultClass: 'debris' },
  'iridium-33-debris': { defaultLimit: 25, defaultClass: 'debris' },
  'cosmos-2251-debris': { defaultLimit: 25, defaultClass: 'debris' },
  starlink: { defaultLimit: 40, defaultClass: 'active' },
  weather: { defaultLimit: 20, defaultClass: 'active' },
  active: { defaultLimit: 40, defaultClass: 'active' },
};

const SNAPSHOT_GROUPS = [
  { group: 'stations', limit: 18 },
  { group: 'visual', limit: 30 },
  { group: 'fengyun-1c-debris', limit: 40 },
  { group: 'iridium-33-debris', limit: 25 },
  { group: 'cosmos-2251-debris', limit: 25 },
];

const configuredOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const cache = new Map(); // key -> { format, fetchedAt, data }
const rateHits = new Map(); // ip -> number[]

function isOriginAllowed(origin) {
  if (!origin) return true; // curl / health checks / server-to-server
  const norm = origin.replace(/\/+$/, '');
  if (configuredOrigins.length > 0) {
    return configuredOrigins.includes('*') || configuredOrigins.includes(norm);
  }
  try {
    const { hostname, protocol } = new URL(norm);
    if (protocol !== 'http:' && protocol !== 'https:') return false;
    return (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname.endsWith('.vercel.app')
    );
  } catch {
    return false;
  }
}

function setCommonHeaders(res, origin) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Vary', 'Origin');
  if (origin && isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
}

function sendJson(res, status, payload, origin) {
  setCommonHeaders(res, origin);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function checkRateLimit(ip) {
  const now = Date.now();
  const prev = (rateHits.get(ip) || []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (prev.length >= RATE_LIMIT_MAX) {
    rateHits.set(ip, prev);
    return false;
  }
  prev.push(now);
  rateHits.set(ip, prev);
  if (rateHits.size > 500) {
    for (const [k, list] of rateHits) {
      if (list.every((t) => now - t >= RATE_LIMIT_WINDOW_MS)) rateHits.delete(k);
    }
  }
  return true;
}

function computeTleChecksum(line) {
  let sum = 0;
  for (let i = 0; i < Math.min(68, line.length); i++) {
    const ch = line[i];
    if (ch >= '0' && ch <= '9') sum += ch.charCodeAt(0) - 48;
    else if (ch === '-') sum += 1;
  }
  return sum % 10;
}

function validateTlePayload(text) {
  const trimmed = text.trim();
  if (!trimmed) {
    return { ok: false, format: 'unknown', validCount: 0, invalidCount: 0, errors: ['Empty payload.'] };
  }
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      return { ok: false, format: 'OMM-JSON', validCount: 0, invalidCount: 1, errors: [`Invalid JSON: ${err.message}`] };
    }
    const items = Array.isArray(parsed) ? parsed : [parsed];
    let validCount = 0;
    let invalidCount = 0;
    const errors = [];
    for (let i = 0; i < items.length; i++) {
      const r = items[i];
      const mm = Number(r?.MEAN_MOTION);
      const ecc = Number(r?.ECCENTRICITY);
      if (r && Number.isFinite(mm) && mm > 0 && Number.isFinite(ecc) && ecc >= 0 && ecc < 0.99 && r.EPOCH) {
        validCount++;
      } else {
        invalidCount++;
        if (errors.length < 10) errors.push(`Record ${i + 1}: missing/invalid MEAN_MOTION, ECCENTRICITY, or EPOCH.`);
      }
    }
    return { ok: validCount > 0 && invalidCount === 0, format: 'OMM-JSON', validCount, invalidCount, errors };
  }

  const lines = trimmed.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim().length > 0);
  let validCount = 0;
  let invalidCount = 0;
  const errors = [];
  for (let i = 0; i < lines.length; ) {
    const l = lines[i];
    let l1 = null;
    let l2 = null;
    if (l.startsWith('1 ') && i + 1 < lines.length && lines[i + 1].startsWith('2 ')) {
      l1 = l;
      l2 = lines[i + 1];
      i += 2;
    } else if (i + 2 < lines.length && lines[i + 1].startsWith('1 ') && lines[i + 2].startsWith('2 ')) {
      l1 = lines[i + 1];
      l2 = lines[i + 2];
      i += 3;
    } else {
      invalidCount++;
      if (errors.length < 10) errors.push(`Line ${i + 1}: unrecognized TLE structure.`);
      i += 1;
      continue;
    }
    const c1 = l1.length >= 69 && computeTleChecksum(l1) === Number(l1[68]);
    const c2 = l2.length >= 69 && computeTleChecksum(l2) === Number(l2[68]);
    if (c1 && c2) validCount++;
    else {
      invalidCount++;
      if (errors.length < 10) errors.push(`NORAD ${l1.slice(2, 7).trim()}: checksum mismatch or line length < 69.`);
    }
  }
  return { ok: validCount > 0 && invalidCount === 0, format: 'TLE', validCount, invalidCount, errors };
}

function getBundledFallback(group) {
  const list = FALLBACK_GROUPS[group];
  if (!Array.isArray(list) || list.length === 0) return null;
  const tleText = list.map((r) => `${r.name}\n${r.line1}\n${r.line2}`).join('\n');
  return { format: 'TLE', fetchedAt: Date.parse('2026-12-25T06:41:00Z'), data: tleText, cached: true, stale: true, source: 'bundled-snapshot' };
}

async function fetchGroupFromCelestrak(group) {
  const now = Date.now();
  const hit = cache.get(group);
  if (hit && now - hit.fetchedAt < CACHE_TTL_MS) {
    return { ...hit, cached: true, stale: false, source: 'live-celestrak' };
  }

  // Prefer modern CCSDS OMM / GP JSON, fallback to classic 3LE text, then bundled snapshot
  // (cloud shared IPs are occasionally throttled/timed out by CelesTrak).
  try {
    const jsonUrl = `https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(group)}&FORMAT=json`;
    const r = await fetch(jsonUrl, {
      signal: AbortSignal.timeout(6_000),
      headers: { 'User-Agent': 'Kestrel-SSA-API/1.0 (+https://github.com/srikarganala67/kestrel)' },
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    if (!Array.isArray(data) || data.length === 0) throw new Error('Empty OMM JSON array');
    const entry = { format: 'OMM-JSON', fetchedAt: now, data };
    cache.set(group, entry);
    return { ...entry, cached: false, stale: false, source: 'live-celestrak' };
  } catch (jsonErr) {
    try {
      const tleUrl = `https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(group)}&FORMAT=tle`;
      const r = await fetch(tleUrl, {
        signal: AbortSignal.timeout(6_000),
        headers: { 'User-Agent': 'Kestrel-SSA-API/1.0 (+https://github.com/srikarganala67/kestrel)' },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const text = await r.text();
      if (!text.includes('\n1 ')) throw new Error('Invalid TLE body');
      const entry = { format: 'TLE', fetchedAt: now, data: text };
      cache.set(group, entry);
      return { ...entry, cached: false, stale: false, source: 'live-celestrak' };
    } catch (tleErr) {
      if (hit) {
        return { ...hit, cached: true, stale: true, source: 'stale-cache' };
      }
      const bundled = getBundledFallback(group);
      if (bundled) return bundled;
      throw new Error(`CelesTrak unavailable (${jsonErr.message} / ${tleErr.message})`);
    }
  }
}

function sliceTleText(text, limit) {
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim().length > 0);
  const out = [];
  let count = 0;
  for (let i = 0; i < lines.length && count < limit; ) {
    if (i + 2 < lines.length && lines[i + 1].startsWith('1 ') && lines[i + 2].startsWith('2 ')) {
      out.push(lines[i], lines[i + 1], lines[i + 2]);
      i += 3;
      count++;
    } else if (lines[i].startsWith('1 ') && i + 1 < lines.length && lines[i + 1].startsWith('2 ')) {
      out.push(lines[i], lines[i + 1]);
      i += 2;
      count++;
    } else {
      i += 1;
    }
  }
  return { text: out.join('\n'), count };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Payload exceeds 256 KB limit.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = reqUrl.pathname;

  if (req.method === 'OPTIONS') {
    setCommonHeaders(res, origin);
    res.writeHead(isOriginAllowed(origin) ? 204 : 403);
    res.end();
    return;
  }

  if (pathname === '/' && req.method === 'GET') {
    sendJson(
      res,
      200,
      {
        service: 'kestrel-ssa-api',
        version: '1.0.0',
        description: 'CORS-safe CelesTrak GP/OMM proxy, TTL cache, and TLE validator for Kestrel SSA.',
        endpoints: [
          'GET /api/health',
          'GET /api/groups',
          'GET /api/catalog?group=stations&limit=25',
          'GET /api/snapshot',
          'POST /api/validate-tle',
        ],
      },
      origin
    );
    return;
  }

  if (pathname === '/api/health' && req.method === 'GET') {
    sendJson(
      res,
      200,
      {
        status: 'ok',
        service: 'kestrel-ssa-api',
        version: '1.0.0',
        uptimeSec: Math.round(process.uptime()),
        cachedGroups: Array.from(cache.keys()),
        cacheTtlSec: CACHE_TTL_SEC,
        node: process.version,
      },
      origin
    );
    return;
  }

  if (pathname === '/api/groups' && req.method === 'GET') {
    const groups = Object.entries(ALLOWED_GROUPS).map(([name, meta]) => {
      const hit = cache.get(name);
      return {
        group: name,
        defaultLimit: meta.defaultLimit,
        defaultClass: meta.defaultClass,
        cached: Boolean(hit),
        fetchedAt: hit ? new Date(hit.fetchedAt).toISOString() : null,
        format: hit?.format ?? null,
      };
    });
    sendJson(res, 200, { groups }, origin);
    return;
  }

  const clientIp = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'local').split(',')[0].trim();
  if (!checkRateLimit(clientIp)) {
    sendJson(res, 429, { error: 'Rate limit exceeded (60 requests/min). Retry shortly.' }, origin);
    return;
  }

  if (pathname === '/api/catalog' && req.method === 'GET') {
    const group = reqUrl.searchParams.get('group') || 'stations';
    const meta = ALLOWED_GROUPS[group];
    if (!meta) {
      sendJson(res, 400, { error: `Unsupported group "${group}".`, allowedGroups: Object.keys(ALLOWED_GROUPS) }, origin);
      return;
    }
    const rawLimit = Number(reqUrl.searchParams.get('limit') || meta.defaultLimit);
    const limit = Math.max(1, Math.min(200, Number.isFinite(rawLimit) ? rawLimit : meta.defaultLimit));
    try {
      const result = await fetchGroupFromCelestrak(group);
      if (result.format === 'OMM-JSON') {
        const sliced = result.data.slice(0, limit);
        sendJson(
          res,
          200,
          {
            group,
            format: 'OMM-JSON',
            defaultClass: meta.defaultClass,
            cached: result.cached,
            stale: result.stale,
            source: result.source,
            fetchedAt: new Date(result.fetchedAt).toISOString(),
            count: sliced.length,
            records: sliced,
          },
          origin
        );
      } else {
        const sliced = sliceTleText(result.data, limit);
        sendJson(
          res,
          200,
          {
            group,
            format: 'TLE',
            defaultClass: meta.defaultClass,
            cached: result.cached,
            stale: result.stale,
            source: result.source,
            fetchedAt: new Date(result.fetchedAt).toISOString(),
            count: sliced.count,
            tleText: sliced.text,
          },
          origin
        );
      }
    } catch (err) {
      sendJson(res, 502, { error: err.message }, origin);
    }
    return;
  }

  if (pathname === '/api/snapshot' && req.method === 'GET') {
    try {
      const results = await Promise.all(
        SNAPSHOT_GROUPS.map(async ({ group, limit }) => {
          const meta = ALLOWED_GROUPS[group];
          const resGroup = await fetchGroupFromCelestrak(group);
          if (resGroup.format === 'OMM-JSON') {
            return {
              group,
              format: 'OMM-JSON',
              defaultClass: meta.defaultClass,
              cached: resGroup.cached,
              stale: resGroup.stale,
              source: resGroup.source,
              records: resGroup.data.slice(0, limit),
            };
          }
          const sliced = sliceTleText(resGroup.data, limit);
          return {
            group,
            format: 'TLE',
            defaultClass: meta.defaultClass,
            cached: resGroup.cached,
            stale: resGroup.stale,
            source: resGroup.source,
            tleText: sliced.text,
          };
        })
      );
      sendJson(
        res,
        200,
        {
          fetchedAt: new Date().toISOString(),
          groups: results,
        },
        origin
      );
    } catch (err) {
      sendJson(res, 502, { error: err.message }, origin);
    }
    return;
  }

  if (pathname === '/api/validate-tle' && req.method === 'POST') {
    try {
      const raw = await readBody(req);
      let text = raw;
      const contentType = String(req.headers['content-type'] || '');
      if (contentType.includes('application/json')) {
        try {
          const obj = JSON.parse(raw);
          if (obj && typeof obj.text === 'string') text = obj.text;
        } catch {
          // Leave raw text intact so validator reports exact JSON error
        }
      }
      const report = validateTlePayload(text);
      sendJson(res, report.ok ? 200 : 400, report, origin);
    } catch (err) {
      sendJson(res, 413, { error: err.message }, origin);
    }
    return;
  }

  sendJson(res, 404, { error: 'Not found' }, origin);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Kestrel SSA API listening on http://0.0.0.0:${PORT} (TTL ${CACHE_TTL_SEC}s)`);
});
