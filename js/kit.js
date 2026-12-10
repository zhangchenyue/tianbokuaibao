import * as THREE from 'three';

// Official course pieces exported from the supplied APK (dzpd-resource-analysis/build_kit.py). Their base
// texture is a colour mask, not a picture: red, green and blue select three tint colours, and the rest of the
// surface is the cream base. That is how the original game repaints one tile in every theme colour.
export const KIT_NAMES = ['jimudikuai', 'dk_liubianxing', 'xuanzhuangan', 'tanhuangchuang', 'diaoluodikuai'];

// Which official piece stands in for a course block: flat boxes become the 积木地块 deck tile, hexagonal
// prisms the 六边形地块. Round, star and heart blocks have no faithful official tile and keep their shape.
export const KIT_FOR_BLOCK = { zjsmti: 'jimudikuai', fkuai: 'jimudikuai', sdi: 'jimudikuai', llzhu: 'dk_liubianxing', diaoluo: 'diaoluodikuai' };

const BASE = new THREE.Color(0xfbf6ee);
const BORDER = new THREE.Color(0xffcc4d);
// 9-slice keeps this much of every edge at its authored size, so a stretched deck keeps its bevel.
const SLICE = 0.45;

export function makeKit(gltfs) {
  const pieces = new Map();
  for (const [name, gltf] of Object.entries(gltfs)) {
    gltf.scene.updateMatrixWorld(true);
    const parts = [];
    const bounds = new THREE.Box3();
    gltf.scene.traverse((node) => {
      if (!node.isMesh) return;
      const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld);
      geometry.computeBoundingBox();
      bounds.union(geometry.boundingBox);
      const map = node.material.map || null;
      // The mask is data, not colour: decoding it as sRGB would smear the channel edges.
      if (map) map.colorSpace = THREE.NoColorSpace;
      parts.push({ geometry, map, color: node.material.color.clone() });
    });
    pieces.set(name, { parts, bounds });
  }
  return { pieces, geometries: new Map(), materials: new Map() };
}

function sliceAxis(value, min, max, target, centred) {
  const span = max - min;
  const border = Math.min(SLICE, span * 0.3, target * 0.45);
  const t = value - min;
  let out;
  if (t < border) out = t;
  else if (t > span - border) out = target - (span - t);
  else out = border + (t - border) * (target - 2 * border) / (span - 2 * border);
  return centred ? out - target / 2 : out;
}

function scaleAxis(value, min, max, target, centred) {
  const out = (value - min) * target / (max - min);
  return centred ? out - target / 2 : out;
}

// Same frame as blocks.js partGeometry: centred in x/z, standing on y = 0, top face exactly at size[1].
function fitted(kit, name, size, mode) {
  const key = `${name}:${size.join(':')}:${mode}`;
  if (!kit.geometries.has(key)) {
    const { parts, bounds } = kit.pieces.get(name);
    const axis = mode === 'slice' ? sliceAxis : scaleAxis;
    const { min, max } = bounds;
    kit.geometries.set(key, parts.map(({ geometry }) => {
      const copy = geometry.clone();
      const p = copy.attributes.position;
      for (let i = 0; i < p.count; i++) {
        p.setXYZ(i, axis(p.getX(i), min.x, max.x, size[0], true), axis(p.getY(i), min.y, max.y, size[1], false),
          axis(p.getZ(i), min.z, max.z, size[2], true));
      }
      copy.computeVertexNormals();
      copy.computeBoundingBox();
      copy.computeBoundingSphere();
      return copy;
    }));
  }
  return kit.geometries.get(key);
}

function tinted(kit, map, accent) {
  const key = `${map.uuid}:${accent.getHexString()}`;
  if (!kit.materials.has(key)) {
    const material = new THREE.MeshStandardMaterial({ map, roughness: 0.55, metalness: 0 });
    const light = accent.clone().lerp(new THREE.Color(1, 1, 1), 0.5);
    const tint = { uBase: { value: BASE }, uC0: { value: accent }, uC1: { value: light }, uC2: { value: BORDER } };
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, tint);
      shader.fragmentShader = `uniform vec3 uBase, uC0, uC1, uC2;\n${shader.fragmentShader.replace('#include <map_fragment>', `
        vec4 mask = texture2D(map, vMapUv);
        vec3 tint = mix(uBase, uC0, mask.r);
        tint = mix(tint, uC1, mask.g);
        diffuseColor.rgb *= mix(tint, uC2, mask.b);`)}`;
    };
    kit.materials.set(key, material);
  }
  return kit.materials.get(key);
}

// `slice` stretches only the middle of the piece (decks keep their rims); `scale` is a plain resize for
// props such as a hammer head, whose round profile a 9-slice would flatten.
export function kitMesh(kit, name, size, color, mode = 'slice') {
  const accent = new THREE.Color(color);
  const group = new THREE.Group();
  const { parts } = kit.pieces.get(name);
  fitted(kit, name, size, mode).forEach((geometry, index) => {
    const { map } = parts[index];
    const material = map ? tinted(kit, map, accent) : new THREE.MeshStandardMaterial({ color: BASE, roughness: 0.55 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  });
  return group;
}
