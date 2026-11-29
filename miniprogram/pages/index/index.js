const { categories, get, localSearch, present, compactCard, mergeRecords, remote, onlineEnabled, openReference, catalogCount } = require('../../lib/catalog');
const dropKinds = new Set(['item', 'equipment', 'mob']);

Page({
  data: {
    categories, query: '', category: '', cards: [], busy: false, more: false, requestFailed: false,
    online: false, unavailable: false, showLocalMore: false, dropMode: false,
    bookSize: '', heroImage: '',
  },
  onLoad() {
    this._sequence = 0;
    this.setData({
      bookSize: catalogCount().toLocaleString('zh-CN'),
      heroImage: present(get('mob', '210100')).displayImage,
    });
    this.refresh(false);
  },
  onUnload() {
    clearTimeout(this._timer);
    this._sequence += 1;
  },
  onQuery(event) {
    const query = event.detail.value;
    this.setData({ query });
    clearTimeout(this._timer);
    this._sequence += 1;
    this.refresh(false, false);
    const sequence = this._sequence;
    this._timer = setTimeout(() => {
      if (sequence === this._sequence) this.refresh(false);
    }, 280);
  },
  submit() {
    clearTimeout(this._timer);
    this.refresh(false);
  },
  clear() {
    clearTimeout(this._timer);
    this.setData({ query: '' });
    this.refresh(false);
  },
  chooseCategory(event) {
    this.setData({ category: event.currentTarget.dataset.id, dropMode: false });
    this.submit();
  },
  seeMore() {
    if (!this.data.busy) this.refresh(true);
  },
  moreLocal() {
    this._localLimit += 24;
    this.refresh(false, false, true);
  },
  showRoute() { wx.navigateTo({ url: '/pages/route/index' }); },
  showGrowth() { wx.switchTab({ url: '/pages/growth/index' }); },
  showDrops() {
    this.setData({ category: '', dropMode: !this.data.dropMode });
    this.submit();
  },
  async refresh(append, useRemote = true, keepLimit = false) {
    const sequence = ++this._sequence;
    const query = this.data.query.trim();
    const kind = this.data.category;
    if (!append && !keepLimit) this._localLimit = 24;
    const drops = this.data.dropMode;
    const local = drops
      ? [...dropKinds].flatMap((type) => localSearch(query, type, this._localLimit + 1)).slice(0, this._localLimit + 1)
      : localSearch(query, kind, this._localLimit + 1);
    const online = onlineEnabled();
    if (!append) {
      if (!keepLimit) {
        this._remoteRows = [];
        this._offset = 0;
        this._successful = false;
        this._remoteMore = false;
      }
      this._results = mergeRecords(local.slice(0, this._localLimit), this._remoteRows);
    }
    const request = Boolean(query && online && useRemote);
    this.setData({
      cards: this._results.map(compactCard), online, busy: request, more: keepLimit && this._remoteMore,
      showLocalMore: local.length > this._localLimit,
      requestFailed: false, unavailable: Boolean(query && !online),
    });
    if (!request) return;
    try {
      const result = await remote('search', { query, kind, offset: this._offset });
      if (sequence !== this._sequence) return;
      const records = result.records.filter((row) => !drops || dropKinds.has(row.kind)).map((row) => {
        const existing = get(row.kind, row.id);
        return existing?.kind === 'achievement' ? { ...row, kind: 'achievement' } : row;
      });
      this._offset = result.nextOffset;
      this._remoteRows = mergeRecords(this._remoteRows, records);
      this._results = mergeRecords(local.slice(0, this._localLimit), this._remoteRows);
      this._successful = true;
      this._remoteMore = result.hasMore;
      this.setData({ cards: this._results.map(compactCard), more: result.hasMore, busy: false });
    } catch {
      if (sequence === this._sequence) this.setData({ requestFailed: true, busy: false });
    }
  },
  retry() {
    this.refresh(this._successful);
  },
  openRecord: openReference,
});
