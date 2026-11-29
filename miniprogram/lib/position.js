function project(place) {
  const { x, y, bounds } = place || {};
  if (!bounds || ![x, y, bounds.left, bounds.top, bounds.width, bounds.height].every(Number.isFinite) ||
      bounds.width <= 0 || bounds.height <= 0) return null;
  const left = (x - bounds.left) / bounds.width * 100;
  const top = (y - bounds.top) / bounds.height * 100;
  return left >= 0 && left <= 100 && top >= 0 && top <= 100 ? { left, top } : null;
}

module.exports = { project };
