import './pwa.js';
import { CloudGame, ITEMS } from './game.js';
import { ISLAND, MAPS } from './levels.js';
import { createAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const keys = new Set();
const stick = { x: 0, z: 0, pointer: null, originX: 0, originY: 0, radius: 0 };
const dialogs = ['pauseDialog', 'finishDialog', 'helpDialog', 'errorDialog'];
const movementKeys = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);
let game;
let toastTimer;
let flashTimer;
let soundEnabled = true;
let records = {};
let selected = 0;
let canSave = true;
const sound = createAudio();
// The cup ladder is a run of rounds in progress; cupProgress records how far the child has ever got, so a
// reload puts them back on the round they reached instead of at the start of the ladder.
let cup = null;
let cupProgress = { round: 0 };
// Announcer bookkeeping: one cheer per new checkpoint and one when the run crosses half way.
let lastCheckpoint = -1;
let saidHalfway = false;

const RECORD_KEY = 'cloudhop-records';
const CUP_KEY = 'cloudhop-cup';
const ISLAND_KEY = 'cloudhop-island';
// Island coins are kept apart from the level records so clearing race times never touches them.
let islandCoins = [];

try {
  soundEnabled = localStorage.getItem('cloudhop-sound') !== 'off';
  const saved = JSON.parse(localStorage.getItem(RECORD_KEY) || '{}');
  records = Object.fromEntries(Object.entries(saved)
    .filter(([, value]) => value && Number.isFinite(value.time) && value.time >= 0
      && Number.isInteger(value.stars) && value.stars >= 0 && value.stars <= 10)
    .map(([id, value]) => [id, {
      stars: value.stars,
      time: value.time,
      goals: Array.isArray(value.goals) ? value.goals.map(Boolean) : [],
    }]));
  const savedCup = JSON.parse(localStorage.getItem(CUP_KEY) || 'null');
  if (savedCup && Number.isInteger(savedCup.round) && savedCup.round >= 0) cupProgress = { round: savedCup.round };
  const savedIsland = new Set(JSON.parse(localStorage.getItem(ISLAND_KEY) || '[]'));
  islandCoins = ISLAND.coins.filter((coin) => savedIsland.has(coin.id)).map((coin) => coin.id);
} catch (error) {
  canSave = false;
  console.warn('Browser storage is unavailable; this session will not be saved.', error);
}

function saveIsland() {
  if (!canSave) return;
  try { localStorage.setItem(ISLAND_KEY, JSON.stringify(islandCoins)); }
  catch (error) { canSave = false; console.warn('Could not save the island progress.', error); }
}

function saveRecords() {
  if (!canSave) return;
  try { localStorage.setItem(RECORD_KEY, JSON.stringify(records)); }
  catch (error) { canSave = false; console.warn('Could not save the result.', error); }
}

function saveCup() {
  if (!canSave) return;
  try { localStorage.setItem(CUP_KEY, JSON.stringify(cupProgress)); }
  catch (error) { canSave = false; console.warn('Could not save the cup progress.', error); }
}

function formatTime(seconds) {
  const whole = Math.floor(seconds);
  return `${String(Math.floor(whole / 60)).padStart(2,'0')}:${String(whole % 60).padStart(2,'0')}`;
}

function showToast(text) {
  clearTimeout(toastTimer);
  $('toast').textContent = text;
  $('toast').classList.add('visible');
  toastTimer = setTimeout(() => $('toast').classList.remove('visible'), 3300);
}

function syncInput() {
  if (!game) return;
  game.input.x = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) + stick.x;
  game.input.z = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) + stick.z;
}

function resetStick() {
  const pointer = stick.pointer;
  stick.pointer = null;
  stick.x = stick.z = 0;
  const zone = $('joystickZone');
  if (pointer !== null && zone.hasPointerCapture(pointer)) zone.releasePointerCapture(pointer);
  const base = $('joystick');
  base.classList.remove('active');
  for (const property of ['left', 'top', 'bottom']) base.style.removeProperty(property);
  $('joystickKnob').style.transform = '';
}

function clearInput() {
  keys.clear();
  resetStick();
  syncInput();
}

function closeDialogs() {
  for (const id of dialogs) if ($(id).open) $(id).close();
}

const compactViewport = window.matchMedia('(max-width:700px), (pointer:coarse) and (max-height:600px)');

function updateCompactLayout() {
  const compact = compactViewport.matches;
  const home = ['home', 'loading'].includes(document.body.dataset.mode);
  document.body.dataset.compact = compact ? '1' : '0';
  (compact ? $('pauseTools') : document.querySelector('.game-footer')).append($('gameActions'));
  (compact && !home ? $('pauseTools') : document.querySelector('.header-actions')).prepend($('soundButton'));
}

