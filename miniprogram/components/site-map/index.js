const { project } = require('../../lib/position');

Component({
  properties: {
    place: {
      type: Object,
      value: null,
      observer(place) {
        const bounds = place?.bounds;
        const point = project(place);
        const ratio = bounds && bounds.width > 0 && bounds.height > 0 ? bounds.height / bounds.width : .62;
        this.setData({ point, ratio, zoom: 1, displayImage: place?.image || '', imageState: place?.image ? 'loading' : 'fallback', fit: ratio * 100 });
      },
    },
    markerLabel: { type: String, value: '' },
  },
  data: { zoom: 1, ratio: .62, fit: 62, point: null, displayImage: '', imageState: 'fallback' },
  methods: {
    resize(event) {
      const zoom = Math.min(4, Math.max(1, this.data.zoom + Number(event.currentTarget.dataset.delta)));
      this.setData({ zoom, fit: this.data.ratio * 100 * zoom });
    },
    onLoad(event) {
      if (event.currentTarget.dataset.image === this.data.displayImage) this.setData({ imageState: 'ready' });
    },
    onError(event) {
      if (event.currentTarget.dataset.image === this.data.displayImage) this.setData({ imageState: 'fallback' });
    },
  },
});
