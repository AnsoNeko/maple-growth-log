const { load } = require('cheerio');
const https = require('node:https');

const ORIGIN = 'https://mxdc.dvg.cn';
const PATHS = {
  item: 'item', equipment: 'item', mob: 'mob', npc: 'npc',
  quest: 'quest', achievement: 'quest', map: 'map', skill: 'skill',
};
const TYPE_IDS = { item: 1, equipment: 1, mob: 2, skill: 3, npc: 4, quest: 5, map: 6, achievement: 5 };
const KINDS = { 2: 'mob', 3: 'skill', 4: 'npc', 5: 'quest', 6: 'map' };
const CACHE_TTL = 10 * 60 * 1000;
const CACHE_LIMIT = 160;
const MAX_NPC_CARDS = 8;
const MAX_MAPS_PER_NPC_PAGE = 6;
const USER_AGENT = 'MapleGrowthBook/1.0 (read-only game catalog)';

function invalid() {
  return Object.assign(new Error('Invalid catalog request'), { code: 'INVALID_REQUEST' });
}

function identifier(value) {
  const id = String(value == null ? '' : value);
  if (!/^\d{1,10}$/.test(id)) throw invalid();
  return id.replace(/^0+(?=\d)/, '');
}

function validatedKind(kind) {
  if (typeof kind !== 'string' || !Object.hasOwn(PATHS, kind)) throw invalid();
  return kind;
}

function source(path) {
  return { url: ORIGIN + path, checkedAt: new Date().toISOString() };
}

function pathFor(kind, id) {
  return '/' + PATHS[validatedKind(kind)] + '_info.php?id=' + identifier(id);
}

function asset(path) {
  if (typeof path !== 'string' || !/^\/(?:dbsource\/|tools\/maptools-v2\/public\/map-assets\/)/.test(path)) return '';
  const url = new URL(path, ORIGIN);
  return url.origin === ORIGIN && /\.(?:png|webp|gif|jpe?g)$/i.test(url.pathname) ? url.href : '';
}

