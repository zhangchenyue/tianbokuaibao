// Solo courses assembled from the official UGC static-part kit (see blocks.js).
//
// Levels are authored as a forward sequence rather than absolute coordinates: every chain part names
// the height you land on (`top`) and how far its near edge sits from the previous part's far edge
// (`gap`), and buildLevel() resolves those into world positions. That keeps a course valid when a
// section is inserted or a block is swapped, and it is what tools/validate-levels.mjs checks.
//
// Envelope of the player capsule (RADIUS 0.62, HEIGHT 1.95, jump velocity 8.4, gravity 23):
//   rise  <= 1.4   reach <= 4.2 while stepping up   reach <= 5.2 when falling
const REACH_RISE = 1.4;
const REACH_FLAT = 4.2;
const REACH_DROP = 5.2;

const series = (count, make) => Array.from({ length: count }, (_, index) => make(index));

export const LEVELS = [
  {
    id: 'meadow',
    name: '积木新手道',
    tier: 1,
    badge: '轻松入门',
    brief: '方块台阶与圆柱花阵，先把跳落练稳',
    // Every level is one stage. A map strings three of them together (竞速 → 积分 → 生存); a stage with no
    // `stage` field is a plain race, which is what the practice courses below are.
    stage: { kind: 'race' },
    map: 'blockland',
    start: [0, 8],
    finish: [0, -67.8],
    parts: [
      { tag: 'start', b: 'zjsmti', size: [13, 2, 11], at: [0, -2, 8], top: 0, walk: true, rails: true, label: '出发广场' },
      ...series(3, (i) => ({ b: 'fkuai', size: [2.4, 1, 2.4], top: 0, gap: i === 0 ? 2.4 : 0.8, walk: true, color: 'yellow', tag: `stone${i}` })),
      ...series(4, (i) => ({ b: 'fkuai', size: [1, 1, 2.4], tiles: 4, top: i + 1, gap: 0.6, walk: true, color: i % 2 ? 'teal' : 'mint', tag: `tread${i}` })),
      { tag: 'post1', b: 'zjsmti', size: [8, 1, 6], top: 4, gap: 0.4, walk: true, rails: true, color: 'pink', label: '第一哨站', checkpoint: 1 },
      { b: 'yhuan', size: [2.6, 0.5, 2.6], sameZ: true, shift: [2.4, 0, -1.4], color: 'yellow', bounce: { power: 14, push: -10 } },
      { tag: 'col1', b: 'yzhu', size: [3.4, 1.4, 3.4], top: 4.8, gap: 0.3, walk: true, color: 'coral' },
      { tag: 'col2', b: 'yzhu', size: [3.4, 1.4, 3.4], x: 2.4, top: 5.4, gap: 0.2, walk: true, color: 'blue' },
      { tag: 'col3', b: 'yzhu', size: [3.4, 1.4, 3.4], top: 6, gap: 0.2, walk: true, color: 'purple' },
      { b: 'yzhu', size: [3.4, 4, 3.4], sameZ: true, x: -2.8, top: 7, color: 'pink' },
      { tag: 'dome', b: 'kxbqiu', size: [4.4, 2.2, 4.4], top: 6.2, gap: 0.4, walk: true, color: 'pink' },
      { tag: 'hex', b: 'llzhu', size: [4, 1, 3.4], top: 5.6, gap: 0.4, walk: true, color: 'teal' },
      { tag: 'post2', b: 'zjsmti', size: [9, 1, 7], top: 4, gap: 0.5, walk: true, rails: true, color: 'yellow', label: '第二哨站', checkpoint: 2 },
      ...series(2, (i) => ({ b: 'sdi', size: [3, 3, 3], top: 3, gap: i === 0 ? 1.6 : 1, walk: true, color: 'mint', tag: `tile${i}` })),
      { tag: 'finish', b: 'zjsmti', size: [12, 2, 9], top: 2, gap: 0.6, walk: true, rails: true, color: 'teal', label: '彩虹终点' },
      { b: 'wjxing', size: [3, 3, 1], sameZ: true, shift: [-8.2, -1.6, 2.6], color: 'yellow' },
      { b: 'wjxing', size: [3, 3, 1], sameZ: true, shift: [8.2, -1.6, 2.6], color: 'yellow' },
      { b: 'axin', size: [2.6, 2.4, 1], sameZ: true, shift: [0, 0.6, -4.4], color: 'pink' },
    ],
    hazards: [],
    // Even the tutorial asks for one deliberate sidestep: the middle star hangs past a stair edge.
    stars: [
      { tag: 'stone0', shift: [0, 1.5, 0] },
      { tag: 'tread2', shift: [2.8, 0.8, 0], risk: '侧身跳' },
      { tag: 'dome', shift: [0, 0.9, 0] },
    ],
    signs: [
      { tag: 'stone0', text: '01  跳上方块', above: 3.4 },
      { tag: 'col1', text: '02  圆柱花阵', above: 4.2 },
      { tag: 'post2', text: '03  滚到终点', above: 3.6 },
    ],
    // Props to grab and throw sit beside the walking line, never on it, so the course stays readable.
    items: [
      { tag: 'start', shift: [-4.4, 0.55, -2.6], kind: 'box' },
      { tag: 'post1', shift: [2.8, 0.55, 2], kind: 'boost' },
      { tag: 'hex', shift: [-1.6, 0.55, 0], kind: 'spring' },
    ],
    // Mission board: clearing the course is always 1 star, every goal below is worth one more.
    missions: [
      { kind: 'stars', label: '收满关里的星星', hint: '3 颗都在台阶与圆顶边上' },
      { kind: 'falls', value: 0, label: '一次都不掉落', hint: '掉出赛道就要重来检查点' },
      { kind: 'items', value: 1, label: '用掉一件道具', hint: '道具摆在广场与哨站旁 · 抓起来再用' },
    ],
  },
  {
    id: 'shootout',
    name: '投篮小院',
    tier: 2,
    badge: '投球攒分',
    brief: '把皮球扔进高高低低的球筐，攒够分数就过关',
    stage: { kind: 'score', target: 8 },
    unlockAfter: 'meadow',
    map: 'blockland',
    start: [0, 8],
    finish: [0, -22],
    parts: [
      { tag: 'yard', b: 'zjsmti', size: [16, 2, 36], at: [0, -2, -6], top: 0, walk: true, rails: true, label: '投篮小院' },
      { tag: 'step1', b: 'zjsmti', size: [7, 1, 5], at: [0, -0.5, -10], top: 0.5, walk: true, color: 'mint' },
      { tag: 'step2', b: 'zjsmti', size: [7, 1, 5], at: [0, 0, -16.5], top: 1, walk: true, color: 'yellow' },
    ],
    // Ring heights are absolute. Each ring sits 2.1 above its own deck, which puts its sweet spot about four
    // metres in front — near the deck edge the child walks in from, so one stand-and-toss clears it.
    hoops: [
      { x: 0, z: -5, y: 2.1, r: 1.05, points: 1, color: 'teal' },
      { x: 0, z: -11.5, y: 2.6, r: 1, points: 2, color: 'yellow' },
      { x: 0, z: -18, y: 3.1, r: 0.95, points: 3, color: 'coral' },
    ],
    hazards: [],
    stars: [],
    signs: [],
    items: [
      { tag: 'yard', shift: [-2.5, 0.43, 12], kind: 'ball' },
      { tag: 'yard', shift: [-1.5, 0.43, 12], kind: 'ball' },
      { tag: 'yard', shift: [-0.5, 0.43, 12], kind: 'ball' },
      { tag: 'yard', shift: [0.5, 0.43, 12], kind: 'ball' },
      { tag: 'yard', shift: [1.5, 0.43, 12], kind: 'ball' },
      { tag: 'yard', shift: [2.5, 0.43, 12], kind: 'ball' },
    ],
    missions: [
      { kind: 'score', value: 12, label: '拿到 12 分', hint: '越远的筐分数越高' },
      { kind: 'falls', value: 0, label: '一次都不掉出院子', hint: '围栏之间别翻出去' },
    ],
  },
  {
    id: 'collapse',
    name: '糖掉下来了',
    tier: 2,
    badge: '地板塌陷',
    brief: '地板一波波塌下去再长回来，撑过 3 波就过关',
    stage: { kind: 'survive', waves: 3 },
    unlockAfter: 'shootout',
    map: 'blockland',
    start: [0, 10],
    finish: [0, -6],
    parts: [
      { tag: 'pad', b: 'zjsmti', size: [10, 2, 9], at: [0, -2, 9.5], top: 0, walk: true, rails: true, label: '站台' },
      // 5 × 3 official 掉落地块. Colour follows the checkerboard, so "the pink ones are going" is learnable.
      ...series(15, (i) => {
        const row = Math.floor(i / 5);
        const col = i % 5;
        return {
          b: 'diaoluo', size: [2.2, 0.5, 2.2], top: 0, walk: true, tile: true,
          color: (row + col) % 2 ? 'pink' : 'mint', tag: `t${i}`,
          x: (col - 2) * 2.35,
          ...(col === 0 ? { gap: 0.15 } : { sameZ: true }),
        };
      }),
    ],
    hazards: [],
    stars: [
      { tag: 't2', shift: [0, 0.9, 0], risk: '塌地中间' },
      { tag: 't6', shift: [0, 0.9, 0], risk: '第二排角落' },
      { tag: 't13', shift: [0, 0.9, 0], risk: '最后一排边上' },
    ],
    signs: [],
    items: [],
    missions: [
      { kind: 'stars', label: '收满关里的星星', hint: '3 颗都在塌下去的那块地上' },
      { kind: 'falls', value: 0, label: '一次都不掉落', hint: '看着颜色，地板要塌就先跳开' },
    ],
  },
  {
    id: 'oz_road',
    name: '黄砖路',
    tier: 2,
    badge: '林间竞速',
    brief: '沿黄砖绕过转杆与藤蔓，蘑菇上藏着高高的星星',
    stage: { kind: 'race' },
    unlockAfter: 'collapse',
    map: 'oz',
    start: [0, 8],
    finish: [0, -88.7],
    parts: [
      { tag: 'start', b: 'zjsmti', size: [13, 2, 11], at: [0, -2, 8], top: 0, walk: true, rails: true, color: 'yellow', label: '黄砖起点' },
      { tag: 'post1', b: 'zjsmti', size: [8, 1, 6], top: 0, gap: 0.5, walk: true, rails: true, color: 'cream', label: '转杆前哨', checkpoint: 1 },
      { tag: 'brick1', b: 'zjsmti', size: [6, 1, 6], x: -2, top: 0.2, gap: 0.6, walk: true, color: 'yellow' },
      { tag: 'brick2', b: 'zjsmti', size: [6, 1, 6], x: 2, top: 0.4, gap: 0.6, walk: true, color: 'amber' },
      { tag: 'brick3', b: 'zjsmti', size: [6, 1, 6], x: -2, top: 0.2, gap: 0.6, walk: true, color: 'yellow' },
      { tag: 'post2', b: 'zjsmti', size: [8, 1, 6], top: 0.2, gap: 0.6, walk: true, rails: true, color: 'cream', label: '藤蔓前哨', checkpoint: 2 },
      { tag: 'vine1', b: 'zjsmti', size: [6, 1, 7], x: 2, top: 0.4, gap: 0.6, walk: true, color: 'yellow' },
      { tag: 'vine2', b: 'zjsmti', size: [6, 1, 7], x: -2, top: 0.4, gap: 0.6, walk: true, color: 'amber' },
      { tag: 'vine3', b: 'zjsmti', size: [6, 1, 6], x: 2, top: 0.2, gap: 0.6, walk: true, color: 'yellow' },
      { tag: 'post3', b: 'zjsmti', size: [10, 1, 6], top: 0.2, gap: 0.6, walk: true, rails: true, color: 'cream', label: '花瓣前哨', checkpoint: 3 },
      { tag: 'belt', b: 'zjsmti', size: [6, 1, 10], x: -2, top: 0.2, gap: 0.6, walk: true, belt: -2.6, color: 'pink', label: '花瓣传送带' },
      // Matching depths keep the chain's forward edge unchanged; the narrow bypass spans the whole belt.
      { tag: 'bypass', b: 'zjsmti', size: [2.4, 1, 10], x: 2.6, sameZ: true, top: 0.2, walk: true, color: 'leaf', label: '林边小径' },
      { tag: 'glade', b: 'zjsmti', size: [10, 1, 7], top: 0.4, gap: 0.6, walk: true, color: 'yellow', label: '蘑菇空地' },
      { tag: 'last', b: 'zjsmti', size: [6, 1, 6], x: 2, top: 0.2, gap: 0.6, walk: true, color: 'yellow' },
      { tag: 'finish', b: 'zjsmti', size: [12, 2, 9], top: 0, gap: 0.6, walk: true, rails: true, color: 'forest', label: '翡翠城门' },
      // Optional side jump: 0.4 m clear of the glade, 0.7 m higher. Absolute placement cannot move the main route.
      { tag: 'mushroom', b: 'yzhu', skin: 'mushroom', size: [3, 0.7, 3], at: [6.9, 0.4, -74.5], top: 1.1, walk: true, color: 'pink', bounce: { power: 14, push: 0 } },
      { b: 'yzhu', size: [2.4, 6, 2.4], at: [-7.6, -0.6, -90.5], color: 'forest' },
      { b: 'yzhu', size: [2.4, 6, 2.4], at: [7.6, -0.6, -90.5], color: 'leaf' },
    ],
    hazards: [
      { kind: 'bar', between: ['brick1', 'brick2'], y: 1.1, arm: 3, thickness: [0.65, 1.2, 0.65], speed: 0.85, color: 'wood', tip: '等树枝转开，再跳到下一段黄砖' },
      { kind: 'bar', between: ['brick2', 'brick3'], y: 1.1, arm: 3, thickness: [0.65, 1.2, 0.65], speed: -0.95, color: 'amber', tip: '第二根树枝反着转，先站稳再走' },
      { kind: 'pendulum', between: ['vine1', 'vine2'], y: 6.9, length: 5.6, radius: 1.05, speed: 1, phase: 0.3, part: 'qti', color: 'leaf', tip: '藤蔓荡到旁边时再向前' },
      { kind: 'pendulum', between: ['vine2', 'vine3'], y: 6.9, length: 5.6, radius: 1.05, speed: 1, phase: 2.4, part: 'qti', color: 'forest', tip: '看准第二条藤蔓，别急着连跳' },
    ],
    stars: [
      { tag: 'brick2', shift: [3.25, 0.9, 0], risk: '黄砖外沿' },
      { tag: 'belt', shift: [-2.8, 1.2, 0], risk: '花瓣带边缘' },
      { tag: 'mushroom', shift: [0, 3.9, 0], risk: '蘑菇上空' },
    ],
    signs: [
      { tag: 'post1', text: '01  黄砖转杆', above: 3.4 },
      { tag: 'post2', text: '02  藤蔓秋千', above: 3.4 },
      { tag: 'post3', text: '03  花瓣带 · 右侧可绕行', above: 3.4 },
      { tag: 'glade', text: '右侧蘑菇 · 弹起摘星', above: 3.4 },
    ],
    items: [],
    missions: [
      { kind: 'stars', label: '收满关里的星星', hint: '黄砖外沿 · 花瓣带边 · 蘑菇上空' },
      { kind: 'falls', value: 0, label: '一次都不掉落', hint: '转杆与藤蔓前都有检查点，花瓣带可绕行' },
    ],
  },
  {
    id: 'oz_apples',
    name: '金苹果篮',
    tier: 2,
    badge: '果园投篮',
    brief: '把金苹果送进伙伴的篮子，攒够 10 分就过关',
    stage: { kind: 'score', target: 10 },
    unlockAfter: 'oz_road',
    map: 'oz',
    start: [0, 8],
    finish: [0, -22],
    parts: [
      { tag: 'yard', b: 'zjsmti', size: [16, 2, 36], at: [0, -2, -6], top: 0, walk: true, rails: true, color: 'leaf', label: '金苹果果园' },
      { tag: 'step1', b: 'zjsmti', size: [7, 1, 5], at: [0, -0.5, -10], top: 0.5, walk: true, color: 'wood' },
      { tag: 'step2', b: 'zjsmti', size: [7, 1, 5], at: [0, 0, -16.5], top: 1, walk: true, color: 'amber' },
    ],
    hoops: [
      { x: 0, z: -5, y: 2.1, r: 1.05, points: 1, color: 'wood', label: '稻草人', skin: 'basket' },
      { x: 0, z: -11.5, y: 2.6, r: 1, points: 2, color: 'cream', label: '铁皮人', skin: 'basket' },
      { x: 0, z: -18, y: 3.1, r: 0.95, points: 3, color: 'amber', label: '狮子', skin: 'basket' },
    ],
    hazards: [],
    stars: [],
    signs: [{ tag: 'yard', text: 'E 抓起苹果 · F 投进伙伴的篮子', above: 3.6 }],
    items: series(8, (i) => ({ tag: 'yard', shift: [i - 3.5, 0.43, 12], kind: 'apple' })),
    missions: [
      { kind: 'score', value: 14, label: '拿到 14 分', hint: '稻草人 1 分 · 铁皮人 2 分 · 狮子 3 分；过关后可继续投' },
      { kind: 'falls', value: 0, label: '一次都不掉出果园', hint: '沿着矮台阶走，别翻过果园围栏' },
    ],
  },
  {
    id: 'oz_storm',
    name: '稻草风暴',
    tier: 2,
    badge: '木桥生存',
    brief: '看准琥珀色木板的预警，撑过 3 波风暴',
    stage: {
      kind: 'survive', waves: 3,
      // Indices follow parts.filter(part => part.tile): six inner planks, then twelve outer planks.
      patterns: [[6, 8, 10, 12, 14, 16], [0, 2, 4], [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]],
    },
    unlockAfter: 'oz_apples',
    map: 'oz',
    start: [0, -2],
    finish: [0, -15],
    parts: [
      { tag: 'pad', b: 'zjsmti', size: [6, 2, 6], at: [0, -2, -2], top: 0, walk: true, color: 'wood', label: '风暴树台' },
      ...series(18, (i) => {
        const inner = i < 6;
        const index = inner ? i : i - 6;
        const angle = index * Math.PI * 2 / (inner ? 6 : 12);
        const radius = inner ? 5.5 : 9.5;
        return {
          tag: `plank${i}`, b: 'zjsmti', size: [3.4, 0.6, 3.4], top: 0, walk: true, tile: true,
          at: [Math.sin(angle) * radius, -0.6, -2 - Math.cos(angle) * radius],
          color: index % 2 === 0 ? 'amber' : 'wood',
        };
      }),
      // The first cap rests on the center deck; the second is a separate safe perch beyond the outer ring.
      { tag: 'mushroomCenter', b: 'yzhu', skin: 'mushroom', size: [3, 0.7, 3], at: [-1.3, 0, -0.7], top: 0.7, walk: true, color: 'pink', bounce: { power: 14, push: 0 } },
      { tag: 'mushroomEdge', b: 'yzhu', skin: 'mushroom', size: [3, 0.7, 3], at: [0, 0, -15.2], top: 0.7, walk: true, color: 'pink', bounce: { power: 14, push: 0 } },
    ],
    hazards: [],
    stars: [
      { tag: 'plank0', shift: [0, 0.9, 0], risk: '内圈琥珀木板' },
      { tag: 'plank8', shift: [0, 0.9, 0], risk: '外圈迎风木板' },
      { tag: 'plank16', shift: [0, 0.9, 0], risk: '外圈远端木板' },
    ],
    signs: [{ tag: 'pad', text: '外圈间隔 → 内圈间隔 → 整圈外环', above: 3.8 }],
    items: [],
    missions: [
      { kind: 'stars', label: '收满关里的星星', hint: '3 颗都在会塌落的木板上，摘完回树台' },
      { kind: 'falls', value: 0, label: '一次都不掉落', hint: '先看木板预警，再跳回树台或安全木板' },
    ],
  },
  {
    id: 'gear',
    name: '齿轮乐园',
    tier: 2,
    badge: '节奏挑战',
    unlockAfter: 'meadow',
    brief: '转台、传送带与摆锤，节奏要踩准',
    start: [0, 8],
    finish: [0, -95],
    parts: [
      { tag: 'start', b: 'zjsmti', size: [13, 2, 11], at: [0, -2, 8], top: 0, walk: true, rails: true, label: '出发广场' },
      { tag: 'disc', b: 'yhuan', size: [7, 1.2, 7], top: 0, gap: 2, walk: true, turn: 0.55, color: 'purple', label: '转转圆盘' },
      ...series(3, (i) => ({ b: 'fkuai', size: [2, 1, 2], top: 0, gap: i === 0 ? 1.6 : 0.8, walk: true, color: 'yellow', tag: `step${i}` })),
      { tag: 'belt', b: 'zjsmti', size: [12, 1, 9], top: 0, gap: 0.7, walk: true, rails: true, belt: -2.6, color: 'blue', label: '逆风传送带', checkpoint: 1 },
      { b: 'zfpian', size: [1.2, 3.4, 2], sameZ: true, shift: [-5.8, 0, 0], color: 'coral' },
      { b: 'zfpian', size: [1.2, 3.4, 2], sameZ: true, shift: [5.8, 0, 0], color: 'coral' },
      { tag: 'hex1', b: 'llzhu', size: [4, 1.4, 3.6], top: 1.2, gap: 0.8, walk: true, color: 'teal' },
      { tag: 'hex2', b: 'llzhu', size: [4, 1.4, 3.6], top: 2.4, gap: 0.9, walk: true, color: 'blue' },
      { tag: 'ferry', b: 'llzhu', size: [4.2, 1.2, 4.2], top: 3.6, gap: 2.1, walk: true, color: 'pink', move: { axis: 'x', span: 5.4, speed: 0.55, phase: 0.4 }, label: '云朵摆渡' },
      { tag: 'post2', b: 'zjsmti', size: [9, 1.2, 8], top: 3.6, gap: 1, walk: true, rails: true, color: 'yellow', label: '补给台', checkpoint: 2 },
      { tag: 'domeL', b: 'kxbqiu', size: [4.4, 2.2, 4.4], x: -5, top: 3.4, gap: 0.9, walk: true, color: 'coral' },
      { tag: 'domeR', b: 'kxbqiu', size: [4.4, 2.2, 4.4], x: 5, sameZ: true, top: 3.4, walk: true, color: 'coral' },
      { tag: 'high', b: 'zjsmti', size: [7, 1, 6], top: 4, gap: 0.9, walk: true, rails: true, color: 'purple', label: '高台' },
      ...series(2, (i) => ({ b: 'byzhu', size: [3.4, 1, 1.8], top: 4, gap: i === 0 ? 0.7 : 0.7, walk: true, belt: 3.4, color: 'mint', tag: `fast${i}` })),
      { tag: 'post3', b: 'zjsmti', size: [10, 1, 7], top: 4.4, gap: 1.1, walk: true, rails: true, color: 'pink', label: '第三哨站', checkpoint: 3 },
      { tag: 'frustum', b: 'ytai', size: [4, 2.4, 4], top: 4.4, gap: 1, walk: true, color: 'coral' },
      { tag: 'ring', b: 'sfzyyhuan', size: [8, 1.6, 8], top: 4.4, gap: 0.7, walk: true, turn: -0.8, color: 'teal', label: '巨环转盘' },
      { tag: 'finish', b: 'zjsmti', size: [12, 2, 9], top: 4.4, gap: 0.6, walk: true, rails: true, color: 'yellow', label: '彩虹终点' },
      { b: 'wjxing', size: [3, 3, 1], sameZ: true, shift: [-8.2, -1.6, 2.6], color: 'coral' },
      { b: 'wjxing', size: [3, 3, 1], sameZ: true, shift: [8.2, -1.6, 2.6], color: 'coral' },
    ],
    hazards: [
      { kind: 'bar', between: ['disc', 'step0'], y: 1.0, arm: 3.8, thickness: [0.7, 1.5, 0.7], speed: 0.85, color: 'coral', tip: '转转门要等它让开' },
      { kind: 'pendulum', between: ['hex2', 'ferry'], y: 10.4, length: 6.2, radius: 1.3, speed: 1.05, phase: 0.9, part: 'qti', color: 'blue', tip: '摆锤荡到对面时再向前' },
      { kind: 'bar', between: ['fast1', 'post3'], y: 5.0, arm: 3.6, thickness: [0.7, 1.4, 0.7], speed: -1.15, color: 'pink', tip: '这道门转得更快' },
    ],
    stars: [
      { tag: 'disc', shift: [3.1, 0.7, 0], risk: '圆盘边缘' },
      { tag: 'belt', shift: [-6.1, 1.5, 0], risk: '逆风外侧' },
      { tag: 'ring', shift: [0, 1.1, 0], risk: '转盘中心' },
    ],
    signs: [
      { tag: 'disc', text: '01  转转圆盘', above: 3.2 },
      { tag: 'ferry', text: '02  摆渡时机', above: 3.4 },
      { tag: 'ring', text: '03  巨环转盘', above: 3.4 },
    ],
    items: [
      { tag: 'belt', shift: [4.8, 0.55, 2.6], kind: 'box' },
      { tag: 'post2', shift: [-3.4, 0.55, 2.4], kind: 'portal' },
      { tag: 'high', shift: [2.6, 0.55, 1.8], kind: 'rope' },
    ],
    missions: [
      { kind: 'stars', label: '收满关里的星星', hint: '3 颗分别在圆盘外沿 · 逆风外侧 · 巨环中心' },
      { kind: 'rolls', value: 0, label: '全程不用滚动', hint: '只用走的通过转台和传送带' },
    ],
  },
  {
    id: 'sky',
    name: '天空竞技场',
    tier: 3,
    badge: '高手竞技场',
    unlockAfter: 'gear',
    brief: '窄梁、落石与滚球，星星都长在危险边上',
    start: [0, 8],
    finish: [0, -108],
    parts: [
      { tag: 'start', b: 'zjsmti', size: [12, 2, 10], at: [0, -2, 8], top: 0, walk: true, rails: true, label: '出发广场' },
      { tag: 'disc', b: 'yhuan', size: [6, 1.2, 6], top: 0, gap: 1.8, walk: true, turn: 1.1, color: 'purple', label: '快转圆盘' },
      ...series(4, (i) => ({ b: 'fkuai', size: [1.6, 0.8, 3.4], top: 0.4 + i * 0.4, gap: i === 0 ? 1.4 : 1.3, walk: true, color: 'teal', tag: `beam${i}` })),
      { tag: 'ferry1', b: 'llzhu', size: [3.4, 1, 3], top: 2, gap: 1.6, walk: true, color: 'yellow', move: { axis: 'x', span: 3.2, speed: 0.7 } },
      { tag: 'post1', b: 'zjsmti', size: [7, 1, 6], top: 2.4, gap: 0.6, walk: true, rails: true, color: 'pink', label: '第一哨站', checkpoint: 1 },
      { tag: 'slide', b: 'txtai', size: [3.6, 2.6, 3.6], top: 3.4, gap: 0.7, walk: true, color: 'coral' },
      ...series(2, (i) => ({ b: 'fkuai', size: [1.6, 0.8, 3.4], top: 4, gap: i === 0 ? 1.1 : 1.3, walk: true, color: 'blue', move: { axis: 'x', span: 4.6, speed: 0.9, phase: i * 2.2 }, tag: `ferry${i + 2}` })),
      { tag: 'post2', b: 'zjsmti', size: [8, 1, 7], top: 4.2, gap: 1.3, walk: true, rails: true, color: 'yellow', label: '补给台', checkpoint: 2 },
      ...series(3, (i) => ({ b: 'byzhu', size: [3.6, 1, 2], top: 4.2, gap: i === 0 ? 0.9 : 0.7, walk: true, belt: -4.2, color: 'mint', tag: `back${i}` })),
      { tag: 'post3', b: 'zjsmti', size: [7, 1, 6], top: 3.6, gap: 0.9, walk: true, rails: true, color: 'purple', label: '第二哨站', checkpoint: 3 },
      { tag: 'domeL', b: 'kxbqiu', size: [4, 2, 4], x: -3.6, top: 4.8, gap: 0.9, walk: true, color: 'coral' },
      { tag: 'domeR', b: 'kxbqiu', size: [4, 2, 4], x: 3.6, sameZ: true, top: 4.8, walk: true, color: 'coral' },
      { tag: 'frustum', b: 'ytai', size: [3.6, 2.2, 3.6], top: 5.4, gap: 1, walk: true, color: 'blue' },
      { tag: 'square', b: 'sfzyfyhuan', size: [7.5, 1.4, 7.5], top: 6.2, gap: 0.8, walk: true, turn: 1.35, color: 'teal', label: '方环转盘' },
      ...series(3, (i) => ({ b: 'fkuai', size: [1.8, 0.8, 3], top: 6.8 + i * 0.4, gap: 1.3, walk: true, color: 'pink', tag: `last${i}` })),
      { tag: 'finish', b: 'zjsmti', size: [11, 2, 9], top: 8, gap: 0.7, walk: true, rails: true, color: 'yellow', label: '彩虹终点' },
      { b: 'wjxing', size: [3, 3, 1], sameZ: true, shift: [-7.8, -1.6, 2.4], color: 'coral' },
      { b: 'wjxing', size: [3, 3, 1], sameZ: true, shift: [7.8, -1.6, 2.4], color: 'coral' },
      { b: 'axin', size: [2.6, 2.4, 1], sameZ: true, shift: [0, 0.6, -4.2], color: 'pink' },
    ],
    hazards: [
      { kind: 'bar', between: ['disc', 'beam0'], y: 1.2, arm: 3.4, thickness: [0.8, 1.6, 0.8], speed: 1.5, color: 'coral', tip: '这道门要贴着边绕' },
      { kind: 'roller', between: ['ferry1', 'post1'], y: 3.6, radius: 1.4, axis: 'x', from: -5.2, to: 5.2, speed: 0.42, part: 'qti', color: 'coral', tip: '滚球横穿窄梁，等它过去' },
      { kind: 'crusher', between: ['slide', 'ferry2'], y: 8.6, size: [3.2, 1.6, 3.2], span: 4.6, speed: 1.25, part: 'llzhu', color: 'blue', tip: '落石压下来之前冲过去' },
      { kind: 'pendulum', between: ['back0', 'back1'], y: 11.6, length: 6.4, radius: 1.4, speed: 1.35, phase: 0.4, part: 'qti', color: 'purple', tip: '摆锤压着传送带，节奏要记牢' },
      { kind: 'pendulum', between: ['back1', 'back2'], y: 11.6, length: 6.4, radius: 1.4, speed: 1.35, phase: 2.5, part: 'qti', color: 'pink', tip: '这两个摆锤是反着摆的' },
      { kind: 'roller', between: ['frustum', 'square'], y: 7.6, radius: 1.2, axis: 'x', from: -4.4, to: 4.4, speed: 0.62, part: 'bqiu', color: 'yellow', tip: '方环上的球会滚过来' },
    ],
    stars: [
      { tag: 'disc', shift: [2.7, 0.8, 0], risk: '快转圆盘外沿' },
      { tag: 'ferry2', shift: [0, 1.7, 0], risk: '摆渡梁之间' },
      { tag: 'post3', shift: [-3.9, 0.9, 0], risk: '哨站边缘' },
      { tag: 'square', shift: [0, 1.2, 0], risk: '方环中心' },
    ],
    signs: [
      { tag: 'beam0', text: '01  独木窄梁', above: 2.8 },
      { tag: 'slide', text: '02  落石与滚球', above: 3.4 },
      { tag: 'back0', text: '03  反向传送带', above: 3.6 },
    ],
    items: [
      { tag: 'post1', shift: [2.8, 0.55, 1.8], kind: 'boost' },
      { tag: 'post2', shift: [-3.2, 0.55, 2.2], kind: 'portal' },
      { tag: 'frustum', shift: [0, 0.55, 0], kind: 'spring' },
    ],
    missions: [
      { kind: 'stars', label: '收满关里的星星', hint: '4 颗分别压在快转盘 · 摆渡梁 · 哨站边缘 · 方环中心' },
      { kind: 'falls', value: 0, label: '一次都不掉落', hint: '窄梁 · 落石 · 摆锤全程不落地' },
    ],
  },
  {
    // The reward for clearing 蛋仔岛 should not be another race, so the 密道 opens onto a cluster of floating
    // islands instead: no finish line, no checkpoints, five cloud coins and one star hidden on the highest
    // deck. `open` skips the chain chevrons; every part is placed absolutely and every hop stays inside the
    // usual reach envelope (rise ≤ 1.4, gap ≤ 4.2), which tools/validate-levels.mjs now checks undirected.
    id: 'hideout',
    name: '密道云廊',
    tier: 4,
    badge: '隐藏关卡',
    brief: '云海浮岛随便逛 · 收齐 5 枚云币和 1 颗星星就通关',
    hidden: true,
    open: true,
    stage: { kind: 'explore' },
    start: [0, 6],
    parts: [
      { tag: 'start', b: 'zjsmti', size: [10, 2, 8], at: [0, -2, 6], walk: true, rails: true, label: '云海入口' },
      { tag: 'i0', b: 'zjsmti', size: [4, 1.2, 4], at: [0, -1.2, -1.2], walk: true, color: 'mint', label: '薄荷浮岛' },
      { tag: 'i1', b: 'zjsmti', size: [4, 1.2, 4], at: [6.4, -0.2, -5], walk: true, color: 'teal', label: '青瓷浮岛' },
      { tag: 'i2', b: 'zjsmti', size: [4, 1.2, 4], at: [7, 0.8, -10.6], walk: true, color: 'purple', label: '紫藤浮岛' },
      { tag: 'i3', b: 'zjsmti', size: [4, 1.2, 4], at: [0, 0, -14.6], walk: true, color: 'coral', label: '珊瑚浮岛' },
      { tag: 'i4', b: 'zjsmti', size: [4, 1.2, 4], at: [-7, 0.8, -10.6], walk: true, color: 'blue', label: '晴空浮岛' },
      { tag: 'i5', b: 'zjsmti', size: [4, 1.2, 4], at: [-6.4, -0.2, -5], walk: true, color: 'pink', label: '蜜桃浮岛' },
      { tag: 't1', b: 'zjsmti', size: [3, 0.8, 3], at: [0, 1.6, -19.6], walk: true, color: 'cream', label: '云阶' },
      { tag: 't2', b: 'zjsmti', size: [3, 0.8, 3], at: [0, 2.6, -23.6], walk: true, color: 'yellow', label: '云阶顶' },
      { tag: 'tower', b: 'zjsmti', size: [5, 1, 5], at: [0, 3.2, -28], walk: true, color: 'cream', label: '许愿高台' },
      { b: 'wjxing', size: [3, 3, 1], sameZ: true, shift: [-7.4, -1.6, 2.2], color: 'yellow' },
      { b: 'wjxing', size: [3, 3, 1], sameZ: true, shift: [7.4, -1.6, 2.2], color: 'yellow' },
      { b: 'axin', size: [2.6, 2.4, 1], sameZ: true, shift: [0, 0.6, -4], color: 'coral' },
    ],
    hazards: [],
    stars: [
      { tag: 'i1', shift: [0, 1.2, 0], coin: true, risk: '青瓷浮岛中间' },
      { tag: 'i2', shift: [0, 1.2, 0], coin: true, risk: '紫藤浮岛中间' },
      { tag: 'i4', shift: [0, 1.2, 0], coin: true, risk: '晴空浮岛中间' },
      { tag: 'i5', shift: [0, 1.2, 0], coin: true, risk: '蜜桃浮岛中间' },
      { tag: 't2', shift: [0, 1.2, 0], coin: true, risk: '云阶顶中间' },
      { tag: 'tower', shift: [0, 1.35, 0], risk: '最高许愿台的星星' },
    ],
    signs: [
      { tag: 'i0', text: '浮岛之间慢慢跳 · 没有终点', above: 2.8 },
      { tag: 'i4', text: '掉下浮岛也不怕 · 回到出发点', above: 2.6 },
      { tag: 't1', text: '云阶上去 · 高台藏着大星星', above: 2.4 },
    ],
    items: [
      { tag: 'start', shift: [-3, 0.55, 1.5], kind: 'box' },
      { tag: 'i2', shift: [1, 0.55, 0.6], kind: 'spring' },
    ],
    missions: [
      { kind: 'items', value: 1, label: '用掉一件道具', hint: '入口和紫藤浮岛上各摆着一件' },
      { kind: 'rolls', value: 0, label: '慢慢逛 · 不滚动', hint: '这里没有追兵，走和跳就够了' },
    ],
  },
];

