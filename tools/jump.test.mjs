import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { Vector3, MathUtils } from '../vendor/three.module.js';
import { COMPILED } from '../js/levels.js';

const source = await readFile(new URL('../js/game.js', import.meta.url), 'utf8');
const controls = await readFile(new URL('../js/main.js', import.meta.url), 'utf8');
const methods = ['step', 'contains', 'pushOut', 'spinAlong', 'jump', 'roll', 'checkHazards', 'shelled', 'bump'].map(name => source.match(new RegExp(`^  ${name}\\([^\\n]*\\) \\{[\\s\\S]*?^  \\}`, 'm'))[0]).join('\n');
const constants = ['RADIUS', 'HEIGHT', 'GRAVITY', 'VOID_Y', 'ROLL_TIME', 'ROLL_SPEED', 'ROLL_COOLDOWN', 'ROLL_COAST', 'ROLL_GRIP', 'WALK_GRIP', 'ROLL_GRACE', 'EGG_CENTER'].map(name => source.match(new RegExp(`^const ${name} = .*;`, 'm'))[0]).join('\n');
const context = vm.createContext({ Math, clamp: MathUtils.clamp, damp: MathUtils.damp, THEMES: {}, COLORS: { coral: 0 } });
const Physics = vm.runInContext(`${constants}\nclass Physics { ${methods} }; Physics`, context);
const ROLL = vm.runInContext('({ SPEED: ROLL_SPEED, TIME: ROLL_TIME, COAST: ROLL_COAST })', context);
const inputFunctions = ['syncInput', 'moveStick'].map(name => controls.match(new RegExp(`function ${name}\\([^\\n]*\\) \\{[\\s\\S]*?\\n\\}`))[0]).join('\n');
const level = COMPILED.find(level => level.id === 'meadow');
const dt = 1 / 120;

function setup(fromTag, toTag, wholeCourse = false) {
  const platforms = level.parts.filter(p => wholeCourse ? p.walk : [fromTag, toTag].includes(p.tag)).map(p => ({ ...p, dx: 0, dz: 0, belt: 0, turn: 0, round: 0, gone: false }));
  const from = platforms.find(p => p.tag === fromTag);
  const to = platforms.find(p => p.tag === toTag);
  const game = new Physics();
  Object.assign(game, {
    mode: 'playing', elapsed: 0, invulnerable: 0, rollCooldown: 0, rollRemaining: 0,
    rollCoast: 0, rollDir: { x: 0, z: 1 }, rolls: 0, hazards: [],
    bounceCooldown: 0, boost: 0, jumpBuffer: 0, respawnDelay: 0, coyote: 0,
    grounded: true, support: from, carry: null, extraJump: 0, distance: 0,
    position: new Vector3(from.x, from.top, from.z), velocity: new Vector3(),
    camera: { position: new Vector3(from.x, from.top + 8.5, from.z + 12) }, input: { x: 0, z: 0 },
    platforms, flags: [], stars: [], bouncers: [], level, islandField: null,
    islandSupport: {}, onIsland: false, islandGreeted: false,
    player: { rotation: { y: 0 } },
    updateWorld() {}, autoWalkInput() { return null; }, emit() {}, burst() {}, checkGoals() {},
    respawn() { assert.fail('unexpected void'); },
  });
  const inputContext = vm.createContext({ game, $: () => ({ style: {} }) });
  vm.runInContext(`const keys = new Set(); const stick = {pointer:1,originX:0,originY:0,radius:42,x:0,z:0};\n${inputFunctions}`, inputContext);
  const drag = pixels => vm.runInContext(`moveStick({pointerId:1,clientX:0,clientY:${-pixels}})`, inputContext);
  return { game, from, to, drag };
}

function stoppedHop(fromTag, toTag, pixels, directionDelay = 0, releaseDelay = 0) {
  const { game, from, to, drag } = setup(fromTag, toTag);
  if (fromTag === 'start') game.position.z = from.z - from.d / 2 + 0.25;
  game.jump();
  let landingTime;
  for (let frame = 0; frame < 180; frame++) {
    const time = frame * dt;
    drag(time >= directionDelay && (landingTime === undefined || time < landingTime + releaseDelay) ? pixels : 0);
    game.step(dt);
    if (landingTime === undefined && game.grounded && game.support === to) landingTime = game.elapsed;
  }
  assert.notEqual(landingTime, undefined, `${fromTag} -> ${toTag} must land`);
  assert.equal(game.grounded, true, `${toTag} must remain grounded after stopping`);
  assert.equal(game.support, to, `${toTag} must retain the stopped player`);
  assert(Math.abs(game.velocity.z) < 0.02);
}

for (const [from, to] of [
  ['start', 'stone0'], ['stone0', 'stone1'], ['stone1', 'stone2'], ['stone2', 'tread0'],
  ['tread0', 'tread1'], ['tread1', 'tread2'], ['tread2', 'tread3'], ['tread3', 'post1'],
]) {
  test(`${from} -> ${to}: short thumb drag can jump from rest and stop`, () => {
    stoppedHop(from, to, 20);
    stoppedHop(from, to, 20, 0.1);
  });
}

