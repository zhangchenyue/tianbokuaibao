import * as THREE from 'three';
import { GLTFLoader } from '../vendor/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from '../vendor/geometries/RoundedBoxGeometry.js';
import { COMPILED, CUP, ISLAND, THEMES } from './levels.js';
import { UGC_PARTS, partGeometry, footprint } from './blocks.js';
import { KIT_NAMES, KIT_FOR_BLOCK, makeKit, kitMesh } from './kit.js';
import { findWalkPath } from './walkpath.js';

const COLORS = {
  teal: 0x29cdbb, mint: 0x8ce9d2, cream: 0xfff3db, pink: 0xff79b0,
  coral: 0xff7755, yellow: 0xffd04b, blue: 0x55bdf3, purple: 0xa28af5,
  ink: 0x323456, white: 0xffffff,
  forest: 0x27744f, leaf: 0x83b85c, wood: 0xa97943, amber: 0xe8ad42,
};
const STEP = 1 / 120;
const RADIUS = 0.62;
const HEIGHT = 1.95;
const ISLAND_SCALE = 0.4;
const ISLAND_STREET_Y = -3.1;
const ISLAND_GROUND_Y = -30;
const ISLAND_CENTER = new THREE.Vector3(0, 0, -45);
const EGG_SCALE = 1.7 / 2.3506;
const EGG_ROOT_Y = 0.655781;
const EGG_BOB = 0.2;
const LOOPING = ['run1', 'idle_default', 'idle1', 'jump1_2'];
// The walkable plate has to clear the top of the block it sits on; at the same height the two faces
// are coplanar and z-fight, which reads as the deck surface flickering.
const DECK_LIFT = 0.02;
// Below the island's own base plate: the only place a fall still ends the run.
const VOID_Y = -46;
const ISLAND_CELL = 1;
// Where a direct trip to 蛋仔岛 sets the egg down: flat street (48/49 cells within a step) just east of the
// track, so no deck hangs over the first frame the way it does at x = 0.
const ISLAND_ENTRY = [6, -14];
const ISLAND_STEP = 0.6;
// A jump peaks at 8.4²/(2·23) = 1.53 m, so anything up to this is something the egg can already get on top
// of. Letting a walking player step onto it too is what keeps a furniture nook from becoming a dead end.
const ISLAND_STEP_UP = 1.5;
const ISLAND_SKIN_Y = 0.5;
const GRAVITY = 23;
// The egg's crown sits at 1.44 m and its raised mitts reach 1.66, so a crate at this height rests on the
// hands just over the head instead of hovering out of reach.
const HOLD_BOX_Y = 1.5;
// Half-size of a crate / radius of a ball: what a held prop rests on when it is put down or lands.
const PROP_R = 0.43;
// The throw is a fixed lob — flat speed forward, fixed lift, no pitch control — so a hoop can only be hit
// from one distance band, and that band is what the glowing stand-rings teach.
const THROW_SPEED = 10;
const THROW_LIFT = 5.5;
const CAN_R = 0.26;
const CAN_H = 0.56;
// Island view follow rate: a 45° forward-diagonal turns the view by about 30°/s, a straight run doesn't.
const CAM_TURN = 0.95;
// A roll kicks the egg to ROLL_SPEED and lets it coast: ground grip drops to ROLL_GRIP while rolling and
// recovers over ROLL_COAST seconds afterwards, so speed bleeds off instead of snapping back to a walk.
const ROLL_TIME = 0.8;
const ROLL_SPEED = 11.5;
const ROLL_COOLDOWN = 2.2;
const ROLL_COAST = 0.6;
const ROLL_GRIP = 3.5;
const WALK_GRIP = 15;
// The shell keeps shrugging off hazards for this long after the tumble ends, so coasting out of a pendulum's
// arc does not get the egg flung back the moment the spin stops.
const ROLL_GRACE = 0.15;
// Height of the egg's middle above its feet: the tumble pivots here, so no part of the body goes under the deck.
const EGG_CENTER = 0.72;
const clamp = THREE.MathUtils.clamp;
const damp = THREE.MathUtils.damp;

// Scratch for the hold pose, which runs every frame and must not allocate.
const HOLD_A = new THREE.Vector3();
const HOLD_B = new THREE.Vector3();
const HOLD_AXIS = new THREE.Vector3();
const HOLD_TARGET = new THREE.Vector3();
const HOLD_RIGHT = new THREE.Vector3();
const HOLD_UP = new THREE.Vector3(0, 1, 0);
const HOLD_Q = new THREE.Quaternion();
const HOLD_P = new THREE.Quaternion();
const HOLD_LOCAL = new THREE.Quaternion();

// Slab test: does the camera-to-player segment pass through this volume (optionally grown a little)?
function segmentIntersectsBox(a, b, box, pad = 0) {
  const min = [box.min.x - pad, box.min.y - pad, box.min.z - pad];
  const max = [box.max.x + pad, box.max.y + pad, box.max.z + pad];
  let tMin = 0;
  let tMax = 1;
  for (let i = 0; i < 3; i++) {
    const from = i === 0 ? a.x : i === 1 ? a.y : a.z;
    const to = i === 0 ? b.x : i === 1 ? b.y : b.z;
    const delta = to - from;
    if (Math.abs(delta) < 1e-6) {
      if (from < min[i] || from > max[i]) return false;
      continue;
    }
    let t0 = (min[i] - from) / delta;
    let t1 = (max[i] - from) / delta;
    if (t0 > t1) [t0, t1] = [t1, t0];
    tMin = Math.max(tMin, t0);
    tMax = Math.min(tMax, t1);
    if (tMin > tMax) return false;
  }
  return true;
}

// Mission goals read off the run counters, so the same table drives the live HUD, the pause board and the
// result panel. `latching` goals can only ever be lost — those are worth announcing the moment they break.
const MISSION_KINDS = {
  stars: { test: (goal, run) => run.stars >= (goal.value ?? run.totalStars) },
  falls: { latching: true, test: (goal, run) => run.falls <= goal.value },
  rolls: { latching: true, test: (goal, run) => run.rolls <= goal.value },
  items: { test: (goal, run) => run.itemUses >= goal.value },
  score: { test: (goal, run) => run.score >= goal.value },
};

const runState = (game) => ({
  stars: game.collected, totalStars: game.stars.length,
  falls: game.falls, rolls: game.rolls, itemUses: game.itemUses, elapsed: game.elapsed,
  score: game.score, wave: game.wave,
});

const goalPassed = (goal, run) => (MISSION_KINDS[goal.kind] || { test: () => false }).test(goal, run);

// What each prop is called and what it announces. `box` is the only one held in the hands and thrown;
// everything else goes into the single slot and is used from there.
export const ITEMS = {
  box: { name: '木箱', hold: true, got: '木箱举起来了 · 道具键扔出去，抓举键放下', used: '木箱飞出去了' },
  ball: { name: '皮球', hold: true, got: '皮球举起来了 · 道具键扔出去，抓举键放下', used: '皮球飞出去了' },
  apple: { name: '金苹果', hold: true, got: '金苹果举起来了 · 道具键投进篮子，抓举键放下', used: '金苹果飞出去了' },
  boost: { name: '加速鞋', got: '加速鞋到手', used: '穿好了 · 接下来 6 秒跑得更快' },
  spring: { name: '弹簧', got: '弹簧到手', used: '放好了 · 踩上去就飞起来' },
  portal: { name: '传送球', got: '传送球到手', used: '扔出去了 · 球落在哪恬恬就到哪' },
  rope: { name: '弹跳绳', got: '弹跳绳到手', used: '备好了 · 在空中还能再跳一次' },
};