// 蛋仔岛 is the free-roam layer under every course. Its skin is baked into island-backdrop.glb, so island
// content is authored against the runtime height field (`islandTopAt`) rather than absolute y: a coin names
// an x/z and stands on whatever surface is there, which keeps it correct if the backdrop is ever re-extracted.
// The five spots pull in four different directions from the start plaza, and the tower is the one that has to
// be climbed. Heights of the tower itself are absolute because those decks are our own platforms.
export const ISLAND = {
  // The two map coins only stand on the island while a course of their map is loaded, so each map's falls
  // land in a street that has its own treasure to find.
  coins: [
    { id: 'arch', name: '拱门边的蛋仔币', at: [10, 2], hint: '就在出发广场脚下' },
    { id: 'ladder', name: '云梯口的蛋仔币', at: [-9.5, 12], hint: '爬云梯的第一层平台上' },
    { id: 'west', name: '西街的蛋仔币', at: [-24, 6], hint: '广场西边那条街' },
    { id: 'street', name: '长街尽头的蛋仔币', at: [0, -80], hint: '沿着大街一直走到头' },
    { id: 'tower', name: '云梯塔的蛋仔币', at: [12, -27], on: 'tower', hint: '塔顶 · 要用弹簧跳上来' },
    { id: 'candy', name: '糖果街的蛋仔币', at: [12, 4], map: 'blockland', hint: '玩积木乐园时，回广场东边找' },
    { id: 'glade', name: '蘑菇巷的蛋仔币', at: [4, -80], map: 'oz', hint: '玩绿野仙踪时，去长街尽头找' },
  ],
  door: [-16, 0],
  // Free-play yard on the flat street around the direct-entry spot (6, -14): loose crates and balls to pick
  // up, and two can stacks 5–7 m out, which is about where a standing throw comes down.
  props: [
    { at: [0, -14], kind: 'box' }, { at: [3, -16.5], kind: 'ball' }, { at: [9, -16], kind: 'box' },
    { at: [11, -13.5], kind: 'ball' }, { at: [-3, -15], kind: 'ball' }, { at: [6, -17.5], kind: 'box' },
    { at: [-5, -17], kind: 'box' }, { at: [8, -12.5], kind: 'ball' },
  ],
  cans: [[6, -20.5], [0, -19.5]],
  tower: {
    // A ladder, not a scatter: every rung is wide in x and close in z so a plain jump that drifts a metre
    // still lands on it, and every rise sits inside the envelope (rise ≤ 1.4, reach ≤ 4.2). The spring only
    // has to reach the first rung; the rest is ordinary platforming.
    spring: { at: [12, -10], power: 30 },
    pads: [
      { at: [12, -14.6], top: -15.0, color: 'teal' },
      { at: [12, -18.0], top: -13.8, color: 'pink' },
      { at: [12, -21.4], top: -13.2, color: 'teal' },
    ],
    deck: { at: [12, -25.6], size: [8, 1, 6], top: -12.6 },
  },
};

