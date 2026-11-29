const atlas = require('./atlas');
const SITE = 'https://mxdc.dvg.cn';
const MAP_SOURCE = '/tools/maptools-v2/api/map.php';
const BOARD = '/api/grind-tracker.php';
const kinds = { 2: 'mob', 3: 'skill', 4: 'npc', 5: 'quest', 6: 'map' };
const types = { item: 1, equipment: 1, mob: 2, skill: 3, npc: 4, quest: 5, achievement: 5, map: 6 };
const digit = /^\d{1,10}$/;
const cache = new Map();

function read(path, data) {
  const key = path + JSON.stringify(data);
  const cached = cache.get(key);
  if (cached && Date.now() < cached.expires) return cached.promise;
  if (cache.size >= 50) cache.delete(cache.keys().next().value);
  const promise = new Promise((resolve, reject) => {
    wx.request({
      url: SITE + path, data, method: 'GET', timeout: 5500, header: { Accept: 'application/json' },
      success(result) {
        let body;
        try { body = typeof result.data === 'string' ? JSON.parse(result.data) : result.data; }
        catch { reject(new Error('DVG response is not JSON')); return; }
        if (result.statusCode === 422 && path === '/tools/pathfinder/api.php' && body?.ok === false) {
          resolve(null);
        } else if (result.statusCode !== 200 || !body || body.ok === false) {
          reject(new Error('DVG ' + result.statusCode));
        } else resolve(body);
      },
      fail: reject,
    });
  });
  cache.set(key, { promise, expires: Date.now() + 180000 });
  promise.catch(() => { if (cache.get(key)?.promise === promise) cache.delete(key); });
  return promise;
}

function normalizeRow(row) {
  const id = String(row.mid);
  const kind = row.typeid === 1 ? atlas.itemKind(id) : kinds[row.typeid];
  if (!kind || !digit.test(id) || !row.name) return null;
  const known = atlas.get(kind, id);
  return {
    ...known, id, kind: known?.kind || kind, name: row.name.trim(), source: atlas.source(kind, id),
    image: atlas.asset(row.icon) || known?.image,
  };
}

function mapFromData(data) {
  const map = data.map;
  if (!map || !digit.test(String(map.id))) throw new Error('DVG map unavailable');
  return {
    id: String(map.id), name: map.name, region: map.streetName,
    image: atlas.asset(map.renderedImage), thumb: atlas.asset(map.icon), bounds: map.renderBounds,
    markers: (data.npcs || []).filter((npc) => Number.isFinite(npc.x) && Number.isFinite(npc.y))
      .map((npc) => ({ kind: 'npc', id: String(npc.id), name: npc.name, x: npc.x, y: npc.y })),
    monsters: Array.from(new Map((data.mobs || []).map((mob) => [mob.id, {
      kind: 'mob', id: String(mob.id), name: mob.name, level: Number(mob.level),
    }])).values()),
  };
}

function dropFields(payload, kind, id) {
  if (!Array.isArray(payload?.results)) throw new Error('DVG drop data unavailable');
  return payload.results.flatMap(({ mob, maps, drops }) => (drops || [])
    .filter((drop) => kind === 'mob' ? String(mob.mobid) === id : String(drop.item.itemid) === id)
    .slice(0, kind === 'mob' ? 24 : 4).map((drop) => ({
      mob: { kind: 'mob', id: String(mob.mobid), name: mob.name, level: mob.level },
      item: { kind: atlas.itemKind(drop.item.itemid), id: String(drop.item.itemid), name: drop.item.name },
      chance: drop.chanceText, min: drop.min, max: drop.max, questId: drop.questid ? String(drop.questid) : '',
      maps: (maps || []).slice(0, 8).map((map) => ({
        kind: 'map', id: String(map.mapid), name: String(map.name || '').replace(/（\d+只）$/, ''), region: map.street,
      })),
    }))).slice(0, 40);
}

function normalizeRoute(body) {
  if (!body || !Array.isArray(body.steps)) return null;
  return {
    usedTaxi: body.usedTaxi, usedReturnScroll: body.usedReturnScroll,
    steps: body.steps.map((row) => ({
      id: String(row.id), name: row.name, region: row.streetName,
      portal: row.nextAction?.portalName || '', type: row.nextAction?.type || '',
      x: row.departure?.x, y: row.departure?.y,
    })),
    source: { url: SITE + '/tools/pathfinder/' },
  };
}

