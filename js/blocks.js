import * as THREE from 'three';
import { RoundedBoxGeometry } from '../vendor/geometries/RoundedBoxGeometry.js';

// Dimensions below are 2x the half-extents recorded in each part's .gim container under
// props/common/model/ugc_jcti/ in the supplied APK. The static parts are packaged as parameters only —
// no .mesh and no .mtg sibling exists for any of them — so these silhouettes are rebuilt from the
// recorded bounding boxes instead of converted from original vertex data.
export const UGC_PARTS = {
  fkuai: { label: '方块', size: [1, 1, 1], shape: 'box' },
  zjsmti: { label: '扁方块', size: [3, 1.5, 3], shape: 'box' },
  qti: { label: '球体', size: [3, 3, 3], shape: 'sphere' },
  bqiu: { label: '扁球', size: [3, 1.5, 3], shape: 'sphere' },
  kxbqiu: { label: '半球', size: [3, 1.51, 3], shape: 'dome' },
  yzhu: { label: '圆柱', size: [3, 3, 3], shape: 'cylinder' },
  yttong: { label: '圆筒', size: [3, 3, 3], shape: 'tube' },
  ytai: { label: '圆台', size: [3, 3, 3], shape: 'frustum' },
  yzui: { label: '圆锥', size: [3, 3, 3], shape: 'cone' },
  yhuan: { label: '圆环', size: [3, 1, 3], shape: 'torus' },
  byhuan: { label: '长环', size: [2.97, 1, 6], shape: 'torus' },
  sfzyyhuan: { label: '巨环', size: [9, 2, 9], shape: 'torus' },
  sfzyfyhuan: { label: '巨方环', size: [9, 2, 9], shape: 'ring' },
  llzhu: { label: '六棱柱', size: [3, 3, 2.5], shape: 'polygon', sides: 6 },
  lltai: { label: '六棱台', size: [3, 3, 2.6], shape: 'frustum', sides: 6 },
  byzhu: { label: '八棱柱', size: [3, 3, 1.5], shape: 'polygon', sides: 8 },
  dyslzhu: { label: '大棱柱', size: [3, 3, 2.6], shape: 'polygon', sides: 6 },
  slzhu: { label: '三棱柱', size: [3, 3, 3], shape: 'polygon', sides: 3 },
  slzhui: { label: '三棱锥', size: [3, 3, 2.6], shape: 'cone', sides: 3 },
  silzhui: { label: '四棱锥', size: [3, 3, 3], shape: 'cone', sides: 4 },
  zfpian: { label: '方片', size: [1.5, 6, 2], shape: 'polygon', sides: 4 },
  wfpian: { label: '五边片', size: [1.5, 6, 3], shape: 'polygon', sides: 5 },
  lxfpian: { label: '六边片', size: [3, 5.98, 3.5], shape: 'polygon', sides: 6 },
  wjxing: { label: '五角星', size: [1, 3, 3.15], shape: 'star' },
  sxing: { label: '尖星', size: [3, 3, 3], shape: 'star' },
  axin: { label: '爱心', size: [1, 3, 3], shape: 'heart' },
  zshi: { label: '支柱', size: [3, 2.5, 3], shape: 'pillar' },
  hbytai: { label: '花台', size: [3, 2, 3], shape: 'flower' },
  txtai: { label: '梯台', size: [3, 3, 3], shape: 'frustum', sides: 4 },
  arqti: { label: '胶囊', size: [2, 3.5, 2], shape: 'capsule' },
  glti: { label: '滚轮体', size: [2, 3.5, 2], shape: 'capsule' },
  zrqti: { label: '长胶囊', size: [2, 3.5, 2], shape: 'capsule' },
  wrqti: { label: '宽胶囊', size: [2, 3.5, 3], shape: 'capsule' },
  sdi: { label: '地砖', size: [2, 3, 2], shape: 'tile' },
  // Official 掉落地块, drawn from the extracted kit model rather than rebuilt (see js/kit.js).
  diaoluo: { label: '掉落地块', size: [2, 0.5, 2], shape: 'box' },
};

// Round parts are tested against the capsule by radius; everything else keeps the axis-aligned box
// footprint the solver already handles.
const ROUND = new Set(['sphere', 'dome', 'cylinder', 'tube', 'frustum', 'cone', 'pillar', 'flower', 'torus']);

export function footprint(part, w, d) {
  return ROUND.has(part.shape) ? { shape: 'round', radius: Math.min(w, d) / 2 } : { shape: 'box' };
}

function polygonPoints(rx, rz, sides) {
  const points = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 - Math.PI / 2;
    points.push(new THREE.Vector2(Math.sin(a) * rx, Math.cos(a) * rz));
  }
  return points;
}

