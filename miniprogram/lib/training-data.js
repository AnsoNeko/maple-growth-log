const data = require('../data/dvg-training');
const { get, present } = require('./catalog');

const BOARD_URL = 'https://mxdc.dvg.cn/tools/class-popularity/?board=grind';
const familyCodes = { warrior: 1, magician: 2, archer: 3, thief: 4, pirate: 5 };
const jobs = data.jobs.map(([key, name, stage]) => ({ key, name, stage, family: Math.floor(key / 100) }));
const byKey = new Map(jobs.map((job) => [job.key, job]));

function jobsFor(family) {
  return jobs.filter((job) => job.family === familyCodes[family]);
}

function levelBucket(level) {
  return Math.floor(Number(level) / 5) * 5;
}

function queryFor(profile) {
  if (!profile?.level) return null;
  return {
    bucket: levelBucket(profile.level),
    jobs: profile.job ? [Number(profile.job)] : jobsFor(profile.family).filter((job) => job.stage === Number(profile.stage)).map((job) => job.key),
  };
}

function shortNumber(value) {
  return value >= 10000 ? (value / 10000).toFixed(1).replace(/\.0$/, '') + '万' : Number(value).toLocaleString('zh-CN');
}

function estimateMinutes(remaining, perHour) {
  if (!Number.isFinite(remaining) || remaining <= 0 || !Number.isFinite(perHour) || perHour <= 0) return null;
  return Math.ceil(remaining / perHour * 60);
}

function mapsFor(profile, onlinePack) {
  const params = queryFor(profile);
  if (!params) return [];
  const jobs = params.jobs;
  const byResult = new Map();
  for (const row of [...data.rows, ...(onlinePack?.rows || [])]) {
    if (row[0] === params.bucket) byResult.set(row[1] + ':' + row[2], row);
  }
  const records = Array.from(byResult.values());
  const matching = records.filter((row) => jobs.includes(row[1]));
  const pool = matching.length ? matching : records;
  const used = new Set();
  return pool.sort((a, b) => b[6] - a[6]).flatMap(([bucket, job, mapId, name, users, low, median, high]) => {
    if (used.has(mapId) || !median) return [];
    used.add(mapId);
    const id = String(mapId);
    const map = get('map', id);
    return [{
      id, name: map?.name || name, region: map?.region || '', level: 'Lv.' + bucket + '–' + Math.min(200, bucket + 4),
      image: map ? present(map).displayImage : '', median, low, high,
      rate: shortNumber(median), scope: byKey.get(job)?.name || '同级玩家',
      users, matching: matching.length > 0,
    }];
  }).slice(0, 8);
}

function suggestedTarget(level, first) {
  const n = Number(level);
  if (n >= 200) return 200;
  return [first, 30, 70].find((threshold) => n < threshold) || Math.min(200, Math.floor(n / 5) * 5 + 5);
}

module.exports = { BOARD_URL, jobsFor, queryFor, mapsFor, suggestedTarget, estimateMinutes, shortNumber, captured: data.captured };
