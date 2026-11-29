const { rows: experienceTable } = require('../data/experience');
const { careers, stages, trainingMaps, trainingQuests, curatedOffers, CAREER_SOURCE } = require('../data/guides');
const { get, keyOf } = require('./catalog');
const { levelMaps } = require('./atlas');

const STORAGE_KEY = 'maple-growth-book-v1';
const emptyProfile = {
  family: '', stage: 0, level: '', exp: '', target: '', hourly: '', map: null,
};

function readGrowth() {
  try {
    const data = wx.getStorageSync(STORAGE_KEY) || {};
    return {
      profile: { ...emptyProfile, ...data.profile },
      goals: Array.isArray(data.goals) ? data.goals : [],
      tasks: Array.isArray(data.tasks) ? data.tasks : [],
      started: Array.isArray(data.started) ? data.started : [],
      activeGoal: data.activeGoal || '',
    };
  } catch {
    return { profile: { ...emptyProfile }, goals: [], tasks: [], started: [], activeGoal: '' };
  }
}

function saveGrowth(data) {
  try {
    wx.setStorageSync(STORAGE_KEY, data);
    return true;
  } catch {
    wx.showToast({ title: '本机保存失败，请重试', icon: 'none' });
    return false;
  }
}

function findCareer(profile) {
  return careers.find((career) => career.id === profile.family);
}

function milestones(profile) {
  const career = findCareer(profile);
  if (!career) return [];
  return [career.first, 30, 70].map((level, index) => ({
    id: 'job-' + (index + 1), level, title: stages[index + 1],
    done: profile.stageConfirmed !== false && Number(profile.stage) > index,
    reached: Number(profile.level) >= level,
  }));
}

function expResult(profile) {
  const level = Number(profile.level);
  const target = Number(profile.target);
  const exp = Number(profile.exp || 0);
  const hourly = Number(profile.hourly || 0);
  if (!Number.isInteger(level) || level < 1 || level > 200) return { error: '当前等级须为 1–200 的整数。' };
  if (!Number.isInteger(target) || target < level || target > 200) return { error: '目标等级须在当前等级至 200 之间。' };
  const cap = experienceTable[level - 1] || 0;
  if (!Number.isSafeInteger(exp) || exp < 0 || (cap ? exp >= cap : exp !== 0)) {
    return { error: cap ? '本级经验须为 0–' + (cap - 1).toLocaleString('zh-CN') + ' 的整数。' : '200 级的本级经验填 0。' };
  }
  if (profile.hourly !== '' && (!Number.isFinite(hourly) || hourly <= 0)) return { error: '每小时经验须大于 0。' };
  if (target === level) return { remaining: 0, minutes: null };
  const remaining = experienceTable.slice(level - 1, target - 1).reduce((sum, value) => sum + value, 0) - exp;
  return { remaining, minutes: hourly > 0 ? Math.ceil(remaining / hourly * 60) : null };
}

function formatDuration(minutes) {
  if (minutes === null) return '';
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes % 1440 / 60);
  const rest = minutes % 60;
  return [days && days + ' 天', hours && hours + ' 小时', (rest || !minutes) && rest + ' 分钟'].filter(Boolean).join(' ');
}

function completedTasks(data) {
  const tasks = new Set(data.tasks);
  data.goals.forEach((goal) => goal.steps.forEach((step) => {
    if (step.taskId && stepDone(goal, step)) tasks.add(step.taskId);
  }));
  return tasks;
}

function stepDone(goal, step) {
  return (goal.progress?.[step.id] || 0) >= (step.count || 1);
}

function progressFor(goal, tasks) {
  if (!goal) return { rows: [], done: 0 };
  const rows = goal.steps.map((step) => {
    const implied = Boolean(step.completedIfTask && tasks.has(step.completedIfTask));
    const confirmed = implied || Boolean(step.taskId && tasks.has(step.taskId));
    return {
      ...step, implied,
      progress: confirmed ? step.count || 1 : goal.progress?.[step.id] || 0,
      checked: confirmed || stepDone(goal, step),
    };
  });
  return { rows, done: rows.filter((step) => step.checked).length };
}