compactViewport.addEventListener('change', updateCompactLayout);
updateCompactLayout();

function setMode(mode) {
  document.body.dataset.mode = mode;
  sound.setScene(mode);
  const playing = mode === 'playing';
  const home = mode === 'home' || mode === 'loading';
  $('home').hidden = !home;
  $('hud').hidden = home;
  $('touchControls').hidden = !playing;
  $('pauseButton').hidden = !playing;
  $('helpButton').hidden = !home;
  updateCompactLayout();
  if (home) {
    clearTimeout(toastTimer);
    clearTimeout(flashTimer);
    $('toast').classList.remove('visible');
    $('respawnFlash').classList.remove('visible');
  }
  clearInput();
  updateCupLine();
}

function updateSoundButton() {
  $('soundButton').classList.toggle('muted', !soundEnabled);
  $('soundButton').setAttribute('aria-label', soundEnabled ? '关闭音效' : '开启音效');
  $('soundButton').setAttribute('aria-pressed', String(soundEnabled));
}

function unlockSound() {
  if (!soundEnabled) return;
  if (!window.AudioContext && !window.webkitAudioContext) {
    soundEnabled = false;
    updateSoundButton();
    showToast('这个浏览器暂不支持音效，仍然可以正常玩');
    return;
  }
  sound.unlock();
  sound.setEnabled(soundEnabled);
}

function playSound(kind) {
  sound.play(kind);
}

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

const goalCount = (goals) => 1 + (goals || []).filter(Boolean).length;

const MAP_ORDINAL = ['第一', '第二', '第三'];
const STAGE_LABEL = { race: '竞速', score: '积分', survive: '生存', explore: '探索' };
const STAGE_OF = new Map(MAPS.flatMap((map) => map.stages.map((id, step) => [id, { map, step }])));
const stageKind = (level) => level.stage?.kind || 'race';
const levelTarget = (level) => {
  const kind = stageKind(level);
  return kind === 'score' ? `目标 ${level.stage.target} 分`
    : kind === 'survive' ? `撑过 ${level.stage.waves} 波`
    : kind === 'explore' ? `收齐 ${level.stars.length} 件宝物`
    : `${level.stars.length} 颗星`;
};

function renderRating(box, rating, total) {
  box.textContent = '';
  for (let index = 0; index < total; index++) box.append(node('i', index < rating ? 'on' : '', '★'));
  box.setAttribute('aria-label', `本关星级 ${rating} / ${total}`);
}

function renderMissions(list, missions) {
  list.textContent = '';
  for (const goal of missions) {
    const row = node('li', `mission${goal.ok ? ' ok' : ''}`);
    row.append(node('span', 'mission-mark', goal.ok ? '✓' : '·'), node('span', 'mission-label', goal.label));
    if (goal.hint) row.append(node('span', 'mission-hint', goal.hint));
    list.append(row);
  }
}

function isUnlocked(index) {
  const level = game.levels[index];
  return !level.unlockAfter || Boolean(records[level.unlockAfter]);
}

// The course to offer after a finish. A map's stages chain into each other; everything else falls back to
// the next unlocked card. Hidden levels only appear once the island is cleared.
function nextLevelAfter(index) {
  const level = game.levels[index];
  const inMap = STAGE_OF.get(level.id);
  if (inMap && inMap.step < inMap.map.stages.length - 1) {
    const id = inMap.map.stages[inMap.step + 1];
    return game.levels.find((entry) => entry.id === id) || null;
  }
  for (let i = index + 1; i < game.levels.length; i++) if (isUnlocked(i)) return game.levels[i];
  return null;
}

function lockedHint(level) {
  const need = game.levels.find((entry) => entry.id === level.unlockAfter);
  return need ? `先通关「${need.name}」` : '先完成前面的关卡';
}

function updateStartNote() {
  const info = game.levelInfo();
  const best = records[info.id];
  const total = info.missions.length + 1;
  const staged = info.stage.kind !== 'race';
  const stars = `${'★'.repeat(goalCount(best?.goals))}${'☆'.repeat(total - goalCount(best?.goals))}`;
  $('startNote').textContent = best
    ? info.stage.kind === 'explore'
      ? `本机纪录 · ${stars} · 宝物收齐`
      : staged
        ? `本机纪录 · ${stars} · 最快 ${formatTime(best.time)}`
        : `本机纪录 · ${stars} · 收集 ${best.stars} / ${info.stars} 颗星 · 最快 ${formatTime(best.time)}`
    : stagingHint(info);
  $('startGoals').textContent = '';
  $('startGoals').append(
    node('span', 'goals-caption', '任务'),
    ...info.missions.map((goal, index) => node('span', 'goal-chip', `${goal.label}${best?.goals?.[index] ? ' ✓' : ''}`)),
    node('span', 'goals-total', `通关 1 星 · 每个任务再 1 星 · 共 ${total} 星`),
  );
}

