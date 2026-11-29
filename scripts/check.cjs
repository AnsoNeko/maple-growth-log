const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createCatalog } = require('../cloudfunctions/dvgCatalog/source');
const { labels, records, get, localSearch, mergeRecords, localRoute, decodeQuery, present, catalogCount } = require('../miniprogram/lib/catalog');
const { project } = require('../miniprogram/lib/position');
const growth = require('../miniprogram/lib/growth');
const { rows } = require('../miniprogram/data/experience');

test('the offline index covers the task categories and every record has an original source', () => {
  assert.ok(records.length >= 24);
  for (const kind of Object.keys(labels)) assert.ok(records.some((record) => record.kind === kind));
  const keys = new Set();
  for (const record of records) {
    assert.match(record.source.url, /^https:\/\/mxdc\.dvg\.cn\//);
    assert.ok(Number.isFinite(Date.parse(record.source.checkedAt)));
    const key = record.kind + ':' + record.id;
    assert.ok(!keys.has(key), key);
    keys.add(key);
  }
  const npc = localSearch('12100', 'npc')[0];
  assert.deepEqual(npc, localSearch('麦加', 'npc')[0]);
  assert.equal(localSearch('没有此记录', '').length, 0);
  const elder = localSearch('勋章老人', 'npc');
  assert.ok(elder.some((record) => record.id === '9000066' && record.places.length === 0));
  assert.ok(elder.some((record) => record.id === '9000040' && record.places.filter((place) => project(place)).length > 3));
});

test('positions use game coordinates and the game map bounds at any zoom', () => {
  const place = get('npc', '12100').places[0];
  assert.deepEqual([place.id, place.x, place.y], ['1020000', -21, 95]);
  const point = project(place);
  assert.ok(Math.abs(point.left - 15.6626506) < 0.00001);
  assert.ok(Math.abs(point.top - 76.1904762) < 0.00001);
  assert.equal(project({ ...place, x: 100000 }), null);
  assert.equal(project({ ...place, x: undefined }), null);
});

test('offline route preserves known departures and reports missing connections', () => {
  const route = localRoute('100000000', '104040000');
  assert.deepEqual(route.steps.map((step) => step.id), ['100000000', '104040000']);
  assert.equal(route.steps[0].portal, '西侧出口 1');
  assert.equal(localRoute('104040000', '100000000').steps[0].portal, '东侧出口 00');
  assert.equal(localRoute('1020000', '211000001'), null);
});

test('experience table and time calculation cover levels 1–200', () => {
  assert.equal(rows.length, 199);
  assert.equal(rows[0], 15);
  assert.equal(rows[198], 2011069705);
  assert.deepEqual(growth.expResult({ level: '1', target: '3', exp: '5', hourly: '' }), { remaining: 44, minutes: null });
  assert.deepEqual(growth.expResult({ level: '1', target: '3', exp: '5', hourly: '120' }), { remaining: 44, minutes: 22 });
  assert.equal(growth.formatDuration(22), '22 分钟');
  assert.equal(growth.expResult({ level: '200', target: '200', exp: '0', hourly: '' }).remaining, 0);
  assert.ok(growth.expResult({ level: '200', target: '200', exp: '1' }).error);
  assert.ok(growth.expResult({ level: '3', target: '2' }).error);
  assert.ok(growth.expResult({ level: '1', target: '3', exp: '15' }).error);
});

function book(overrides) {
  return { profile: { family: 'magician', stage: 0, level: '8' }, tasks: [], started: [], goals: [], activeGoal: '', ...overrides };
}

test('ranked recommendations react to job, level, acceptance and task completion', () => {
  const initial = book();
  assert.equal(growth.growthView(initial).suggested[0].title, '完成一转');
  assert.ok(!growth.growthView(initial).suggested.some((item) => item.id === '1041'));
  const accepted = book({ started: ['1040'] });
  assert.ok(growth.growthView(accepted).suggested.some((item) => item.id === '1041'));
  const completed = book({ started: ['1040'], tasks: ['1041'] });
  assert.ok(growth.growthView(completed).suggested.some((item) => item.id === '1042'));
  const promoted = book({ profile: { family: 'magician', stage: 1, level: '8' } });
  assert.equal(growth.growthView(promoted).suggested[0].id, '2132');
  const third = book({ profile: { family: 'archer', stage: 2, level: '70' } });
  assert.equal(growth.growthView(third).suggested[0].ref.id, '211000001');
  for (let level = 1; level <= 70; level += 1) assert.ok(growth.training({ level }).length, 'level ' + level);
  assert.ok(growth.training({ level: 75 }).length);
});

test('acquisition options and medal dependencies have stable checked steps', () => {
  assert.match(growth.getOffers(get('item', '4000004'))[0].steps[1].title, /绿水灵/);
  assert.deepEqual(growth.getOffers(get('equipment', '1082002')).map((offer) => offer.id), ['glove-quest', 'glove-drop']);
  assert.match(growth.getOffers(get('item', '2330000'))[0].steps[1].note, /600/);
  const record = get('achievement', '29015');
  const offer = growth.getOffers(record)[0];
  const plan = growth.makeGoal(record, offer);
  assert.deepEqual(offer.steps.filter((step) => step.count).map((step) => step.count), [20, 10]);
  assert.match(growth.blockReason(offer.steps.at(-1), { level: 40 }, new Set()), /林中之城探险家/);
  assert.equal(growth.blockReason(offer.steps.at(-1), { level: 40 }, new Set(['29005', '29014'])), '');
  const data = book({ goals: [plan], activeGoal: plan.key });
  assert.match(growth.growthView(data).goalBlock, /15 级/);
  plan.progress[offer.steps[0].id] = 20;
  assert.equal(growth.progressFor(plan, new Set()).done, 1);
  assert.equal(get('quest', '2407').availability, 'closed');
});

test('local role, task and goal state can be reopened together', () => {
  const mockStore = new Map();
  global.wx = {
    getStorageSync: (key) => mockStore.get(key),
    setStorageSync: (key, value) => mockStore.set(key, structuredClone(value)),
  };
  const record = get('item', '4000004');
  const goal = growth.makeGoal(record, growth.getOffers(record)[0]);
  goal.progress[goal.steps[0].id] = 1;
  const data = book({ goals: [goal], activeGoal: goal.key, started: ['1040'], tasks: ['1041'] });
  assert.ok(growth.saveGrowth(data));
  const restored = growth.readGrowth();
  assert.equal(restored.profile.level, '8');
  assert.equal(growth.growthView(restored).progress.done, 1);
  assert.ok(growth.completedTasks(restored).has('1041'));
  assert.ok(restored.started.includes('1040'));
});

test('cloud adapter joins search, NPC and map data, and filters numeric lookups by game ID', async () => {
  const npc = '<section><h1>麦加</h1><p>国服怀旧服 NPC · 彩虹岛</p><h2>出现地图</h2>' +
    '<a href="/map_info.php?id=1020000">彩虹村东郊平原</a></section>';
  const map = '<h1>彩虹村东郊平原</h1><p>彩虹岛</p><script type="application/json" id="map-preview-config">' +
    JSON.stringify({ bounds: { left: -359, top: -865, width: 2158, height: 1260 },
      image: '/tools/maptools-v2/public/map-assets/rendered-maps-mxdc/1020000.webp',
      markers: [{ type: 'npc', id: 12100, name: '麦加', x: -21, y: 95 }],
    }) + '</script>';
  const catalog = createCatalog({ transport: async (url) => {
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'https://mxdc.dvg.cn');
    if (parsed.pathname === '/npc_info.php') return npc;
    if (parsed.pathname === '/map_info.php') return map;
    if (parsed.pathname === '/api/search.php') return JSON.stringify({
      ok: true, hasMore: false,
      items: [
        { mid: '12100', name: '麦加', typeid: 4 },
        { mid: '1210000', name: '其他条目', typeid: 2 },
      ],
    });
    throw new Error('Unexpected source');
  } });
  const results = await catalog.request({ action: 'search', query: '12100', kind: 'npc' });
  assert.equal(results.records.length, 1);
  assert.equal(results.records[0].places[0].name, '彩虹村东郊平原');
  const detail = await catalog.request({ action: 'detail', kind: 'npc', id: '12100' });
  assert.deepEqual([detail.places[0].x, detail.places[0].y], [-21, 95]);
  assert.ok(detail.places[0].image.endsWith('1020000.webp'));
  assert.equal(detail.placeNextOffset, null);
  assert.equal(mergeRecords(localSearch('麦加', 'npc'), results.records).length, 1);
  await assert.rejects(catalog.request({ action: 'detail', kind: 'npc', id: '../../anything' }), { code: 'INVALID_REQUEST' });
});