function blockReason(step, profile, tasks, started = []) {
  if (step.availability === 'closed') return '资料标记为未开放。';
  if (step.availability === 'unknown') return '开放状态待确认，请在游戏内核对。';
  if (step.minLevel && Number(profile.level) < step.minLevel) {
    return '先升到 ' + step.minLevel + ' 级' + (profile.level ? '，还差 ' + (step.minLevel - Number(profile.level)) + ' 级。' : '。');
  }
  if (step.maxLevel && Number(profile.level) > step.maxLevel) return '接取等级上限为 ' + step.maxLevel + ' 级。';
  const pending = (step.requires || []).filter((id) => !tasks.has(id));
  if (pending.length) {
    return '先完成' + pending.map((id) => '「' + (get('quest', id)?.name || '任务 ' + id) + '」').join('、') + '。';
  }
  const notStarted = (step.requiresStarted || []).filter((id) => !started.includes(id) || tasks.has(id));
  if (notStarted.length) return '先接取' + notStarted.map((id) => '「' + (get('quest', id)?.name || '任务 ' + id) + '」').join('、') + '。';
  return '';
}

function training(profile) {
  const level = Number(profile.level);
  if (!Number.isInteger(level) || level < 1 || level > 200) return [];
  const known = trainingMaps.map((id) => {
    const record = get('map', id);
    if (!record) return null;
    const mobs = record.map.monsters.filter((mob) => Math.abs(mob.level - level) <= 5)
      .sort((a, b) => Math.abs(a.level - level) - Math.abs(b.level - level));
    if (!mobs.length) return null;
    return {
      id: 'grind-' + id, ref: { kind: 'map', id }, map: record.name, icon: 'map',
      title: '在' + record.name + '刷怪',
      detail: mobs.slice(0, 3).map((mob) => mob.name + ' Lv.' + mob.level).join(' · '),
      rank: Math.abs(mobs[0].level - level),
      nearby: profile.map?.id === id,
    };
  }).filter(Boolean).sort((a, b) => a.rank - b.rank || Number(b.nearby) - Number(a.nearby));
  if (known.length) return known;
  return levelMaps(level).map((map) => ({
    id: 'grind-' + map.id, ref: { kind: 'map', id: map.id }, map: map.name, icon: 'map',
    title: map.name, detail: '地图怪物 Lv.' + map.mapLevel.join('–') + ' · ' + map.region,
  }));
}

function growthView(data) {
  const { profile } = data;
  const tasks = completedTasks(data);
  const career = findCareer(profile);
  const nodes = milestones(profile);
  const goal = data.goals.find((entry) => entry.key === data.activeGoal);
  const progress = progressFor(goal, tasks);
  const next = progress.rows.find((step) => !step.checked);
  const goalBlock = next ? blockReason(next, profile, tasks, data.started) : '';
  const suggestions = [];
  if (next && !goalBlock) {
    suggestions.push({ id: 'goal-' + next.id, title: next.title, detail: next.note || goal.label, ref: next.ref, icon: 'goal' });
  }
  const job = nodes.find((node) => !node.done);
  if (job?.reached && profile.stageConfirmed !== false) {
    suggestions.push({
      id: job.id, title: '完成' + job.title,
      detail: job.level + ' 级已达成 · ' + (job.level === 70 ? '前往冰峰雪域长老公馆找对应职业长老。' :
        job.level <= 10 ? '找' + career.mentor + '办理转职。' : '找' + career.mentor + '确认转职地点与要求。'),
      ref: job.level === 70 ? { kind: 'map', id: '211000001' } : { kind: 'npc', id: career.npc }, icon: 'goal',
    });
  }
  const quests = trainingQuests.filter((quest) => {
    const record = get('quest', quest.id);
    return record && record.availability === 'open' && Number(profile.level) >= quest.minLevel &&
      Number(profile.level) <= Math.min(70, quest.minLevel + 12) &&
      (!record.maxLevel || Number(profile.level) <= record.maxLevel) &&
      (!['1041', '1042', '1043'].includes(quest.id) || Number(profile.stage) === 0) &&
      (!quest.family || profile.family === quest.family) &&
      (!quest.stage || Number(profile.stage) >= quest.stage) &&
      !tasks.has(quest.id) && (quest.requires || []).every((id) => tasks.has(id)) &&
      (quest.requiresStarted || []).every((id) => data.started.includes(id) && !tasks.has(id));
  }).sort((a, b) => Number(b.map === profile.map?.id) - Number(a.map === profile.map?.id) || b.exp - a.exp);
  quests.forEach((quest) => {
    if (suggestions.some((entry) => entry.ref?.id === quest.id && entry.ref?.kind === 'quest')) return;
    const record = get('quest', quest.id);
    const map = get('map', quest.map)?.name;
    const npc = get('npc', quest.npc)?.name;
    suggestions.push({
      id: quest.id, title: record.name, icon: 'quest',
      detail: [map || npc, quest.task, '+' + quest.exp + ' 经验'].filter(Boolean).join(' · '),
      ref: { kind: 'quest', id: quest.id },
    });
  });
  return { nodes, suggested: suggestions.concat(training(profile)).slice(0, 3), goal, progress, goalBlock, tasks, next };
}

