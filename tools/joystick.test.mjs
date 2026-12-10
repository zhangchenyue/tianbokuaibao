import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../js/main.js', import.meta.url), 'utf8');
const functions = ['syncInput', 'resetStick', 'clearInput'].map((name) => source.match(new RegExp(`function ${name}\\(\\) \\{[\\s\\S]*?\\n\\}`))[0]).join('\n');
const controls = source.slice(source.indexOf("const joystickZone = $('joystickZone');"), source.indexOf("$('jumpButton').addEventListener"));

function setup(size = 160, knobSize = 72) {
  const handlers = new Map();
  const captures = new Set();
  const classes = new Set();
  const base = {
    clientWidth: size - 4, offsetWidth: size,
    style: { removeProperty(name) { delete this[name]; } },
    classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name) },
  };
  const knob = { offsetWidth: knobSize, style: {} };
  const zone = {
    addEventListener: (name, handler) => handlers.set(name, handler),
    setPointerCapture: (id) => captures.add(id),
    hasPointerCapture: (id) => captures.has(id),
    releasePointerCapture: (id) => captures.delete(id),
    getBoundingClientRect: () => ({ left: 0, top: 100, width: 360, height: 166 }),
  };
  const game = { mode: 'playing', input: { x: 0, z: 0 } };
  const elements = { joystick: base, joystickKnob: knob, joystickZone: zone };
  const context = vm.createContext({ $: (id) => elements[id], game });
  vm.runInContext(`${source.match(/const stick = .*;/)[0]}\nconst keys = new Set();\n${functions}\n${controls}`, context);
  return {
    game, base, knob, captures, classes,
    dispatch(type, x = 200, y = 180, id = 1, button = 0) {
      handlers.get(type)({ pointerId: id, button, clientX: x, clientY: y, preventDefault() {} });
    },
    run: (code) => vm.runInContext(code, context),
  };
}

test('touching anywhere in the activation zone is neutral, including its edges', () => {
  for (const [x, y] of [[200, 180], [1, 101], [359, 265]]) {
    const stick = setup();
    stick.dispatch('pointerdown', x, y);
    assert.deepEqual(stick.game.input, { x: 0, z: 0 });
    assert.equal(stick.knob.style.transform, 'translate(0px,0px)');
    assert(stick.classes.has('active'));
    assert(stick.captures.has(1));
    assert(parseFloat(stick.base.style.left) >= 0 && parseFloat(stick.base.style.left) + 160 <= 360);
    assert(parseFloat(stick.base.style.top) >= 0 && parseFloat(stick.base.style.top) + 160 <= 166);
  }
});

test('radial dead zone ignores thumb jitter and ramps movement smoothly', () => {
  const stick = setup();
  stick.dispatch('pointerdown');
  stick.dispatch('pointermove', 204, 184);
  assert.deepEqual(stick.game.input, { x: 0, z: 0 });
  stick.dispatch('pointermove', 210, 180);
  assert.equal(stick.game.input.x, 4 / 18);
  assert.equal(stick.game.input.z, 0);
});

for (const [size, knobSize] of [[128, 60], [144, 68], [160, 72], [176, 80]]) {
  test(`${size}px joystick reaches running speed with the same short thumb drag`, () => {
    const stick = setup(size, knobSize);
    stick.dispatch('pointerdown');
    stick.dispatch('pointermove', 220, 180);
    assert.equal(stick.game.input.x, 14 / 18);
    stick.dispatch('pointermove', 224, 180);
    assert.equal(stick.game.input.x, 1);
    stick.dispatch('pointermove', 222, 202);
    assert(Math.abs(Math.hypot(stick.game.input.x, stick.game.input.z) - 1) < 1e-10);
    stick.dispatch('pointermove', 208, 180);
    assert.equal(stick.game.input.x, 2 / 18);
  });
}

test('dragging outside the activation zone keeps control and caps diagonal speed', () => {
  const stick = setup();
  stick.dispatch('pointerdown');
  stick.dispatch('pointermove', 700, 680);
  assert(Math.abs(Math.hypot(stick.game.input.x, stick.game.input.z) - 1) < 1e-10);
  const offsets = stick.knob.style.transform.match(/[\d.]+/g).map(Number);
  assert(Math.abs(Math.hypot(...offsets) - 42) < 1e-10);
});

test('a second finger cannot steal or release the moving joystick', () => {
  const stick = setup();
  stick.dispatch('pointerdown');
  stick.dispatch('pointermove', 242, 180);
  stick.dispatch('pointerdown', 100, 200, 2);
  stick.dispatch('pointermove', 50, 250, 2);
  stick.dispatch('pointerup', 50, 250, 2);
  assert.deepEqual(stick.game.input, { x: 1, z: 0 });
  assert.deepEqual([...stick.captures], [1]);
});

for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  test(`${event} stops movement and restores the resting position`, () => {
    const stick = setup();
    stick.dispatch('pointerdown');
    stick.dispatch('pointermove', 242, 180);
    stick.dispatch(event);
    assert.deepEqual(stick.game.input, { x: 0, z: 0 });
    assert.equal(stick.knob.style.transform, '');
    assert(!stick.classes.has('active'));
    assert.equal(stick.captures.size, 0);
    assert.equal(stick.base.style.left, undefined);
    assert.equal(stick.base.style.top, undefined);
    assert.equal(stick.base.style.bottom, undefined);
  });
}

test('pause, blur or resize cleanup releases both keyboard and touch input', () => {
  const stick = setup();
  stick.dispatch('pointerdown');
  stick.dispatch('pointermove', 242, 180);
  stick.run("keys.add('KeyW'); clearInput();");
  stick.dispatch('pointermove', 100, 100);
  assert.deepEqual(stick.game.input, { x: 0, z: 0 });
  assert.equal(stick.captures.size, 0);
});

test('paused games and secondary mouse buttons do not activate movement', () => {
  const stick = setup();
  stick.game.mode = 'paused';
  stick.dispatch('pointerdown');
  stick.game.mode = 'playing';
  stick.dispatch('pointerdown', 200, 180, 1, 2);
  assert.equal(stick.captures.size, 0);
  assert(!stick.classes.has('active'));
});