function cleaned(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function itemKind(id) {
  return /^1\d{6}$/.test(String(id)) ? 'equipment' : 'item';
}

function references($, area, entity, group) {
  const seen = new Set();
  const refs = [];
  area.find('a[href]').each((_, link) => {
    const href = $(link).attr('href');
    const match = href.match(/^\/(item|map|mob|npc|quest|skill)_info\.php\?id=(\d+)(?:&|#|$)/);
    if (!match || (entity && match[1] !== entity)) return;
    const id = identifier(match[2]);
    const kind = match[1] === 'item' ? itemKind(id) : match[1];
    const key = kind + ':' + id;
    if (seen.has(key)) return;
    const name = cleaned($(link).find('.booklet-mob-quest-chip-text').first().text() ||
      $(link).find('.tw-truncate').first().text() || $(link).text());
    if (!name) return;
    seen.add(key);
    refs.push({ id, kind, name, group });
  });
  return refs;
}

function sectionByTitle($, title) {
  const heading = $('h2,h3').filter((_, element) => cleaned($(element).text()) === title).first();
  const section = heading.closest('section');
  return section.length ? section : heading.parent().parent();
}

function embedded($, selector) {
  const node = $(selector).first();
  return node.length ? JSON.parse(node.html()) : null;
}

function boundsOf(input) {
  if (!input || !['left', 'top', 'width', 'height'].every((key) => Number.isFinite(input[key])) ||
      input.width <= 0 || input.height <= 0) return null;
  return { left: input.left, top: input.top, width: input.width, height: input.height };
}

function normalizedMap($, name, id, region) {
  const config = embedded($, '#map-preview-config');
  const exp = embedded($, '[data-map-exp-config]');
  const monsters = (Array.isArray(exp?.mobs) ? exp.mobs : []).filter((mob) => mob.id && mob.name && mob.level > 0)
    .map((mob) => ({ kind: 'mob', id: String(mob.id), name: cleaned(mob.name), level: mob.level }));
  const markers = (Array.isArray(config?.markers) ? config.markers : []).filter((marker) =>
    marker.type === 'npc' && marker.id && Number.isFinite(marker.x) && Number.isFinite(marker.y));
  const portals = (Array.isArray(config?.markers) ? config.markers : []).filter((marker) =>
    marker.type === 'portal' && marker.id && String(marker.id) !== id && Number.isFinite(marker.x) && Number.isFinite(marker.y));
  return {
    id, name, region, monsters,
    bounds: boundsOf(config?.bounds),
    image: asset(config?.image),
    markers: markers.map((marker) => ({
      kind: 'npc', id: String(marker.id), name: cleaned(marker.name), x: marker.x, y: marker.y,
    })),
    portals: portals.map((portal) => ({ id: String(portal.id), name: cleaned(portal.name), x: portal.x, y: portal.y })),
  };
}

function details(html, kind, id) {
  const $ = load(html);
  const h1 = $('h1').first();
  const name = cleaned(h1.text());
  if (!name || name === '404' || /^(?:访问受限|找不到|未找到|404)/.test(name)) {
    throw new Error('DVG detail heading unavailable');
  }
  const path = pathFor(kind, id);
  const record = { kind, id, name, source: source(path), related: [] };
  const subtitle = cleaned(h1.next('p').text());
  if (kind === 'map') {
    const map = normalizedMap($, name, id, subtitle);
    record.region = subtitle;
    record.map = map;
    record.related = map.monsters.map((mob) => ({ ...mob, group: '地图怪物' }));
    const npcIds = new Set();
    for (const npc of map.markers) {
      if (npcIds.has(npc.id)) continue;
      npcIds.add(npc.id);
      record.related.push({ ...npc, group: '地图 NPC' });
    }
  } else if (kind === 'npc') {
    record.region = cleaned(subtitle.split('·')[1]);
    record.image = asset(h1.closest('section').find('img[src*="npcsource"]').first().attr('src') ||
      $('#npc-section-maptools').find('img[src*="npcsource"]').first().attr('src'));
    const maps = sectionByTitle($, '出现地图');
    record.places = references($, maps, 'map').map((map) => ({
      id: map.id, name: map.name, region: record.region,
    }));
    record.locationKnown = maps.length > 0;
    record.related = references($, $('#npc-section-quests'), 'quest', '相关任务');
    const mapTools = $('#npc-section-maptools');
    const featured = references($, mapTools, 'map').filter((map) => !record.places.some((place) => place.id === map.id));
    record.clues = featured.slice(0, 8);
  } else if (kind === 'quest' || kind === 'achievement') {
    const card = h1.closest('.booklet-quest-profile-card');
    const titleMeta = cleaned(h1.parent().parent().text());
    const level = titleMeta.match(/Lv\s*\.?\s*(\d+)/i);
    const tags = cleaned($('.booklet-quest-card-tags').first().text());
    const stage = sectionByTitle($, '任务流程');
    record.kind = kind === 'achievement' || cleaned($('.booklet-quest-card-area').first().text()) === '称号'
      ? 'achievement' : 'quest';
    record.minLevel = level ? Number(level[1]) : Number(tags.match(/Lv\s*\.?\s*(\d+)/i)?.[1] || 0);
    record.availability = card.find('.booklet-quest-unavailable').length ||
      /未开放/.test(tags) ? 'closed' : card.length && stage.length ? 'open' : 'unknown';
    record.related = [
      ...references($, sectionByTitle($, '相关 NPC'), 'npc', '相关 NPC'),
      ...references($, sectionByTitle($, '相关怪物'), 'mob', '相关怪物'),
      ...references($, sectionByTitle($, '相关道具'), 'item', '相关道具'),
      ...references($, sectionByTitle($, '任务目标位置'), 'map', '目标地图'),
    ].slice(0, 32);
    record.conditions = stage.find('.booklet-quest-stage-chips').toArray()
      .flatMap((node) => $(node).children().toArray().map((chip) => cleaned($(chip).text())))
      .filter(Boolean).slice(0, 14);
    const maximum = record.conditions.find((condition) => /^等级\s*<=/.test(condition));
    if (maximum) record.maxLevel = Number(maximum.match(/\d+/)?.[0] || 0);
    const prerequisites = references($, card, 'quest', '前置任务').filter((ref) => /^前置任务/.test(ref.name));
    const started = prerequisites.filter((ref) => record.conditions.some((condition) =>
      condition.startsWith(ref.name + '/') && /状态\s*1(?:\D|$)/.test(condition)));
    record.requiresStarted = started.map((ref) => ref.id);
    record.requires = prerequisites.filter((ref) => !record.requiresStarted.includes(ref.id)).map((ref) => ref.id);
    record.related.push(...prerequisites);
  } else if (kind === 'mob') {
    const titleArea = h1.parent();
    record.level = Number(subtitle.match(/Lv\.?\s*(\d+)/i)?.[1] || 0);
    record.image = asset(h1.closest('section').find('img[src*="mobsource"]').first().attr('src'));
    record.summary = cleaned(titleArea.find('p').first().text());
    record.related = references($, $('[id*="maptools"],.booklet-mob-map-section'), 'map', '出现地图').slice(0, 24);
  } else if (kind === 'skill') {
    record.summary = subtitle.replace(/#c|#/g, '').slice(0, 240);
    record.image = asset(h1.closest('section').find('img[src*="skillsource"]').first().attr('src'));
  } else {
    const card = h1.closest('.gcw-client-item-tip');
    record.summary = cleaned($('.gcw-client-item-desc').first().text()).replace(/#c|#/g, '').slice(0, 240);
    record.image = asset($('.gcw-client-item-icon img').first().attr('src'));
    record.level = Number(cleaned(card.find('.gcw-client-item-reqs b').first().text()) || 0);
    record.related = references($, $('#item-section-quest-source'), 'quest', '任务奖励').slice(0, 12);
    const shopTitle = $('b').filter((_, element) => cleaned($(element).text()) === 'NPC 商店出售').first();
    const shop = shopTitle.parent().parent().parent();
    record.shops = references($, shop, 'npc', '商店').slice(0, 10);
  }
  return record;
}

function searchRow(row) {
  const id = identifier(row.mid);
  const kind = row.typeid === 1 ? itemKind(id) : KINDS[row.typeid];
  if (!kind || !cleaned(row.name)) return null;
  return {
    kind, id, name: cleaned(row.name),
    image: asset(row.icon), summary: cleaned(row.desc).replace(/#c|#/g, '').slice(0, 180),
    source: source(pathFor(kind, id)),
  };
}

function mergeLocations(npc, maps) {
  const metadata = new Map(maps.map((record) => [record.id, record.map]));
  return npc.places.flatMap((place) => {
    const map = metadata.get(place.id);
    if (!map) return [place];
    const matches = map.markers.filter((marker) => marker.id === npc.id);
    const base = { ...place, name: map.name, region: map.region || place.region };
    if (!matches.length) return [base];
    return matches.map((marker) => ({
      ...base, x: marker.x, y: marker.y, bounds: map.bounds, image: map.image,
      source: source(pathFor('map', map.id)),
    }));
  });
}

function dropRows(body, kind, id) {
  return body.results.flatMap(({ mob, maps, drops }) => drops
    .filter((drop) => kind === 'mob' ? String(mob.mobid) === id : String(drop.item.itemid) === id)
    .slice(0, kind === 'mob' ? 18 : 4)
    .map((drop) => ({
      mob: { kind: 'mob', id: String(mob.mobid), name: cleaned(mob.name), level: mob.level },
      item: { kind: itemKind(drop.item.itemid), id: String(drop.item.itemid), name: cleaned(drop.item.name) },
      chance: cleaned(drop.chanceText),
      min: drop.min, max: drop.max, questId: drop.questid ? String(drop.questid) : '',
      maps: maps.slice(0, 8).map((map) => ({
        kind: 'map', id: String(map.mapid), name: cleaned(map.name).replace(/（\d+只）$/, ''), region: cleaned(map.street),
      })),
    }))).slice(0, 28);
}

function getPublicPage(url, options) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, { headers: options.headers, signal: options.signal }, (response) => {
      if (response.statusCode !== 200 && !(response.statusCode === 422 && url.includes('/tools/pathfinder/api.php?'))) {
        response.resume();
        reject(new Error('DVG HTTP ' + response.statusCode));
        return;
      }
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > 5_000_000) {
          response.destroy(new Error('DVG response too large'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      response.on('error', reject);
    });
    request.on('error', reject);
  });
}

function createCatalog({ transport = getPublicPage, now = Date.now } = {}) {
  const cache = new Map();

  async function read(path, json) {
    const key = (json ? 'json:' : 'text:') + path;
    const entry = cache.get(key);
    if (entry && entry.expires > now()) return entry.promise;
    if (entry) cache.delete(key);
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
    const promise = (async () => {
      const text = await transport(ORIGIN + path, {
        headers: { Accept: json ? 'application/json' : 'text/html', 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(5500),
      });
      return json ? JSON.parse(text) : text;
    })();
    cache.set(key, { promise, expires: now() + CACHE_TTL });
    try {
      return await promise;
    } catch (error) {
      if (cache.get(key)?.promise === promise) cache.delete(key);
      throw error;
    }
  }

  async function entity(kind, id) {
    return details(await read(pathFor(kind, id), false), kind, id);
  }

  async function search(query, kind, offset) {
    const args = new URLSearchParams({ q: query, offset: String(offset), limit: String(MAX_NPC_CARDS) });
    if (kind) args.set('typeid', String(TYPE_IDS[kind]));
    const body = await read('/api/search.php?' + args, true);
    if (!body.ok || !Array.isArray(body.items)) throw new Error('DVG search response changed');
    const wantedId = /^\d{1,10}$/.test(query) ? identifier(query) : null;
    let records = body.items.map(searchRow).filter(Boolean).filter((row) => (!wantedId || row.id === wantedId) &&
      (!kind || kind === 'achievement' || row.kind === kind));
    if (kind === 'achievement') {
      const settled = await Promise.allSettled(records.map(async (row) => ({
        ...row, kind: (await entity('quest', row.id)).kind,
      })));
      records = settled.filter((result) => result.status === 'fulfilled' && result.value.kind === 'achievement')
        .map((result) => result.value);
    }
    const npcs = records.filter((row) => row.kind === 'npc').slice(0, MAX_NPC_CARDS);
    await Promise.all(npcs.map(async (row) => {
      try {
        const npc = await entity('npc', row.id);
        row.places = npc.places;
        row.region = npc.region;
        row.locationKnown = npc.locationKnown;
      } catch {
        row.locationKnown = false;
      }
    }));
    return { records, hasMore: Boolean(body.hasMore), nextOffset: offset + body.items.length };
  }

  async function detail(kind, id, offset) {
    const record = await entity(kind, id);
    if (kind === 'npc') {
      const total = record.places.length;
      const page = record.places.slice(offset, offset + MAX_MAPS_PER_NPC_PAGE);
      const settled = await Promise.allSettled(page.map((place) => entity('map', place.id)));
      const maps = settled.filter((result) => result.status === 'fulfilled').map((result) => result.value);
      record.places = mergeLocations({ ...record, places: page }, maps);
      record.locationPartial = !record.locationKnown || settled.some((result) => result.status === 'rejected');
      record.placeNextOffset = offset + page.length < total ? offset + page.length : null;
    }
    if (['item', 'equipment', 'mob'].includes(kind)) {
      try {
        const args = new URLSearchParams({ q: id, pageSize: '12' });
        const body = await read('/api/drop-search.php?' + args, true);
        if (!body.ok || !Array.isArray(body.results)) throw new Error('DVG drop response changed');
        record.drops = dropRows(body, kind, id);
        if (kind === 'mob') {
          const mapReferences = record.drops.flatMap((drop) => drop.maps);
          const unique = new Map(mapReferences.map((map) => [map.id, { ...map, group: '出现地图' }]));
          if (unique.size) record.related = Array.from(unique.values());
        }
        record.dropsPartial = Number(body.meta?.totalPages) > 1 || kind === 'mob';
      } catch {
        record.dropsPartial = true;
      }
    }
    return record;
  }

  async function route(from, to, taxi) {
    if (from === to) return { steps: [{ id: to, portal: '' }], source: source('/tools/pathfinder/') };
    const params = new URLSearchParams({ action: 'route', from, to, returnScroll: '0', taxi: taxi ? '1' : '0' });
    const body = await read('/tools/pathfinder/api.php?' + params, true);
    if (!body.ok || !Array.isArray(body.steps)) return null;
    return {
      steps: body.steps.slice(0, 80).map((row) => ({
        id: String(row.id), name: cleaned(row.name), region: cleaned(row.streetName),
        portal: cleaned(row.nextAction?.portalName), type: row.nextAction?.type || '', x: row.departure?.x, y: row.departure?.y,
      })),
      source: source('/tools/pathfinder/'),
    };
  }

  async function request(event) {
    const offset = event.offset === undefined ? 0 : event.offset;
    if (!Number.isInteger(offset) || offset < 0 || offset > 2000) throw invalid();
    if (event.action === 'search') {
      const query = cleaned(event.query);
      if (typeof event.query !== 'string' || !query || query.length > 60) throw invalid();
      return search(query, event.kind ? validatedKind(event.kind) : '', offset);
    }
    if (event.action === 'detail') return detail(validatedKind(event.kind), identifier(event.id), offset);
    if (event.action === 'route') return route(identifier(event.from), identifier(event.to), event.taxi !== false);
    throw invalid();
  }

  return { request, entity, read };
}

module.exports = { createCatalog, details, boundsOf, mergeLocations, dropRows };