test('all registered mini program pages have templates and package assets', () => {
  const app = require('../miniprogram/app.json');
  for (const route of app.pages) readFileSync('miniprogram/' + route + '.wxml');
  for (const item of app.tabBar.list) {
    readFileSync('miniprogram/' + item.iconPath);
    readFileSync('miniprogram/' + item.selectedIconPath);
  }
});

function loadPage(path) {
  let definition;
  global.Page = (value) => { definition = value; };
  require(path);
  return {
    ...definition, data: structuredClone(definition.data),
    setData(values) {
      for (const [key, value] of Object.entries(structuredClone(values))) {
        const parts = key.split('.');
        const owner = parts.slice(0, -1).reduce((obj, part) => obj[part] ||= {}, this.data);
        owner[parts.at(-1)] = value;
      }
    },
  };
}

test('search, detail, route and saved goals work through the page handlers', async () => {
  const store = new Map();
  let navigation;
  global.getApp = () => ({ globalData: { online: false } });
  global.wx = {
    getStorageSync: (key) => store.get(key),
    setStorageSync: (key, value) => store.set(key, structuredClone(value)),
    navigateTo: (request) => { navigation = request; },
    showToast() {},
  };

  const search = loadPage('../miniprogram/pages/index/index');
  search.onLoad();
  search.setData({ query: '12100', category: 'npc' });
  await search.refresh(false);
  assert.equal(search.data.cards.length, 1);
  assert.match(search.data.cards[0].hint, /彩虹村东郊平原/);
  search.openRecord({ currentTarget: { dataset: { id: '12100', kind: 'npc' } } });
  assert.match(navigation.url, /kind=npc&id=12100/);

  const detail = loadPage('../miniprogram/pages/detail/index');
  detail.onLoad({ kind: 'npc', id: '12100' });
  assert.equal(detail.data.activePlace.x, -21);
  detail.viewRoute({ currentTarget: { dataset: { id: '1020000', name: '彩虹村东郊平原' } } });
  assert.match(navigation.url, /route\/index\?id=1020000/);

  const route = loadPage('../miniprogram/pages/route/index');
  route.onLoad({ id: '104040000' });
  assert.equal(route.data.start, null);
  route.chooseStart();
  navigation.events.chosen({ id: '100000000', name: '射手村' });
  assert.equal(route.data.route.steps.length, 2);
  route.onLoad({ id: '120000000', name: encodeURIComponent('诺特勒斯号码头') });
  assert.equal(route.data.destination.name, '诺特勒斯号码头');
  route.chooseStart();
  navigation.events.chosen({ id: '100000200', name: '射手村公园' });
  assert.equal(route.data.route.steps[0].transit, '出租车');
  assert.equal(route.data.route.steps.at(-1).name, '诺特勒斯号码头');

  detail.onLoad({ kind: 'achievement', id: '29015' });
  const event = { currentTarget: { dataset: { id: 'island' } } };
  detail.saveGoal(event);
  detail.saveGoal(event);
  assert.equal(growth.readGrowth().goals.length, 1);

  const planning = loadPage('../miniprogram/pages/growth/index');
  planning.onShow();
  assert.equal(planning.data.plan.id, 'island');
  planning.setProgress({ currentTarget: { dataset: { id: 'visit-newcomer' } }, detail: { value: '20' } });
  assert.equal(planning.data.completed, 1);
  planning.onShow();
  assert.equal(planning.data.completed, 1);
  planning.editProfile();
  planning.selectCareer({ detail: { value: '4' } });
  planning.field({ currentTarget: { dataset: { field: 'level' } }, detail: { value: '75' } });
  planning.saveProfile();
  assert.equal(planning.data.goalLevel, 80);
  assert.equal(planning.data.recommended[0].scope, '大副');
  assert.ok(planning.data.recommended[0].eta);
  assert.equal(growth.readGrowth().profile.hourly, '');
});

