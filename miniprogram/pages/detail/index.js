const { get, present, labels, remote, onlineEnabled, openReference, routeUrl } = require('../../lib/catalog');
const { getOffers, makeGoal, readGrowth, saveGrowth, completedTasks } = require('../../lib/growth');

function formatPlaces(places) {
  return (places || []).map((place, index) => ({
    ...place, key: place.id + '-' + index,
    hasCoordinates: Number.isFinite(place.x) && Number.isFinite(place.y),
  }));
}

function uniqueSections(links) {
  const groups = new Map();
  (links || []).forEach((link) => {
    const group = link.group || '相关资料';
    if (!groups.has(group)) groups.set(group, []);
    const rows = groups.get(group);
    if (rows.some((row) => row.key === link.kind + ':' + link.id)) return;
    const record = get(link.kind, link.id);
    rows.push({
      ...link, kind: record?.kind || link.kind, key: link.kind + ':' + link.id,
      name: record?.name || link.name, image: record ? present(record).displayImage : '',
    });
  });
  return Array.from(groups, ([title, links]) => ({ title, links }));
}

function displayDrops(record) {
  return (record.drops || []).map((drop, index) => {
    const entry = record.kind === 'mob' ? drop.item : drop.mob;
    const indexed = get(entry.kind, entry.id);
    return {
      ...drop, key: drop.mob.id + ':' + drop.item.id + ':' + index, entry,
      image: indexed ? present(indexed).displayImage : '',
      quantity: drop.min && drop.max ? (drop.min === drop.max ? String(drop.min) : drop.min + '–' + drop.max) : '',
    };
  });
}

Page({
  data: {
    record: null, image: '', groups: [], places: [], activePlace: null, viewMap: null,
    offers: [], drops: [], busy: false, failed: false, online: false, placeMore: false,
    conditions: [], taskCompleted: false, taskStarted: false, date: '',
  },
  onLoad(options) {
    this._kind = options.kind || '';
    this._id = options.id || '';
    this._local = get(this._kind, this._id);
    if (!labels[this._kind] || !/^\d{1,10}$/.test(this._id)) return;
    if (this._local) this.showRecord(this._local);
    this.loadOnline();
  },
  onShow() {
    if (this._record) this.readTaskState();
  },
  onUnload() { this._closed = true; },
  showRecord(record, selectedIndex = 0) {
    this._record = record;
    const places = formatPlaces(record.places);
    const activePlace = places[selectedIndex] || null;
    const viewMap = record.kind === 'map' ? record.map :
      activePlace && (activePlace.hasCoordinates || activePlace.image) ? activePlace : null;
    const card = present(record);
    this.setData({
      record: card, places, activePlace, viewMap,
      image: card.displayImage, groups: uniqueSections([...(record.related || []), ...(record.shops || [])]), drops: displayDrops(record),
      date: record.source?.checkedAt?.slice(0, 10) || '',
      conditions: (record.conditions || []).map((text, index) => ({ text, id: index })),
      placeMore: Number.isInteger(record.placeNextOffset),
    });
    this.readTaskState();
  },
  readTaskState() {
    const data = readGrowth();
    const record = this._record;
    const prefix = record.kind + ':' + record.id + ':';
    this.setData({
      offers: getOffers(record).map((offer) => ({
        ...offer, saved: data.goals.some((goal) => goal.key === prefix + offer.id),
      })),
      taskCompleted: completedTasks(data).has(record.id),
      taskStarted: data.started.includes(record.id),
    });
  },
  async loadOnline(event) {
    const append = Boolean(event?.currentTarget?.dataset?.more);
    const online = onlineEnabled();
    if (!online || this.data.busy) return;
    this.setData({ online, busy: true, failed: false });
    try {
      const result = await remote('detail', { kind: this._kind, id: this._id, offset: append ? this._record.placeNextOffset : 0 });
      if (this._closed) return;
      const local = this._local;
      const places = append ? this._record.places.concat(result.places || []) :
        result.places?.length ? result.places.map((place) => ({
          ...(local?.places?.find((previous) => previous.id === place.id &&
            (!Number.isFinite(place.x) || (previous.x === place.x && previous.y === place.y))) || {}), ...place,
        })) : local?.places || result.places;
      const record = {
        ...local, ...result, places, image: result.image || local?.image,
        kind: local?.kind || result.kind,
        related: result.related?.length ? result.related : local?.related,
        drops: result.drops?.length ? result.drops : local?.drops || result.drops,
      };
      const selected = append ? Math.max(0, this.data.places.findIndex((place) => place.key === this.data.activePlace?.key)) : 0;
      this.showRecord(record, selected);
      this.setData({ busy: false });
    } catch {
      if (!this._closed) this.setData({ busy: false, failed: true });
    }
  },
  choosePlace(event) {
    const place = this.data.places[Number(event.currentTarget.dataset.index)];
    if (!place) return;
    this.setData({ activePlace: place, viewMap: place.hasCoordinates || place.image ? place : null });
  },
  noPortrait() { this.setData({ image: '' }); },
  openRecord: openReference,
  viewRoute(event) {
    const { id, name } = event.currentTarget.dataset;
    if (id) wx.navigateTo({ url: routeUrl({ id, name }) });
  },
  copySource(event) {
    const fallback = this._record?.source?.url || 'https://mxdc.dvg.cn/search.php';
    const url = event.currentTarget.dataset.url || fallback;
    wx.setClipboardData({ data: url });
  },
  saveGoal(event) {
    const offer = this.data.offers.find((entry) => entry.id === event.currentTarget.dataset.id);
    if (!offer) return;
    const data = readGrowth();
    const goal = makeGoal(this._record, offer);
    if (!data.goals.some((entry) => entry.key === goal.key)) data.goals.push(goal);
    data.activeGoal = goal.key;
    if (saveGrowth(data)) {
      this.readTaskState();
      wx.showToast({ title: '已加入成长计划', icon: 'success' });
    }
  },
  openGrowth() { wx.switchTab({ url: '/pages/growth/index' }); },
  toggleTask() {
    if (!this._record || this._record.availability === 'closed') return;
    const data = readGrowth();
    const id = this._record.id;
    if (completedTasks(data).has(id)) {
      data.tasks = data.tasks.filter((task) => task !== id);
      data.goals.forEach((goal) => {
        goal.steps.filter((step) => step.taskId === id).forEach((step) => { goal.progress[step.id] = 0; });
      });
    } else {
      data.tasks.push(id);
      data.started = data.started.filter((task) => task !== id);
    }
    if (saveGrowth(data)) this.readTaskState();
  },
  toggleStarted() {
    if (!this._record || this._record.availability === 'closed') return;
    const data = readGrowth();
    const id = this._record.id;
    if (completedTasks(data).has(id)) return;
    data.started = data.started.includes(id) ? data.started.filter((task) => task !== id) : data.started.concat(id);
    if (saveGrowth(data)) this.readTaskState();
  },
});