function polygon(rx, rz, sides) {
  const shape = new THREE.Shape(polygonPoints(rx, rz, sides));
  shape.closePath();
  return shape;
}

// Star and heart plates stand upright and face the player, so their width/height span the outline and
// `d` is how thick the plate is.
function star(w, h, d) {
  const points = [];
  for (let i = 0; i < 10; i++) {
    const scale = i % 2 ? 0.45 : 1;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    points.push(new THREE.Vector2(Math.cos(a) * w / 2 * scale, Math.sin(a) * h / 2 * scale));
  }
  return new THREE.ExtrudeGeometry(new THREE.Shape(points), { depth: d, bevelEnabled: false });
}

function heart(w, h, d) {
  const shape = new THREE.Shape();
  shape.moveTo(0, -h * 0.5);
  shape.bezierCurveTo(w * 0.52, -h * 0.16, w * 0.5, h * 0.2, 0, h * 0.34);
  shape.bezierCurveTo(-w * 0.5, h * 0.2, -w * 0.52, -h * 0.16, 0, -h * 0.5);
  return new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false, curveSegments: 10 });
}

function lathe(profile) {
  return new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 24);
}

function build(part, w, h, d) {
  const rx = w / 2;
  const rz = d / 2;
  const r = Math.max(rx, rz);
  switch (part.shape) {
    case 'box': return new RoundedBoxGeometry(w, h, d, 2, Math.min(0.16, rx, rz, h / 2));
    case 'tile': return new RoundedBoxGeometry(w, h, d, 1, Math.min(0.07, h / 2));
    case 'sphere': {
      const geometry = new THREE.SphereGeometry(1, 22, 14);
      geometry.scale(rx, h / 2, rz);
      return geometry;
    }
    case 'dome': {
      const geometry = new THREE.SphereGeometry(r, 22, 11, 0, Math.PI * 2, 0, Math.PI / 2);
      geometry.scale(rx / r, h / r, rz / r);
      return geometry;
    }
    case 'cylinder': return new THREE.CylinderGeometry(rx, rx, h, 26);
    case 'capsule': {
      const radius = Math.min(rx, rz);
      const geometry = new THREE.CapsuleGeometry(radius, Math.max(0.02, h - radius * 2), 6, 20);
      geometry.scale(rx / radius, 1, rz / radius);
      return geometry;
    }
    case 'cone': return new THREE.ConeGeometry(rx, h, part.sides || 26);
    case 'polygon': return new THREE.CylinderGeometry(rx, rx, h, part.sides, 1);
    case 'frustum': return new THREE.CylinderGeometry(rx * 0.6, rx, h, part.sides || 26);
    case 'flower': return new THREE.CylinderGeometry(rx, rx * 0.45, h, 8);
    case 'tube': return lathe([[rx, 0], [rx, h], [rx * 0.55, h], [rx * 0.55, 0], [rx, 0]]);
    case 'pillar': return lathe([[0, 0], [rx, 0], [rx * 0.6, h * 0.14], [rx * 0.6, h * 0.82], [rx, h], [0, h]]);
    case 'torus': {
      const tube = Math.min(h, r) * 0.42;
      const geometry = new THREE.TorusGeometry(r - tube, tube, 10, 34);
      geometry.rotateX(-Math.PI / 2);
      geometry.scale(rx / r, 1, rz / r);
      return geometry;
    }
    case 'ring': {
      const outer = polygon(rx, rz, 4);
      outer.holes.push(new THREE.Path(polygonPoints(rx * 0.58, rz * 0.58, 4).reverse()));
      const geometry = new THREE.ExtrudeGeometry(outer, { depth: h, bevelEnabled: false });
      geometry.rotateX(-Math.PI / 2);
      return geometry;
    }
    case 'star': return star(w, h, d);
    case 'heart': return heart(w, h, d);
    default: return new RoundedBoxGeometry(w, h, d, 2, Math.min(0.16, rx, rz, h / 2));
  }
}

// Geometries are cached per (part, size) so a course of 60 blocks still uploads a handful of buffers.
// Each cached geometry is centred in x/z and its highest point is aligned to the nominal height, so a
// part always reads as standing on `mesh.position` with its walkable face exactly `size[1]` above it.
export function partGeometry(name, w, h, d, cache) {
  const part = UGC_PARTS[name];
  if (!part) throw new Error(`Unknown UGC part: ${name}`);
  const key = `${name}:${w}:${h}:${d}`;
  if (!cache.has(key)) {
    const geometry = build(part, w, h, d);
    geometry.computeBoundingBox();
    const centre = geometry.boundingBox.getCenter(new THREE.Vector3());
    geometry.translate(-centre.x, h - geometry.boundingBox.max.y, -centre.z);
    cache.set(key, geometry);
  }
  return cache.get(key);
}
