Component({
  properties: {
    src: {
      type: String, value: '',
      observer() { this.setData({ failed: false }); },
    },
    label: { type: String, value: '' },
    mode: { type: String, value: 'aspectFit' },
  },
  data: { failed: false },
  methods: {
    missing(event) {
      if (event.currentTarget.dataset.src === this.data.src) this.setData({ failed: true });
    },
  },
});