test('the expanded atlas resolves map, character, quest and equipment indexes with actual icons', () => {
  assert.ok(catalogCount() >= 14000);
  assert.equal(get('map', '120000000').name, '诺特勒斯号码头');
  assert.equal(get('npc', '2000').name, '罗杰');
  assert.equal(get('equipment', '1002001').name, '金属头箍');
  assert.ok(get('quest', '1000').conditions.length);
  for (const [kind, id] of [['npc', '12100'], ['item', '4000004'], ['equipment', '1082002'], ['mob', '210100']]) {
    const image = present(get(kind, id)).displayImage;
    assert.ok(image.startsWith('/images/dvg/'), image);
    readFileSync('miniprogram' + image);
  }
  assert.equal(decodeQuery(encodeURIComponent('诺特勒斯号码头')), '诺特勒斯号码头');
  assert.equal(decodeQuery('进度 50%'), '进度 50%');
  assert.equal(localRoute('100000200', '120000000').steps[0].type, 'taxi');
  assert.ok(!localRoute('100000200', '120000000', false)?.steps.some((step) => step.type === 'taxi'));
});

test('legacy cloud setup is optional and an official no-walking-route response works', async () => {
  const calls = [];
  global.getApp = () => ({ globalData: { online: false } });
  global.wx = { request({ url, data, success }) {
    calls.push({ url, data });
    success({ statusCode: 422, data: { ok: false, message: '无路线' } });
  } };
  const { remote } = require('../miniprogram/lib/catalog');
  assert.equal(await remote('route', { from: '100000200', to: '120000000', taxi: false }), null);
  assert.equal(calls[0].data.taxi, 0);
  assert.match(calls[0].url, /mxdc\.dvg\.cn\/tools\/pathfinder/);
});