export class CloudGame {
  constructor(canvas, emit) {
    this.emit = emit;
    this.mode = 'loading';
    this.time = 0;
    this.elapsed = 0;
    this.lastTime = 0;
    this.accumulator = 0;
    this.distance = 0;
    this.falls = 0;
    this.rolls = 0;
    this.goalsLost = [];
    this.collected = 0;
    this.checkpoint = 0;
    this.invulnerable = 0;
    this.rollRemaining = 0;
    this.rollCooldown = 0;
    this.rollCoast = 0;
    this.rollDir = { x: 0, z: 1 };
    this.rollTick = -1;
    this.jumpBuffer = 0;
    this.coyote = 0;
    this.bounceCooldown = 0;
    this.carry = null;
    this.respawnDelay = 0;
    this.items = [];
    this.cans = [];
    this.projectiles = [];
    this.held = null;
    this.slot = null;
    this.boost = 0;
    this.extraJump = 0;
    this.itemUses = 0;
    this.score = 0;
    this.scoreTarget = 0;
    this.wave = 0;
    this.tiles = [];
    this.hoops = [];
    this.stagePhase = 'wait';
    this.stageTimer = 0;
    this.levels = COMPILED;
    this.cup = CUP;
    this.levelIndex = 0;
    this.level = this.levels[0];
    this.input = { x: 0, z: 0 };
    this.position = new THREE.Vector3(this.level.start[0], 0, this.level.start[1]);
    this.velocity = new THREE.Vector3();
    this.spawn = this.position.clone();
    this.grounded = true;
    this.support = null;
    this.platforms = [];
    this.finishPlatform = null;
    this.islandField = null;
    this.islandVolumes = [];
    this.onIsland = false;
    this.islandGreeted = false;
    this.islandSupport = { island: true, top: 0, x: 0, z: 0, dx: 0, dz: 0, belt: 0, turn: 0, round: 0, w: 0, d: 0 };
    this.stars = [];
    this.flags = [];
    // Island progress lives outside the level: coins stay found when the course changes, so the set is
    // never cleared by clearCourse() and is handed to main.js to persist.
    this.coins = [];
    this.coinsTaken = new Set();
    this.door = null;
    this.pendingSecret = false;
    this.autoWalk = null;
    this.mapOpen = false;
    this.idleTime = 0;
    this.mapImage = null;
    this.hazards = [];
    this.bouncers = [];
    this.labels = [];
    this.particles = [];
    this.clouds = [];
    this.blockCache = new Map();
    this.starting = { x: this.level.start[0], y: 0, z: this.level.start[1] };
    this.materials = new Map();
    this.geometries = new Map();
    this.cameraTarget = new THREE.Vector3();
    this.camHeading = Math.PI;
    this.islandRig = false;
    this.courseCasts = true;
    this.inputYaw = Math.PI;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xc7e9ff, 80, 200);
    this.course = new THREE.Group();
    this.scene.add(this.course);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.camera = new THREE.PerspectiveCamera(43, 1, 0.35, 500);
    this.camera.position.set(24, 21, 33);
    this.hemi = new THREE.HemisphereLight(0xe5f5ff, 0xabb0dc, 2.0);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff3e6, 2.6);
    this.sun.position.set(-18, 32, 16);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = -29;
    this.sun.shadow.camera.right = 29;
    this.sun.shadow.camera.top = 34;
    this.sun.shadow.camera.bottom = -34;
    this.sun.shadow.camera.far = 100;
    this.sun.shadow.normalBias = 0.055;
    this.sun.shadow.bias = -0.00015;
    this.scene.add(this.sun, this.sun.target);
    this.makeSky();
    this.resize();
    this.renderer.setAnimationLoop((now) => this.frame(now));
  }

  material(color, roughness = 0.44) {
    const key = `${color}:${roughness}`;
    if (!this.materials.has(key)) this.materials.set(key, new THREE.MeshStandardMaterial({ color, roughness }));
    return this.materials.get(key);
  }

  box(w, h, d, color, x = 0, y = 0, z = 0, radius = 0.12) {
    const r = Math.min(radius, w / 2, h / 2, d / 2);
    const key = `box:${w}:${h}:${d}:${r}`;
    if (!this.geometries.has(key)) this.geometries.set(key, new RoundedBoxGeometry(w, h, d, 2, r));
    const mesh = new THREE.Mesh(this.geometries.get(key), this.material(color));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  sphere(radius, color, x, y, z, scale = [1, 1, 1]) {
    const key = `sphere:${radius}`;
    if (!this.geometries.has(key)) this.geometries.set(key, new THREE.SphereGeometry(radius, 20, 14));
    const mesh = new THREE.Mesh(this.geometries.get(key), this.material(color));
    mesh.position.set(x, y, z);
    mesh.scale.set(...scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  cylinder(radius, height, color, x, y, z, sides = 26) {
    const key = `cylinder:${radius}:${height}:${sides}`;
    if (!this.geometries.has(key)) this.geometries.set(key, new THREE.CylinderGeometry(radius, radius, height, sides));
    const mesh = new THREE.Mesh(this.geometries.get(key), this.material(color));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  ring(radius, tube, color, x, y, z) {
    const key = `ring:${radius}:${tube}`;
    if (!this.geometries.has(key)) this.geometries.set(key, new THREE.TorusGeometry(radius, tube, 10, 40));
    const mesh = new THREE.Mesh(this.geometries.get(key), this.material(color));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    return mesh;
  }

  makeSky() {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(230, 24, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { top: { value: new THREE.Color(0x6bbcf6) }, bottom: { value: new THREE.Color(0xe5eaff) } },
      vertexShader: 'varying vec3 vPosition; void main(){vPosition=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: 'uniform vec3 top;uniform vec3 bottom;varying vec3 vPosition;void main(){float h=smoothstep(-0.12,0.5,normalize(vPosition).y);gl_FragColor=vec4(mix(bottom,top,h),1.0);\n#include <colorspace_fragment>\n}',
      toneMapped: false,
      depthWrite: false,
    }));
    this.skyMaterial = sky.material;
    this.scene.add(sky);
    const positions = [[-18,-5,9,3],[17,-6,-8,3.5],[-20,-6,-26,3],[20,-5,-43,3.6],[-17,-5,-66,3],[22,-4,-83,4],[-37,12,-85,3],[28,15,-112,4],[-30,9,-20,2],[32,8,13,2],[-7,-9,25,4]];
    for (let i = 0; i < positions.length; i++) {
      const [x, y, z, s] = positions[i];
      const cloud = new THREE.Group();
      cloud.position.set(x, y, z);
      cloud.add(this.sphere(s, COLORS.white, 0, 0, 0, [1.8, 0.65, 1]));
      cloud.add(this.sphere(s * 0.75, COLORS.white, -s, 0.65 * s, 0, [1, 0.8, 1]));
      cloud.add(this.sphere(s * 0.95, COLORS.white, s * 0.35, 0.85 * s, 0, [1, 0.95, 1]));
      cloud.traverse((o) => { o.castShadow = false; });
      this.clouds.push({ mesh: cloud, y, phase: i * 1.8 });
      this.scene.add(cloud);
    }
    for (const [x, y, z, color] of [[-20,12,-55,COLORS.coral],[22,15,-75,COLORS.yellow],[-14,19,-110,COLORS.purple]]) {
      const balloon = new THREE.Group();
      balloon.position.set(x, y, z);
      balloon.add(this.sphere(2.3, color, 0, 2, 0, [1, 1.24, 1]));
      balloon.add(this.box(1.15, 0.8, 1.15, COLORS.cream, 0, -1.8, 0));
      for (const dx of [-0.45, 0.45]) balloon.add(this.cylinder(0.035, 2.2, COLORS.cream, dx, -0.7, 0));
      this.scene.add(balloon);
    }
  }

  async load() {
    const names = ['prop-tree', 'prop-flower', 'mushrooms', 'star', 'flag', 'spring', 'eggy-danzai01', 'island-backdrop',
      ...KIT_NAMES.map((name) => `kit/${name}`)];
    const loader = new GLTFLoader();
    let count = 0;
    this.assets = Object.fromEntries(await Promise.all(names.map(async (name) => {
      const gltf = await loader.loadAsync(`./assets/${name}.glb`);
      gltf.scene.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      this.emit('loading', ++count / names.length);
      return [name, gltf];
    })));
    this.kit = makeKit(Object.fromEntries(KIT_NAMES.map((name) => [name, this.assets[`kit/${name}`]])));
    this.makeBackdrop();
    this.buildIslandCollider();
    this.buildCourse();
    this.makePlayer();
    this.mode = 'home';
    this.emit('ready');
  }

  makeBackdrop() {
    // Scenery only. The course keeps its own collision, and the island is far enough below the
    // track that shadow passes would cost 198 draw calls the player can barely see.
    const model = this.assets['island-backdrop'].scene;
    const bounds = new THREE.Box3().setFromObject(model);
    const center = bounds.getCenter(new THREE.Vector3());
    model.traverse((node) => {
      if (!node.isMesh) return;
      node.castShadow = false;
      node.receiveShadow = false;
      const material = node.material;
      // The backdrop was packed with every material OPAQUE, so the street and shop decals keep their
      // PNG alpha as solid black. Discarding the transparent texels fixes it without re-exporting the
      // model, and costs nothing on the JPEG skins, whose alpha is always 1.
      if (material && material.map && material.transparent !== true) material.alphaTest = 0.5;
    });
    model.scale.setScalar(ISLAND_SCALE);
    model.position.set(
      ISLAND_CENTER.x - center.x * ISLAND_SCALE,
      ISLAND_GROUND_Y - ISLAND_STREET_Y * ISLAND_SCALE,
      ISLAND_CENTER.z - center.z * ISLAND_SCALE,
    );
    this.scene.add(model);
    this.backdrop = model;
  }

  // The island is scenery until the player can stand on it. Rasterising its up-facing skin into a
  // 1 m height field gives the free-roam layer without 173 mesh colliders and without a single extra
  // draw call; only the highest surface per cell survives, so roofs read as ground and streets under
  // them do not exist as a separate level.
  buildIslandCollider() {
    this.backdrop.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(this.backdrop);
    const cols = Math.ceil((bounds.max.x - bounds.min.x) / ISLAND_CELL);
    const rows = Math.ceil((bounds.max.z - bounds.min.z) / ISLAND_CELL);
    const data = new Float32Array(cols * rows).fill(-Infinity);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const edge = new THREE.Vector3();
    const normal = new THREE.Vector3();
    this.backdrop.traverse((mesh) => {
      const position = mesh.geometry?.attributes?.position;
      if (!mesh.isMesh || !position) return;
      const index = mesh.geometry.index;
      const steps = index ? index.count : position.count;
      let upArea = 0;
      for (let t = 0; t < steps; t += 3) {
        const i0 = index ? index.getX(t) : t;
        const i1 = index ? index.getX(t + 1) : t + 1;
        const i2 = index ? index.getX(t + 2) : t + 2;
        a.fromBufferAttribute(position, i0).applyMatrix4(mesh.matrixWorld);
        b.fromBufferAttribute(position, i1).applyMatrix4(mesh.matrixWorld);
        c.fromBufferAttribute(position, i2).applyMatrix4(mesh.matrixWorld);
        if (Math.max(a.y, b.y, c.y) >= ISLAND_SKIN_Y) continue;
        normal.subVectors(b, a).cross(edge.subVectors(c, a));
        const area = normal.length() * 0.5;
        if (area === 0 || normal.normalize().y < 0.5) continue;
        upArea += area;
        const x0 = Math.max(0, Math.floor((Math.min(a.x, b.x, c.x) - bounds.min.x) / ISLAND_CELL));
        const x1 = Math.min(cols - 1, Math.floor((Math.max(a.x, b.x, c.x) - bounds.min.x) / ISLAND_CELL));
        const z0 = Math.max(0, Math.floor((Math.min(a.z, b.z, c.z) - bounds.min.z) / ISLAND_CELL));
        const z1 = Math.min(rows - 1, Math.floor((Math.max(a.z, b.z, c.z) - bounds.min.z) / ISLAND_CELL));
        const jx = b.x - a.x, jz = b.z - a.z, kx = c.x - a.x, kz = c.z - a.z;
        const det = jx * kz - kx * jz;
        if (Math.abs(det) < 1e-9) continue;
        for (let cz = z0; cz <= z1; cz++) {
          const pz = bounds.min.z + (cz + 0.5) * ISLAND_CELL;
          for (let cx = x0; cx <= x1; cx++) {
            const px = bounds.min.x + (cx + 0.5) * ISLAND_CELL;
            const qx = px - a.x, qz = pz - a.z;
            const u = (qx * kz - kx * qz) / det;
            const v = (jx * qz - qx * jz) / det;
            if (u < 0 || v < 0 || u + v > 1) continue;
            const y = a.y + u * (b.y - a.y) + v * (c.y - a.y);
            const cell = cz * cols + cx;
            if (y > data[cell]) data[cell] = y;
          }
        }
      }
      // Standing on a slab means it should catch the sun, so the big walkable skins opt back into the
      // shadow pass; the decorative rest of the island stays out of it.
      if (upArea >= 20) mesh.receiveShadow = true;
    });
    this.islandField = { cols, rows, minX: bounds.min.x, minZ: bounds.min.z, data };
    // The camera can end up inside an island building while the player is at its foot. Cache the
    // individual volumes (not the sprawling ground plate) so those can be opened away on demand.
    this.islandVolumes = [];
    for (const child of this.backdrop.children) {
      const box = new THREE.Box3().setFromObject(child);
      const size = box.getSize(new THREE.Vector3());
      if (Math.max(size.x, size.z) > 26) continue;
      this.islandVolumes.push({ node: child, box });
    }
  }

  // Click-to-walk on the island. The route is planned over the same height field the egg walks on; springs,
  // the ladder pads and the gate are fenced off so the walk never launches the egg or switches level by accident.
  walkTo(x, z) {
    if (this.mode !== 'playing' || !this.islandField) return { ok: false, why: 'mode' };
    if (this.support !== this.islandSupport) return { ok: false, why: 'ground' };
    const field = this.islandField;
    const tower = ISLAND.tower;
    const [sx, sz] = tower.spring.at;
    let goal = { x, z };
    let towerHint = false;
    if (Math.abs(x - sx) <= 5 && z <= sz + 1 && z >= tower.deck.at[1] - tower.deck.size[2] / 2 - 1) {
      goal = { x: sx, z: sz + 3.6 };
      towerHint = true;
    }
    const blocked = new Uint8Array(field.cols * field.rows);
    const fence = (cx, cz, reach, accept) => {
      const c0 = Math.max(0, Math.floor((cx - reach - field.minX) / ISLAND_CELL));
      const c1 = Math.min(field.cols - 1, Math.floor((cx + reach - field.minX) / ISLAND_CELL));
      const r0 = Math.max(0, Math.floor((cz - reach - field.minZ) / ISLAND_CELL));
      const r1 = Math.min(field.rows - 1, Math.floor((cz + reach - field.minZ) / ISLAND_CELL));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const px = field.minX + (c + 0.5) * ISLAND_CELL;
        const pz = field.minZ + (r + 0.5) * ISLAND_CELL;
        if (accept(field.data[r * field.cols + c], px, pz)) blocked[r * field.cols + c] = 1;
      }
    };
    for (const bouncer of this.bouncers) {
      fence(bouncer.x, bouncer.z, bouncer.radius + 1, (top, px, pz) => Math.hypot(px - bouncer.x, pz - bouncer.z) < bouncer.radius + 0.9 && Math.abs(top - bouncer.y) < 2);
    }
    for (const pad of this.platforms) {
      if (!pad.route) continue;
      fence(pad.x, pad.z, Math.max(pad.w, pad.d) / 2 + 1.2, (top, px, pz) => Math.abs(px - pad.x) < pad.w / 2 + 0.8 && Math.abs(pz - pad.z) < pad.d / 2 + 0.8 && pad.top > top && pad.base - top < HEIGHT + 0.3);
    }
    if (this.door) fence(this.door.x, this.door.z, 3.4, (top, px, pz) => Math.hypot(px - this.door.x, pz - this.door.z) < 3.4);
    fence(this.position.x, this.position.z, 2.6, (top, px, pz) => {
      blocked[Math.floor((pz - field.minZ) / ISLAND_CELL) * field.cols + Math.floor((px - field.minX) / ISLAND_CELL)] = 0;
      return false;
    });
    const route = findWalkPath(field, ISLAND_CELL, this.position, goal, { blocked });
    if (!route) return { ok: false, why: 'far' };
    if (route.points.length === 0) return { ok: false, why: 'here' };
    this.autoWalk = { points: route.points, index: 0, stall: 0, best: Infinity };
    return { ok: true, exact: route.exact, towerHint, points: route.points };
  }

  cancelWalk() {
    this.autoWalk = null;
  }

  // Translates the next waypoint into the camera-frame stick the physics already reads, so the egg is
  // steered by exactly the same rules as a player holding the keys. Any real input hands control back.
  autoWalkInput(dt) {
    const walk = this.autoWalk;
    if (!walk) return null;
    if (this.input.x !== 0 || this.input.z !== 0 || this.respawnDelay > 0) {
      this.autoWalk = null;
      return null;
    }
    let target = walk.points[walk.index];
    let dx = target.x - this.position.x;
    let dz = target.z - this.position.z;
    let distance = Math.hypot(dx, dz);
    const last = walk.index === walk.points.length - 1;
    if (distance < (last ? 0.3 : 0.7)) {
      walk.index++;
      if (walk.index >= walk.points.length) {
        this.autoWalk = null;
        this.emit('arrive');
        return null;
      }
      target = walk.points[walk.index];
      dx = target.x - this.position.x;
      dz = target.z - this.position.z;
      distance = Math.hypot(dx, dz);
      walk.best = Infinity;
      walk.stall = 0;
    }
    if (distance < walk.best - 0.15) {
      walk.best = distance;
      walk.stall = 0;
    } else {
      walk.stall += dt;
      if (walk.stall > 1.6) {
        this.autoWalk = null;
        this.emit('toast', '路上被挡住了 · 在地图上重新选一个地方');
        return null;
      }
    }
    const fx = Math.sin(this.inputYaw);
    const fz = Math.cos(this.inputYaw);
    const ux = dx / distance;
    const uz = dz / distance;
    return { x: -ux * fz + uz * fx, z: -(ux * fx + uz * fz) };
  }

  // A top-down picture of 蛋仔岛, rendered once from the real model so the map matches what the player sees.
  islandMap() {
    const field = this.islandField;
    const width = field.cols * ISLAND_CELL;
    const depth = field.rows * ISLAND_CELL;
    const bounds = { minX: field.minX, minZ: field.minZ, width, depth };
    if (!this.mapImage) {
      const scale = Math.min(6, 1400 / Math.max(width, depth));
      const w = Math.round(width * scale);
      const h = Math.round(depth * scale);
      const target = new THREE.WebGLRenderTarget(w, h, { colorSpace: THREE.SRGBColorSpace, samples: 4 });
      const camera = new THREE.OrthographicCamera(-width / 2, width / 2, depth / 2, -depth / 2, 1, 600);
      const cx = field.minX + width / 2;
      const cz = field.minZ + depth / 2;
      camera.up.set(0, 0, -1);
      camera.position.set(cx, 200, cz);
      camera.lookAt(cx, 0, cz);
      const hidden = [];
      for (const child of this.scene.children) {
        if (child === this.backdrop || child.isLight) continue;
        if (child.visible) { child.visible = false; hidden.push(child); }
      }
      for (const volume of this.islandVolumes) volume.node.visible = true;
      const fog = this.scene.fog;
      this.scene.fog = null;
      const shadows = this.renderer.shadowMap.enabled;
      this.renderer.shadowMap.enabled = false;
      this.renderer.setRenderTarget(target);
      this.renderer.setClearColor(0xdfe9ff, 1);
      this.renderer.clear();
      this.renderer.render(this.scene, camera);
      const pixels = new Uint8Array(w * h * 4);
      this.renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels);
      this.renderer.setRenderTarget(null);
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.shadowMap.enabled = shadows;
      this.scene.fog = fog;
      for (const child of hidden) child.visible = true;
      target.dispose();
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const image = new ImageData(w, h);
      for (let row = 0; row < h; row++) {
        image.data.set(pixels.subarray((h - 1 - row) * w * 4, (h - row) * w * 4), row * w * 4);
      }
      canvas.getContext('2d').putImageData(image, 0, 0);
      this.mapImage = canvas;
    }
    return { image: this.mapImage, bounds };
  }

  mapMarks() {
    const tower = ISLAND.tower;
    return {
      player: { x: this.position.x, z: this.position.z, yaw: this.player ? this.player.rotation.y : 0 },
      coins: this.coins.map((coin) => ({ x: coin.x, z: coin.z, taken: coin.taken, name: coin.name })),
      gate: this.door ? { x: this.door.x, z: this.door.z } : null,
      tower: { x: tower.deck.at[0], z: tower.deck.at[1] },
      ladder: { x: -9.5, z: 9 },
      route: this.autoWalk ? this.autoWalk.points.slice(this.autoWalk.index) : null,
    };
  }

  setMapOpen(open) {
    this.mapOpen = open;
    if (open) this.input.x = this.input.z = 0;
  }

  islandTopAt(x, z) {
    const field = this.islandField;
    if (!field) return -Infinity;
    const cx = Math.floor((x - field.minX) / ISLAND_CELL);
    const cz = Math.floor((z - field.minZ) / ISLAND_CELL);
    if (cx < 0 || cz < 0 || cx >= field.cols || cz >= field.rows) return -Infinity;
    return field.data[cz * field.cols + cx];
  }

  asset(name, height, x, y, z) {
    const model = this.assets[name].scene.clone(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const scale = height / size.y;
    model.scale.multiplyScalar(scale);
    model.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
    const group = new THREE.Group();
    group.add(model);
    group.position.set(x, y, z);
    return group;
  }

  levelInfo() {
    const level = this.level;
    return {
      index: this.levelIndex,
      id: level.id,
      name: level.name,
      tier: level.tier,
      badge: level.badge,
      brief: level.brief,
      stars: level.stars.length,
      checkpoints: level.checkpoints.length,
      hazards: level.hazards.length,
      missions: level.missions.map(({ label, hint }) => ({ label, hint: hint || null })),
      stage: level.stage
        ? { kind: level.stage.kind, target: level.stage.kind === 'explore' ? level.stars.length : level.stage.target ?? level.stage.waves }
        : { kind: 'race' },
      map: level.map || null,
    };
  }

  selectLevel(index) {
    this.levelIndex = clamp(Math.trunc(index), 0, this.levels.length - 1);
    this.level = this.levels[this.levelIndex];
    this.buildCourse();
    this.position.set(this.starting.x, this.starting.y, this.starting.z);
    this.spawn.copy(this.position);
    this.velocity.set(0, 0, 0);
    this.support = null;
    this.grounded = true;
  }

  // Island progress is restored at boot, before any course has been built, and coins are rebuilt with every
  // course — so this seeds the set and re-applies it to whatever is standing there now.
  setCoinProgress(ids) {
    const known = new Set(ISLAND.coins.map((coin) => coin.id));
    this.coinsTaken = new Set(Array.isArray(ids) ? ids.filter((id) => known.has(id)) : []);
    for (const coin of this.coins) {
      coin.taken = this.coinsTaken.has(coin.id);
      coin.mesh.visible = !coin.taken;
    }
  }

  clearCourse() {
    this.course.clear();
    for (const list of [this.platforms, this.stars, this.flags, this.hazards, this.bouncers, this.labels, this.items, this.projectiles, this.coins, this.cans, this.tiles, this.hoops]) list.length = 0;
    this.finishPlatform = null;
    this.door = null;
    this.pendingSecret = false;
    this.particles = [];
    this.held = null;
    this.slot = null;
  }

  // One authored part of a course: a UGC block, its walkable deck, and whatever the level data hangs
  // off it — rails, conveyor stripes, a spin rate, an oscillation, a launch pad or a checkpoint flag.
  placePart(part) {
    const [sw, h, sd] = part.size;
    const group = new THREE.Group();
    group.position.set(part.x, part.base, part.z);
    const official = KIT_FOR_BLOCK[part.b];
    const color = COLORS[part.color] ?? COLORS.pink;
    if (part.skin === 'mushroom') {
      group.add(this.cylinder(sw * 0.18, h * 0.7, COLORS.cream, 0, h * 0.35, 0));
      const cap = this.sphere(1, color, 0, h * 0.6, 0);
      cap.scale.set(sw / 2, h * 0.4, sd / 2);
      group.add(cap);
      for (let i = 0; i < 5; i++) {
        const angle = i * Math.PI * 2 / 5;
        const spot = this.sphere(0.14, COLORS.cream, Math.cos(angle) * sw * 0.28, h * 0.93, Math.sin(angle) * sd * 0.28);
        spot.scale.y = 0.25;
        group.add(spot);
      }
    } else for (let i = 0; i < part.tiles; i++) {
      const mesh = official
        ? kitMesh(this.kit, official, [sw, h, sd], color)
        : new THREE.Mesh(partGeometry(part.b, sw, h, sd, this.blockCache), this.material(COLORS[part.color] ?? COLORS.white));
      mesh.position.x = -part.w / 2 + sw / 2 + i * sw;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    const round = footprint(UGC_PARTS[part.b], part.w, part.d).shape === 'round' ? Math.min(part.w, part.d) / 2 : 0;
    // Official tiles already carry their own walkable top face; only the rebuilt shapes need a plate.
    if (part.walk && !official && part.skin !== 'mushroom') {
      const deckColor = this.level.map === 'oz' ? color : COLORS.white;
      group.add(round
        ? this.cylinder(round - 0.22, 0.16, deckColor, 0, h - 0.08 + DECK_LIFT, 0)
        : this.box(part.w - 0.5, 0.16, part.d - 0.5, deckColor, 0, h - 0.08 + DECK_LIFT, 0, 0.07));
    }
    if (part.rails) {
      for (const side of [-1, 1]) {
        group.add(this.box(0.34, 0.6, part.d - 0.3, COLORS.white, side * (part.w / 2 - 0.18), h + 0.3, 0, 0.16));
        group.add(this.box(0.38, 0.16, part.d - 0.3, this.level.map === 'oz' ? COLORS.leaf : COLORS.pink, side * (part.w / 2 - 0.18), h + 0.61, 0, 0.075));
      }
    }
    this.course.add(group);

    if (part.walk) {
      const platform = {
        x: part.x, z: part.z, w: part.w, d: part.d, top: part.top, base: part.base, group, round,
        dx: 0, dz: 0, offset: 0, rails: Boolean(part.rails), belt: part.belt || 0, turn: part.turn || 0,
        move: part.move ? { ...part.move } : null, stripes: null,
        tag: part.tag || null, tile: Boolean(part.tile), gone: false,
      };
      if (platform.belt) {
        const stripes = [];
        const count = Math.max(3, Math.round((part.d + 1.4) / 1.4));
        for (let i = 0; i < count; i++) {
          const stripe = this.level.map === 'oz'
            ? this.asset('prop-flower', 0.45, 0, h + DECK_LIFT + 0.03, 0)
            : this.box(Math.max(0.6, part.w - 1), 0.05, 0.18, COLORS.white, 0, h + DECK_LIFT + 0.03, 0, 0.02);
          group.add(stripe);
          stripes.push({ mesh: stripe, phase: i / count });
        }
        platform.stripes = stripes;
      }
      this.platforms.push(platform);
      // The finish has to be the deck the egg is actually standing on, so keep the physics object itself.
      if (part.tag === 'finish') this.finishPlatform = platform;
      if (part.checkpoint) platform.checkpoint = part.checkpoint;
    }
    if (part.bounce) {
      const pad = { x: part.x, z: part.z, y: part.top, radius: Math.min(part.w, part.d) / 2, ...part.bounce };
      this.bouncers.push(pad);
      if (part.skin !== 'mushroom') this.course.add(this.asset('spring', 0.7, pad.x, pad.y, pad.z));
    }
    if (part.label) this.labels.push({ x: part.x, z: part.z, name: part.label });
    return group;
  }

  addSign(sign) {
    const plate = this.text(sign.text, 4.8, 0.85, '#323456', '#fff3db');
    plate.position.set(sign.x, sign.y, sign.z);
    this.course.add(plate);
  }

  addArch(x, z, top, color, label) {
    const arch = new THREE.Group();
    arch.position.set(x, top, z);
    for (const side of [-1, 1]) {
      arch.add(this.box(0.8, 4.8, 0.8, color, side * 3.9, 2.4, 0, 0.36));
      arch.add(this.sphere(0.52, COLORS.yellow, side * 3.9, 5.2, 0));
    }
    arch.add(this.box(8.6, 1.2, 0.8, color, 0, 4.8, 0, 0.38));
    const sign = this.text(label, 5.8, 0.78, '#ffffff', `#${color.toString(16).padStart(6, '0')}`);
    sign.position.set(0, 4.8, 0.41);
    arch.add(sign);
    this.course.add(arch);
    for (let i = 0; i < 10; i++) {
      for (let j = 0; j < 2; j++) {
        this.course.add(this.box(0.7, 0.025, 0.45, (i + j) % 2 ? color : COLORS.white, -3.15 + i * 0.7, top + 0.025, z + 1 + j * 0.45, 0.002));
      }
    }
    return arch;
  }

  placeHazard(hz) {
    const color = COLORS[hz.color] ?? COLORS.coral;
    const group = new THREE.Group();
    const hazard = { kind: hz.kind, x: hz.x, z: hz.z, y: hz.y, tip: hz.tip, color, group, center: new THREE.Vector3(hz.x, hz.y, hz.z) };
    this.course.add(group);
    this.hazards.push(hazard);
    if (hz.kind === 'bar') {
      const [, ty, tz] = hz.thickness;
      hazard.speed = hz.speed;
      hazard.phase = hz.phase || 0;
      hazard.arm = hz.arm;
      hazard.half = ty / 2;
      hazard.bottom = hz.y - ty / 2;
      hazard.top = hz.y + ty / 2;
      group.position.set(hz.x, hz.y, hz.z);
      // The official 旋转杆 is modelled along x and stands on y = 0, so it is lowered onto the hazard centre.
      const sweep = kitMesh(this.kit, 'xuanzhuangan', [hz.arm * 2, ty, tz], color, 'scale');
      sweep.position.y = -ty / 2;
      group.add(sweep);
      const deck = this.floorTopAt(hz.x, hz.z);
      const height = hz.y + hazard.half - deck;
      this.course.add(this.cylinder(0.24, height, COLORS.white, hz.x, deck + height / 2, hz.z, 14));
      const track = this.ring(hz.arm + 0.4, 0.07, COLORS.white, hz.x, deck + 0.05, hz.z);
      track.rotation.x = -Math.PI / 2;
      this.course.add(track);
    } else if (hz.kind === 'pendulum') {
      hazard.length = hz.length;
      hazard.radius = hz.radius;
      hazard.speed = hz.speed;
      hazard.phase = hz.phase || 0;
      const pivot = new THREE.Group();
      pivot.position.set(hz.x, hz.y, hz.z);
      pivot.add(this.cylinder(0.09, hz.length, this.level.map === 'oz' ? COLORS.forest : COLORS.white, 0, -hz.length / 2, 0, 12));
      if (this.level.map === 'oz') {
        for (let i = 1; i < 5; i++) {
          const leaf = this.sphere(0.25, COLORS.leaf, i % 2 ? 0.15 : -0.15, -hz.length * i / 5, 0);
          leaf.scale.set(1.5, 0.45, 0.7);
          pivot.add(leaf);
        }
      }
      const bob = this.blockMesh(hz.part || 'qti', [hz.radius * 2, hz.radius * 2, hz.radius * 2], color);
      bob.position.set(0, -hz.length, 0);
      pivot.add(bob);
      group.add(pivot);
      hazard.pivot = pivot;
      const deck = this.floorTopAt(hz.x, hz.z);
      const height = hz.y - deck;
      const frameColor = this.level.map === 'oz' ? COLORS.wood : COLORS.purple;
      this.course.add(this.box(hz.length * 2.1, 0.42, 0.5, frameColor, hz.x, hz.y + 0.2, hz.z, 0.2));
      for (const side of [-1, 1]) this.course.add(this.box(0.34, height, 0.44, frameColor, hz.x + side * hz.length * 1.02, deck + height / 2, hz.z, 0.15));
    } else if (hz.kind === 'roller') {
      hazard.radius = hz.radius;
      hazard.speed = hz.speed;
      hazard.phase = hz.phase || 0;
      hazard.from = hz.from;
      hazard.to = hz.to;
      hazard.spin = 0;
      hazard.mesh = this.blockMesh(hz.part || 'qti', [hz.radius * 2, hz.radius * 2, hz.radius * 2], color);
      hazard.mesh.position.copy(hazard.center);
      this.course.add(hazard.mesh);
      const deck = this.floorTopAt(hz.x, hz.z);
      const height = Math.max(0.6, hz.y - hz.radius - deck);
      for (const side of [-1, 1]) {
        this.course.add(this.box(0.3, height, 1.3, COLORS.white, hz.x + side * (Math.max(Math.abs(hz.from), Math.abs(hz.to)) + 0.4), deck + height / 2, hz.z, 0.12));
      }
    } else {
      const [w, h, d] = hz.size;
      hazard.span = hz.span;
      hazard.speed = hz.speed;
      hazard.phase = hz.phase || 0;
      hazard.halfX = w / 2;
      hazard.halfY = h / 2;
      hazard.halfZ = d / 2;
      hazard.mesh = this.blockMesh(hz.part || 'llzhu', hz.size, color);
      hazard.mesh.position.set(hz.x, hz.y, hz.z);
      this.course.add(hazard.mesh);
      hazard.center.set(hz.x, hz.y, hz.z);
      const top = hz.y + h / 2;
      for (const [ox, oz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        this.course.add(this.cylinder(0.08, hz.span + h + 3, COLORS.white, hz.x + ox * (w / 2 - 0.35), top + (hz.span + 3) / 2, hz.z + oz * (d / 2 - 0.35), 10));
      }
    }
  }

  // Reuses the course kit for a hazard body so swinging/rolling props share the block geometry cache.
  blockMesh(name, size, color) {
    const mesh = new THREE.Mesh(partGeometry(name, size[0], size[1], size[2], this.blockCache), this.material(color));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  // The props stand on decks, and a hazard usually sits in the gap between two of them, so the nearest
  // footprint decides what level its frame is anchored to.
  floorTopAt(x, z) {
    let top = 0;
    let nearest = Infinity;
    for (const platform of this.platforms) {
      if (platform.route || platform.gone || !this.contains(platform, x, z, 3)) continue;
      const distance = Math.abs(platform.z - z);
      if (distance < nearest) {
        nearest = distance;
        top = platform.top;
      }
    }
    return top;
  }

  text(text, width, height, color = '#355e55', background = '#fff7df') {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = Math.round(512 * height / width);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = color;
    ctx.font = `800 ${Math.round(canvas.height * 0.46)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture }));
    return mesh;
  }

  arrow(x, y, z, color = COLORS.teal) {
    const group = new THREE.Group();
    for (const direction of [-1, 1]) {
      const part = this.box(0.13, 0.018, 0.7, color, direction * 0.21, 0, 0, 0.005);
      part.rotation.y = direction * -Math.PI / 4;
      group.add(part);
    }
    group.position.set(x, y + DECK_LIFT + 0.015, z);
    this.course.add(group);
  }

  checkpointAt(part, index) {
    const ring = this.ring(0.85, 0.1, COLORS.yellow, part.x, part.top + DECK_LIFT + 0.06, part.z);
    ring.rotation.x = -Math.PI / 2;
    const flag = this.asset('flag', 2.1, part.x - Math.min(part.w / 2 - 1.2, 3.2), part.top, part.z);
    this.course.add(ring, flag);
    this.flags.push({ x: part.x, z: part.z, top: part.top, w: part.w, d: part.d, index, ring, active: false,
      // The deck itself, not the column of air under it: the island street runs beneath every checkpoint.
      platform: this.platforms.find((p) => p.checkpoint === index) });
  }

  addStar(star) {
    // The 密道 asks for cloud coins, so a star marked `coin` is drawn with the island's coin mesh instead.
    const mesh = star.coin ? this.coinMesh() : this.asset('star', 0.85, star.x, star.y, star.z);
    mesh.position.set(star.x, star.y, star.z);
    this.course.add(mesh);
    this.stars.push({ mesh, x: star.x, y: star.y, z: star.z, risk: star.risk, collected: false });
  }

  addItem(item) {
    const mesh = this.itemMesh(item.kind);
    mesh.position.set(item.x, item.y, item.z);
    this.course.add(mesh);
    this.items.push({ ...item, mesh, taken: false, rests: Boolean(item.still), still: Boolean(item.still), home: [item.x, item.y, item.z] });
  }

  // Small props, all built from the course kit so they share the cached geometry and read as part of the
  // same toy box as the decks they stand on.
  itemMesh(kind) {
    const group = new THREE.Group();
    if (kind === 'box') {
      group.add(this.blockMesh('fkuai', [0.86, 0.86, 0.86], COLORS.coral));
    } else if (kind === 'ball') {
      group.add(this.sphere(0.42, COLORS.blue, 0, 0, 0));
      group.add(this.ring(0.425, 0.05, COLORS.white, 0, 0, 0));
    } else if (kind === 'apple') {
      const fruit = this.sphere(0.42, COLORS.amber, 0, 0, 0);
      fruit.scale.y = 0.9;
      group.add(fruit, this.cylinder(0.04, 0.23, COLORS.wood, 0, 0.42, 0));
      const leaf = this.sphere(0.17, COLORS.forest, 0.14, 0.46, 0);
      leaf.scale.set(1, 0.3, 0.55);
      group.add(leaf);
    } else if (kind === 'boost') {
      group.add(this.blockMesh('zfpian', [0.86, 0.62, 1.1], COLORS.yellow));
      group.add(this.box(0.52, 0.16, 0.86, COLORS.pink, 0, 0.44, 0, 0.07));
    } else if (kind === 'spring') {
      group.add(this.asset('spring', 0.72, 0, 0, 0));
    } else if (kind === 'portal') {
      group.add(this.sphere(0.42, COLORS.purple, 0, 0, 0));
      const ring = this.ring(0.58, 0.07, COLORS.teal, 0, 0, 0);
      ring.rotation.x = -Math.PI / 2;
      group.add(ring);
    } else {
      const loop = this.ring(0.46, 0.1, COLORS.pink, 0, 0, 0);
      loop.rotation.x = -Math.PI / 2;
      group.add(loop);
      for (const side of [-1, 1]) group.add(this.box(0.16, 0.34, 0.16, COLORS.white, side * 0.44, 0.12, 0, 0.06));
    }
    return group;
  }

  // A map sets the sky, the fog and the studio lights, so the same island reads as 糖果街 under 积木乐园 and
  // as 蘑菇巷 under 绿野仙踪. Practice courses and the 密道 keep the base sky.
  applyTheme() {
    const theme = THEMES[this.level.map] || THEMES.base;
    this.skyMaterial.uniforms.top.value.set(theme.sky[0]);
    this.skyMaterial.uniforms.bottom.value.set(theme.sky[1]);
    this.scene.fog.color.set(theme.fog);
    this.hemi.color.set(theme.hemi[0]);
    this.hemi.groundColor.set(theme.hemi[1]);
    this.sun.color.set(theme.sun);
  }

  // Street dressing for the map's island: props stand on the skin the courses hang over, at whatever height
  // the height field says (a rooftop is fine - the point is that each map has its own street furniture).
  streetTheme() {
    const theme = THEMES[this.level.map];
    if (!theme) return;
    for (const spot of theme.street) {
      const [x, z] = spot.at;
      const ground = this.islandTopAt(x, z);
      if (ground === -Infinity) continue;
      if (spot.kind === 'candy') this.candyStack(x, ground, z, spot.color);
      else if (spot.kind === 'mushroom') this.course.add(this.asset('mushrooms', spot.h ?? 2.2, x, ground, z));
      else if (spot.kind === 'tree') this.course.add(this.asset('prop-tree', spot.h ?? 3.2, x, ground, z));
    }
    if (theme.sign) {
      const [x, z] = theme.sign.at;
      const ground = this.islandTopAt(x, z);
      if (ground === -Infinity) return;
      const plate = this.text(theme.sign.text, 4.4, 0.85, '#323456', theme.sign.ink);
      plate.position.set(x, ground + 2.6, z);
      this.course.add(plate);
    }
  }

  // A leaning stack of three candy blocks with a gumdrop on top, built from the same kit tiles as the courses.
  candyStack(x, ground, z, color = 'pink') {
    const group = new THREE.Group();
    const tones = [COLORS[color] ?? COLORS.pink, COLORS.yellow, COLORS.teal];
    let top = 0;
    for (let i = 0; i < 3; i++) {
      const span = 1.7 - i * 0.42;
      const block = kitMesh(this.kit, 'jimudikuai', [span, span * 0.82, span], tones[i]);
      block.position.set(i % 2 ? 0.34 : -0.22, top, i === 1 ? 0.26 : 0);
      block.rotation.y = i * 0.7;
      group.add(block);
      top += span * 0.82;
    }
    const drop = this.sphere(0.5, COLORS.pink, 0.1, top + 0.3, 0);
    drop.scale.y = 0.82;
    group.add(drop);
    group.position.set(x, ground, z);
    this.course.add(group);
  }

  buildCourse() {
    const level = this.level;
    this.clearCourse();
    this.applyTheme();
    for (const part of level.parts) this.placePart(part);
    this.tiles = this.platforms.filter((platform) => platform.tile);
    for (const hoop of level.hoops || []) this.buildHoop(hoop);
    for (const hazard of level.hazards) this.placeHazard(hazard);
    for (const star of level.stars) this.addStar(star);
    for (const item of level.items) this.addItem(item);
    for (const part of level.checkpoints) this.checkpointAt(part, part.checkpoint);
    for (const sign of level.signs) this.addSign(sign);
    this.markRoute();
    this.buildRoute();
    this.buildIsland();
    this.decorate();
    this.starting = this.startPoint();
    this.emit('level', this.levelInfo());
  }

  // Chevrons wherever the next deck is a jump away, so an open gap reads as "leave from here". An open
  // course (the 密道) has no route to mark.
  markRoute() {
    if (this.level.open) return;
    const walk = this.level.parts.filter((part) => part.walk);
    for (let i = 0; i + 1 < walk.length; i++) {
      const from = walk[i];
      const to = walk[i + 1];
      if ((from.z - from.d / 2) - (to.z + to.d / 2) < 0.8 || from.belt) continue;
      for (const dz of [0.55, -0.15]) this.arrow(from.x, from.top, from.z - from.d / 2 + dz);
    }
  }

  // The way home from the island: the west side of the start pad steps down in three terraces (deck 0,
  // ring -13.6, street -29.9), so the route is a rocket spring per terrace plus a 云梯 of four steps up
  // the ring's cliff, whose top platform carries the spring that arcs you back onto the deck. Tops come
  // from the height field so the climb sits against the island, and `route` keeps it out of hazard anchoring.
  buildRoute() {
    const ring = this.islandTopAt(-9.5, 12);
    this.routeLift(-21, 9, this.islandTopAt(-21, 9), 28);
    for (let i = 0; i < 4; i++) {
      this.routePad(-9.5, 11.6 - i * 1.2, ring + 0.9 * (i + 1), 2.6, 1.2, i % 2 ? COLORS.pink : COLORS.teal);
    }
    this.routeLift(-9.5, 5.6, ring + 4.1, 26, [4, 0]);
    const sign = this.text('云梯 · 爬这里回赛道', 6.4, 0.9, '#323456', '#ffd04b');
    sign.position.set(-11.2, ring + 5.2, 9.6);
    sign.rotation.y = -Math.PI / 2;
    this.course.add(sign);
  }

  routePad(x, z, top, w, d, color) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    const tile = kitMesh(this.kit, 'jimudikuai', [w, 0.86, d], color);
    tile.position.y = top - 0.86;
    group.add(tile);
    this.course.add(group);
    this.platforms.push({
      x, z, w, d, top, base: top - 0.86, group, round: 0,
      dx: 0, dz: 0, offset: 0, rails: false, belt: 0, turn: 0, move: null, stripes: null, route: true,
    });
    return group;
  }

  // `carry` turns the spring into a guided shot: a horizontal velocity the egg keeps for the whole arc, and
  // the view the launch fires down. Air steering is read in the camera's frame, so a pad that has to cross a
  // gap cannot rely on the player aiming mid-flight — the lens is busy orbiting away from whatever is behind.
  routeLift(x, z, top, power, carry) {
    this.routePad(x, z, top, 3.6, 3.6, COLORS.yellow);
    this.bouncers.push({ x, z, y: top + DECK_LIFT, radius: 1.8, power, push: 0, carry });
    const bed = kitMesh(this.kit, 'tanhuangchuang', [2.8, 0.5, 2.8], COLORS.yellow, 'scale');
    bed.position.set(x, top + DECK_LIFT, z);
    this.course.add(bed);
  }

  // 蛋仔岛's own playground: a spring tower rising off the street, coins pulled straight out of the baked
  // height field, and the always-open 密道 gate. It is rebuilt with each
  // course because the route decks live in `platforms`, but which coins are already taken is not.
  buildIsland() {
    const tower = ISLAND.tower;
    const [sx, sz] = tower.spring.at;
    this.routeLift(sx, sz, this.islandTopAt(sx, sz), tower.spring.power);
    for (const pad of tower.pads) this.routePad(pad.at[0], pad.at[1], pad.top, 4.8, 2.2, COLORS[pad.color]);
    const [dx, dz] = tower.deck.at;
    this.routePad(dx, dz, tower.deck.top, tower.deck.size[0], tower.deck.size[2], COLORS.yellow);
    const sign = this.text('云梯塔 · 岛上最远的风景', 6.2, 0.9, '#323456', '#8ce9d2');
    sign.position.set(dx, tower.deck.top + 2.6, dz + 2.4);
    this.course.add(sign);

    this.coins = ISLAND.coins.filter((coin) => !coin.map || coin.map === this.level.map).map((coin) => {
      const [x, z] = coin.at;
      const surface = coin.on === 'tower' ? tower.deck.top : this.islandTopAt(x, z);
      const mesh = this.coinMesh();
      mesh.position.set(x, surface + 1.15, z);
      const taken = this.coinsTaken.has(coin.id);
      mesh.visible = !taken;
      this.course.add(mesh);
      return { id: coin.id, name: coin.name, hint: coin.hint, x, y: surface + 1.15, z, mesh, taken };
    });

    for (const prop of ISLAND.props) {
      const [x, z] = prop.at;
      this.addItem({ kind: prop.kind, x, y: this.islandTopAt(x, z) + PROP_R, z, still: true });
    }
    this.cans = ISLAND.cans.map(([x, z]) => this.canStack(x, z));

    const [gx, gz] = ISLAND.door;
    const gate = this.islandGate();
    gate.group.position.set(gx, this.islandTopAt(gx, gz), gz);
    this.course.add(gate.group);
    this.door = { x: gx, z: gz, open: true, panel: gate.panel };
    this.streetTheme();
  }

  // A 3-2-1 pyramid of tins to knock down with a thrown crate or ball. Each tin keeps its stacked spot so
  // the pile can pop back together a few seconds after it has been flattened.
  canStack(x, z) {
    const ground = this.islandTopAt(x, z);
    const tins = [];
    const colors = [COLORS.coral, COLORS.yellow, COLORS.teal, COLORS.pink, COLORS.purple, COLORS.coral];
    let n = 0;
    for (const [row, count] of [[0, 3], [1, 2], [2, 1]]) {
      for (let i = 0; i < count; i++) {
        const mesh = this.cylinder(CAN_R, CAN_H, colors[n++], 0, 0, 0, 16);
        const home = new THREE.Vector3(x + (i - (count - 1) / 2) * CAN_R * 2.1, ground + CAN_H / 2 + row * CAN_H, z);
        mesh.position.copy(home);
        this.course.add(mesh);
        tins.push({ mesh, home, velocity: new THREE.Vector3(), spin: new THREE.Vector3(), loose: false });
      }
    }
    return { x, z, tins, down: false, reset: 0 };
  }

  // Every tin within reach of the impact flies away from it, so one solid hit topples the whole pile.
  hitCans(at, power) {
    for (const stack of this.cans) {
      let moved = 0;
      for (const tin of stack.tins) {
        const dx = tin.mesh.position.x - at.x;
        const dy = tin.mesh.position.y - at.y;
        const dz = tin.mesh.position.z - at.z;
        const d = Math.hypot(dx, dy, dz);
        if (d > 2.2) continue;
        const flat = Math.hypot(dx, dz) || 1;
        const push = power * clamp(1.6 - d * 0.6, 0.35, 1.6);
        tin.velocity.set(dx / flat * push, 2.5 + Math.random() * 2.5, dz / flat * push);
        tin.spin.set(Math.random() * 12 - 6, Math.random() * 8 - 4, Math.random() * 12 - 6);
        tin.loose = true;
        moved++;
      }
      if (!moved) continue;
      // Nothing holds up a tin whose support was knocked out, so every row above the lowest hit one drops too.
      const lowest = Math.min(...stack.tins.filter((tin) => tin.loose).map((tin) => tin.home.y));
      for (const tin of stack.tins) {
        if (tin.loose || tin.home.y <= lowest) continue;
        tin.velocity.set(Math.random() * 2 - 1, 0.5, Math.random() * 2 - 1);
        tin.spin.set(Math.random() * 6 - 3, 0, Math.random() * 6 - 3);
        tin.loose = true;
      }
      stack.reset = 5;
      this.emit('sound', 'bump');
      if (!stack.down && stack.tins.every((tin) => tin.loose)) {
        stack.down = true;
        this.burst(new THREE.Vector3(stack.x, at.y + 1, stack.z), COLORS.yellow, 18);
        this.emit('sound', 'star');
        this.emit('toast', '全倒！罐子塔被砸平了');
      }
    }
  }

  canNear(at) {
    for (const stack of this.cans) {
      for (const tin of stack.tins) {
        if (tin.mesh.position.distanceTo(at) < CAN_R + 0.45) return true;
      }
    }
    return false;
  }

  updateCans(dt) {
    for (const stack of this.cans) {
      for (const tin of stack.tins) {
        if (!tin.loose) continue;
        const p = tin.mesh.position;
        if (tin.velocity.lengthSq() > 0.01 || p.y > this.islandTopAt(p.x, p.z) + CAN_R + 0.02) {
          tin.velocity.y -= GRAVITY * dt;
          p.addScaledVector(tin.velocity, dt);
          tin.mesh.rotation.x += tin.spin.x * dt;
          tin.mesh.rotation.y += tin.spin.y * dt;
          tin.mesh.rotation.z += tin.spin.z * dt;
          const floor = this.islandTopAt(p.x, p.z) + CAN_R;
          if (p.y < floor) {
            p.y = floor;
            tin.velocity.set(tin.velocity.x * 0.55, Math.abs(tin.velocity.y) > 2 ? -tin.velocity.y * 0.35 : 0, tin.velocity.z * 0.55);
            tin.spin.multiplyScalar(0.6);
          }
        }
      }
      if (stack.reset <= 0) continue;
      stack.reset -= dt;
      if (stack.reset > 0) continue;
      for (const tin of stack.tins) {
        tin.mesh.position.copy(tin.home);
        tin.mesh.rotation.set(0, 0, 0);
        tin.velocity.set(0, 0, 0);
        tin.loose = false;
      }
      stack.down = false;
      this.burst(new THREE.Vector3(stack.x, stack.tins[0].home.y, stack.z), COLORS.mint, 10);
    }
  }

  coinMesh() {
    const group = new THREE.Group();
    const disc = this.cylinder(0.42, 0.12, COLORS.yellow, 0, 0, 0, 20);
    disc.rotation.x = Math.PI / 2;
    group.add(disc, this.ring(0.42, 0.06, COLORS.coral, 0, 0, 0));
    return group;
  }

  // A gate standing on the street west of the plaza. It is always walkable-through scenery: the only thing
  // that changes is which plate is showing and how the panel is lit.
  islandGate() {
    const group = new THREE.Group();
    for (const side of [-1, 1]) group.add(this.box(0.7, 4.4, 0.7, COLORS.purple, side * 2.2, 2.2, 0, 0.3));
    group.add(this.box(5.1, 1, 0.7, COLORS.purple, 0, 4.4, 0, 0.32));
    const panel = this.box(3.6, 3.4, 0.24, COLORS.yellow, 0, 1.9, 0, 0.14);
    group.add(panel);
    const plate = this.text('密道 · 走进来', 4.4, 0.8, '#323456', '#ffd04b');
    plate.position.set(0, 5.1, 0.42);
    group.add(plate);
    return { group, panel };
  }

  updateIsland(dt) {
    const playing = this.mode === 'playing';
    for (const coin of this.coins) {
      if (coin.taken) continue;
      coin.mesh.rotation.y += dt * 1.6;
      coin.mesh.position.y = coin.y + Math.sin(this.time * 1.9 + coin.z * 0.1) * 0.12;
      if (!playing) continue;
      if (Math.hypot(this.position.x - coin.x, this.position.z - coin.z) > 1.15) continue;
      if (Math.abs(this.position.y + 0.85 - coin.mesh.position.y) > 1.7) continue;
      coin.taken = true;
      this.coinsTaken.add(coin.id);
      coin.mesh.visible = false;
      this.burst(coin.mesh.position, COLORS.yellow, 14);
      this.emit('sound', 'coin');
      const left = this.coins.length - this.coinsTaken.size;
      this.emit('coin', { id: coin.id, taken: this.coinsTaken.size, total: this.coins.length });
      this.emit('toast', left ? `${coin.name} · 岛上还剩 ${left} 枚` : `蛋仔岛的 ${this.coins.length} 枚蛋仔币全找齐啦！`);
    }

    const door = this.door;
    if (!playing) return;
    if (Math.hypot(this.position.x - door.x, this.position.z - door.z) > 2.4 || !this.grounded) return;
    // The level switch must not happen inside the physics step, so the frame loop is asked to do it.
    this.pendingSecret = true;
  }

  decorate() {
    const level = this.level;
    // Score and survival arenas have no finish line, so the start/finish arches are optional.
    const start = level.parts.find((part) => part.tag === 'start');
    const finish = level.parts.find((part) => part.tag === 'finish');
    const oz = level.map === 'oz';
    if (start) this.addArch(start.x, start.z - start.d / 2 + 2, start.top, oz ? COLORS.forest : COLORS.purple, oz ? '沿着黄砖路出发' : '恬恬出发！');
    if (finish) this.addArch(finish.x, finish.z, finish.top, oz ? COLORS.forest : COLORS.coral, oz ? '翡翠城门' : '恬恬到啦！');
    for (const part of level.parts) {
      if (!part.walk || !part.rails || part.w < 8) continue;
      for (const side of [-1, 1]) {
        const x = part.x + side * (part.w / 2 + 1.4);
        const z = part.z + side * 1.2;
        this.course.add(this.asset('prop-tree', 3.1, x, part.top, z));
        this.course.add(this.asset('prop-flower', 0.55, x + side * 0.5, part.top, z + side * 1.2));
      }
    }
    const arcs = oz ? [COLORS.forest, COLORS.leaf, COLORS.amber, COLORS.yellow] : [COLORS.pink, COLORS.yellow, COLORS.teal, COLORS.blue];
    if (finish) for (let i = 0; i < arcs.length; i++) {
      const rainbow = new THREE.Mesh(new THREE.TorusGeometry(3.2 + i * 0.36, 0.2, 10, 48, Math.PI), this.material(arcs[i]));
      rainbow.position.set(finish.x, finish.top + 5.2, finish.z - 4.2);
      this.course.add(rainbow);
    }
  }

  makePlayer() {
    // The loaded scene is used as-is: cloning a SkinnedMesh keeps the original Skeleton, so a clone
    // would follow the bones of the mesh that is still bound to them and never deform.
    const gltf = this.assets['eggy-danzai01'];
    const model = gltf.scene;
    for (const clip of gltf.animations) {
      const track = clip.tracks.find((t) => t.name === 'biped.position');
      if (!track) continue;
      // The clips key the root bone's height as jump motion, but the capsule owns vertical. Keeping a
      // flat height would delete the run cycle's bounce, which is most of what sells the stride, so the
      // curve is re-based on its own lowest frame and squeezed into EGG_BOB instead.
      let low = Infinity;
      let high = -Infinity;
      for (let i = 1; i < track.values.length; i += 3) {
        low = Math.min(low, track.values[i]);
        high = Math.max(high, track.values[i]);
      }
      const gain = high - low > 1e-4 ? Math.min(EGG_BOB, high - low) / (high - low) : 0;
      for (let i = 1; i < track.values.length; i += 3) track.values[i] = EGG_ROOT_Y + (track.values[i] - low) * gain;
    }
    model.traverse((node) => {
      if (!node.isMesh) return;
      for (const material of [].concat(node.material)) {
        if (!material) continue;
        material.roughness = 1;
        material.metalness = 0;
      }
    });
    model.scale.setScalar(EGG_SCALE);
    this.mixer = new THREE.AnimationMixer(model);
    this.actions = {};
    for (const clip of gltf.animations) {
      const action = this.mixer.clipAction(clip);
      action.setLoop(LOOPING.includes(clip.name) ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      action.clampWhenFinished = true;
      this.actions[clip.name] = action;
    }
    this.action = null;
    this.playClip('idle_default');
    // The kit has no hold animation, so the arms are posed directly while a crate is in the hands.
    // GLTFLoader sanitises node names, so the rig's `biped l upperarm` arrives as `biped_l_upperarm`.
    const bone = (name) => {
      let found = null;
      model.traverse((node) => { if (!found && node.name === name) found = node; });
      return found;
    };
    this.holdArms = ['l', 'r'].map((side, index) => {
      const shoulder = bone(`biped_${side}_upperarm`);
      const elbow = bone(`biped_${side}_forearm`);
      const hand = bone(`biped_${side}_hand`);
      // The mitt the player actually sees hangs off `forearm_01`, a twin of the skinning forearm that the
      // clips never touch. Leaving it alone keeps its rest bend, so the hands splay out past the crate.
      const wrist = bone(`biped_${side}_forearm_01`);
      const mitt = bone(`biped_${side}_forearm_bone03`);
      return shoulder && elbow && hand && wrist && mitt ? { shoulder, elbow, hand, wrist, mitt, out: index ? -1 : 1 } : null;
    }).filter(Boolean);
    this.holdWeight = 0;
    this.player = new THREE.Group();
    this.body = new THREE.Group();
    this.player.add(this.body);
    this.body.add(model);
    this.poseTime = 0;
    this.landing = 0;
    this.squash = 1;
    this.scene.add(this.player);
    this.player.position.copy(this.position);
    this.tag = this.nameplate('恬宝');
    this.player.add(this.tag);
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = shadowCanvas.height = 64;
    const ctx = shadowCanvas.getContext('2d');
    const gradient = ctx.createRadialGradient(32,32,4,32,32,30);
    gradient.addColorStop(0,'rgba(55,54,95,0.3)');
    gradient.addColorStop(1,'rgba(55,54,95,0)');
    ctx.fillStyle=gradient;
    ctx.fillRect(0,0,64,64);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.5,2.5),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(shadowCanvas),transparent:true,depthWrite:false}));
    this.shadow.rotation.x=-Math.PI/2;
    this.scene.add(this.shadow);
  }

  // A name tag that always faces the lens. It hangs off `player`, not `body`, so rolling never spins it, and it
  // sits above the raised mitts of the carry pose (crown 1.44, mitts 1.68).
  nameplate(name) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fffaf0';
    ctx.beginPath();
    ctx.roundRect(8, 8, 240, 66, 33);
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#ff79b0';
    ctx.stroke();
    ctx.fillStyle = '#ff79b0';
    ctx.beginPath();
    ctx.moveTo(112, 72);
    ctx.lineTo(128, 90);
    ctx.lineTo(144, 72);
    ctx.fill();
    ctx.fillStyle = '#323456';
    ctx.font = '800 40px "PingFang SC", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`\u2665 ${name}`, 128, 42);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
    tag.scale.set(1.6, 0.6, 1);
    tag.position.y = 2.45;
    return tag;
  }

  playClip(name, fade = 0.12) {
    if (this.action === name) return;
    const next = this.actions[name];
    const previous = this.action && this.actions[this.action];
    this.action = name;
    // A finished fade-out leaves an action with enabled = false, which no amount of play() or
    // fadeIn() revives — only reset() does. Without it the run cycle goes silent after the first
    // time the player stops.
    next.reset().play();
    if (previous && previous !== next) previous.crossFadeTo(next, fade, false);
  }

  // The kit ships no hold animation, so lifting a crate poses the arms from the clips' own output: each
  // joint is twisted by the world rotation that takes its current limb direction onto the raised target,
  // blended by holdWeight so the clips take the arms straight back when the box leaves the hands.
  updateHoldPose(dt) {
    if (!this.holdArms.length) return;
    this.holdWeight = damp(this.holdWeight, this.held ? 1 : 0, 10, dt);
    if (this.holdWeight < 0.01) return;
    const yaw = this.player.rotation.y;
    HOLD_RIGHT.set(Math.cos(yaw), 0, -Math.sin(yaw));
    this.player.updateMatrixWorld(true);
    for (const arm of this.holdArms) {
      arm.shoulder.getWorldPosition(HOLD_A);
      arm.elbow.getWorldPosition(HOLD_B);
      // Shoulders sit at 0.82, so the chain is raised almost straight up and only leans out enough to keep
      // the elbows from locking. The lean values are what lands the mitts on the crate's lower corners.
      HOLD_TARGET.copy(HOLD_UP).addScaledVector(HOLD_RIGHT, arm.out * 0.1).normalize();
      this.poseBone(arm.shoulder, HOLD_AXIS.subVectors(HOLD_B, HOLD_A).normalize(), HOLD_TARGET);
    }
    this.player.updateMatrixWorld(true);
    for (const arm of this.holdArms) {
      arm.elbow.getWorldPosition(HOLD_A);
      arm.hand.getWorldPosition(HOLD_B);
      HOLD_TARGET.copy(HOLD_UP).addScaledVector(HOLD_RIGHT, -arm.out * 0.15).normalize();
      this.poseBone(arm.elbow, HOLD_AXIS.subVectors(HOLD_B, HOLD_A).normalize(), HOLD_TARGET);
    }
    this.player.updateMatrixWorld(true);
    for (const arm of this.holdArms) {
      arm.wrist.getWorldPosition(HOLD_A);
      arm.mitt.getWorldPosition(HOLD_B);
      HOLD_TARGET.copy(HOLD_UP).addScaledVector(HOLD_RIGHT, arm.out * 0.05).normalize();
      this.poseBone(arm.wrist, HOLD_AXIS.subVectors(HOLD_B, HOLD_A).normalize(), HOLD_TARGET);
    }
  }

  poseBone(bone, axis, target) {
    HOLD_Q.setFromUnitVectors(axis, target);
    bone.parent.getWorldQuaternion(HOLD_P);
    HOLD_LOCAL.copy(HOLD_P).invert().multiply(HOLD_Q).multiply(HOLD_P).multiply(bone.quaternion);
    bone.quaternion.slerp(HOLD_LOCAL, this.holdWeight);
  }

  start() {
    this.position.set(this.starting.x, this.starting.y, this.starting.z);
    this.spawn.copy(this.position);
    this.velocity.set(0,0,0);
    this.elapsed=0;
    this.distance=0;
    this.falls=0;
    this.rolls=0;
    this.goalsLost=[];
    this.held=null;
    this.slot=null;
    this.boost=0;
    this.extraJump=0;
    this.carry=null;
    this.itemUses=0;
    this.score=0;
    this.scoreTarget=this.level.stage?.target ?? 0;
    this.wave=0;
    this.stagePhase='wait';
    this.stageTimer=this.level.stage?.kind==='survive'?3:0;
    for(const tile of this.tiles){tile.gone=false;tile.fall=0;tile.wobble=0;tile.regrow=false;tile.rise=0;tile.group.visible=true;tile.group.position.y=tile.base;}
    this.projectiles.length=0;
    for(let i=this.bouncers.length-1;i>=0;i--) {
      if(!this.bouncers[i].life) continue;
      this.course.remove(this.bouncers[i].mesh);
      this.bouncers.splice(i,1);
    }
    for(const item of this.items) {
      item.taken=false;
      this.returnItem(item);
      item.mesh.scale.setScalar(1);
      this.course.add(item.mesh);
    }
    for(const stack of this.cans) stack.reset=0.0001;
    this.checkpoint=0;
    this.collected=0;
    this.rollRemaining=0;
    this.rollCooldown=0;
    this.rollCoast=0;
    this.jumpBuffer=0;
    this.coyote=0;
    this.bounceCooldown=0;
    this.respawnDelay=0;
    this.invulnerable=0;
    this.landing=0;
    this.squash=1;
    this.mixer.stopAllAction();
    this.action = null;
    this.support=null;
    this.grounded=true;
    this.input.x=this.input.z=0;
    for(const star of this.stars){star.collected=false;star.mesh.visible=true;}
    for(const flag of this.flags){flag.active=false;flag.ring.material=this.material(COLORS.yellow);}
    for(const particle of this.particles) this.course.remove(particle.mesh);
    this.particles=[];
    this.body.rotation.set(0,0,0);
    this.player.rotation.y=Math.PI;
    this.camHeading=Math.PI;
    this.islandRig=false;
    this.autoWalk=null;
    this.mapOpen=false;
    this.idleTime=0;
    this.islandGreeted=false;
    this.courseCasts=true;
    this.inputYaw=Math.PI;
    this.player.scale.setScalar(1);
    this.mode='playing';
    this.emit('start');
    this.emit('toast',`${this.level.name} · ${this.level.brief}`);
    this.updateHUD();
  }

  // Straight onto 蛋仔岛 from the home board: a normal run of the selected course, with the egg set down on
  // the island street and the island rig already chosen, so the first frame is not a camera swing down from
  // the track. R / 回赛道 still returns to that course's start.
  startIsland() {
    this.start();
    const [x, z] = ISLAND_ENTRY;
    this.position.set(x, this.islandTopAt(x, z), z);
    this.spawn.set(this.starting.x, this.starting.y, this.starting.z);
    this.islandSupport.top = this.position.y;
    this.support = this.islandSupport;
    this.onIsland = true;
    this.islandRig = true;
    this.camHeading = Math.PI;
    this.camera.position.set(x, this.position.y + 12, z + 17);
    this.cameraTarget.set(x, this.position.y + 1, z);
    this.emit('toast', '欢迎来到蛋仔岛，恬恬 · 西街的密道随时可以进，蛋仔币等恬恬来收，按 R 回赛道');
    this.updateHUD();
  }

  startPoint() {
    const [x, z] = this.level.start;
    const platform = this.platforms.find((p) => this.contains(p, x, z, 0));
    return { x, y: platform ? platform.top : 0, z };
  }

  pause() {
    if(this.mode!=='playing') return;
    this.mode='paused';
    this.input.x=this.input.z=0;
    this.jumpBuffer=0;
    this.emit('pause');
  }

  resume() {
    if(this.mode!=='paused') return;
    this.mode='playing';
    this.emit('resume');
  }

  home() {
    this.mode='home';
    this.autoWalk=null;
    this.mapOpen=false;
    this.idleTime=0;
    this.position.set(this.starting.x, this.starting.y, this.starting.z);
    this.velocity.set(0,0,0);
    this.support=null;
    this.grounded=true;
    this.input.x=this.input.z=0;
    this.respawnDelay=0;
    this.invulnerable=0;
    this.rollRemaining=0;
    this.rollCoast=0;
    this.jumpBuffer=0;
    this.coyote=0;
    this.player.visible=true;
    this.player.rotation.y=0;
    this.body.rotation.set(0,0,0);
    this.emit('home');
  }

  jump() {
    if(this.mode==='playing') this.jumpBuffer=0.16;
  }

  roll() {
    if(this.mode!=='playing'||this.rollCooldown>0||this.respawnDelay>0) return;
    if (this.held) { this.emit('toast', `举着${ITEMS[this.held.kind].name}滚不起来 · 先扔出去或放下`); return; }
    // The kick goes along the way the egg is already travelling, or the way it faces when standing still;
    // from there the stick can only bend the roll slowly (see ROLL_GRIP in step).
    const run = Math.hypot(this.velocity.x, this.velocity.z);
    const heading = run > 0.5 ? Math.atan2(this.velocity.x, this.velocity.z) : this.player.rotation.y;
    this.rollDir.x = Math.sin(heading);
    this.rollDir.z = Math.cos(heading);
    const kick = ROLL_SPEED * (this.boost > 0 ? 1.5 : 1);
    this.velocity.x = this.rollDir.x * kick;
    this.velocity.z = this.rollDir.z * kick;
    this.rollRemaining = ROLL_TIME;
    this.rollCooldown = ROLL_COOLDOWN;
    this.rolls++;
    this.checkGoals();
    this.emit('sound','roll');
    if (this.rolls === 1 && this.hazards.length) this.emit('toast', '滚动时能穿过障碍 · 不会被撞飞');
  }

  // Grab and throw, the way the real game does it: a crate stays in the hands and flies when thrown,
  // everything else goes into the one slot and is used from there.
  itemInRange() {
    let best = null;
    let nearest = 1.9;
    for (const item of this.items) {
      if (item.taken || item.velocity) continue;
      const flat = Math.hypot(this.position.x - item.x, this.position.z - item.z);
      if (flat > nearest || Math.abs(this.position.y - item.y) > 2.4) continue;
      nearest = flat;
      best = item;
    }
    return best;
  }

  grab() {
    if (this.mode !== 'playing' || this.respawnDelay > 0) return;
    if (this.held) { this.dropHeld(); return; }
    const item = this.itemInRange();
    if (!item) {
      this.emit('toast', this.slot ? `${ITEMS[this.slot].name}已经在手上 · 按道具键使用` : '这里没有道具 · 它们摆在广场和哨站旁边');
      return;
    }
    if (!ITEMS[item.kind].hold && this.slot) {
      this.emit('toast', `手上已经有 ${ITEMS[this.slot].name} · 先用掉它`);
      return;
    }
    item.taken = true;
    item.restTimer = 0;
    if (ITEMS[item.kind].hold) {
      this.held = item;
      item.mesh.rotation.set(0, item.mesh.rotation.y, 0);
      this.emit('sound', 'checkpoint');
    } else {
      this.course.remove(item.mesh);
      this.slot = item.kind;
      this.emit('sound', 'star');
    }
    this.emit('toast', ITEMS[item.kind].got);
    this.updateHUD();
  }

  // Put down = a gentle toss to the feet, so the same falling code settles it on a deck, a street or a ledge.
  dropHeld() {
    const item = this.held;
    this.release(item, 1.6, 1.5);
    this.emit('toast', `${ITEMS[item.kind].name}放下了 · 随时可以再抓起来`);
    this.updateHUD();
  }

  release(item, speed, lift) {
    const angle = this.player.rotation.y;
    const fx = Math.sin(angle);
    const fz = Math.cos(angle);
    this.held = null;
    item.taken = false;
    item.rests = false;
    item.mesh.position.set(this.position.x + fx * 0.9, this.position.y + HOLD_BOX_Y, this.position.z + fz * 0.9);
    item.velocity = new THREE.Vector3(fx * speed + this.velocity.x * 0.5, lift, fz * speed + this.velocity.z * 0.5);
  }

  useItem() {
    if (this.mode !== 'playing' || this.respawnDelay > 0) return;
    if (this.held) { this.throwHeld(); return; }
    if (!this.slot) { this.emit('toast', '手上没有道具 · 走近道具再抓举'); return; }
    const kind = this.slot;
    this.slot = null;
    this.itemUses++;
    if (kind === 'boost') this.boost = 6;
    else if (kind === 'rope') this.extraJump = 1;
    else if (kind === 'spring') this.placeSpring();
    else this.launch('portal', this.itemMesh('portal'), 7.5, 5.2);
    this.emit('sound', kind === 'portal' || kind === 'spring' ? 'spring' : 'checkpoint');
    this.emit('toast', ITEMS[kind].used);
    this.checkGoals();
    this.updateHUD();
  }

  throwHeld() {
    const item = this.held;
    this.release(item, THROW_SPEED, THROW_LIFT);
    this.itemUses++;
    this.checkGoals();
    this.emit('sound', 'roll');
    this.emit('toast', ITEMS[item.kind].used);
    this.updateHUD();
  }

  // Highest walkable surface under a falling prop: a course deck it is passing through, or the island street.
  itemFloor(at) {
    let top = -Infinity;
    for (const platform of this.platforms) {
      if (platform.gone || !this.contains(platform, at.x, at.z, 0.3)) continue;
      if (at.y - PROP_R > platform.top + 0.05 || at.y < platform.top - 0.7) continue;
      top = Math.max(top, platform.top);
    }
    const street = this.islandTopAt(at.x, at.z);
    if (street > -Infinity && at.y - PROP_R <= street + 0.05 && at.y >= street - 1) top = Math.max(top, street);
    return top;
  }

  // A thrown or dropped crate/ball: falls, knocks over cans, and comes to rest where it lands so it can be
  // picked up again. One that falls out of the world goes back to where it was first placed.
  flyItem(item, dt) {
    const at = item.mesh.position;
    const v = item.velocity;
    const oldX = at.x;
    const oldZ = at.z;
    const oldY = at.y;
    v.y -= GRAVITY * dt;
    at.addScaledVector(v, dt);
    // A basket is a ring: the prop only counts when it drops through the hoop's plane from above.
    if (v.y < 0) {
      for (const hoop of this.hoops) {
        if (oldY >= hoop.y && at.y <= hoop.y && Math.hypot(at.x - hoop.x, at.z - hoop.z) < hoop.r) {
          this.scoreHoop(item, hoop);
          return;
        }
      }
    }
    const ball = item.kind === 'ball' || item.kind === 'apple';
    item.mesh.rotation.x += dt * (ball ? Math.hypot(v.x, v.z) / PROP_R : 5) * (v.y < 0 && !ball ? 0.4 : 1);
    if (Math.hypot(v.x, v.z) > 2 && this.canNear(at)) {
      this.hitCans(at, Math.hypot(v.x, v.z) * 0.6);
      v.x *= -0.25;
      v.z *= -0.25;
    }
    // The street height field has no sides, so a tall cell is a wall: bounce back off it.
    const street = this.islandTopAt(at.x, at.z);
    if (street - (at.y - PROP_R) > 1 && this.islandTopAt(oldX, oldZ) < street) {
      at.x = oldX;
      at.z = oldZ;
      v.x *= -0.35;
      v.z *= -0.35;
    }
    const floor = v.y <= 0 ? this.itemFloor(at) : -Infinity;
    if (floor > -Infinity) {
      at.y = floor + PROP_R;
      if (ball && v.y < -3) {
        v.set(v.x * 0.7, -v.y * 0.45, v.z * 0.7);
        this.emit('sound', 'bump');
        return;
      }
      if (ball && Math.hypot(v.x, v.z) > 0.6) {
        v.y = 0;
        v.x = damp(v.x, 0, 2.5, dt);
        v.z = damp(v.z, 0, 2.5, dt);
        return;
      }
      item.velocity = null;
      item.rests = true;
      // In the shooting yard props go back to the rack on their own, so nobody has to chase a dead ball.
      item.restTimer = this.level.stage?.kind === 'score' ? 2.5 : 0;
      item.x = at.x;
      item.y = at.y;
      item.z = at.z;
      if (!ball) item.mesh.rotation.set(0, item.mesh.rotation.y, 0);
      return;
    }
    if (at.y < VOID_Y) this.returnItem(item);
  }

  returnItem(item) {
    this.burst(item.mesh.position, COLORS.mint, 8);
    item.velocity = null;
    item.restTimer = 0;
    [item.x, item.y, item.z] = item.home;
    item.rests = item.still;
    item.mesh.position.set(item.x, item.y, item.z);
    item.mesh.rotation.set(0, 0, 0);
  }

  scoreHoop(item, hoop) {
    this.score += hoop.points;
    if (hoop.hint && hoop.hint.fade === null) hoop.hint.fade = 1;
    item.velocity = null;
    item.rests = true;
    item.restTimer = 0.7;
    item.taken = false;
    item.mesh.position.set(hoop.x, hoop.y - 0.9, hoop.z);
    item.mesh.rotation.set(0, item.mesh.rotation.y, 0);
    this.burst(item.mesh.position, COLORS.yellow, 16);
    this.emit('sound', 'star');
    this.emit('toast', `进球 +${hoop.points} 分 · 现在 ${this.score} 分`);
    this.checkGoals();
    this.updateHUD();
  }

  // A ring on a post with a small board. The scoring plane is the ring's own height, so the rim reads as the
  // target from the yard and the ball visibly drops through it.
  buildHoop(hoop) {
    const deck = this.floorTopAt(hoop.x, hoop.z);
    const height = hoop.y - deck;
    const color = COLORS[hoop.color] ?? COLORS.teal;
    const group = new THREE.Group();
    group.position.set(hoop.x, deck, hoop.z);
    group.add(this.cylinder(0.1, height, COLORS.white, 0, height / 2, 0));
    const ring = this.ring(hoop.r, 0.09, color, 0, height, 0);
    ring.rotation.x = -Math.PI / 2;
    group.add(ring);
    group.add(this.box(hoop.r * 1.5, hoop.r * 0.9, 0.16, COLORS.white, 0, height + 0.55, -hoop.r - 0.28, 0.08));
    if (hoop.skin === 'basket') {
      const basket = this.cylinder(hoop.r * 0.95, 0.34, color, 0, height - 0.2, 0, 18);
      basket.material = this.material(color);
      group.add(basket);
      const body = this.cylinder(0.28, 0.9, COLORS.cream, 0, height + 0.5, -hoop.r - 0.28, 14);
      const head = this.sphere(0.34, COLORS.cream, 0, height + 1.18, -hoop.r - 0.28);
      group.add(body, head);
    }
    const sign = this.text(hoop.label ? `${hoop.label} +${hoop.points}` : `+${hoop.points} 分`, 2.1, 0.55, '#323456', '#fff3db');
    sign.position.set(0, height + (hoop.skin === 'basket' ? 1.9 : 1.5), -hoop.r - 0.2);
    group.add(sign);
    this.course.add(group);
    const built = { x: hoop.x, z: hoop.z, y: hoop.y, r: hoop.r, points: hoop.points, hint: null };
    this.hoops.push(built);
    this.buildHoopHint(built, color);
  }

  // Where a flat-footed lob drops through this ring, clamped onto the deck the child walks in on. The marker
  // teaches the one distance that works; stand away from it and the ball lands short or sails long again.
  hoopHintSpot(hoop) {
    for (const platform of this.platforms) {
      if (platform.gone || platform.tile) continue;
      const rise = hoop.y - (platform.top + HOLD_BOX_Y);
      const disc = THROW_LIFT * THROW_LIFT - 2 * GRAVITY * rise;
      if (disc <= 0) continue;
      const flight = (THROW_LIFT + Math.sqrt(disc)) / GRAVITY;
      const reach = THROW_SPEED * flight + 0.9; // the ball leaves 0.9 ahead of the egg
      const halfW = (platform.round || platform.w / 2) - 0.6;
      const halfD = (platform.round || platform.d / 2) - 0.6;
      if (Math.abs(hoop.x - platform.x) > halfW) continue;
      const z = clamp(hoop.z + reach, platform.z - halfD, platform.z + halfD);
      // Clamped too far off the true distance and the toss no longer drops in; half a ring of slack is fine.
      if (Math.abs(z - (hoop.z + reach)) > 0.75) continue;
      return { x: hoop.x, z, top: platform.top };
    }
    return null;
  }

  buildHoopHint(hoop, color) {
    const spot = this.hoopHintSpot(hoop);
    if (!spot) return;
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.05, 8, 36), material);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(spot.x, spot.top + DECK_LIFT + 0.06, spot.z);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.1, 18), material);
    dot.rotation.x = -Math.PI / 2;
    dot.position.y = 0.001;
    ring.add(dot);
    this.course.add(ring);
    hoop.hint = { ring, material, x: spot.x, z: spot.z, top: spot.top, inside: false, told: false, fade: null };
  }

  // Glow the marker under the child's feet and say the cue once per entry; after a basket the marker fades.
  updateHoopHints(dt) {
    for (const hoop of this.hoops) {
      const hint = hoop.hint;
      if (!hint) continue;
      if (hint.fade !== null) {
        hint.fade -= dt * 2.4;
        if (hint.fade <= 0) { hint.ring.visible = false; hoop.hint = null; continue; }
        hint.material.opacity = hint.fade * 0.5;
        continue;
      }
      // Grounded matters: a jump that skims over the ring must not read as standing in it.
      const near = this.grounded
        && Math.hypot(this.position.x - hint.x, this.position.z - hint.z) < 0.8
        && Math.abs(this.position.y - hint.top) < 0.6;
      hint.inside = near;
      if (!near) hint.told = false;
      else if (this.held && !hint.told) {
        hint.told = true;
        this.emit('toast', '就是这里 · 站定、正对筐投');
      }
      const glow = near ? 0.95 : 0.5;
      hint.material.opacity += (glow - hint.material.opacity) * Math.min(1, dt * 10);
    }
  }

  // The survival floor: patterns are fixed so the wave is readable (the pink ones are going), tiles drop and
  // rise back, and a player standing on a dropping tile simply falls — no elimination, only a counted fall.
  survivePattern(wave) {
    const custom = this.level.stage.patterns?.[wave];
    if (custom) return custom;
    const parity = [];
    const edges = [];
    for (let i = 0; i < 15; i++) {
      if ((Math.floor(i / 5) + (i % 5)) % 2 === wave % 2) parity.push(i);
      if (i % 5 === 0 || i % 5 === 4) edges.push(i);
    }
    return wave >= 2 ? edges : parity;
  }

  dropTile(tile) {
    tile.wobble = 0;
    tile.gone = true;
    tile.fall = 0.0001;
    if (this.support === tile) {
      this.support = null;
      this.grounded = false;
      this.coyote = 0.08;
    }
  }

  updateSurvive(dt) {
    const stage = this.level.stage;
    if (stage?.kind !== 'survive') return;
    for (const tile of this.tiles) {
      if (tile.regrow) {
        tile.rise += dt;
        const k = Math.min(1, tile.rise / 0.5);
        tile.group.visible = true;
        tile.group.position.y = tile.base - 9 * (1 - k);
        if (k >= 1) {
          tile.regrow = false;
          tile.gone = false;
          tile.fall = 0;
          tile.group.position.y = tile.base;
        }
      } else if (tile.gone) {
        tile.fall += dt;
        tile.group.position.y = tile.base - Math.min(9, tile.fall * tile.fall * 7);
        tile.group.visible = tile.fall < 1.4;
      }
      if (tile.wobble > 0) {
        tile.wobble -= dt;
        tile.group.position.y = tile.base + Math.sin(this.time * 45) * 0.05;
      }
    }
    if (this.mode !== 'playing' && this.mode !== 'complete') return;
    this.stageTimer -= dt;
    if (this.stageTimer > 0) return;
    if (this.stagePhase === 'wait') {
      if (this.wave >= stage.waves) return;
      for (const index of this.survivePattern(this.wave)) this.tiles[index].wobble = 0.9;
      this.stagePhase = 'shake';
      this.stageTimer = 0.9;
      this.emit('toast', `第 ${this.wave + 1} / ${stage.waves} 波 · 地板要塌了`);
      this.emit('sound', 'bump');
    } else if (this.stagePhase === 'shake') {
      // Drop by the same pattern that was wobbling — the wobble timer decays in parallel, so it cannot
      // be the thing we test when the timer runs out.
      for (const index of this.survivePattern(this.wave)) this.dropTile(this.tiles[index]);
      this.wave++;
      this.stagePhase = 'fall';
      this.stageTimer = 1.2;
      this.emit('sound', 'fall');
    } else if (this.stagePhase === 'fall') {
      for (const tile of this.tiles) {
        if (tile.gone) {
          tile.regrow = true;
          tile.rise = 0;
        }
      }
      this.stagePhase = 'regrow';
      this.stageTimer = 0.8;
    } else {
      this.stagePhase = 'wait';
      this.stageTimer = 2.4;
    }
  }

  launch(kind, mesh, speed, lift) {
    const angle = this.player.rotation.y;
    const forwardX = Math.sin(angle);
    const forwardZ = Math.cos(angle);
    mesh.position.set(this.position.x + forwardX * 0.9, this.position.y + HEIGHT * 0.8, this.position.z + forwardZ * 0.9);
    this.course.add(mesh);
    this.projectiles.push({
      kind, mesh, life: 6, rest: 0, landed: false, start: this.position.y,
      velocity: new THREE.Vector3(forwardX * speed, lift, forwardZ * speed),
    });
  }

  placeSpring() {
    const mesh = this.itemMesh('spring');
    mesh.position.set(this.position.x, this.position.y, this.position.z);
    this.course.add(mesh);
    this.bouncers.push({ x: this.position.x, z: this.position.z, y: this.position.y, radius: 1.15, power: 16, push: 0, mesh, life: 24 });
  }

  teleport(shot) {
    const at = shot.mesh.position;
    this.position.set(at.x, at.y - 0.42, at.z);
    this.velocity.set(0, 0, 0);
    this.support = null;
    this.grounded = false;
    this.coyote = 0;
    this.burst(this.position, COLORS.purple, 18);
    this.emit('sound', 'checkpoint');
    this.emit('toast', '传送球带你过去了');
  }

  updateItems(dt) {
    for (const item of this.items) {
      if (item === this.held) {
        // Held just above the crown rather than floating a metre over it, and it stops spinning: the egg is
        // gripping it, and the raised arms in updateHoldPose end right under this box's lower rim.
        item.mesh.position.set(this.position.x, this.position.y + HOLD_BOX_Y, this.position.z);
        continue;
      }
      if (item.taken) continue;
      if (item.velocity) { this.flyItem(item, dt); continue; }
      if (item.rests) {
        if (item.restTimer > 0) {
          item.restTimer -= dt;
          if (item.restTimer <= 0) this.returnItem(item);
        }
        continue;
      }
      item.mesh.rotation.y += dt * 1.2;
      item.mesh.position.y = item.y + Math.sin(this.time * 2 + item.z) * 0.12;
    }
    this.updateCans(dt);
    for (let i = this.bouncers.length - 1; i >= 0; i--) {
      const pad = this.bouncers[i];
      if (!pad.life) continue;
      pad.life -= dt;
      pad.mesh.scale.setScalar(Math.min(1, pad.life * 2));
      if (pad.life <= 0) {
        this.course.remove(pad.mesh);
        this.bouncers.splice(i, 1);
      }
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const shot = this.projectiles[i];
      shot.life -= dt;
      const at = shot.mesh.position;
      // Once a shot has come to rest it stops integrating entirely: leaving gravity in the loop sinks it
      // through its own landing surface while the settle timer runs, and the portal would then blink the
      // player to a position buried inside the deck.
      if (!shot.landed) {
        shot.velocity.y -= GRAVITY * dt;
        at.addScaledVector(shot.velocity, dt);
        shot.mesh.rotation.x += dt * 5;
        const floor = this.projectileFloor(at, shot.velocity.y);
        if (floor !== null) {
          at.y = floor + 0.42;
          shot.velocity.set(0, 0, 0);
          shot.landed = true;
        } else if (at.y < VOID_Y || at.y < shot.start - 8) {
          this.finishShot(shot);
          this.projectiles.splice(i, 1);
          continue;
        }
      }
      if (shot.landed) shot.rest += dt;
      if (shot.rest > (shot.kind === 'portal' ? 0.5 : 1) || shot.life <= 0) {
        this.finishShot(shot);
        this.projectiles.splice(i, 1);
      }
    }
  }

  // A thrown prop only comes to rest on a course deck: one that misses the track keeps falling until the
  // cutoff in updateItems removes it, which is also what tells a portal ball to go back to the player.
  projectileFloor(at, verticalVelocity) {
    if (verticalVelocity > 0) return null;
    let top = null;
    for (const platform of this.platforms) {
      if (platform.gone || !this.contains(platform, at.x, at.z, 0.3)) continue;
      if (at.y > platform.top + 0.42 || at.y < platform.top - 0.7) continue;
      if (top === null || platform.top > top) top = platform.top;
    }
    return top;
  }

  finishShot(shot) {
    if (shot.kind === 'portal') {
      if (shot.landed) this.teleport(shot);
      else this.refund('传送球没落在赛道上');
    }
    this.removeShot(shot);
  }

  // A portal ball that misses the course is handed back instead of swallowed: a throw that goes wrong should
  // invite another try, and losing the item plus the ground it stood on would punish the attempt twice.
  refund(reason) {
    if (this.slot) { this.emit('toast', `${reason} · 手上已经换了道具`); return; }
    this.slot = 'portal';
    this.itemUses--;
    this.emit('sound', 'star');
    this.emit('toast', `${reason} · 传送球还给你`);
    this.checkGoals();
    this.updateHUD();
  }

  removeShot(shot) {
    this.course.remove(shot.mesh);
    this.burst(shot.mesh.position, shot.kind === 'portal' ? COLORS.purple : COLORS.coral, 10);
  }

  // Only the latching goals get announced, because those are the ones whose loss changes the ceiling of
  // the run. They are announced once, after whatever the caller wanted said, so the notice stays on screen.
  checkGoals() {
    const run = runState(this);
    for (const goal of this.level.missions) {
      if (!MISSION_KINDS[goal.kind]?.latching || this.goalsLost.includes(goal.label)) continue;
      if (goalPassed(goal, run)) continue;
      this.goalsLost.push(goal.label);
      const ceiling = 1 + this.level.missions.length - this.goalsLost.length;
      this.emit('toast', `「${goal.label}」没达成 · 这关最多还有 ${ceiling} 星`);
    }
  }

  respawn(manual=false) {
    if(this.mode!=='playing'||this.respawnDelay>0) return;
    this.autoWalk=null;
    this.idleTime=0;
    if(!manual)this.falls++;
    this.respawnDelay=0.45;
    this.rollRemaining=0;
    this.rollCoast=0;
    this.jumpBuffer=0;
    this.carry=null;
    this.velocity.set(0,0,0);
    this.emit('respawn');
    this.emit('toast',manual?'回到赛道最近的检查点':'没关系，恬恬再试一次！');
    this.emit('sound','fall');
    this.checkGoals();
  }

  burst(position,color,count=16) {
    for(let i=0;i<count;i++) {
      const mesh=this.box(0.12,0.12,0.12,color,position.x,position.y+0.5,position.z,0.02);
      this.course.add(mesh);
      const angle=Math.random()*Math.PI*2;
      const speed=1+Math.random()*3;
      this.particles.push({mesh,velocity:new THREE.Vector3(Math.cos(angle)*speed,2+Math.random()*5,Math.sin(angle)*speed),life:0.8+Math.random()*0.6});
    }
  }

  updateWorld(dt) {
    this.time += dt;
    for (const platform of this.platforms) if (!platform.tile) platform.group.visible = true;
    for (const volume of this.islandVolumes) volume.node.visible = true;
    for (const platform of this.platforms) {
      const move = platform.move;
      if (move) {
        const offset = Math.sin(this.time * move.speed + (move.phase || 0)) * move.span / 2;
        const axis = move.axis === 'z' ? 'z' : 'x';
        platform.dx = axis === 'x' ? offset - platform.offset : 0;
        platform.dz = axis === 'z' ? offset - platform.offset : 0;
        platform.offset = offset;
        platform.x += platform.dx;
        platform.z += platform.dz;
        platform.group.position.set(platform.x, platform.base, platform.z);
      }
      if (platform.turn) platform.group.rotation.y += platform.turn * dt;
      for (const stripe of platform.stripes || []) {
        const span = platform.d + 1.4;
        const phase = (((this.time * platform.belt / span) + stripe.phase) % 1 + 1) % 1;
        stripe.mesh.position.z = (phase - 0.5) * span;
      }
    }
    this.updateHazards();
    for(const star of this.stars) if(!star.collected) {
      star.mesh.rotation.y+=dt*1.5;
      star.mesh.position.y=star.y+Math.sin(this.time*2.2+star.z)*0.14;
    }
    for(const cloud of this.clouds) cloud.mesh.position.y=cloud.y+Math.sin(this.time*0.3+cloud.phase)*0.3;
    this.updateItems(dt);
    this.updateSurvive(dt);
    this.updateIsland(dt);
    for(let i=this.particles.length-1;i>=0;i--) {
      const p=this.particles[i];
      p.life-=dt;
      p.velocity.y-=12*dt;
      p.mesh.position.addScaledVector(p.velocity,dt);
      p.mesh.rotation.x+=dt*3;
      p.mesh.rotation.z+=dt*4;
      p.mesh.scale.setScalar(Math.min(1,p.life*3));
      if(p.life<=0){this.course.remove(p.mesh);this.particles.splice(i,1);}
    }
  }

  updateHazards() {
    for (const hazard of this.hazards) {
      if (hazard.kind === 'bar') {
        hazard.group.rotation.y = this.time * hazard.speed + hazard.phase;
      } else if (hazard.kind === 'pendulum') {
        const angle = Math.sin(this.time * hazard.speed + hazard.phase) * 0.9;
        hazard.pivot.rotation.z = angle;
        hazard.center.set(
          hazard.x + Math.sin(angle) * hazard.length,
          hazard.y - Math.cos(angle) * hazard.length,
          hazard.z,
        );
      } else if (hazard.kind === 'roller') {
        const leg = (this.time * hazard.speed + hazard.phase) % 2;
        const x = hazard.from + (hazard.to - hazard.from) * (leg < 1 ? leg : 2 - leg);
        hazard.spin -= (x - hazard.center.x + hazard.x) / hazard.radius;
        hazard.center.set(hazard.x + x, hazard.y, hazard.z);
        hazard.mesh.position.copy(hazard.center);
        hazard.mesh.rotation.z = hazard.spin;
      } else {
        hazard.center.y = hazard.y - hazard.span * (1 - Math.cos(this.time * hazard.speed + hazard.phase)) / 2;
        hazard.mesh.position.y = hazard.center.y;
      }
    }
  }

  contains(platform, x, z, padding = RADIUS * 0.55) {
    if (platform.round) return Math.hypot(x - platform.x, z - platform.z) < platform.round + padding;
    return Math.abs(x - platform.x) < platform.w / 2 + padding && Math.abs(z - platform.z) < platform.d / 2 + padding;
  }

  step(dt) {
    this.updateWorld(dt);
    if(this.mode!=='playing') return;
    this.elapsed+=dt;
    this.invulnerable=Math.max(0,this.invulnerable-dt);
    this.rollCooldown=Math.max(0,this.rollCooldown-dt);
    const wasRolling=this.rollRemaining>0;
    this.rollRemaining=Math.max(0,this.rollRemaining-dt);
    if(wasRolling&&this.rollRemaining===0) this.rollCoast=ROLL_COAST;
    else this.rollCoast=Math.max(0,this.rollCoast-dt);
    this.bounceCooldown=Math.max(0,this.bounceCooldown-dt);
    this.boost=Math.max(0,this.boost-dt);
    this.jumpBuffer=Math.max(0,this.jumpBuffer-dt);
    if(this.respawnDelay>0) {
      this.respawnDelay-=dt;
      if(this.respawnDelay<=0) {
        this.position.copy(this.spawn);
        this.position.y+=0.08;
        this.velocity.set(0,0,0);
        this.support=null;
        this.grounded=false;
        this.invulnerable=1.2;
      }
      return;
    }
    if(this.grounded&&this.support) {
      this.position.x+=this.support.dx;
      this.position.z+=this.support.dz;
      this.spinAlong(this.support,dt);
    }
    this.coyote=this.grounded?0.12:Math.max(0,this.coyote-dt);
    if(this.jumpBuffer>0&&this.coyote>0) {
      this.velocity.y=8.4;
      this.grounded=false;
      this.support=null;
      this.jumpBuffer=0;
      this.coyote=0;
      this.emit('sound','jump');
    }
    // The rope pays off exactly once per use: the extra press has to come after the deck has been left,
    // which the coyote window already measures.
    if(this.jumpBuffer>0&&this.coyote<=0&&this.extraJump>0) {
      this.extraJump=0;
      this.jumpBuffer=0;
      this.velocity.y=8.4;
      this.grounded=false;
      this.support=null;
      this.coyote=0;
      this.emit('sound','spring');
      this.emit('toast','弹跳绳 · 在空中又跳了一次');
    }
    const rolling=this.rollRemaining>0;
    const speed=(rolling?ROLL_SPEED:6.8)*(this.boost>0?1.5:1);
    const steer=this.autoWalkInput(dt);
    const inX=steer?steer.x:this.input.x;
    const inZ=steer?steer.z:this.input.z;
    const length=Math.hypot(inX,inZ);
    const strafe=inX/Math.max(1,length);
    const forward=-inZ/Math.max(1,length);
    const belt=this.grounded&&this.support?this.support.belt:0;
    // Grip is what makes a roll feel like momentum: the egg keeps its kick while rolling and only lets go of
    // it gradually once the tumble ends, instead of snapping back to walking speed.
    const grip=rolling?ROLL_GRIP:WALK_GRIP-(WALK_GRIP-ROLL_GRIP)*(this.rollCoast/ROLL_COAST);
    const acceleration=this.grounded?(this.rollCoast>0||rolling?grip:WALK_GRIP):7;
    // Steer in the camera's frame, not the world's: W always means "away from the camera", so the forward
    // the screen shows and the forward the egg takes are the same move, on the track and on the island.
    const fromX=this.position.x-this.camera.position.x;
    const fromZ=this.position.z-this.camera.position.z;
    if(Math.hypot(fromX,fromZ)>0.5)this.inputYaw=Math.atan2(fromX,fromZ);
    const fx=Math.sin(this.inputYaw);
    const fz=Math.cos(this.inputYaw);
    // A roll aims at full speed for its whole length, stick or no stick: the low grip above is what keeps the
    // kick alive, and with no stick it tumbles on along the way it was launched.
    const coastOn=rolling&&length<0.01;
    const aimX=coastOn?this.rollDir.x:fx*forward-fz*strafe;
    const aimZ=coastOn?this.rollDir.z:fz*forward+fx*strafe;
    this.velocity.x=damp(this.velocity.x,aimX*speed,acceleration,dt);
    this.velocity.z=damp(this.velocity.z,aimZ*speed+belt,acceleration,dt);
    // A guided launch owns the horizontal velocity until the egg is standing on something again. The player
    // can still steer up/down and the view still follows; only the crossing of the gap is taken off their hands.
    if(this.carry) {
      if(this.grounded)this.carry=null;
      else { this.velocity.x=this.carry[0]; this.velocity.z=this.carry[1]; }
    }
    const oldY=this.position.y;
    const oldX=this.position.x;
    const oldZ=this.position.z;
    this.velocity.y-=GRAVITY*dt;
    this.position.addScaledVector(this.velocity,dt);
    this.grounded=false;
    this.support=null;
    for(const platform of this.platforms) {
      if(platform.gone) continue;
      const top=platform.top;
      const inside=this.contains(platform,this.position.x,this.position.z);
      const oldClearance=oldY-top;
      const clearance=this.position.y-top;
      if(this.velocity.y<=0&&oldClearance>=-0.08&&clearance<=0) {
        const crossing=oldClearance===clearance?1:clamp(oldClearance/(oldClearance-clearance),0,1);
        const x=oldX+(this.position.x-oldX)*crossing+platform.dx*(1-crossing);
        const z=oldZ+(this.position.z-oldZ)*crossing+platform.dz*(1-crossing);
        if(this.contains(platform,x,z)) {
          if (this.velocity.y < -2) this.landing = Math.min(1, -this.velocity.y / 12);
          this.position.y=top;
          this.velocity.y=0;
          this.grounded=inside;
          this.support=inside?platform:null;
          this.coyote=0.12;
        }
      } else if(inside&&this.position.y<top-0.08&&this.position.y+HEIGHT>top-1.4) {
        if(oldY+HEIGHT<=top-1.4) {
          this.position.y=top-1.4-HEIGHT;
          this.velocity.y=Math.min(this.velocity.y,0);
        } else if(!this.contains(platform,oldX+platform.dx,oldZ+platform.dz)) {
          this.pushOut(platform);
        }
      }
    }
    for (const platform of this.platforms) {
      const top = platform.top;
      if (platform.gone || !platform.rails || Math.abs(this.position.z - platform.z) > platform.d / 2 || this.position.y < top - 0.08 || this.position.y > top + 0.65) continue;
      const limit = platform.w / 2 - RADIUS - 0.3;
      if (Math.abs(oldX - platform.x) <= limit + 0.08 && Math.abs(this.position.x - platform.x) > limit) {
        this.position.x = platform.x + Math.sign(this.position.x - platform.x) * limit;
        this.velocity.x = 0;
      }
    }
    if (!this.grounded && this.islandField) {
      const surface = this.islandTopAt(this.position.x, this.position.z);
      if (surface > -Infinity) {
        const crossed = this.velocity.y <= 0 && oldY >= surface - 0.08 && this.position.y <= surface;
        const ledge = surface - this.position.y;
        // A terrace top is a one-way floor: the height field has no sides, so an ascent may only enter a
        // taller column when it can actually get on top of it. Otherwise the player would be left inside
        // the terrain with no floor under them and fall out of the island.
        const rise = Math.max(0, this.velocity.y);
        const apex = this.position.y + rise * rise / (2 * GRAVITY);
        const risesOver = this.velocity.y > 0 && apex + ISLAND_STEP >= surface;
        // Coyote says the egg has just been standing on something, so this never yanks a falling player up;
        // without it a 0.8 m kerb between two furniture blocks stops a walking egg dead on every side.
        const stepUp = this.velocity.y <= 0 && this.coyote > 0 && ledge > ISLAND_STEP && ledge <= ISLAND_STEP_UP;
        if (crossed || (this.velocity.y <= 0 && ledge >= 0 && ledge <= ISLAND_STEP) || stepUp) {
          if (this.velocity.y < -2) this.landing = Math.min(1, -this.velocity.y / 12);
          this.position.y = surface;
          this.velocity.y = 0;
          this.grounded = true;
          this.coyote = 0.12;
          this.islandSupport.top = surface;
          this.support = this.islandSupport;
          if (!this.onIsland) {
            this.emit('toast', '落到蛋仔岛啦 · 爬云梯回赛道，或按 R 直接回去');
            this.emit('sound', 'bump');
          }
        } else if (ledge > ISLAND_STEP && !risesOver) {
          // Walls hold walking and falling players; a launch that clears the top passes through, since the
          // height field stores one top per cell. Only the axis that actually crossed into the taller
          // column is blocked, so a run that meets a building at an angle slides along its face instead of
          // stopping dead with the egg still facing the wall.
          let blockX = this.islandTopAt(this.position.x, oldZ) - this.position.y > ISLAND_STEP;
          let blockZ = this.islandTopAt(oldX, this.position.z) - this.position.y > ISLAND_STEP;
          if (!blockX && !blockZ) {
            // A corner where neither single-axis step is blocked: keep the dominant axis and slide off it.
            if (Math.abs(this.position.x - oldX) >= Math.abs(this.position.z - oldZ)) blockZ = true;
            else blockX = true;
          }
          if (blockX) {
            this.position.x = oldX;
            this.velocity.x = 0;
          }
          if (blockZ) {
            this.position.z = oldZ;
            this.velocity.z = 0;
          }
          // Stopping the sideways move must not cost the floor under it, or walking into a building
          // drops the player through the street they were standing on.
          const held = this.islandTopAt(this.position.x, this.position.z);
          const heldLedge = held - this.position.y;
          if (held > -Infinity && heldLedge >= -0.08 && heldLedge <= ISLAND_STEP) {
            this.position.y = held;
            this.velocity.y = 0;
            this.grounded = true;
            this.coyote = 0.12;
            this.islandSupport.top = held;
            this.support = this.islandSupport;
          }
        }
      }
    }
    const level = this.level;
    if (level.finish) this.distance = Math.max(this.distance, clamp((level.start[1] - this.position.z) / (level.start[1] - level.finish[1]), 0, 1));
    if(this.position.y<VOID_Y){this.respawn();return;}
    // The survival arena floats over the island: landing on the street under it is a fall, not a detour.
    if(this.level.stage?.kind==='survive'&&this.support===this.islandSupport&&this.position.y<this.starting.y-1.2){this.respawn();return;}
    this.checkHazards();
    for(const flag of this.flags) {
      if(flag.index>this.checkpoint&&this.support===flag.platform) {
        this.checkpoint=flag.index;
        this.spawn.set(flag.x,flag.top,flag.z);
        flag.active=true;
        flag.ring.material=this.material(COLORS.teal);
        this.burst(this.position,COLORS.teal,12);
        this.emit('toast',`检查点 ${flag.index}/${this.flags.length} · 已经帮恬恬记住这里啦`);
        this.emit('sound','checkpoint');
      }
    }
    for(const star of this.stars) {
      if(!star.collected&&Math.hypot(this.position.x-star.x,this.position.z-star.z)<0.95&&Math.abs(this.position.y+0.75-star.mesh.position.y)<1.4) {
        star.collected=true;
        star.mesh.visible=false;
        this.collected++;
        this.burst(star.mesh.position,COLORS.yellow,10);
        this.emit('sound','star');
        if(star.risk) this.emit('toast',`好险！${star.risk}的星星拿到手了`);
      }
    }
    if(this.grounded&&this.bounceCooldown===0) {
      for(const pad of this.bouncers) {
        if(Math.hypot(this.position.x-pad.x,this.position.z-pad.z)>pad.radius+RADIUS*0.5) continue;
        this.velocity.y=pad.power;
        this.velocity.z=pad.push;
        if(pad.carry) {
          // Take over the whole arc: the lens is snapped behind the launch line and `carry` keeps the egg on
          // it whatever the camera then does to dodge the cliff behind, so the way home lands on 出发广场.
          const [cx, cz] = pad.carry;
          const d = Math.max(0.001, Math.hypot(cx, cz));
          this.carry = pad.carry;
          this.camHeading = Math.atan2(cx, cz);
          this.camera.position.set(this.position.x - cx / d * 17, this.position.y + 12, this.position.z - cz / d * 17);
        }
        this.bounceCooldown=1.3;
        this.grounded=false;
        this.support=null;
        this.coyote=0;
        this.jumpBuffer=0;
        this.emit('toast',pad.carry?'云梯发射 · 这一程送你回出发广场':'飞起来啦！在空中继续往前推');
        this.emit('sound','spring');
        this.burst(this.position,COLORS.yellow,20);
        break;
      }
    }
    // The deck itself decides, not a radius around the finish marker: 蛋仔岛's street runs directly beneath
    // the last platform of every level, and a height-blind radius handed the win to anyone walking below it.
    if(this.grounded&&this.support===this.finishPlatform) this.completeLevel();
    // The other two stages have no finish line: the score tally or the wave counter is the finish. The
    // 密道 is finished by wandering: once all five coins and the high star are in hand the run is complete.
    const stage=this.level.stage;
    if(stage?.kind==='score'&&this.score>=this.scoreTarget) this.completeLevel();
    if(stage?.kind==='survive'&&this.wave>=stage.waves) this.completeLevel();
    if(stage?.kind==='explore'&&this.stars.length&&this.collected>=this.stars.length) this.completeLevel();
    // Armed on the way back onto the course, so the island notice fires once per visit.
    // Hops and kerb drops on the island leave support null for a few frames and must not re-arm it.
    const wasIsland = this.onIsland;
    if (this.support === this.islandSupport) this.onIsland = true;
    else if (this.support && !this.support.route) this.onIsland = false;
    // The map themes the island, so the first fall of a run greets the child by street name instead of
    // leaving them to wonder why the music stopped.
    if (!wasIsland && this.onIsland && !this.islandGreeted && THEMES[this.level.map]?.fall) {
      this.islandGreeted = true;
      this.emit('toast', THEMES[this.level.map].fall);
    }
  }

  // The stage is already cleared at its target; this lifts the bar to the highest score goal on the mission board.
  continueScoring() {
    const goal = this.continueScore();
    if (this.mode !== 'complete' || !goal) return false;
    this.scoreTarget = goal;
    this.mode = 'playing';
    this.emit('resume');
    this.emit('toast', `继续冲 ${goal} 分 · 现在 ${this.score} 分`);
    return true;
  }

  continueScore() {
    if (this.level.stage?.kind !== 'score') return 0;
    const goals = this.level.missions.filter((goal) => goal.kind === 'score' && goal.value > this.score).map((goal) => goal.value);
    return goals.length ? Math.max(...goals) : 0;
  }

  completeLevel() {
    if(this.mode!=='playing') return;
    this.mode='complete';
    this.velocity.set(0,0,0);
    this.distance=1;
    this.rollRemaining=0;
    this.rollCoast=0;
    this.body.rotation.set(0,0,0);
    this.player.rotation.y=0;
    for(const color of [COLORS.coral,COLORS.teal,COLORS.yellow,COLORS.purple]) this.burst(this.position,color,24);
    this.emit('sound','win');
    this.emit('complete',this.snapshot());
  }

  // Round decks shove the capsule out along the radius; square decks pick the shallower axis.
  pushOut(platform) {
    const dx=this.position.x-platform.x;
    const dz=this.position.z-platform.z;
    if(platform.round) {
      const distance=Math.hypot(dx,dz)||1;
      const overlap=platform.round+RADIUS-distance;
      this.position.x+=dx/distance*overlap;
      this.position.z+=dz/distance*overlap;
      this.velocity.x=0;
      this.velocity.z=0;
      return;
    }
    const px=platform.w/2+RADIUS-Math.abs(dx);
    const pz=platform.d/2+RADIUS-Math.abs(dz);
    if(px<pz){this.position.x+=Math.sign(dx)*px;this.velocity.x=0;}
    else {this.position.z+=Math.sign(dz)*pz;this.velocity.z=0;}
  }

  // A spinning deck carries its rider around the centre, which is what turns a turntable into a puzzle.
  spinAlong(platform,dt) {
    if(!platform.turn) return;
    const angle=platform.turn*dt;
    const dx=this.position.x-platform.x;
    const dz=this.position.z-platform.z;
    const cos=Math.cos(angle);
    const sin=Math.sin(angle);
    this.position.x=platform.x+dx*cos+dz*sin;
    this.position.z=platform.z-dx*sin+dz*cos;
  }

  checkHazards() {
    if (this.invulnerable > 0 || this.shelled()) return;
    const feet = this.position.y;
    const head = feet + HEIGHT;
    for (const hazard of this.hazards) {
      if (hazard.kind === 'bar') {
        if (feet >= hazard.top || head <= hazard.bottom || Math.hypot(this.position.x - hazard.x, this.position.z - hazard.z) > hazard.arm + RADIUS + 1) continue;
        const angle = hazard.group.rotation.y;
        const dx = Math.cos(angle), dz = -Math.sin(angle);
        const px = this.position.x - hazard.x, pz = this.position.z - hazard.z;
        const t = clamp(px * dx + pz * dz, -hazard.arm, hazard.arm);
        const nx = px - t * dx, nz = pz - t * dz;
        if (Math.hypot(nx, nz) < RADIUS + hazard.half) {
          this.bump(nx || dz, nz || -dx, hazard.tip);
          return;
        }
      } else if (hazard.kind === 'pendulum' || hazard.kind === 'roller') {
        const dx = this.position.x - hazard.center.x;
        const dy = feet + HEIGHT / 2 - hazard.center.y;
        const dz = this.position.z - hazard.center.z;
        if (Math.hypot(dx, dy, dz) < hazard.radius + RADIUS) {
          this.bump(dx || 1, dz || 0.7, hazard.tip);
          return;
        }
      } else if (
        head > hazard.center.y - hazard.halfY && feet < hazard.center.y + hazard.halfY &&
        Math.abs(this.position.x - hazard.x) < hazard.halfX + RADIUS &&
        Math.abs(this.position.z - hazard.z) < hazard.halfZ + RADIUS
      ) {
        this.bump(this.position.x - hazard.x || 0.4, this.position.z - hazard.z + (this.position.z > hazard.z ? 1.6 : -1.6), hazard.tip);
        return;
      }
    }
  }

  // Tucked into the shell: hazards pass through a rolling egg, and for ROLL_GRACE after it stops.
  shelled() {
    return this.rollRemaining > 0 || this.rollCoast > ROLL_COAST - ROLL_GRACE;
  }

  bump(x, z, message) {
    const length = Math.hypot(x, z) || 1;
    this.velocity.set(x / length * 10, 5.8, z / length * 10);
    this.position.y += 0.08;
    this.grounded = false;
    this.support = null;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.rollRemaining = 0;
    this.rollCoast = 0;
    this.invulnerable = 1.1;
    this.emit('sound', 'bump');
    this.emit('toast', message);
    this.burst(this.position, COLORS.coral, 8);
  }

  updatePlayer(dt) {
    if (!this.player) return;
    this.poseTime += dt;
    this.player.position.copy(this.position);
    this.player.visible = this.respawnDelay <= 0 && !(this.invulnerable > 0 && this.mode === 'playing' && Math.sin(this.time * 25) < -0.5);
    const home = this.mode === 'home';
    const win = this.mode === 'complete';
    const rolling = this.mode === 'playing' && this.rollRemaining > 0;
    const speed = this.mode === 'playing' ? Math.hypot(this.velocity.x, this.velocity.z) : 0;
    const walking = this.grounded && speed > 0.3 && !rolling;
    this.player.scale.setScalar(home ? 2.6 : 1);
    this.tag.visible = !home;
    if (home) {
      this.player.position.set(this.starting.x + 1.3, this.starting.y, this.starting.z - 1.5);
      this.player.rotation.y = 0.5 + Math.sin(this.poseTime * 0.7) * 0.18;
    } else if (win) {
      this.player.rotation.y = 0.25;
    } else if (speed > 0.3) {
      const angle = Math.atan2(this.velocity.x, this.velocity.z);
      const difference = Math.atan2(Math.sin(angle - this.player.rotation.y), Math.cos(angle - this.player.rotation.y));
      this.player.rotation.y += difference * Math.min(1, dt * 14);
      // Movement is read in the camera's frame, so a view that snaps to the egg's heading feeds back on
      // itself: a held diagonal turns the view, which turns the diagonal, and the street spins. The view
      // eases toward the heading only in proportion to how forward the move is, so a sidestep or a retreat
      // walks a straight line and a forward-diagonal curves at roughly 30 degrees a second at most.
      if (!home && !win) {
        const off = Math.atan2(Math.sin(angle - this.camHeading), Math.cos(angle - this.camHeading));
        this.camHeading += off * Math.min(1, Math.max(0, Math.cos(off)) * CAM_TURN * dt);
      }
    }
    this.landing = Math.max(0, this.landing - dt * 4);
    const stretch = home || win || this.grounded ? 1 : 1.07;
    this.squash = damp(this.squash, rolling ? 0.91 : stretch - this.landing * 0.28, 24, dt);
    this.body.scale.set(1 / Math.sqrt(this.squash), this.squash, 1 / Math.sqrt(this.squash));
    if (!rolling) this.body.position.y = win ? Math.abs(Math.sin(this.poseTime * 5)) * 0.35 : 0;
    const lean = walking ? 0.17 : 0;
    if (rolling) {
      // Two somersaults that ease to a stop, tumbling about the egg's middle: the body is moved by whatever the
      // rotation would otherwise swing below the deck, so the shell stays on the floor instead of sinking into it.
      const progress = 1 - this.rollRemaining / ROLL_TIME;
      const angle = Math.PI * 4 * (1 - (1 - progress) * (1 - progress));
      this.body.rotation.x = angle;
      this.body.position.y = EGG_CENTER * (1 - Math.cos(angle));
      this.body.position.z = -EGG_CENTER * Math.sin(angle);
      const tick = Math.floor(this.rollRemaining / 0.1);
      if (this.grounded && tick !== this.rollTick) this.burst(this.position, COLORS.cream, 2);
      this.rollTick = tick;
    } else {
      // Whole turns are already invisible; unwinding them would play the roll backwards as the lean settles.
      const turns = this.body.rotation.x - Math.round(this.body.rotation.x / (Math.PI * 2)) * Math.PI * 2;
      this.body.rotation.x = damp(turns, lean, 12, dt);
      this.body.position.z = 0;
    }
    this.actions.run1.timeScale = clamp(speed / 5.2, 0.55, 1.7);
    this.playClip(
      rolling ? 'run1'
        : !this.grounded ? (this.velocity.y > 2 ? 'jump1_1' : 'jump1_2')
        : this.landing > 0.05 ? 'jump1_3'
        : walking ? 'run1'
        : 'idle_default',
    );
    this.mixer.update(dt);
    this.updateHoldPose(dt);
    const floor = this.platforms.filter((p) => this.contains(p, this.position.x, this.position.z, 0) && p.top <= this.position.y + 0.1).sort((a, b) => b.top - a.top)[0]
      || (this.support === this.islandSupport ? this.islandSupport : null);
    this.shadow.visible = Boolean(floor) && this.respawnDelay <= 0;
    if (floor) {
      this.shadow.position.set(this.position.x, floor.top + 0.035, this.position.z);
      this.shadow.rotation.x = -Math.PI / 2;
      this.shadow.scale.setScalar(home ? 2.6 : 1);
      this.shadow.material.opacity = Math.max(0.2, 1 - (this.position.y - floor.top) / 8);
    }
  }

  // The island camera uses a lateral boom and shortens it when a course plate or island surface
  // crosses the sight line, keeping the player visible while the lower area remains explorable.
  islandBoom(playerX, playerY, playerZ, camX, camY, camZ) {
    // Only a ceiling over the player may shorten the boom. The field stores the highest skin per cell, so
    // the kerb beside them reads as a slab a metre thick and the sight line — which has to pass just above
    // the ground they stand on — would otherwise collapse the camera onto the egg everywhere.
    const own = this.islandTopAt(playerX, playerZ);
    const floor = own > -Infinity ? own : playerY - HEIGHT / 2;
    const blocked = (t) => {
      const bx = playerX + (camX - playerX) * t;
      const by = playerY + (camY - playerY) * t;
      const bz = playerZ + (camZ - playerZ) * t;
      const samples = 10;
      for (let i = 1; i < samples; i++) {
        const s = i / samples;
        const x = playerX + (bx - playerX) * s;
        const z = playerZ + (bz - playerZ) * s;
        const y = playerY + (by - playerY) * s;
        const skin = this.islandTopAt(x, z);
        if (skin > floor + 2 && skin - 0.8 <= y && y <= skin) return true;
        for (const platform of this.platforms) {
          if (Math.abs(x - platform.x) > platform.w / 2 || Math.abs(z - platform.z) > platform.d / 2) continue;
          if (platform.top > floor + 2 && platform.base <= y && y <= platform.top + 0.3) return true;
        }
      }
      return false;
    };
    for (let t = 1; t > 0.55; t -= 0.09) {
      if (!blocked(t)) return t;
    }
    return 0.55;
  }

  // A course plate or an island building can surround the camera or sit across the sight line while
  // the player is below it. Open away only what is genuinely in the way, and restore it as soon as
  // the camera has a clear view.
  hideIslandOccluders(camX, camY, camZ) {
    const head = new THREE.Vector3(this.position.x, this.position.y + 0.7, this.position.z);
    const camera = new THREE.Vector3(camX, camY, camZ);
    for (const platform of this.platforms) {
      if (!platform.sight) platform.sight = {
        min: { x: platform.x - platform.w / 2, y: platform.base, z: platform.z - platform.d / 2 },
        max: { x: platform.x + platform.w / 2, y: platform.top, z: platform.z + platform.d / 2 },
      };
      const inside = Math.abs(camX - platform.x) < platform.w / 2 + RADIUS
        && Math.abs(camZ - platform.z) < platform.d / 2 + RADIUS
        && camY > platform.base - 1 && camY < platform.top + 1;
      // Falling off a deck leaves the camera on the slab side of the drop, so the plate fills the frame
      // even though it is not touching the camera. Open away anything the sight line actually crosses.
      if (inside || segmentIntersectsBox(camera, head, platform.sight, 0)) platform.group.visible = false;
    }
    for (const volume of this.islandVolumes) {
      const box = volume.box;
      const touches = segmentIntersectsBox(camera, head, box, 0.35)
        || (camera.x > box.min.x && camera.x < box.max.x
          && camera.y > box.min.y && camera.y < box.max.y
          && camera.z > box.min.z && camera.z < box.max.z);
      if (touches) volume.node.visible = false;
    }
  }

  updateCamera(dt) {
    if(this.mode==='home'||this.mode==='loading') {
      const portrait=innerWidth/innerHeight<0.85;
      const target=new THREE.Vector3(portrait?16:20,portrait?27:18,portrait?35:29);
      this.camera.position.lerp(target,1-Math.exp(-dt*2));
      this.cameraTarget.lerp(new THREE.Vector3(portrait?-1:-7,1,-10),1-Math.exp(-dt*2));
    } else if(this.mode==='complete') {
      this.camera.position.lerp(new THREE.Vector3(this.position.x+5,this.position.y+5,this.position.z+9),1-Math.exp(-dt*2));
      this.cameraTarget.lerp(new THREE.Vector3(this.position.x,this.position.y+1,this.position.z),1-Math.exp(-dt*3));
    } else {
      const ratio=innerWidth/innerHeight;
      const portrait=ratio<0.85;
      // Off the course the camera has to come down with the player, otherwise they end up below the
      // frame and the island is unplayable. What counts as off the course is the ground under the player,
      // not a height: after 第一哨站 the start deck sits below spawn.y - 1.5, and a height test alone
      // hands the island camera to a player standing back on the track.
      let onIsland;
      if (this.support) {
        onIsland = this.support === this.islandSupport || Boolean(this.support.route);
      } else {
        // Airborne: keep the rig the last surface chose. It must not flip back mid-arc, because steering is
        // read from the camera, and a view that changes rigs 15 m above the track swings the forward
        // direction 90 degrees out from under a player who is still holding 前进.
        const deckUnder = this.platforms.some((p) => !p.route && !p.gone
          && this.contains(p, this.position.x, this.position.z, 0.5) && this.position.y >= p.top - 0.2);
        onIsland = this.islandRig || (this.position.y < this.spawn.y - 1.5 && !deckUnder);
      }
      this.islandRig = onIsland;
      // The course decks hang directly above 蛋仔岛, so with one sun they stripe every street below with
      // obstacle shadows. While the egg is down there the course stops casting — one traverse per visit, and
      // the decks stay visible, they just stop painting the ground the child is walking on.
      const casts = !onIsland;
      if (casts !== this.courseCasts) {
        this.courseCasts = casts;
        this.course.traverse((node) => { if (node.isMesh) node.castShadow = casts; });
      }
      const heading=this.camHeading;
      const behindX=-Math.sin(heading);
      const behindZ=-Math.cos(heading);
      // One framing everywhere: the island boom is the course boom, and islandBoom shortens it only where a
      // building actually sits in the way. A shorter island-only boom read as "zoomed in" after a fall.
      let back=portrait?17:12;
      let height=portrait?12:8.5;
      const ahead=4;
      let camX=onIsland?this.position.x+behindX*back:this.position.x*0.8;
      let camZ=onIsland?this.position.z+behindZ*back:this.position.z+back;
      const lookZ=onIsland?this.position.z-behindZ*ahead:this.position.z-4;
      let camY=this.position.y+height;
      const cameraRate=onIsland?12:5;
      const targetRate=onIsland?12:7;
      if(onIsland){
        const feet=this.position.y-HEIGHT/2;
        const own=this.islandTopAt(this.position.x,this.position.z);
        // Everything below is about the surface the egg is standing on. Mid-fall the street is still the
        // cell's skin while the player is tens of metres above it, and pinning the lens to it points the
        // camera up under the city, where the plate renders as a black ceiling filling the screen.
        const standing=own>-Infinity&&Math.abs(own-feet)<1.5;
        // A pocket means a plate the player is standing under, and every one on the island sits 13 m or
        // more overhead. Comparing against a metre instead reads a kerb at the camera's cell as a ceiling
        // and collapses the view onto the egg.
        const roof=own+3;
        // The cell a course-length boom reaches often belongs to the plate the player is standing under,
        // and the lens then sits inside that slab — the screen becomes the inside of the model. A pocket
        // keeps the short island boom, so only genuinely open ground gets the course framing.
        if(standing&&this.islandTopAt(camX,camZ)>roof) {
          back=portrait?9:7.5;
          height=portrait?6.5:5.5;
          camX=this.position.x+behindX*back;
          camZ=this.position.z+behindZ*back;
          camY=this.position.y+height;
        }
        const skin=this.islandTopAt(camX,camZ);
        // Climb out of ground only when the player is standing on top of it. After a fall under the city
        // its roofs sit far overhead, and chasing the camera up toward them buries it inside the model;
        // there hideIslandOccluders keeps the sight line open instead.
        if(standing&&skin>-Infinity&&skin+1.5>camY)camY=Math.min(skin+1.5,own+height+1.5);
        // A pocket under the city has its own floor, while the cell behind the camera belongs to the level
        // above it. Left alone the camera rises through that floor slab and the view becomes the inside of
        // the model, so hold it at the height the player is actually standing in.
        if(standing&&skin>roof)camY=Math.min(camY,own+3.2);
        const boomT=this.islandBoom(this.position.x,this.position.y,this.position.z,camX,camY,camZ);
        camX=this.position.x+(camX-this.position.x)*boomT;
        camY=this.position.y+(camY-this.position.y)*boomT;
        camZ=this.position.z+(camZ-this.position.z)*boomT;
      }
      this.camera.position.lerp(new THREE.Vector3(camX,camY,camZ),1-Math.exp(-dt*cameraRate));
      // Cut away against where the camera actually ended up this frame: while it catches up with a falling
      // player it still sits above the deck, and hiding geometry for the target position alone leaves that
      // slab filling the screen.
      if(onIsland) this.hideIslandOccluders(this.camera.position.x,this.camera.position.y,this.camera.position.z);
      const targetX=onIsland?this.position.x-behindX*ahead:camX;
      this.cameraTarget.lerp(new THREE.Vector3(targetX,this.position.y+0.6,lookZ),1-Math.exp(-dt*targetRate));
    }
    this.camera.lookAt(this.cameraTarget);
    const focus=this.mode==='home'?-14:this.position.z-10;
    this.sun.position.set(-18,32,focus+18);
    this.sun.target.position.set(0,0,focus);
  }

  resize() {
    this.renderer.setSize(innerWidth,innerHeight,false);
    this.camera.aspect=innerWidth/innerHeight;
    this.camera.updateProjectionMatrix();
  }

  updateHUD() {
    this.emit('hud',this.snapshot());
  }

  snapshot() {
    let section = this.level.name;
    let nearest = Infinity;
    for (const label of this.labels) {
      const distance = Math.abs(this.position.z - label.z);
      if (distance < nearest) {
        nearest = distance;
        section = label.name;
      }
    }
    // Course section names are a lie once the player is off the deck, island or climb.
    if (this.support === this.islandSupport || this.support?.route) section = '蛋仔岛 · 自由玩';
    const stage = this.level.stage;
    const stageKind = stage?.kind || 'race';
    const stageTarget = stage ? (stageKind === 'explore' ? this.stars.length : stage.target ?? stage.waves ?? 0) : 0;
    const progress = stageKind === 'score' ? clamp(this.score / Math.max(1, stageTarget), 0, 1)
      : stageKind === 'survive' ? clamp(this.wave / Math.max(1, stageTarget), 0, 1)
      : stageKind === 'explore' ? clamp(this.collected / Math.max(1, this.stars.length), 0, 1)
      : this.distance;
    return {
      mode:this.mode,position:{x:this.position.x,y:this.position.y,z:this.position.z},
      grounded:this.grounded,velocity:{x:this.velocity.x,y:this.velocity.y,z:this.velocity.z},
      elapsed:this.elapsed,stars:this.collected,totalStars:this.stars.length,
      checkpoint:this.checkpoint,falls:this.falls,progress,
      stageKind,stageValue:stageKind==='score'?this.score:stageKind==='survive'?this.wave:stageKind==='explore'?this.collected:0,stageTarget,stage,
      score:this.score,wave:this.wave,continueScore:this.continueScore(),
      rollCooldown:this.rollCooldown,section,level:this.level.id,levelName:this.level.name,levelIndex:this.levelIndex,
      coins:this.coinsTaken.size,totalCoins:this.coins.length,doorOpen:Boolean(this.door?.open),
      onIsland:this.onIsland,walking:Boolean(this.autoWalk),inHideout:Boolean(this.level.hidden),
      held:this.held?.kind||null,slot:this.slot,boost:this.boost,itemUses:this.itemUses,
      nearItem:this.mode==='playing'?this.itemInRange()?.kind||null:null,
      missions:this.level.missions.map((goal)=>({label:goal.label,hint:goal.hint||null,ok:goalPassed(goal,runState(this))})),
      renderer:{calls:this.renderer.info.render.calls,triangles:this.renderer.info.render.triangles},
    };
  }

  frame(now) {
    const dt=this.lastTime?Math.min((now-this.lastTime)/1000,0.08):0;
    this.lastTime=now;
    if(this.mode!=='paused'&&this.mode!=='loading'&&!this.mapOpen) {
      this.accumulator+=dt;
      while(this.accumulator>=STEP){this.step(STEP);this.accumulator-=STEP;}
      // Standing still for fifteen seconds (grounded, not mid-air, not auto-walking) gets the announcer to
      // nag "搞快点，搞快点！", then again every fifteen seconds until the egg moves. Only on race courses:
      // score/survive stages and the island expect the child to stand still or wander.
      const race = (this.level.stage?.kind || 'race') === 'race' && !this.onIsland;
      const still = race&&this.mode==='playing'&&this.grounded&&!this.autoWalk&&this.respawnDelay<=0&&Math.hypot(this.velocity.x,this.velocity.z)<0.6;
      this.idleTime = still ? this.idleTime + dt : 0;
      if(this.idleTime>=15){this.idleTime=0;this.emit('idle');}
      this.updatePlayer(dt);
      if(this.mode==='playing') this.updateHoopHints(dt);
      // Walking into the open 密道 hands the level switch to main.js outside the physics step.
      if(this.pendingSecret){this.pendingSecret=false;this.emit('secret');}
    }
    if(this.mode!=='paused') this.updateCamera(dt);
    this.renderer.render(this.scene,this.camera);
    if(this.mode==='playing'&&(!this.lastHUD||now-this.lastHUD>90)){this.updateHUD();this.lastHUD=now;}
  }
}