function stagingHint(info) {
  if (info.stage.kind === 'score') return `${info.name} · 投进 ${info.stage.target} 分就过关`;
  if (info.stage.kind === 'survive') return `${info.name} · 撑过 ${info.stage.target} 波就过关`;
  if (info.stage.kind === 'explore') return `${info.name} · 逛遍云海，收齐 ${info.stars} 件宝物就过关`;
  return `${info.name} · ${info.stars} 颗星星放在险处`;
}

function levelCard(index, number) {
  const level = game.levels[index];
  const unlocked = isUnlocked(index);
  const hidden = Boolean(level.hidden);
  const best = records[level.id];
  const kind = stageKind(level);
  const card = node('button', `level-card${unlocked ? '' : ' locked'}`);
  card.type = 'button';
  card.setAttribute('aria-pressed', String(index === selected));
  const head = node('div', 'level-head');
  head.append(
    node('span', 'level-number', String(number).padStart(2, '0')),
    node('span', 'level-name', level.name),
    node('span', 'level-tag', hidden ? '密道 · 隐藏关' : unlocked ? `${STAGE_LABEL[kind]} · ${level.badge}` : `${STAGE_LABEL[kind]} · 未解锁`),
  );
  const detail = node('p', '', unlocked ? level.brief : lockedHint(level));
  const record = node('p', 'level-record');
  const total = level.missions.length + 1;
  record.append(
    node('span', '', best
      ? kind === 'race' ? `纪录 ${best.stars} / ${level.stars.length} 星 · ${formatTime(best.time)}`
        : kind === 'explore' ? `纪录 ${goalCount(best.goals)} / ${total} 星 · 宝物收齐`
        : `纪录 ${goalCount(best.goals)} / ${total} 星 · ${formatTime(best.time)}`
      : unlocked ? '尚无纪录' : '通关后解锁下一关'),
    node('span', '', levelTarget(level)),
  );
  card.append(head, detail, record);
  card.addEventListener('click', () => {
    if (!isUnlocked(index)) {
      showToast(`「${level.name}」还没解锁 · ${lockedHint(level)}`);
      return;
    }
    chooseLevel(index);
  });
  return card;
}

function renderLevels() {
  const list = $('levelList');
  list.textContent = '';
  const inMap = new Set(MAPS.flatMap((map) => map.stages));
  MAPS.forEach((map, order) => {
    const head = node('div', 'levels-map', `${MAP_ORDINAL[order] ?? order + 1}张地图 · ${map.name}`);
    head.append(node('em', '', map.blurb));
    list.append(head);
    map.stages.forEach((id, step) => {
      const index = game.levels.findIndex((level) => level.id === id);
      if (index >= 0) list.append(levelCard(index, step + 1));
    });
  });
  const practice = game.levels.map((level, index) => index).filter((index) => !inMap.has(game.levels[index].id));
  list.append(node('div', 'levels-map', '练习赛道'));
  practice.forEach((index, order) => list.append(levelCard(index, order + 1)));
}

function chooseLevel(index) {
  game.selectLevel(index);
  if (game.mode !== 'home' && game.mode !== 'loading') game.home();
}

