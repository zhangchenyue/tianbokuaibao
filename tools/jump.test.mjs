import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { Vector3, MathUtils } from '../vendor/three.module.js';
import { COMPILED } from '../js/levels.js';

const source = await readFile(new URL('../js/game.js', import.meta.url), 'utf8');
const controls = await readFile(new URL('../js/main.js', import.meta.url), 'utf8');
const methods = ['step', 'contains', 'pushOut', 'spinAlong', 'jump'].map(name => source.match(new RegExp(`^  ${name}\\([^\\n]*\\) \\{[\\s\\S]*?^  \\}`, 'm'))[0]).join('\n');
const constants = ['RADIUS', 'HEIGHT', 'GRAVITY', 'VOID_Y'].map(name => source.match(new RegExp(`^const ${name} = .*;`, 'm'))[0]).join('\n');
const context = vm.createContext({ Math, clamp: MathUtils.clamp, damp: MathUtils.damp, THEMES: {} });
const Physics = vm.runInContext(`${constants}\nclass Physics { ${methods} }; Physics`, context);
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
    bounceCooldown: 0, boost: 0, jumpBuffer: 0, respawnDelay: 0, coyote: 0,
    grounded: true, support: from, carry: null, extraJump: 0, distance: 0,
    position: new Vector3(from.x, from.top, from.z), velocity: new Vector3(),
    camera: { position: new Vector3(from.x, from.top + 8.5, from.z + 12) }, input: { x: 0, z: 0 },
    platforms, flags: [], stars: [], bouncers: [], level, islandField: null,
    islandSupport: {}, onIsland: false, islandGreeted: false,
    updateWorld() {}, autoWalkInput() { return null; }, checkHazards() {}, emit() {},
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

test('course finish metadata matches the relocated finish platform', () => {
  const finish = level.parts.find(p => p.tag === 'finish');
  assert(Math.hypot(finish.x - level.finish[0], finish.z - level.finish[1]) < 1e-8);
});
