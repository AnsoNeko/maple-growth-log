const snapshot = require('../data/snapshot');
const { featured } = require('../data/guides');
const atlas = require('./atlas');
const live = require('./dvg-live');
const routePack = require('../data/dvg-routes');
const portraits = require('../data/portraits');

const labels = { npc: 'NPC', map: '地图', mob: '怪物', quest: '任务', skill: '技能', equipment: '装备', item: '道具', achievement: '成就' };
const categories = [{ id: '', name: '全部' }].concat(Object.keys(labels).map((id) => ({ id, name: labels[id] })));
const records = snapshot.records;
const index = {};
records.forEach((record) => { index[keyOf(record)] = record; });
const adjacency = new Map();

function addPortal(from, to, portal, x, y, type = '') {
  if (from === to) return;
  if (!adjacency.has(from)) adjacency.set(from, []);
  const edges = adjacency.get(from);
  if (!edges.some((edge) => edge.id === to && edge.type === type)) edges.push({ id: to, portal, x, y, type });
}
for (const map of records) {
  for (const portal of map.map?.portals || []) addPortal(map.id, portal.id, portal.name, portal.x, portal.y);
}
for (const [from, to, name, x, y, type] of routePack.edges) {
  addPortal(String(from), String(to), name, x ?? undefined, y ?? undefined, type || '');
}

function keyOf(record) {
  return record.kind + ':' + record.id;
}

function get(kind, id) {
  const seed = index[kind + ':' + id] || (kind === 'quest' && index['achievement:' + id]);
  const broad = atlas.get(kind, id);
  if (!seed) return broad;
  return { ...broad, ...seed, image: seed.image || broad?.image };
}

function matches(query, value) {
  return String(value || '').toLowerCase().includes(query);
}

function localSearch(query, kind, limit = 24) {
  const q = query.trim().toLowerCase();
  if (!q && !kind) return featured.map((entry) => get(entry.kind, entry.id)).filter(Boolean);
  const selected = records.filter((entry) => (!kind || kind === entry.kind) && (
    !q || (/^\d+$/.test(q) ? entry.id === q.replace(/^0+(?=\d)/, '') :
      matches(q, entry.name) || matches(q, entry.aliases))
  )).map((entry) => ({ id: entry.id, kind: entry.kind, score: entry.name.toLowerCase() === q ? -1 : 1 }));
  const hits = new Map(selected.map((record) => [keyOf(record), record]));
  for (const record of atlas.hits(q, kind)) {
    const selected = index[record.kind + ':' + record.id] || (record.kind === 'quest' && index['achievement:' + record.id]);
    if (selected && kind && selected.kind !== kind) continue;
    const key = keyOf(selected || record);
    if (!hits.has(key)) hits.set(key, record);
  }
  return Array.from(hits.values()).sort((a, b) => a.score - b.score).slice(0, limit).map(({ kind, id }) => get(kind, id));
}

function present(record) {
  const places = record.places || [];
  const unique = [];
  places.forEach((place) => {
    if (!unique.some((existing) => existing.id === place.id)) unique.push(place);
  });
  const first = unique[0];
  let hint = record.region || '';
  if (record.kind === 'npc') {
    hint = first ? [first.region || record.region, first.name].filter(Boolean).join(' · ') : '暂无已确认地图';
    const count = record.totalPlaces || unique.length;
    if (count > 1 && first) hint += ' 等 ' + count + ' 张地图';
  } else if (record.level) {
    hint = 'Lv. ' + record.level;
  } else if (record.minLevel) {
    hint = 'Lv. ' + record.minLevel + '+';
  }
  const local = portraits[keyOf(record)];
  return {
    ...record, key: keyOf(record), kindLabel: labels[record.kind], hint,
    displayImage: local || record.image || '', thumbnailFallback: record.kind === 'map' ? '图' : labels[record.kind],
  };
}

function compactCard(record) {
  const { kind, id, key, name, kindLabel, hint, displayImage, thumbnailFallback } = present(record);
  return { kind, id, key, name, kindLabel, hint, displayImage, thumbnailFallback };
}

function mergeRecords(local, online) {
  const result = new Map();
  local.forEach((record) => { result.set(keyOf(record), record); });
  online.forEach((record) => {
    const original = get(record.kind, record.id);
    const key = original ? keyOf(original) : keyOf(record);
    result.set(key, original ? {
      ...original, ...record, kind: original.kind, region: record.region || original.region,
      places: record.places?.length ? record.places : original.places,
      image: record.image || original.image,
    } : record);
  });
  return Array.from(result.values());
}

function localRoute(from, to, taxi = true) {
  from = String(from);
  to = String(to);
  if (from === to) return { steps: [{ id: to, name: get('map', to)?.name || '目的地', portal: '' }] };
  const captured = routePack.routes[from + ':' + to] || snapshot.routes[from + ':' + to];
  if (captured && (taxi || !captured.usedTaxi)) return captured;
  const queue = [from];
  const previous = new Map([[from, null]]);
  for (const id of queue) {
    if (id === to) break;
    (adjacency.get(id) || []).forEach((portal) => {
      if (previous.has(portal.id) || (!taxi && portal.type === 'taxi')) return;
      previous.set(portal.id, { from: id, portal });
      queue.push(portal.id);
    });
  }
  if (!previous.has(to)) return null;
  const ids = [to];
  for (let link = previous.get(to); link; link = previous.get(link.from)) ids.unshift(link.from);
  return {
    source: { url: 'https://mxdc.dvg.cn/tools/maptools-v3/' },
    steps: ids.map((id, index) => {
      const map = get('map', id);
      const exit = previous.get(ids[index + 1])?.portal;
      return { id, name: map?.name, region: map?.region, portal: exit?.portal, type: exit?.type, x: exit?.x, y: exit?.y };
    }),
  };
}

function onlineEnabled() {
  const app = getApp();
  return typeof wx.request === 'function' || Boolean(app.globalData.online && wx.cloud);
}

async function remote(action, args) {
  if (typeof wx.request === 'function') {
    try { return await live.call(action, args); }
    catch (error) { if (action === 'training' || !getApp().globalData.online || !wx.cloud) throw error; }
  }
  return new Promise((resolve, reject) => {
    if (!getApp().globalData.online || !wx.cloud) {
      reject(new Error('offline'));
      return;
    }
    wx.cloud.callFunction({
      name: 'dvgCatalog',
      data: { action, ...args },
      timeout: 22000,
      success(response) {
        if (response.result?.ok) resolve(response.result.data);
        else reject(new Error(response.result?.code || 'unavailable'));
      },
      fail: reject,
    });
  });
}

function detailUrl(ref) {
  return '/pages/detail/index?kind=' + encodeURIComponent(ref.kind) + '&id=' + encodeURIComponent(ref.id);
}

function openReference(event) {
  const { kind, id } = event.currentTarget.dataset;
  if (kind && id) wx.navigateTo({ url: detailUrl({ kind, id }) });
}

function decodeQuery(value) {
  if (typeof value !== 'string') return '';
  try { return decodeURIComponent(value); } catch { return value; }
}

function routeUrl(map) {
  return '/pages/route/index?id=' + encodeURIComponent(map.id) + '&name=' + encodeURIComponent(map.name || '');
}

module.exports = {
  records, categories, labels, keyOf, get, localSearch, present, compactCard, mergeRecords, localRoute, onlineEnabled,
  remote, detailUrl, openReference, routeUrl, decodeQuery, catalogCount: atlas.count,
};
