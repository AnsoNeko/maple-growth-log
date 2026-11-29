const BASE = 'https://mxdc.dvg.cn';
const CAREER_SOURCE = BASE + '/career_skill_guide.php';

const careers = [
  { id: 'warrior', name: '战士', first: 10, npc: '1022000', map: '102000003', mentor: '武术教练' },
  { id: 'magician', name: '魔法师', first: 8, npc: '1032001', map: '101000003', mentor: '汉斯' },
  { id: 'archer', name: '弓箭手', first: 10, npc: '1012100', map: '100000201', mentor: '赫丽娜' },
  { id: 'thief', name: '飞侠', first: 10, npc: '1052001', map: '103000003', mentor: '达克鲁' },
  { id: 'pirate', name: '海盗', first: 10, npc: '1090000', map: '120000101', mentor: '凯琳' },
];

const stages = ['初心者', '一转', '二转', '三转'];
const trainingMaps = [
  '1020000', '104040000', '101040001', '105050000', '106000130', '105070001',
  '220030400', '211010000', '211041200', '211040500',
];

const trainingQuests = [
  { id: '1041', minLevel: 1, map: '1020000', npc: '12100', exp: 150, requiresStarted: ['1040'], task: '打倒 5 只木妖，收集 3 个树枝。' },
  { id: '1042', minLevel: 1, map: '1020000', npc: '12100', exp: 175, requires: ['1041'], task: '打倒 5 只红蜗牛。' },
  { id: '1043', minLevel: 1, map: '1020000', npc: '12100', exp: 200, requires: ['1042'], task: '打倒 3 只绿水灵，交付 1 个绿液球。' },
  { id: '2132', minLevel: 8, family: 'magician', stage: 1, map: '101000003', npc: '1032001', exp: 290, task: '找汉斯接取任务，打倒 8 只绿水灵。' },
  { id: '2136', minLevel: 10, family: 'archer', stage: 1, map: '100000201', npc: '1012100', exp: 590, task: '找赫丽娜接取任务，打倒 16 只绿水灵。' },
  { id: '2179', minLevel: 15, npc: '1092000', exp: 1300, task: '找唐云接取任务，分别打倒 30 只猪猪和漂漂猪。' },
];

function target(kind, id) {
  return { kind, id: String(id) };
}

const medals = {
  newcomer: {
    id: 'newcomer', title: '新手探险家 · 探索金银岛',
    sourceUrl: BASE + '/quest_info.php?id=29005',
    steps: [
      { id: 'visit-newcomer', title: '探索 20 处金银岛主要地区', note: '按游戏内的探索进度记录。资料页给出了总数。', count: 20, minLevel: 15, completedIfTask: '29005', ref: target('achievement', 29005) },
      { id: 'claim-newcomer', title: '完成并领取新手探险家', note: '到已确认出现的地点找勋章老人。', minLevel: 15, taskId: '29005', ref: target('npc', 9000040) },
    ],
  },
  sleepywood: {
    id: 'sleepywood', title: '林中之城探险家 · 探索迷宫',
    sourceUrl: BASE + '/quest_info.php?id=29014',
    steps: [
      { id: 'visit-sleepywood', title: '探索 10 处林中之城主要地区', note: '按游戏内的探索进度记录。资料页给出了总数。', count: 10, minLevel: 40, completedIfTask: '29014', ref: target('achievement', 29014) },
      { id: 'claim-sleepywood', title: '完成并领取林中之城探险家', note: '到已确认出现的地点找勋章老人。', minLevel: 40, taskId: '29014', ref: target('npc', 9000040) },
    ],
  },
};

const island = {
  id: 'island', title: '金银岛探险家 · 勋章路线', sourceUrl: BASE + '/quest_info.php?id=29015',
  steps: [
    ...medals.newcomer.steps,
    ...medals.sleepywood.steps,
    { id: 'claim-island', title: '领取金银岛探险家勋章', note: '达到 40 级并完成两项前置称号后，找勋章老人领取。', minLevel: 40, taskId: '29015', requires: ['29005', '29014'], ref: target('npc', 9000040) },
  ],
};

const slime = {
  id: 'slime-drop', title: '打绿水灵获取', sourceUrl: BASE + '/item_info.php?id=4000004',
  steps: [
    { id: 'slime-map', title: '前往射手训练场Ⅰ', note: '地图资料确认这里有 Lv.6 绿水灵。', ref: target('map', 104040000) },
    { id: 'slime-loot', title: '击败绿水灵并拾取绿液球', note: '来源记录每次掉落 1 个，资料中概率为 99.9999%。', ref: target('mob', 210100) },
  ],
};

const glove = [
  {
    id: 'glove-quest', title: '任务奖励 · 安德里亚的拜托',
    sourceUrl: BASE + '/quest_info.php?id=2031',
    steps: [
      { id: 'glove-2029', title: '完成防具店老板的拜托', note: '在废弃都市找内拉。准备绿蘑菇盖 ×50、蓝水灵大水珠 ×50、1,000 金币。', minLevel: 15, taskId: '2029', ref: target('quest', 2029) },
      { id: 'glove-2030', title: '完成休咪的拜托', note: '准备螺丝钉 ×5、木材 ×5。', minLevel: 15, taskId: '2030', requires: ['2029'], ref: target('quest', 2030) },
      { id: 'glove-2031-materials', title: '准备材料', note: '三眼章鱼触角 ×100、矿泉水 ×1。', minLevel: 15, requires: ['2030'], ref: target('quest', 2031) },
      { id: 'glove-2031', title: '交给内拉，核对奖励选项', note: '原站把工地手套列为多种手套奖励之一，领取时以游戏内选项为准。', minLevel: 15, requires: ['2030'], taskId: '2031', ref: target('npc', 1052103) },
    ],
  },
  {
    id: 'glove-drop', title: '击败蝙蝠获取',
    sourceUrl: BASE + '/mob_info.php?id=2300100',
    steps: [{ id: 'glove-bat', title: '查找蝙蝠的出现地图并刷取', note: '蝙蝠的资料页记载工地手套的掉落率为 0.06%。', ref: target('mob', 2300100) }],
  },
];

const bullets = {
  id: 'bullet-shop', title: '商店购买 · 明珠港杂货店',
  sourceUrl: BASE + '/item_info.php?id=2330000',
  steps: [
    { id: 'bullet-shop-map', title: '前往明珠港杂货店', ref: target('map', 104000002) },
    { id: 'bullet-purchase', title: '向米娜购买子弹', note: 'DVG 商店资料价格为 600 金币，实际售价以游戏内为准。', ref: target('npc', 1001100) },
  ],
};

const curatedOffers = {
  'achievement:29005': [medals.newcomer],
  'achievement:29014': [medals.sleepywood],
  'achievement:29015': [island],
  'equipment:1142112': [island],
  'equipment:1142127': [medals.newcomer],
  'equipment:1082002': glove,
  'item:4000004': [slime],
  'item:2330000': [bullets],
};

const featured = [
  target('npc', 12100), target('npc', 9000040), target('map', 104040000),
  target('item', 4000004), target('equipment', 1082002), target('achievement', 29015),
];

module.exports = { careers, stages, trainingMaps, trainingQuests, curatedOffers, featured, CAREER_SOURCE };
