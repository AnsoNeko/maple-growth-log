const { openReference, get, onlineEnabled, remote, routeUrl, present } = require('../../lib/catalog');
const {
  careers, stages, CAREER_SOURCE, readGrowth, saveGrowth, findCareer, expResult,
  formatDuration, completedTasks, blockReason, growthView,
} = require('../../lib/growth');
const ranking = require('../../lib/training-data');

Page({
  data: {
    careers: careers.map((career) => career.name), stages, careerIndex: -1,
    profile: {}, draft: {}, careerName: '', editing: false, formError: '',
    suggested: [], nodes: [], result: null, activeGoal: '', goals: [], plan: null,
    rows: [], completed: 0, goalBlock: '', nextStepId: '', hasProfile: false,
    recommended: [], trainingNote: '', trainingDate: '', loadingRanks: false, branchNames: [], branchIndex: 0,
    advanced: false, roleImage: '', goalLevel: null, showStage: false,
  },
  onShow() { this.refresh(); this.loadRankings(); },
  onUnload() { this._rankSequence = (this._rankSequence || 0) + 1; },
  refresh() {
    const book = readGrowth();
    const { profile, goals, activeGoal } = book;
    const view = growthView(book);
    const career = findCareer(profile);
    const target = profile.target || (profile.level ? ranking.suggestedTarget(profile.level, career?.first || 10) : '');
    const calculation = target ? expResult({ ...profile, target, hourly: '' }) : null;
    const sourceRows = this._rankKey === this.rankKey(profile) ? this._rankData : null;
    const recommended = ranking.mapsFor(profile, sourceRows).map((map) => ({
      ...map,
      eta: calculation && !calculation.error ? formatDuration(ranking.estimateMinutes(calculation.remaining, map.median)) : '',
    }));
    const result = calculation && !calculation.error ? {
      exp: calculation.remaining.toLocaleString('zh-CN'),
      reached: calculation.remaining === 0,
    } : null;
    const mentor = career && get('npc', career.npc);
    const trainingDate = sourceRows?.captured || ranking.captured;
    this.setData({
      profile, careerName: ranking.jobsFor(profile.family).find((job) => job.key === Number(profile.job))?.name || career?.name || '', activeGoal,
      goals, plan: view.goal || null, rows: view.progress.rows, completed: view.progress.done,
      nodes: view.nodes, suggested: view.suggested, goalBlock: view.goalBlock,
      nextStepId: view.next?.id || '', result, hasProfile: Boolean(profile.level),
      recommended, goalLevel: target, roleImage: mentor ? present(mentor).displayImage : '',
      showStage: profile.stageConfirmed !== false && Number(profile.stage) > 0,
      trainingDate: trainingDate ? new Date(trainingDate + 28800000).toISOString().slice(0, 10) : '',
      trainingNote: recommended.length
        ? (recommended[0].matching ? (profile.job ? '同职业' : '同职业方向') + '与等级段 · 枫记实测中位数' : '该职业样本不足 · 展示同等级段其他职业')
        : '该等级段暂无正式榜样本，可以查看下方任务和地图。',
    });
  },
  rankKey(profile) { return JSON.stringify(ranking.queryFor(profile)); },
  async loadRankings() {
    const args = ranking.queryFor(this.data.profile);
    if (!args || !onlineEnabled()) return;
    const key = this.rankKey(this.data.profile);
    const sequence = this._rankSequence = (this._rankSequence || 0) + 1;
    this.setData({ loadingRanks: true });
    try {
      const payload = await remote('training', args);
      if (sequence !== this._rankSequence || this.rankKey(this.data.profile) !== key) return;
      if (payload.rows?.length) { this._rankKey = key; this._rankData = payload; this.refresh(); }
    } catch {
      // The bundled leaderboard remains usable when the upstream is unavailable.
    } finally {
      if (sequence === this._rankSequence) this.setData({ loadingRanks: false });
    }
  },
  editProfile() {
    const draft = { ...this.data.profile };
    this.setData({
      editing: true, draft, formError: '', advanced: false,
      careerIndex: careers.findIndex((career) => career.id === draft.family),
    });
    this.setBranches(draft.family, draft.job);
  },
  cancel() { this.setData({ editing: false, formError: '' }); },
  selectCareer(event) {
    const index = Number(event.detail.value);
    this.setData({ careerIndex: index, 'draft.family': careers[index].id, 'draft.job': '', formError: '' });
    this.setBranches(careers[index].id);
  },
  setBranches(family, key) {
    this._branches = ranking.jobsFor(family);
    const selected = this._branches.findIndex((job) => job.key === Number(key));
    this.setData({ branchNames: ['按职业与等级自动选择', ...this._branches.map((job) => job.name)], branchIndex: selected + 1 });
  },
  selectBranch(event) {
    const index = Number(event.detail.value);
    const job = this._branches[index - 1];
    this.setData({ branchIndex: index, 'draft.job': job?.key || '', formError: '' });
  },
  toggleAdvanced() { this.setData({ advanced: !this.data.advanced }); },
  field(event) {
    const key = event.currentTarget.dataset.field;
    this.setData({ ['draft.' + key]: event.detail.value, formError: '' });
  },
  chooseMap() {
    wx.navigateTo({
      url: '/pages/map-picker/index',
      events: { chosen: (map) => this.setData({ 'draft.map': map, formError: '' }) },
    });
  },
  clearMap() { this.setData({ 'draft.map': null }); },
  saveProfile() {
    const profile = { ...this.data.draft };
    const career = findCareer(profile);
    if (!career) {
      this.setData({ formError: '请选择职业方向。' });
      return;
    }
    const level = Number(profile.level);
    const job = this._branches?.find((branch) => branch.key === Number(profile.job));
    const eligibleStage = level >= 70 ? 3 : level >= 30 ? 2 : level >= career.first ? 1 : 0;
    const previous = this.data.profile;
    const confirmedPrevious = previous.level && previous.family === profile.family && previous.stageConfirmed !== false &&
      !previous.job && Number(previous.stage) <= eligibleStage;
    profile.stage = job?.stage ?? (confirmedPrevious ? Number(previous.stage) : eligibleStage);
    profile.stageConfirmed = Boolean(job) || Boolean(confirmedPrevious);
    profile.hourly = '';
    if (!this.data.advanced && profile.level !== this.data.profile.level) {
      profile.exp = '';
      profile.target = '';
    }
    const validation = expResult({ ...profile, target: profile.target || profile.level });
    const expected = [1, career.first, 30, 70][profile.stage];
    const error = validation.error || (level < expected ? stages[profile.stage] + '至少需要 ' + expected + ' 级。' : '');
    if (error) {
      this.setData({ formError: error });
      return;
    }
    const data = readGrowth();
    data.profile = profile;
    if (saveGrowth(data)) {
      this.setData({ editing: false, formError: '' });
      this.refresh();
      this.loadRankings();
    }
  },
  selectGoal(event) {
    const data = readGrowth();
    data.activeGoal = event.currentTarget.dataset.key;
    if (saveGrowth(data)) this.refresh();
  },
  setProgress(event) {
    const book = readGrowth();
    const goal = book.goals.find((item) => item.key === book.activeGoal);
    const id = event.currentTarget.dataset.id;
    const step = goal?.steps.find((item) => item.id === id);
    if (!step) return;
    const target = step.count || 1;
    const done = completedTasks(book);
    if (step.completedIfTask && done.has(step.completedIfTask)) return;
    const current = goal.progress[id] || (step.taskId && done.has(step.taskId) ? target : 0);
    const raw = event.detail?.value;
    const next = step.count && raw !== undefined ? Number(raw) : current >= target ? 0 : target;
    if (!Number.isInteger(next) || next < 0 || next > target) {
      wx.showToast({ title: '请输入 0–' + target + ' 的整数', icon: 'none' });
      this.refresh();
      return;
    }
    if (next >= target && current < target) {
      const reason = blockReason(step, book.profile, done, book.started);
      if (reason && step.availability === 'closed') {
        wx.showToast({ title: '该任务未开放', icon: 'none' });
        this.refresh();
        return;
      }
    }
    if (next < target && step.taskId && done.has(step.taskId)) {
      book.tasks = book.tasks.filter((task) => task !== step.taskId);
      book.goals.forEach((entry) => {
        entry.steps.filter((candidate) => candidate.taskId === step.taskId).forEach((candidate) => {
          entry.progress[candidate.id] = 0;
        });
      });
    }
    goal.progress[id] = next;
    if (saveGrowth(book)) this.refresh();
  },
  removeGoal() {
    wx.showModal({
      title: '移除这个目标？', content: '任务完成记录仍可用于后续规划。', confirmText: '移除',
      success: (response) => {
        if (!response.confirm) return;
        const data = readGrowth();
        if (!data.activeGoal) return;
        data.tasks = Array.from(completedTasks(data));
        data.goals = data.goals.filter((goal) => goal.key !== data.activeGoal);
        data.activeGoal = data.goals[0]?.key || '';
        if (saveGrowth(data)) this.refresh();
      },
    });
  },
  openRecord: openReference,
  showSearch() { wx.switchTab({ url: '/pages/index/index' }); },
  copyCareer() { wx.setClipboardData({ data: CAREER_SOURCE }); },
  copyTraining() { wx.setClipboardData({ data: ranking.BOARD_URL }); },
  routeToMap(event) {
    const map = this.data.recommended.find((row) => row.id === event.currentTarget.dataset.id);
    if (map) wx.navigateTo({ url: routeUrl(map) });
  },
  showSuggestion(event) {
    const row = this.data.suggested.find((item) => item.id === event.currentTarget.dataset.id);
    if (!row) return;
    if (row.ref) {
      const entry = get(row.ref.kind, row.ref.id);
      wx.navigateTo({ url: '/pages/detail/index?kind=' + (entry?.kind || row.ref.kind) + '&id=' + row.ref.id });
    }
  },
});