function finish(result) {
  sound.say('win');
  const best = records[result.level];
  const goals = result.missions.map((goal, index) => goal.ok || Boolean(best?.goals?.[index]));
  records[result.level] = {
    stars: Math.max(best?.stars || 0, result.stars),
    time: Math.min(best?.time ?? Infinity, result.elapsed),
    goals,
  };
  saveRecords();
  const saved = records[result.level];
  const rating = 1 + result.missions.filter((goal) => goal.ok).length;
  const total = result.missions.length + 1;
  const staged = result.stageKind !== 'race';
  $('finishLevel').textContent = `${result.levelName} · ${staged ? '完成' : '通关'}`;
  $('finishHeading').textContent = result.stageKind === 'score' ? '恬恬分数攒够啦！' : result.stageKind === 'survive' ? '恬恬撑过三波啦！' : result.stageKind === 'explore' ? '恬恬把云海逛遍啦！' : '恬恬到达终点啦！';
  renderRating($('ratingStars'), rating, total);
  renderMissions($('missionResult'), result.missions);
  $('resultStars').textContent = result.stageKind === 'explore'
    ? `${result.stars} / ${result.totalStars} 件`
    : staged
      ? result.stageKind === 'score' ? `${result.score} / ${result.stageTarget} 分` : `第 ${result.wave} / ${result.stageTarget} 波`
      : `${result.stars} / ${result.totalStars}`;
  $('resultStarsLabel').textContent = result.stageKind === 'explore' ? '收集宝物' : staged ? (result.stageKind === 'score' ? '投篮得分' : '撑过的波次') : '收集星星';
  $('resultTime').textContent = formatTime(result.elapsed);
  $('bestResult').textContent = canSave
    ? `本机纪录 · 最多 ${'★'.repeat(goalCount(saved.goals))}${'☆'.repeat(Math.max(0, total - goalCount(saved.goals)))}${staged ? '' : ` · 收集 ${saved.stars} 颗星`}${result.stageKind === 'explore' ? '' : ` · 最快 ${formatTime(saved.time)}`}`
    : '本次冒险已完成 · 浏览器未能保存纪录';
  if (cup) {
    cupVerdict(rating);
  } else {
    $('finishMessage').textContent = result.stageKind === 'explore'
      ? rating === total ? '宝物全收齐，密道里每一座浮岛恬恬都逛到了。' : '宝物已经收齐，任务里的星星下次还可以再攒。'
      : staged
      ? rating === total ? '目标全部达成，恬恬把这一关的星星全拿到啦。' : '恬恬完成目标就已经很棒了，任务里的星星还在等着呢。'
      : rating === total
        ? '任务全部完成，这一关的星星一颗都没跑掉。'
        : rating === total - 1
          ? '只差一个任务，下一次一定拿满。'
          : '恬恬先到终点就已经很棒了，任务里的星星还在等着呢。';
    const next = nextLevelAfter(result.levelIndex);
    $('nextLevelButton').hidden = !next;
    if (next) {
      const inMap = STAGE_OF.get(result.level) && STAGE_OF.get(next.id)?.map === STAGE_OF.get(result.level).map;
      $('nextLevelLabel').textContent = inMap ? `下一段 · ${STAGE_LABEL[stageKind(next)]}` : `下一关 · ${next.name}`;
    }
    $('continueButton').hidden = !result.continueScore;
    $('continueButton').textContent = `继续攒分 · 冲 ${result.continueScore} 分`;
    $('replayButton').className = next ? 'secondary' : 'primary';
  }
  closeDialogs();
  setMode('complete');
  $('finishDialog').showModal();
}

function updateCupEntry() {
  const cleared = cupProgress.round >= game.cup.length;
  $('cupProgress').textContent = cleared
    ? '三轮全部通过 · 再来一轮'
    : `已晋级到 ${game.cup[cupProgress.round].round} · 共 ${game.cup.length} 轮`;
  $('islandProgress').textContent = `蛋仔币 ${islandCoins.length} / ${ISLAND.coins.length}`;
}

function updateCupLine() {
  const line = $('cupLine');
  const mode = document.body.dataset.mode;
  if (!cup || (mode !== 'playing' && mode !== 'paused')) { line.hidden = true; return; }
  const round = game.cup[cup.round];
  line.hidden = false;
  line.textContent = `${round.round} ${cup.round + 1}/${game.cup.length} · 晋级线 ${'★'.repeat(round.need)}`;
}

function beginCupRound(index) {
  cup.round = index;
  chooseLevel(game.levels.findIndex((level) => level.id === game.cup[index].level));
  begin();
}

function startCup() {
  const cleared = cupProgress.round >= game.cup.length;
  cup = { round: cleared ? 0 : cupProgress.round };
  beginCupRound(cup.round);
}

// Promotion is decided by the stars earned in the round, so a run that reaches the finish but misses the
// line simply repeats the round — nothing is taken away and no clock is ever counting.
function cupVerdict(rating) {
  const round = game.cup[cup.round];
  const final = cup.round === game.cup.length - 1;
  const passed = rating >= round.need;
  if (passed) {
    cupProgress = { round: Math.max(cupProgress.round, final ? game.cup.length : cup.round + 1) };
    saveCup();
  }
  $('replayButton').className = passed ? 'secondary' : 'primary';
  $('replayButton').firstChild.textContent = passed ? '再玩一次 ' : '再挑战一次 ';
  $('nextLevelButton').hidden = !passed;
  if (!passed) {
    $('finishMessage').textContent = `还差 ${round.need - rating} 星才能晋级 · 任务表里再完成一个就好。`;
    return;
  }
  $('nextLevelLabel').textContent = final ? '再来一轮 · 资格赛' : `晋级 · ${game.cup[cup.round + 1].round}`;
  $('finishMessage').textContent = final
    ? '三轮全部通过，蛋仔冠军就是恬恬！'
    : `晋级成功！下一轮是 ${game.cup[cup.round + 1].round}。`;
}

