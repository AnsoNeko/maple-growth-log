const { createCatalog } = require('./source');

const catalog = createCatalog();

exports.main = async function (event = {}) {
  try {
    const data = await catalog.request(event);
    return { ok: true, data };
  } catch (error) {
    if (error.code !== 'INVALID_REQUEST') {
      console.error('DVG catalog:', error.message);
    }
    return { ok: false, code: error.code || 'UPSTREAM_UNAVAILABLE' };
  }
};
