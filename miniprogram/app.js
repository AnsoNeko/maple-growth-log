const { cloudEnv } = require('./envList');

App({
  globalData: { online: false },
  onLaunch() {
    if (!cloudEnv || !wx.cloud) return;
    try {
      wx.cloud.init({ env: cloudEnv, traceUser: false });
      this.globalData.online = true;
    } catch {
      this.globalData.online = false;
    }
  },
});
