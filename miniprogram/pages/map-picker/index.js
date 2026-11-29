const { localSearch, compactCard, mergeRecords, remote, onlineEnabled } = require('../../lib/catalog');

Page({
  data: { query: '', maps: [], busy: false, failed: false },
  onLoad() {
    this._sequence = 0;
    this.search(false);
  },
  onUnload() {
    clearTimeout(this._timer);
    this._sequence += 1;
  },
  onQuery(event) {
    clearTimeout(this._timer);
    this.setData({ query: event.detail.value });
    this.search(false);
    this._timer = setTimeout(() => this.search(true), 320);
  },
  submit() {
    clearTimeout(this._timer);
    this.search(true);
  },
  async search(useOnline) {
    const sequence = ++this._sequence;
    const query = this.data.query.trim();
    const local = localSearch(query, 'map');
    const busy = Boolean(query && useOnline && onlineEnabled());
    this.setData({ maps: local.map(compactCard), busy, failed: false });
    if (!busy) return;
    try {
      const result = await remote('search', { query, kind: 'map' });
      if (sequence !== this._sequence) return;
      this.setData({ maps: mergeRecords(local, result.records).map(compactCard), busy: false });
    } catch {
      if (sequence === this._sequence) this.setData({ busy: false, failed: true });
    }
  },
  choose(event) {
    const record = this.data.maps.find((map) => map.id === event.currentTarget.dataset.id);
    if (!record) return;
    this.getOpenerEventChannel().emit('chosen', { id: record.id, name: record.name });
    wx.navigateBack();
  },
});