// Leaving to the home screen is the only thing that abandons a cup run; the internal `home` transition also
// fires between rounds, so clearing the run there would drop the ladder after the first round.
function goHome() {
  cup = null;
  game.home();
}

function onGameEvent(event, data) {
  if (event === 'loading') {
    const progress = Math.round(data * 100);
    $('loadBar').style.width = `${progress}%`;
    $('loadProgress').setAttribute('aria-valuenow',String(progress));
  } else if (event === 'ready') {
    $('startButton').disabled = false;
    $('cupButton').disabled = false;
    $('islandButton').disabled = false;
    $('hideoutButton').disabled = false;
    $('startLabel').textContent = '开始冒险';
    $('loadProgress').hidden = true;
    updateCupEntry();
    setMode('home');
  } else if (event === 'level') {
    selected = data.index;
    const staged = data.stage.kind !== 'race';
    $('starTotal').textContent = staged ? `/ ${data.stage.target}` : `/ ${data.stars}`;
    $('checkpointTotal').textContent = staged ? '' : `/ ${data.checkpoints}`;
    renderLevels();
    updateStartNote();
  } else if (event === 'start' || event === 'resume') {
    closeDialogs();
    setMode('playing');
    $('startButton').blur();
    if (event === 'start') {
      lastCheckpoint = -1;
      saidHalfway = false;
      sound.say('start');
    }
  } else if (event === 'home') {
    closeMap();
    closeDialogs();
    setMode('home');
    updateCupEntry();
    renderLevels();
    updateStartNote();
  } else if (event === 'pause') {
    closeMap();
    setMode('paused');
    renderMissions($('missionPause'), game.snapshot().missions);
    $('pauseDialog').showModal();
  } else if (event === 'complete') {
    finish(data);
  } else if (event === 'coin') {
    if (!islandCoins.includes(data.id)) islandCoins.push(data.id);
    saveIsland();
  } else if (event === 'secret') {
    enterSecret();
  } else if (event === 'toast') {
    showToast(data);
  } else if (event === 'sound') {
    playSound(data);
  } else if (event === 'respawn') {
    $('respawnFlash').classList.add('visible');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => $('respawnFlash').classList.remove('visible'), 300);
    sound.say('fall');
  } else if (event === 'hud') {
    const staged = data.stageKind !== 'race';
    $('starCount').textContent = String(staged ? data.stageValue : data.stars);
    $('starTotal').textContent = staged ? `/ ${data.stageTarget}` : `/ ${data.totalStars}`;
    $('checkpointCount').textContent = String(data.checkpoint);
    $('sectionLabel').textContent = data.section;
    $('progressLabel').textContent = `${Math.round(data.progress * 100)}%`;
    $('progressBar').style.width = `${data.progress * 100}%`;
    $('rollLabel').textContent = data.rollCooldown > 0 ? `${data.rollCooldown.toFixed(1)}s` : '滚动';
    $('rollButton').classList.toggle('cooling',data.rollCooldown > 0);
    $('rollButton').setAttribute('aria-disabled',String(data.rollCooldown > 0));
    const hand = data.held || data.slot;
    const canGrab = !data.held && Boolean(data.nearItem && (!data.slot || ITEMS[data.nearItem].hold));
    $('itemSlot').textContent = hand ? ITEMS[hand].name : '空手';
    $('itemBoost').textContent = data.boost > 0 ? `${Math.ceil(data.boost)}s` : canGrab ? '可抓' : '';
    $('itemPill').classList.toggle('ready', canGrab);
    $('itemPill').classList.toggle('active', Boolean(hand) || data.boost > 0);
    $('grabButton').classList.toggle('near', canGrab);
    $('grabButton').classList.toggle('available', Boolean(data.held) || canGrab);
    $('useButton').classList.toggle('available', Boolean(hand));
    $('useLabel').textContent = data.held ? '扔出' : data.slot ? '使用' : '道具';
    $('grabButton').querySelector('span').textContent = data.held ? '放下' : '抓举';
    $('coinCount').textContent = String(data.coins);
    $('coinTotal').textContent = `/ ${data.totalCoins}`;
    $('coinPill').classList.toggle('done', data.totalCoins > 0 && data.coins >= data.totalCoins);
    document.body.dataset.island = data.onIsland ? '1' : '0';
    document.body.dataset.hideout = data.inHideout ? '1' : '0';
    if (lastCheckpoint < 0) lastCheckpoint = data.checkpoint;
    else if (data.checkpoint > lastCheckpoint) {
      lastCheckpoint = data.checkpoint;
      sound.say('checkpoint');
    }
    if (!saidHalfway && data.progress >= 0.5) {
      saidHalfway = true;
      sound.say('go');
    }
  } else if (event === 'arrive') {
    showToast('到啦 · 恬恬自己走到了地图上点的地方');
  } else if (event === 'idle') {
    sound.say('start');
  }
}