function getOffers(record) {
  const curated = curatedOffers[keyOf(record)];
  if (curated) return curated;
  const sourceUrl = record.source?.url || '';
  const offers = [];
  const drops = ['item', 'equipment'].includes(record.kind)
    ? (record.drops || []).filter((drop) => !drop.questId).slice(0, 4) : [];
  drops.forEach((drop) => {
    const map = drop.maps?.[0];
    const steps = map ? [{ id: 'map', title: '前往' + map.name, ref: map }] : [];
    steps.push({
      id: 'loot', title: '击败' + drop.mob.name + '并拾取' + record.name,
      note: drop.chance ? '资料掉落率 ' + drop.chance : '掉落率未收录。', ref: drop.mob,
    });
    offers.push({ id: 'drop-' + drop.mob.id, title: drop.mob.name + ' · 怪物掉落', sourceUrl, steps });
  });
  (record.shops || []).slice(0, 3).forEach((shop) => offers.push({
    id: 'shop-' + shop.id, title: shop.name + ' · 商店购买', sourceUrl,
    steps: [{ id: 'shop', title: '向' + shop.name + '核对售价并购买', ref: shop }],
  }));
  (record.related || []).filter((link) => link.group === '任务奖励' && link.kind === 'quest')
    .slice(0, 4).forEach((link) => offers.push({
      id: 'reward-' + link.id, title: link.name + ' · 任务奖励', sourceUrl,
      steps: [{ id: 'reward', title: '查看任务条件与奖励选项', note: '前置、开放状态及领取方式以任务详情和游戏为准。', ref: link, taskId: link.id, availability: 'unknown' }],
    }));
  if (record.kind === 'quest' || record.kind === 'achievement') {
    const quest = trainingQuests.find((entry) => entry.id === record.id);
    const requirements = quest?.requires || record.requires || [];
    const requiresStarted = quest?.requiresStarted || record.requiresStarted || [];
    const npc = quest ? { kind: 'npc', id: quest.npc } : record.related?.find((entry) => entry.kind === 'npc');
    const map = quest?.map ? { kind: 'map', id: quest.map } : record.related?.find((entry) => entry.kind === 'map');
    const note = quest?.task || record.summary || (record.conditions || []).slice(0, 4).join(' · ');
    offers.push({
      id: 'quest-' + record.id, title: record.name + ' · 任务路线', sourceUrl,
      steps: [
        ...requirements.map((id) => ({ id: 'prereq-' + id, taskId: id, title: '完成前置 · ' + (get('quest', id)?.name || id), ref: { kind: 'quest', id } })),
        {
          id: 'complete', title: '完成' + record.name, note, minLevel: record.minLevel || quest?.minLevel, maxLevel: record.maxLevel,
          requires: requirements, requiresStarted, taskId: record.id, ref: map || npc || { kind: record.kind, id: record.id },
          availability: record.availability || 'unknown',
        },
      ],
    });
  }
  if (!offers.length && record.kind === 'map') {
    offers.push({ id: 'visit-' + record.id, title: '前往这张地图', sourceUrl,
      steps: [{ id: 'visit', title: '到达' + record.name, ref: { kind: 'map', id: record.id } }] });
  }
  return offers;
}

function makeGoal(record, offer) {
  return { ...offer, key: keyOf(record) + ':' + offer.id, label: record.name, progress: {} };
}

module.exports = {
  careers, stages, trainingQuests, CAREER_SOURCE, readGrowth, saveGrowth, findCareer, expResult,
  formatDuration, completedTasks, stepDone, progressFor, blockReason, growthView, getOffers, makeGoal, training,
};