async function search({ query, kind, offset = 0 }) {
  const args = { q: query, offset, limit: 20 };
  if (types[kind]) args.typeid = types[kind];
  const body = await read('/api/search.php', args);
  if (!Array.isArray(body.items)) throw new Error('DVG search data unavailable');
  const exact = digit.test(query) ? query.replace(/^0+(?=\d)/, '') : '';
  const records = body.items.map(normalizeRow).filter((row) =>
    row && (!exact || row.id === exact) && (!kind || row.kind === kind));
  return { records, hasMore: Boolean(body.hasMore && body.items.length), nextOffset: offset + body.items.length };
}

async function detail({ kind, id, offset = 0 }) {
  if (!digit.test(id) || !types[kind]) throw new Error('Invalid lookup');
  const known = atlas.get(kind, id);
  if (kind === 'map') {
    const map = mapFromData(await read(MAP_SOURCE, { dataset: 'cms-mxdc', id }));
    return {
      ...(known || {}), kind, id, name: map.name, region: map.region, map, image: map.thumb,
      related: [
        ...map.monsters.map((mob) => ({ ...mob, group: '地图怪物' })),
        ...Array.from(new Map(map.markers.map((npc) => [npc.id, { ...npc, group: '地图 NPC' }])).values()),
      ],
      source: atlas.source(kind, id),
    };
  }
  const base = known || (await search({ query: id, kind })).records[0];
  if (!base) throw new Error('No indexed entity');
  if (kind === 'npc') {
    if (!base.places?.length) return base;
    const maps = base.places.slice(offset, offset + 4);
    const enriched = await Promise.allSettled(maps.map((place) =>
      read(MAP_SOURCE, { dataset: 'cms-mxdc', id: place.id }).then(mapFromData)));
    return {
      ...base,
      places: maps.flatMap((place, index) => {
        const raw = enriched[index];
        if (raw.status !== 'fulfilled') return [place];
        const map = raw.value;
        const markers = map.markers.filter((marker) => marker.id === id);
        return markers.length ? markers.map(({ x, y }) => ({ ...place, x, y, image: map.image, bounds: map.bounds })) : [place];
      }),
      placeNextOffset: offset + maps.length < base.places.length ? offset + maps.length : null,
    };
  }
  if (['item', 'equipment', 'mob'].includes(kind)) {
    const payload = await read('/api/drop-search.php', { q: id, pageSize: 12 });
    const drops = dropFields(payload, kind, id);
    const related = kind === 'mob' ? Array.from(new Map(drops.flatMap((drop) => drop.maps).map((map) => [
      map.id, { ...map, group: '出现地图' },
    ])).values()) : base.related;
    return { ...base, drops, related, dropsPartial: Number(payload.meta?.totalPages) > 1 || kind === 'mob' };
  }
  return base;
}

async function call(action, args) {
  if (action === 'search') return search(args);
  if (action === 'detail') return detail(args);
  if (action === 'route') return normalizeRoute(await read('/tools/pathfinder/api.php', {
    action: 'route', from: args.from, to: args.to, returnScroll: 0, taxi: args.taxi === false ? 0 : 1,
  }));
  if (action === 'training') {
    const body = await read(BOARD, {
      action: 'ranking', metric: 'exp', levelBucket: args.bucket, jobKey: (args.jobs || []).join(','),
      source: 'fengji', status: 'formal', groupBy: 'job', pageSize: 35,
    });
    return {
      captured: body.data?.generatedAt,
      rows: (body.data?.formal?.items || []).filter((row) => row.qualified && row.mapId && row.percentiles?.p50).map((row) => [
        row.levelBucket, Number(row.jobKey), row.mapId, row.mapName, row.userCount,
        row.percentiles.p25, row.percentiles.p50, row.percentiles.p75,
      ]),
    };
  }
  throw new Error('Invalid lookup');
}

module.exports = { call, normalizeRoute, mapFromData, dropFields };