function begin() {
  unlockSound();
  game.start();
}

// Walking into the lit gate on 蛋仔岛 jumps straight into the hidden course, without a trip through the
// home board — the point of the reward is that it happens right there on the island.
function enterSecret() {
  const index = game.levels.findIndex((level) => level.hidden);
  if (index < 0) return;
  showToast(`密道通了 · ${game.levels[index].name}`);
  playSound('win');
  sound.say('secret');
  cup = null;
  closeMap();
  chooseLevel(index);
  begin();
}

// H on the keyboard / 密道 on the HUD: the same jump the lit gate gives, from anywhere in a run.
function quickHideout() {
  if (game.mode !== 'playing') return;
  if (game.level.hidden && !game.snapshot().onIsland) { showToast('已经在密道云廊里啦 · R 回起点'); return; }
  enterSecret();
}

const mapView = { bounds: null, hover: null };

function drawMap() {
  const canvas = $('mapCanvas');
  const { image, bounds } = game.islandMap();
  mapView.bounds = bounds;
  if (canvas.width !== image.width) { canvas.width = image.width; canvas.height = image.height; }
  const ctx = canvas.getContext('2d');
  const scale = image.width / bounds.width;
  const at = (x, z) => [(x - bounds.minX) * scale, (z - bounds.minZ) * scale];
  const marks = game.mapMarks();
  ctx.drawImage(image, 0, 0);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const label = (text, x, z, color) => {
    const [px, py] = at(x, z);
    ctx.font = `700 ${Math.round(scale * 2.1)}px ui-rounded, "PingFang SC", sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = scale * 0.7;
    ctx.strokeStyle = '#ffffffee';
    ctx.strokeText(text, px, py - scale * 2.1);
    ctx.fillStyle = color;
    ctx.fillText(text, px, py - scale * 2.1);
  };
  if (marks.route) {
    ctx.beginPath();
    ctx.moveTo(...at(marks.player.x, marks.player.z));
    for (const point of marks.route) ctx.lineTo(...at(point.x, point.z));
    ctx.strokeStyle = '#d63a63';
    ctx.lineWidth = scale * 0.9;
    ctx.setLineDash([scale * 1.6, scale * 1.4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const square = (x, z, color, size) => {
    const [px, py] = at(x, z);
    ctx.fillStyle = color;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = scale * 0.5;
    ctx.beginPath();
    ctx.roundRect(px - size, py - size, size * 2, size * 2, size * 0.4);
    ctx.fill();
    ctx.stroke();
  };
  square(marks.tower.x, marks.tower.z, '#29cdbb', scale * 1.6);
  label('云梯塔', marks.tower.x, marks.tower.z, '#12776b');
  square(marks.ladder.x, marks.ladder.z, '#29cdbb', scale * 1.3);
  label('云梯', marks.ladder.x, marks.ladder.z, '#12776b');
  if (marks.gate) { square(marks.gate.x, marks.gate.z, '#7a5fd6', scale * 1.6); label('密道', marks.gate.x, marks.gate.z, '#54419a'); }
  for (const coin of marks.coins) {
    const [px, py] = at(coin.x, coin.z);
    ctx.beginPath();
    ctx.arc(px, py, scale * 1.5, 0, Math.PI * 2);
    ctx.fillStyle = coin.taken ? '#e6e3ee' : '#ffd04b';
    ctx.fill();
    ctx.lineWidth = scale * 0.55;
    ctx.strokeStyle = coin.taken ? '#aaa6bd' : '#e0a12c';
    ctx.stroke();
  }
  if (mapView.hover) {
    const [px, py] = at(mapView.hover.x, mapView.hover.z);
    ctx.beginPath();
    ctx.arc(px, py, scale * 1.4, 0, Math.PI * 2);
    ctx.strokeStyle = '#d63a63';
    ctx.lineWidth = scale * 0.6;
    ctx.stroke();
  }
  const [qx, qy] = at(marks.player.x, marks.player.z);
  ctx.save();
  ctx.translate(qx, qy);
  ctx.rotate(Math.PI - marks.player.yaw);
  ctx.beginPath();
  ctx.moveTo(0, -scale * 2.6);
  ctx.lineTo(scale * 1.7, scale * 1.6);
  ctx.lineTo(0, scale * 0.7);
  ctx.lineTo(-scale * 1.7, scale * 1.6);
  ctx.closePath();
  ctx.fillStyle = '#d63a63';
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = scale * 0.6;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function mapPoint(event) {
  const rect = $('mapCanvas').getBoundingClientRect();
  const b = mapView.bounds;
  return {
    x: b.minX + ((event.clientX - rect.left) / rect.width) * b.width,
    z: b.minZ + ((event.clientY - rect.top) / rect.height) * b.depth,
  };
}

function openMap() {
  if (game.mode !== 'playing') return;
  if (document.body.dataset.island !== '1') {
    showToast('全景地图在蛋仔岛上才能用 · 从赛道掉下去，或者首页点「蛋仔岛」');
    return;
  }
  clearInput();
  game.setMapOpen(true);
  mapView.hover = null;
  $('mapOverlay').hidden = false;
  drawMap();
}

function closeMap() {
  if ($('mapOverlay').hidden) return;
  $('mapOverlay').hidden = true;
  game.setMapOpen(false);
}

function toggleMap() {
  if ($('mapOverlay').hidden) openMap();
  else closeMap();
}

$('mapCanvas').addEventListener('pointermove', (event) => {
  if (!mapView.bounds) return;
  mapView.hover = mapPoint(event);
  drawMap();
});
$('mapCanvas').addEventListener('pointerleave', () => { mapView.hover = null; drawMap(); });
$('mapCanvas').addEventListener('click', (event) => {
  const point = mapPoint(event);
  const result = game.walkTo(point.x, point.z);
  if (!result.ok) {
    showToast(result.why === 'far' ? '那里走不到 · 换个地方点点看' : result.why === 'here' ? '恬恬已经在这儿啦' : '先站稳在蛋仔岛的地面上再选路');
    return;
  }
  closeMap();
  showToast(result.towerHint
    ? '恬恬走去云梯塔脚下 · 到了踩弹簧往上跳'
    : result.exact ? '恬恬出发啦 · 按任意方向键可以随时停下' : '那里要跳上去 · 恬恬先走到最近的地方');
});
$('mapClose').addEventListener('click', closeMap);
$('mapOverlay').addEventListener('click', (event) => { if (event.target === $('mapOverlay')) closeMap(); });
$('gameActions').addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  if (game.mode === 'paused') game.resume();
  if (button.id === 'mapButton') toggleMap();
  else if (button.id === 'hideoutShortButton') quickHideout();
  else if (button.id === 'respawnButton') game.respawn(true);
});
$('hideoutButton').addEventListener('click', () => {
  unlockSound();
  cup = null;
  const index = game.levels.findIndex((level) => level.hidden);
  chooseLevel(index);
  begin();
});

$('startButton').addEventListener('click', begin);
$('cupButton').addEventListener('click', () => { unlockSound(); startCup(); });
$('islandButton').addEventListener('click', () => { unlockSound(); game.startIsland(); });
$('replayButton').addEventListener('click', begin);
$('continueButton').addEventListener('click', () => game.continueScoring());
$('nextLevelButton').addEventListener('click', () => {
  if (cup) {
    const final = cup.round === game.cup.length - 1;
    beginCupRound(final ? 0 : cup.round + 1);
    return;
  }
  const next = nextLevelAfter(selected);
  if (!next) return;
  chooseLevel(game.levels.indexOf(next));
  begin();
});
$('restartButton').addEventListener('click', begin);
$('pauseButton').addEventListener('click', () => game.pause());
$('resumeButton').addEventListener('click', () => { unlockSound(); game.resume(); });
$('pauseHomeButton').addEventListener('click', goHome);
$('finishHomeButton').addEventListener('click', goHome);
$('helpButton').addEventListener('click', () => $('helpDialog').showModal());
$('helpCloseButton').addEventListener('click', () => $('helpDialog').close());
$('reloadButton').addEventListener('click', () => location.reload());
$('pauseDialog').addEventListener('cancel', (event) => { event.preventDefault(); game.resume(); });
$('finishDialog').addEventListener('cancel', (event) => { event.preventDefault(); goHome(); });
$('errorDialog').addEventListener('cancel', (event) => event.preventDefault());
$('soundButton').addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  sound.setEnabled(soundEnabled);
  updateSoundButton();
  if (canSave) {
    try { localStorage.setItem('cloudhop-sound',soundEnabled ? 'on' : 'off'); }
    catch (error) { canSave = false; console.warn('Could not save audio settings.', error); }
  }
  unlockSound();
});

window.addEventListener('keydown', (event) => {
  if (!game) return;
  if (event.code === 'Escape' && game.mode === 'playing') {
    event.preventDefault();
    if (!$('mapOverlay').hidden) closeMap();
    else game.pause();
    return;
  }
  if (game.mode !== 'playing') return;
  if (event.code === 'Tab' || event.code === 'KeyM') {
    event.preventDefault();
    if (!event.repeat) toggleMap();
    return;
  }
  if (!$('mapOverlay').hidden) return;
  if (movementKeys.has(event.code) || ['Space','ShiftLeft','ShiftRight','KeyR','KeyE','KeyF','KeyH'].includes(event.code)) event.preventDefault();
  if (movementKeys.has(event.code)) { keys.add(event.code); syncInput(); }
  if (event.repeat) return;
  if (event.code === 'Space') game.jump();
  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') game.roll();
  if (event.code === 'KeyE') game.grab();
  if (event.code === 'KeyF') game.useItem();
  if (event.code === 'KeyR') game.respawn(true);
  if (event.code === 'KeyH') quickHideout();
});
window.addEventListener('keyup', (event) => { keys.delete(event.code); syncInput(); });
window.addEventListener('blur', () => { clearInput(); game?.pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { clearInput(); game?.pause(); } });
window.addEventListener('resize', () => { clearInput(); game?.resize(); });

const joystickZone = $('joystickZone');
const joystick = $('joystick');
function moveStick(event) {
  if (event.pointerId !== stick.pointer) return;
  const x = event.clientX - stick.originX;
  const y = event.clientY - stick.originY;
  const distance = Math.hypot(x, y);
  const travel = Math.min(distance, stick.radius);
  // Larger artwork must not require a longer thumb drag to reach running speed.
  const strength = Math.min(1, Math.max(0, travel - 6) / (Math.min(stick.radius, 24) - 6));
  const directionX = distance ? x / distance : 0;
  const directionY = distance ? y / distance : 0;
  stick.x = directionX * strength;
  stick.z = directionY * strength;
  $('joystickKnob').style.transform = `translate(${directionX * travel}px,${directionY * travel}px)`;
  syncInput();
}
joystickZone.addEventListener('pointerdown', (event) => {
  if (game?.mode !== 'playing' || stick.pointer !== null || event.button !== 0) return;
  event.preventDefault();
  stick.pointer = event.pointerId;
  // Keep edge touches neutral even when the visible base is clamped on-screen.
  stick.originX = event.clientX;
  stick.originY = event.clientY;
  stick.radius = (joystick.clientWidth - $('joystickKnob').offsetWidth) / 2;
  const rect = joystickZone.getBoundingClientRect();
  const size = joystick.offsetWidth;
  joystick.style.left = `${Math.max(0, Math.min(rect.width - size, event.clientX - rect.left - size / 2))}px`;
  joystick.style.top = `${Math.max(0, Math.min(rect.height - size, event.clientY - rect.top - size / 2))}px`;
  joystick.style.bottom = 'auto';
  joystick.classList.add('active');
  joystickZone.setPointerCapture(event.pointerId);
  moveStick(event);
});
joystickZone.addEventListener('pointermove', moveStick);
function releaseStick(event) {
  if (event.pointerId !== stick.pointer) return;
  resetStick();
  syncInput();
}
for (const event of ['pointerup','pointercancel','lostpointercapture']) joystickZone.addEventListener(event, releaseStick);
$('jumpButton').addEventListener('pointerdown', (event) => { event.preventDefault(); unlockSound(); game?.jump(); });
$('rollButton').addEventListener('pointerdown', (event) => { event.preventDefault(); unlockSound(); game?.roll(); });
$('grabButton').addEventListener('pointerdown', (event) => { event.preventDefault(); unlockSound(); game?.grab(); });
$('useButton').addEventListener('pointerdown', (event) => { event.preventDefault(); unlockSound(); game?.useItem(); });
$('jumpButton').addEventListener('keydown', (event) => { if (event.code === 'Enter') game?.jump(); });
$('rollButton').addEventListener('keydown', (event) => { if (event.code === 'Enter') game?.roll(); });
$('grabButton').addEventListener('keydown', (event) => { if (event.code === 'Enter') game?.grab(); });
$('useButton').addEventListener('keydown', (event) => { if (event.code === 'Enter') game?.useItem(); });

updateSoundButton();
sound.setEnabled(soundEnabled);
try {
  game = new CloudGame($('world'), onGameEvent);
  Object.defineProperty(window, 'cloudHop', { value: Object.freeze({ getState: () => game.snapshot(), }) });
  $('world').addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    game.pause();
    closeDialogs();
    $('errorMessage').textContent = '图形渲染暂时中断，请重新加载游乐场。';
    $('errorDialog').showModal();
  });
  await game.load();
  game.setCoinProgress(islandCoins);
} catch (error) {
  console.error('Unable to initialize 恬宝快跑!.', error);
  $('errorMessage').textContent = '场景或图形功能加载失败。请通过本地预览地址打开，并使用支持 WebGL 的浏览器。';
  closeDialogs();
  $('errorDialog').showModal();
}