test('a failed online request keeps and identifies the local search result', async () => {
  global.getApp = () => ({ globalData: { online: true } });
  global.wx = { cloud: { callFunction: ({ fail }) => fail(new Error('unavailable')) } };
  const path = require.resolve('../miniprogram/pages/index/index');
  delete require.cache[path];
  const search = loadPage(path);
  search.onLoad();
  search.setData({ query: '麦加' });
  await search.refresh(false);
  assert.equal(search.data.requestFailed, true);
  assert.ok(search.data.cards.some((row) => row.kind === 'npc' && row.name === '麦加'));
});

test('the map component keeps the projected point when the upstream image fails', () => {
  let definition;
  global.Component = (value) => { definition = value; };
  require('../miniprogram/components/site-map/index');
  const component = {
    ...definition.methods, data: { ...definition.data },
    setData(values) { Object.assign(this.data, values); },
  };
  const place = get('npc', '12100').places[0];
  definition.properties.place.observer.call(component, place);
  const before = component.data.point;
  component.onError({ currentTarget: { dataset: { image: place.image } } });
  assert.equal(component.data.imageState, 'fallback');
  component.resize({ currentTarget: { dataset: { delta: 1 } } });
  assert.equal(component.data.zoom, 2);
  assert.deepEqual(component.data.point, before);
});