for (const [from, to] of [['stone2', 'tread0'], ['tread0', 'tread1'], ['tread1', 'tread2'], ['tread2', 'tread3']]) {
  test(`${from} -> ${to}: full-speed jump allows a late release on landing`, () => {
    stoppedHop(from, to, 24, 0, 0.1);
  });
}

test('the whole opening route supports stopping, walking into position, and restarting without resets', () => {
  const { game, drag } = setup('start', 'stone0', true);
  function walkTo(z) {
    for (let frame = 0; frame < 900; frame++) {
      const remaining = z - game.position.z;
      const braking = Math.abs(game.velocity.z) / 15;
      drag(Math.abs(remaining) > braking + 0.03 ? -Math.sign(remaining) * 10 : 0);
      game.step(dt);
      assert(game.grounded, 'repositioning must stay on the current platform');
      if (Math.abs(remaining) < 0.12 && Math.abs(game.velocity.z) < 0.02) return;
    }
    assert.fail('could not walk into position');
  }
  walkTo(2.75);
  for (const tag of ['stone0', 'stone1', 'stone2', 'tread0', 'tread1', 'tread2', 'tread3', 'post1']) {
    const target = game.platforms.find(p => p.tag === tag);
    assert(Math.abs(game.velocity.z) < 0.02);
    game.jump();
    let landed = false;
    for (let frame = 0; frame < 180; frame++) {
      drag(landed ? 0 : 20);
      game.step(dt);
      if (game.grounded && game.support === target) landed = true;
    }
    assert(landed, `must reach ${tag} without moving the player directly`);
    assert.equal(game.support, target);
    walkTo(target.z);
  }
});

test('neutral thumb jitter still jumps in place rather than auto-moving', () => {
  const { game, from, drag } = setup('stone0', 'stone1');
  drag(5);
  game.jump();
  for (let frame = 0; frame < 120; frame++) game.step(dt);
  assert.equal(game.position.z, from.z);
  assert.equal(game.support, from);
  assert.equal(game.grounded, true);
});

test('a roll launches at full speed, holds the kick through the tumble, and skids to a stop', () => {
  const { game } = setup('stone0', 'stone1');
  const deck = { x: 0, z: 0, w: 60, d: 80, top: 0, dx: 0, dz: 0, belt: 0, turn: 0, round: 0, gone: false };
  Object.assign(game, { platforms: [deck], support: deck });
  game.position.set(0, 0, 20);
  game.roll();
  assert.equal(Math.hypot(game.velocity.x, game.velocity.z), ROLL.SPEED);
  const rollFrames = Math.round(ROLL.TIME / dt);
  let atEnd;
  for (let frame = 0; frame < rollFrames; frame++) {
    game.step(dt);
    assert(game.position.y >= -1e-9, 'the tumble must never sink below the deck');
    if (frame === rollFrames - 1) atEnd = Math.hypot(game.velocity.x, game.velocity.z);
  }
  assert(atEnd > ROLL.SPEED - 1.5, `the kick should survive the whole tumble, got ${atEnd}`);
  for (let frame = 0; frame < 6; frame++) game.step(dt);
  assert(Math.hypot(game.velocity.x, game.velocity.z) > 8, 'the egg should coast, not snap back to a walk');
  for (let frame = 0; frame < 180; frame++) game.step(dt);
  assert(Math.hypot(game.velocity.x, game.velocity.z) < 0.2, 'the coast should end at rest');
});

test('a rolling egg passes through hazards that would bump a standing one', () => {
  const { game } = setup('stone0', 'stone1');
  const toasts = [];
  Object.assign(game, {
    hazards: [{ kind: 'pendulum', center: { x: 0, y: 0.9, z: 10 }, radius: 1.4, tip: '摆锤' }],
    emit(type, message) { if (type === 'toast') toasts.push(message); },
  });
  game.position.set(0, 0, 10);
  game.velocity.set(0, 0, ROLL.SPEED);
  game.rollRemaining = 0.4;
  game.checkHazards();
  assert.equal(game.velocity.z, ROLL.SPEED, 'mid-roll the shell should carry straight through');
  game.rollRemaining = 0;
  game.rollCoast = ROLL.COAST;
  game.checkHazards();
  assert.equal(game.velocity.z, ROLL.SPEED, 'the shell should still shrug it off right after the tumble');
  game.rollCoast = 0;
  game.checkHazards();
  assert.equal(game.velocity.y, 5.8, 'a standing egg should still be bumped');
  assert.deepEqual(toasts, ['摆锤']);
});

test('course finish metadata matches the relocated finish platform', () => {
  const finish = level.parts.find(p => p.tag === 'finish');
  assert(Math.hypot(finish.x - level.finish[0], finish.z - level.finish[1]) < 1e-8);
});