const paletteOf = (part) => part.color || (part.walk ? 'white' : 'cream');

// Resolves `top` / `gap` / `sameZ` / `shift` authoring into world placements, and turns the named
// `tag` / `between` references used by stars, hazards, items and signs into coordinates.
export function buildLevel(level) {
  const byTag = new Map();
  const parts = [];
  let edge = level.start[1];
  let anchor = null;
  for (const raw of level.parts) {
    const [w, h, d] = raw.size;
    const tiles = raw.tiles || 1;
    const span = tiles * w;
    const top = raw.top ?? (anchor ? anchor.top : 0);
    let x;
    let z;
    let base;
    if (raw.sameZ && anchor) {
      x = (raw.x ?? anchor.x) + (raw.shift ? raw.shift[0] : 0);
      z = anchor.z + (raw.shift ? raw.shift[2] : 0);
      base = raw.top !== undefined ? raw.top - h : anchor.top + (raw.shift ? raw.shift[1] : 0);
    } else if (raw.at) {
      [x, base, z] = raw.at;
      x = raw.x ?? x;
    } else {
      const gap = raw.gap ?? 0.8;
      z = edge - gap - d / 2;
      base = top - h;
      x = raw.x ?? 0;
    }
    if (raw.walk) edge = z - d / 2;
    const part = {
      ...raw,
      x,
      z,
      base,
      top: base + h,
      w: span,
      d,
      tiles,
      color: paletteOf(raw),
    };
    parts.push(part);
    anchor = part;
    if (raw.tag) byTag.set(raw.tag, part);
  }

  const middle = (a, b) => {
    const from = byTag.get(a);
    const to = byTag.get(b);
    if (!from || !to) throw new Error(`${level.id}: hazard references unknown tag (${a}, ${b})`);
    return (from.z - from.d / 2 + to.z + to.d / 2) / 2;
  };

  const stars = level.stars.map((star) => {
    const at = byTag.get(star.tag);
    const [dx, dy, dz] = star.shift;
    return { tag: star.tag, x: at.x + dx, y: at.top + dy, z: at.z + dz, risk: star.risk || null, coin: Boolean(star.coin) };
  });

  const hazards = level.hazards.map((hazard) => ({
    ...hazard,
    x: hazard.x ?? 0,
    z: middle(hazard.between[0], hazard.between[1]),
  }));

  const signs = level.signs.map((sign) => {
    const at = byTag.get(sign.tag);
    return { x: at.x, y: at.top + sign.above, z: at.z, text: sign.text };
  });

  const items = level.items.map((item) => {
    const at = byTag.get(item.tag);
    const [dx, dy, dz] = item.shift;
    return { kind: item.kind, tag: item.tag, x: at.x + dx, y: at.top + dy, z: at.z + dz };
  });

  const checkpoints = parts.filter((part) => part.checkpoint).sort((a, b) => a.checkpoint - b.checkpoint);
  return { ...level, parts, stars, hazards, signs, items, checkpoints, edge };
}

