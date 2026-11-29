const fs = require('node:fs');
const path = require('node:path');

const directory = process.argv[2];
if (!directory) throw new Error('Pass the folder containing the downloaded DVG page responses.');
const files = fs.readdirSync(directory);
const read = (name) => JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8').replace(/^\uFEFF/, ''));
const entries = (prefix) => files.filter((name) => name.startsWith(prefix) && name.endsWith('.json')).flatMap((name) => {
  const body = read(name);
  return body.items || body.rows || [];
});
const graphic = (url) => typeof url === 'string' ? url.replace(/^https:\/\/mxdc\.dvg\.cn/, '')
  .replace(/^\/dbsource\/mapsource\/Map\.Map\./, '~m')
  .replace(/^\/dbsource\/npcsource\/Npc\._Canvas\./, '~n')
  .replace(/^\/dbsource\/mobsource\/Mob\._Canvas\./, '~b')
  .replace(/^\/dbsource\/skillsource\/Skill\./, '~s') : '';
const text = (value) => String(value || '').trim();
const safeId = (value) => value == null ? '' : String(value);
const kindFor = (id) => /^1\d{6}$/.test(String(id)) ? 'equipment' : 'item';
const localDate = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
const labels = [];
const labelIds = new Map();

function label(value) {
  value = String(value || '');
  if (!labelIds.has(value)) {
    labelIds.set(value, labels.length);
    labels.push(value);
  }
  return labelIds.get(value);
}

function mapIcon(map) {
  const icon = graphic(map.icon);
  const match = icon.match(/^~mMap(\d)\.(_Canvas\.)?(\d+)\.img\.miniMap\.canvas\.png$/);
  return match && match[3] === String(map.mapid).padStart(9, '0') ? '^' + match[1] + Number(Boolean(match[2])) : icon;
}

const maps = entries('maps-').map((map) => [
  map.mapid, map.mapName, label(map.streetName), mapIcon(map), map.minMobLevel || 0, map.maxMobLevel || 0,
  map.isOpen === false ? 0 : 1,
]);
const npcs = entries('npcs-').map((npc) => [
  npc.npcid, npc.npcname, graphic(npc.icon), npc.locations.map((map) => map.mapid), npc.locationCount,
]);
const mobs = entries('mobs-').map((mob) => [
  mob.mobid, mob.mobname, graphic(mob.icon), mob.level, Number(mob.hp), Number(mob.exp),
  mob.locationSummary, Boolean(mob.boss), mob.dropCount,
]);
const quests = entries('quests-').map((quest) => [
  quest.questid, text(quest.questname), label(quest.areaName), quest.levmin || 0, quest.isOpen ? 1 : 0,
  quest.npcid || 0, quest.expReward || 0, quest.previousQuests?.filter((entry) => entry.kind === 'required').map((entry) => entry.id) || [],
  quest.requirements?.filter((entry) => entry.id).slice(0, 5).map((entry) => [label(entry.type), entry.id, entry.count, label(entry.name)]) || [],
  quest.rewards?.filter((entry) => entry.id).slice(0, 5).map((entry) => [entry.id, entry.count, label(entry.name)]) || [],
]);
const typeNames = { 2: 'mob', 3: 'skill', 4: 'npc', 5: 'quest', 6: 'map' };
const other = [...entries('skills-'), ...entries('items-'), ...entries('supplies-')].flatMap((row) => {
  const id = safeId(row.mid ?? row.itemid);
  const kind = row.typeid === 1 || row.itemid != null ? kindFor(id) : typeNames[row.typeid];
  const name = text(row.name || row.itemname);
  const icon = graphic(row.icon);
  return name && ['skill', 'item', 'equipment'].includes(kind) ? [[
    kind, id, name, icon === '/dbsource/icon/item/' + id + '.png' ? 1 : icon, Number(row.level || row.reqLevel || 0),
    label(row.category_label), row.main_stats?.slice(0, 3).map((stat) => [label(stat.label), stat.value]) || [],
  ]] : [];
});

const allRankings = new Map();
let captured = 0;
for (const name of files.filter((file) => /^rank-\d+(?:-[a-z]+)?\.json$/.test(file))) {
  const data = read(name).data;
  if (!data || !Array.isArray(data.formal?.items)) continue;
  captured = Math.max(captured, data.generatedAt || 0);
  data.formal.items.forEach((row) => {
    if (!row.qualified || !row.mapId || !row.percentiles?.p50 || !row.userCount) return;
    allRankings.set([row.levelBucket, row.jobKey, row.mapId].join(':'), [
      row.levelBucket, Number(row.jobKey), row.mapId, row.mapName, row.userCount,
      row.percentiles.p25, row.percentiles.p50, row.percentiles.p75,
    ]);
  });
}
const jobs = read('rankmeta.body').data.jobs.filter((job) => /^\d+$/.test(job.key))
  .map((job) => [Number(job.key), job.name, job.advancement]);
const training = Array.from(allRankings.values()).sort((a, b) => a[0] - b[0] || b[6] - a[6]);

const graph = new Map();
function addEdge(from, to, label, coordinates, type = '', cost = 0) {
  if (![from, to].every(Number.isFinite) || from === to) return;
  const key = [from, to, type].join(':');
  if (!graph.has(key)) graph.set(key, [from, to, label || '', coordinates?.x ?? null, coordinates?.y ?? null, type, cost]);
}

for (const name of files.filter((file) => /^area-.+\.json$/.test(file))) {
  const area = read(name);
  (area.edges || []).forEach((edge) => {
    addEdge(edge.from, edge.to, edge.fromPortal?.name || edge.label, edge.fromPortal);
    if (edge.bidirectional) addEdge(edge.to, edge.from, edge.toPortal?.name || edge.label, edge.toPortal);
  });
}
const routes = {};
for (const name of files.filter((file) => /^route-\d+-\d+\.json$/.test(file))) {
  const route = read(name);
  if (!route.ok || !route.steps?.length) continue;
  const [, from, to] = name.match(/^route-(\d+)-(\d+)\.json$/);
  const steps = route.steps.map((step, index) => {
    const action = step.nextAction || {};
    if (route.steps[index + 1]) {
      addEdge(step.id, route.steps[index + 1].id, action.portalName, step.departure, action.type, Number(action.cost) || 0);
    }
    return {
      id: String(step.id), name: step.name, region: step.streetName, portal: action.portalName || '',
      type: action.type || '', cost: Number(action.cost) || 0, x: step.departure?.x, y: step.departure?.y,
    };
  });
  routes[from + ':' + to] = { steps, usedTaxi: route.usedTaxi, usedReturnScroll: route.usedReturnScroll };
}

if (!maps.length || !npcs.length || !quests.length || !training.length) throw new Error('Incomplete DVG export.');
const data = { date: localDate, labels, maps, npcs, mobs, quests, other: Array.from(new Map(other.map((row) => [row[0] + ':' + row[1], row])).values()) };
function writeModule(filename, value) {
  fs.writeFileSync(path.join(__dirname, '../miniprogram/data', filename), 'module.exports = ' + JSON.stringify(value) + ';\n');
}
writeModule('atlas-index.js', data);
writeModule('dvg-training.js', { captured, jobs, rows: training });
writeModule('dvg-routes.js', { edges: Array.from(graph.values()), routes });
console.log({ maps: maps.length, npcs: npcs.length, mobs: mobs.length, quests: quests.length, other: data.other.length, rankings: training.length, edges: graph.size, routes: Object.keys(routes).length });
