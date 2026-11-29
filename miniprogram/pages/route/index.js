const { get, localRoute, remote, onlineEnabled, openReference, decodeQuery, present } = require('../../lib/catalog');
const { readGrowth } = require('../../lib/growth');

function mapCard(map) {
  if (!map) return null;
  const record = get('map', map.id);
  return {
    id: String(map.id), name: record?.name || decodeQuery(map.name) || '地图 ' + map.id,
    region: record?.region || map.region || '',
    image: record ? present(record).displayImage : '',
  };
}

function showSteps(route) {
  if (!route) return null;
  const steps = route.steps.map((step, index) => ({
    ...step,
    key: step.id + ':' + index,
    name: mapCard(step).name,
    transit: step.type === 'taxi' ? '出租车' : step.type === 'transport' ? '交通接驳' : '传送口',
    coords: typeof step.x === 'number' && typeof step.y === 'number' ? 'X ' + step.x + ' / Y ' + step.y : '',
    paid: step.type === 'taxi',
  }));
  return { ...route, steps, taxiUsed: steps.some((step) => step.paid) };
}

Page({
  data: { start: null, destination: null, route: null, busy: false, failed: false, taxi: true },
  onLoad(options) {
    const id = options.id || '';
    this._sequence = 0;
    this.setData({
      destination: /^\d{1,10}$/.test(id) ? mapCard({ id, name: options.name }) : null,
      start: mapCard(readGrowth().profile.map),
    });
    this.calculate();
  },
  onUnload() { this._sequence += 1; },
  pickMap(event) { this.openPicker(event.currentTarget.dataset.field); },
  chooseStart() { this.openPicker('start'); },
  openPicker(field) {
    wx.navigateTo({
      url: '/pages/map-picker/index',
      events: {
        chosen: (map) => {
          this.setData({ [field === 'destination' ? 'destination' : 'start']: mapCard(map) });
          this.calculate();
        },
      },
    });
  },
  flip() {
    if (!this.data.start || !this.data.destination) return;
    this.setData({ start: this.data.destination, destination: this.data.start });
    this.calculate();
  },
  chooseMode(event) {
    const taxi = event.currentTarget.dataset.mode === 'taxi';
    if (taxi === this.data.taxi) return;
    this.setData({ taxi });
    this.calculate();
  },
  async calculate() {
    const sequence = ++this._sequence;
    const { start, destination, taxi } = this.data;
    if (!start || !destination) {
      this.setData({ route: null, busy: false, failed: false });
      return;
    }
    const fallback = localRoute(start.id, destination.id, taxi);
    const busy = start.id !== destination.id && onlineEnabled();
    this.setData({ route: showSteps(fallback), busy, failed: false });
    if (!busy) return;
    try {
      const result = await remote('route', { from: start.id, to: destination.id, taxi });
      if (sequence === this._sequence) this.setData({ route: showSteps(result || fallback), busy: false });
    } catch {
      if (sequence === this._sequence) this.setData({ failed: true, busy: false });
    }
  },
  openRecord: openReference,
  copySource() {
    wx.setClipboardData({ data: this.data.route?.source?.url || 'https://mxdc.dvg.cn/tools/pathfinder/' });
  },
});