export const COMPILED = LEVELS.map(buildLevel);
export const LEVEL_COUNT = LEVELS.length;

// A map is one theme played as three stages in a row. Only the race stage has a finish line; the score and
// survival stages are won by the rule in their `stage` descriptor (see js/game.js), so they carry no finish
// deck. Courses outside a map stay listed as practice runs.
export const MAPS = [
  {
    id: 'blockland',
    name: '积木乐园',
    blurb: '竞速 → 积分 → 生存',
    stages: ['meadow', 'shootout', 'collapse'],
  },
  {
    id: 'oz',
    name: '绿野仙踪',
    blurb: '竞速 → 积分 → 生存',
    stages: ['oz_road', 'oz_apples', 'oz_storm'],
  },
];

// The cup ladder re-uses the three courses as three rounds. Promotion is decided by the stars earned in a
// round, never by a clock: the egg just has to reach the finish and cover enough of the goal board.
export const CUP = [
  { round: '资格赛', level: 'meadow', need: 1 },
  { round: '半决赛', level: 'gear', need: 2 },
  { round: '决赛', level: 'sky', need: 2 },
];

// A map owns the mood of 蛋仔岛 while its courses are loaded: the sky and fog change colour, and the street
// the courses hang over is dressed for it, so a fall on 黄砖路 lands in 蘑菇巷 instead of the same generic
// city every time. Spots are x/z on the island skin; each prop stands on whatever surface is there.
export const THEMES = {
  base: {
    sky: [0x6bbcf6, 0xe5eaff],
    fog: 0xc7e9ff,
    hemi: [0xe5f5ff, 0xabb0dc],
    sun: 0xfff3e6,
  },
  blockland: {
    sky: [0x8fd6ff, 0xffdcef],
    fog: 0xf6dcef,
    hemi: [0xffeff9, 0xdcc8e6],
    sun: 0xfff0f6,
    fall: '掉进糖果街啦 · 逛一逛，或按 R 回赛道',
    sign: { at: [11, -14], text: '糖果街', ink: '#ffd9ec' },
    street: [
      { kind: 'candy', at: [15, 1], color: 'pink' },
      { kind: 'candy', at: [9, -9], color: 'yellow' },
      { kind: 'candy', at: [2, -23], color: 'teal' },
      { kind: 'candy', at: [-6, -38], color: 'purple' },
      { kind: 'candy', at: [11, -54], color: 'pink' },
      { kind: 'candy', at: [5, -68], color: 'yellow' },
      { kind: 'candy', at: [15, -30], color: 'blue' },
    ],
  },
  oz: {
    sky: [0x7ecfc2, 0xf7f0cf],
    fog: 0xe4ecd4,
    hemi: [0xfff7e2, 0xbdd0a4],
    sun: 0xffedc8,
    fall: '落在蘑菇巷啦 · 逛一逛，或按 R 回赛道',
    sign: { at: [11, -13], text: '蘑菇巷', ink: '#e3f3cf' },
    street: [
      { kind: 'mushroom', at: [14, 3], h: 2.4 },
      { kind: 'mushroom', at: [7, -11], h: 2 },
      { kind: 'mushroom', at: [-2, -24], h: 2.6 },
      { kind: 'tree', at: [16, -17], h: 3.4 },
      { kind: 'mushroom', at: [10, -37], h: 2.2 },
      { kind: 'tree', at: [-11, -45], h: 3.2 },
      { kind: 'mushroom', at: [-7, -51], h: 2.4 },
      { kind: 'tree', at: [12, -61], h: 3 },
      { kind: 'mushroom', at: [1, -65], h: 2.6 },
      { kind: 'mushroom', at: [13, -75], h: 2.2 },
    ],
  },
};
