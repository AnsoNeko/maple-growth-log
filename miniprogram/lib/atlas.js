const pack = require('../data/atlas-index');
const ORIGIN = 'https://mxdc.dvg.cn';
const checkedAt = pack.date;

const paths = { npc: 'npc', map: 'map', mob: 'mob', quest: 'quest', achievement: 'quest', skill: 'skill', item: 'item', equipment: 'item' };
const raw = { map: new Map(), npc: new Map(), mob: new Map(), quest: new Map(), achievement: new Map(), skill: new Map(), item: new Map(), equipment: new Map() };
const rewards = new Map();
const label = (id) => pack.labels[id] || '';

function source(kind, id) {
  return { url: ORIGIN + '/' + paths[kind] + '_info.php?id=' + id, checkedAt };
}

function asset(path) {
  if (typeof path === 'string' && path[0] === '~') {
    const prefix = { m: '/dbsource/mapsource/Map.Map.', n: '/dbsource/npcsource/Npc._Canvas.',
      b: '/dbsource/mobsource/Mob._Canvas.', s: '/dbsource/skillsource/Skill.' }[path[1]];
    if (prefix) path = prefix + path.slice(2);
  }
  return typeof path === 'string' && /^\/(?:dbsource\/|tools\/maptools-v2\/public\/map-assets\/)/.test(path) ? ORIGIN + path :
    typeof path === 'string' && /^https:\/\/mxdc\.dvg\.cn\/(?:dbsource\/|tools\/maptools-v2\/public\/map-assets\/)/.test(path) ? path : '';
}

function itemKind(id) {
  return /^1\d{6}$/.test(String(id)) ? 'equipment' : 'item';
}

function mapIcon(row) {
  const value = row[3];
  return asset(value?.[0] === '^'
    ? '~mMap' + value[1] + '.' + (value[2] === '1' ? '_Canvas.' : '') + String(row[0]).padStart(9, '0') + '.img.miniMap.canvas.png'
    : value);
}

function questKind(row) {
  return /称号|勋章/.test(label(row[2])) ? 'achievement' : 'quest';
}

for (const [kind, rows] of Object.entries({ map: pack.maps, npc: pack.npcs, mob: pack.mobs })) {
  for (const row of rows) if (row[1]) raw[kind].set(String(row[0]), row);
}
for (const row of pack.quests) {
  if (!row[1]) continue;
  raw[questKind(row)].set(String(row[0]), row);
  for (const [id, count] of row[9] || []) {
    if (!row[4]) continue;
    const key = String(id);
    if (!rewards.has(key)) rewards.set(key, []);
    if (rewards.get(key).length < 12) rewards.get(key).push({
      kind: questKind(row), id: String(row[0]), name: row[1], count, group: '任务奖励',
    });
  }
}
for (const [kind, id, ...row] of pack.other) raw[kind].set(String(id), [id, ...row]);

function mapPlace(id) {
  const row = raw.map.get(String(id));
  return row ? { id: String(id), name: row[1], region: label(row[2]), thumb: mapIcon(row) } : null;
}

function get(kind, value) {
  const id = String(value);
  const row = raw[kind]?.get(id) || (kind === 'quest' && raw.achievement.get(id));
  if (!row) return null;
  const base = { kind, id, name: row[1], source: source(kind, id), related: [] };
  if (kind === 'npc') {
    const places = row[3].map(mapPlace).filter(Boolean);
    return { ...base, image: asset(row[2]), region: places[0]?.region, places, totalPlaces: row[4] };
  }
  if (kind === 'map') {
    return {
      ...base, region: label(row[2]), image: mapIcon(row),
      mapLevel: row[4] ? [row[4], row[5]] : [],
      availability: row[6] ? 'open' : 'closed',
    };
  }
  if (kind === 'mob') {
    return {
      ...base, image: asset(row[2]), level: row[3], region: row[6] || '',
      summary: [row[7] && '首领', row[4] > 0 && 'HP ' + row[4], row[5] > 0 && '单只经验 ' + row[5], row[8] && row[8] + ' 条掉落'].filter(Boolean).join(' · '),
    };
  }
  if (kind === 'quest' || kind === 'achievement') {
    kind = questKind(row);
    const npc = raw.npc.get(String(row[5]));
    const related = npc ? [{ kind: 'npc', id: String(npc[0]), name: npc[1], group: '任务 NPC' }] : [];
    const requires = row[7].map(String);
    for (const prior of requires) {
      const quest = raw.quest.get(prior) || raw.achievement.get(prior);
      if (quest) related.push({ kind: questKind(quest), id: prior, name: quest[1], group: '前置任务' });
    }
    for (const [typeId, entryId, count, nameId] of row[8]) {
      const type = label(typeId);
      const name = label(nameId);
      if (!['item', 'mob', 'quest'].includes(type)) continue;
      related.push({ kind: type === 'item' ? itemKind(entryId) : type, id: String(entryId), name: name + (count > 1 ? ' ×' + count : ''), group: '任务需求' });
    }
    for (const [entryId, count, nameId] of row[9]) {
      const name = label(nameId);
      related.push({ kind: itemKind(entryId), id: String(entryId), name: name + (count > 1 ? ' ×' + count : ''), group: '任务奖励' });
    }
    return {
      ...base, kind, related, requires, region: label(row[2]), minLevel: row[3], availability: row[4] ? 'open' : 'closed',
      conditions: [...row[8].map(([type, , count, name]) => (label(type) === 'mob' ? '击败 ' : '需要 ') + label(name) + (count > 0 ? ' ×' + count : '')),
        ...(row[6] > 0 ? ['任务奖励经验 ' + row[6]] : [])],
      image: asset(npc?.[2]),
    };
  }
  const [,, icon, level, category, stats] = row;
  return {
    ...base, level, image: asset(icon === 1 ? '/dbsource/icon/item/' + id + '.png' : icon),
    summary: [label(category), ...(stats || []).map(([name, value]) => label(name) + ' ' + (value > 0 ? '+' : '') + value)].filter(Boolean).join(' · '),
    related: rewards.get(id) || [],
  };
}

function hits(query, kind) {
  const groups = kind ? [kind] : Object.keys(raw);
  const result = [];
  const id = /^\d+$/.test(query) ? query.replace(/^0+(?=\d)/, '') : '';
  for (const type of groups) {
    if (!raw[type]) continue;
    if (id) {
      if (raw[type].has(id)) result.push({ kind: type, id, score: 0 });
      continue;
    }
    for (const [key, row] of raw[type]) {
      const name = row[1].toLowerCase();
      if (!query || name.includes(query) || (type === 'map' && label(row[2]).includes(query))) {
        result.push({ kind: type, id: key, score: name === query ? 0 : name.startsWith(query) ? 1 : name.includes(query) ? 2 : 3 });
      }
    }
  }
  return result;
}

function count() {
  return Object.values(raw).reduce((total, index) => total + index.size, 0);
}

function levelMaps(level, limit = 3) {
  const maps = Array.from(raw.map).filter(([, row]) => row[6] && row[4] > 0 && row[5] > 0 &&
    level >= row[4] - 3 && level <= row[5] + 3);
  return maps.sort((a, b) => Math.abs((a[1][4] + a[1][5]) / 2 - level) - Math.abs((b[1][4] + b[1][5]) / 2 - level))
    .slice(0, limit).map(([id]) => get('map', id));
}

module.exports = { get, hits, mapPlace, source, asset, itemKind, count, levelMaps };
