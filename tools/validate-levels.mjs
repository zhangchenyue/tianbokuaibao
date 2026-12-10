#!/usr/bin/env node
// Reachability check for js/levels.js: every walkable part is a node and an edge exists when the
// capsule can actually travel from one top surface to the next. It is a design guard, not a test of
// the running game — run it after editing any level.
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const { COMPILED, MAPS } = await import(pathToFileURL(path.resolve(import.meta.dirname, '../js/levels.js')).href);

const JUMP_RISE = 1.4;      // apex is 8.4^2 / (2 * 23) = 1.53, minus take-off lag
const JUMP_REACH = 4.2;
const DROP_REACH = 5.2;     // stepping off and falling is free
const SIDE_SLACK = 1.6;

function edge(a, b) {
  // Travel runs toward -z, so A's landing edge is its minimum z and B's near edge its maximum z.
  const gapZ = (a.z - a.d / 2) - (b.z + b.d / 2);
  const dx = Math.abs(b.x - a.x);
  const rise = b.top - a.top;
  if (gapZ < -0.05 && (a.w + b.w) / 2 - dx > 0.05) {
    if (Math.abs(rise) < 0.05) return { ok: false, reason: 'footprints overlap at the same height' };
    if (rise > 0) return { ok: false, reason: `interpenetrating step of +${rise.toFixed(2)}` };
  }
  const gap = Math.hypot(Math.max(0, gapZ), Math.max(0, dx - (a.w + b.w) / 2));
  if (rise > JUMP_RISE) return { ok: false, reason: `rise ${rise.toFixed(2)} > ${JUMP_RISE}` };
  if (gap > (rise > 0.05 ? JUMP_REACH : DROP_REACH)) return { ok: false, reason: `gap ${gap.toFixed(2)} out of reach` };
  return { ok: true, gap, rise };
}

const node = (part) => {
  const span = part.move ? (part.move.axis === 'x' ? part.move.span : 0) : 0;
  const spanZ = part.move ? (part.move.axis === 'z' ? part.move.span : 0) : 0;
  return { ...part, w: part.w + span, d: part.d + spanZ };
};

// Where a hazard actually strikes, expressed as the vertical band it occupies when it is at its most
// dangerous. The game computes the same numbers in js/game.js#updateHazards.
function threat(hazard) {
  switch (hazard.kind) {
    case 'pendulum': return { low: hazard.y - hazard.length - hazard.radius, high: hazard.y - hazard.length + hazard.radius };
    case 'roller': return { low: hazard.y - hazard.radius, high: hazard.y + hazard.radius };
    case 'crusher': return { low: hazard.y - hazard.span, high: hazard.y };
    default: return { low: hazard.y - hazard.thickness[1] / 2, high: hazard.y + hazard.thickness[1] / 2 };
  }
}

const CAPSULE = 1.95;
// Pickup tests feet + 0.75 within 1.4 m of the star; reserve its 0.14 m upward bob.
const STAR_PICKUP_ALLOWANCE = 0.75 + 1.4 - 0.14;

let problems = 0;
function check(ok, message) {
  if (!ok) { console.log(`  !! ${message}`); problems++; }
}

const byId = new Map(COMPILED.map((level) => [level.id, level]));
check(byId.size === COMPILED.length, 'duplicate level ids');
check(new Set(MAPS.map((map) => map.id)).size === MAPS.length, 'duplicate map ids');
for (const map of MAPS) {
  check(map.stages.length === 3, `${map.id}: expected three stages`);
  for (const [index, id] of map.stages.entries()) {
    const level = byId.get(id);
    check(level?.map === map.id && level?.stage?.kind === ['race', 'score', 'survive'][index], `${map.id}: invalid stage ${id} at position ${index}`);
  }
}
for (const level of COMPILED) {
  if (level.map) check(MAPS.some((map) => map.id === level.map && map.stages.includes(level.id)), `${level.id}: invalid map reference`);
  if (level.unlockAfter) check(byId.has(level.unlockAfter) && level.unlockAfter !== level.id, `${level.id}: invalid unlock reference`);
}
const ozIds = ['oz_road', 'oz_apples', 'oz_storm'];
check(MAPS[1]?.id === 'oz' && MAPS[1]?.name === '绿野仙踪' && MAPS[1]?.stages.join(',') === ozIds.join(','), 'Oz map order or stage list is wrong');
for (const [index, id] of ozIds.entries()) {
  check(byId.get(id)?.unlockAfter === ['collapse', 'oz_road', 'oz_apples'][index], `${id}: incorrect unlock prerequisite`);
  check(COMPILED[COMPILED.findIndex((level) => level.id === 'collapse') + index + 1]?.id === id, `${id}: must follow collapse and precede gear`);
}
check(COMPILED[COMPILED.findIndex((level) => level.id === 'oz_storm') + 1]?.id === 'gear', 'practice courses must follow Oz');

const road = byId.get('oz_road');
if (road) {
  check(road.hazards.length === 4 && road.hazards.filter((h) => h.kind === 'bar').length === 2 && road.hazards.filter((h) => h.kind === 'pendulum').length === 2, 'oz_road: expected two bars and two vine pendulums');
  const finish = road.parts.find((p) => p.tag === 'finish' && p.walk);
  check(finish && Math.abs(finish.x - road.finish[0]) < 1e-8 && Math.abs(finish.z - road.finish[1]) < 1e-8, 'oz_road: finish coordinates must match the finish deck');
  const belt = road.parts.find((p) => p.belt);
  const bypass = road.parts.find((p) => p.tag === 'bypass');
  check(belt?.belt === -2.6 && bypass?.walk && !bypass.belt && bypass.d === belt.d && bypass.z === belt.z && bypass.top === belt.top, 'oz_road: full-length safe conveyor bypass is missing');
  check(road.checkpoints.length === 3 && road.stars.length === 3, 'oz_road: expected three checkpoints and three stars');
}
const apples = byId.get('oz_apples');
if (apples) {
  check(apples.stage.target === 10 && apples.missions.some((m) => m.kind === 'score' && m.value === 14) && apples.missions.some((m) => m.kind === 'falls' && m.value === 0), 'oz_apples: expected target 10, score mission 14 and zero falls');
  check(apples.items.length === 8 && apples.items.every((item) => item.kind === 'apple' && item.tag === 'yard'), 'oz_apples: expected eight yard apples');
  check(apples.hoops?.length === 3 && apples.hoops.every((hoop, i) => hoop.points === i + 1 && hoop.label === ['稻草人', '铁皮人', '狮子'][i] && hoop.skin === 'basket'), 'oz_apples: expected named baskets worth 1 / 2 / 3 points');
}
const storm = byId.get('oz_storm');
if (storm) {
  const tiles = storm.parts.filter((p) => p.tile);
  check(tiles.length === 18 && tiles.every((p) => p.walk && p.tag && p.b === 'zjsmti' && p.w === p.d && p.top === 0) && new Set(tiles.map((p) => p.tag)).size === 18, 'oz_storm: expected eighteen tagged square wood tiles');
  check(storm.stage.waves === 3 && Array.isArray(storm.stage.patterns) && storm.stage.patterns.length === 3, 'oz_storm: expected three wave patterns');
  const expected = [[6, 8, 10, 12, 14, 16], [0, 2, 4], [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]];
  if (Array.isArray(storm.stage.patterns)) storm.stage.patterns.forEach((pattern, wave) => {
    check(Array.isArray(pattern) && pattern.length > 0 && pattern.every((i) => Number.isInteger(i) && i >= 0 && i < tiles.length) && new Set(pattern).size === pattern.length, `oz_storm: wave ${wave + 1} has invalid tile indices`);
    check(JSON.stringify(pattern) === JSON.stringify(expected[wave]), `oz_storm: wave ${wave + 1} does not match its ring warning`);
  });
  check(storm.parts.filter((p) => p.walk && p.skin === 'mushroom' && p.bounce?.power === 14 && !p.tile).length === 2, 'oz_storm: expected two safe mushroom bouncers');
  check(storm.stars.length === 3 && storm.stars.every((star) => tiles.some((tile) => tile.tag === star.tag)) && storm.missions.some((m) => m.kind === 'stars') && storm.missions.some((m) => m.kind === 'falls' && m.value === 0), 'oz_storm: expected three ring stars and a zero-falls mission');
}

for (const level of COMPILED) {
  const isRace = !level.stage || level.stage.kind === 'race';
  const nodes = level.parts.filter((p) => p.walk).map(node);
  const start = isRace
    ? nodes.find((n) => Math.hypot(n.x - level.start[0], n.z - level.start[1]) < 11)
    : nodes.find((n) => Math.abs(n.x - level.start[0]) <= n.w / 2 && Math.abs(n.z - level.start[1]) <= n.d / 2);
  const goal = isRace ? nodes.find((n) => Math.abs(level.finish[0] - n.x) <= n.w / 2 && Math.abs(level.finish[1] - n.z) <= n.d / 2) : null;
  const adjacency = new Map(nodes.map((n) => [n, []]));
  for (const a of nodes) {
    for (const b of nodes) {
      if (a === b || b.z > a.z - 0.4) continue;
      const e = edge(a, b);
      if (e.ok) adjacency.get(a).push({ to: b, ...e });
    }
  }
  const previous = new Map();
  const queue = start ? [start] : [];
  const visited = new Set(queue);
  while (queue.length) {
    const from = queue.shift();
    for (const { to } of adjacency.get(from)) {
      if (visited.has(to)) continue;
      visited.add(to);
      previous.set(to, from);
      queue.push(to);
    }
  }
  const chain = [];
  for (let at = goal; at; at = previous.get(at)) { chain.unshift(at); if (at === start) break; }
  const reached = goal && chain[0] === start && chain[chain.length - 1] === goal;
  const length = start && goal ? Math.abs(start.z - goal.z) : 0;
  if (!isRace) {
    const stage = level.stage;
    const target = stage.kind === 'score' ? `target ${stage.target} points` : stage.kind === 'explore' ? `${level.stars.length} treasures` : `${stage.waves} waves`;
    console.log(`\n${level.id} · ${level.name}: ${nodes.length} platforms · ${stage.kind} stage (${target})`);
    if (!start) { console.log('  !! the stage has no start platform'); problems++; }
    // Explore levels are open clusters rather than a forward chain, so walk them undirected from the start
    // and require every collectible to be reachable.
    if (stage.kind === 'explore' && start) {
      const linked = new Map(nodes.map((n) => [n, []]));
      for (const a of nodes) for (const b of nodes) {
        if (a !== b && (edge(a, b).ok || edge(b, a).ok)) linked.get(a).push(b);
      }
      const seen = new Set([start]);
      const pending = [start];
      while (pending.length) {
        for (const next of linked.get(pending.shift())) if (!seen.has(next)) { seen.add(next); pending.push(next); }
      }
      const anchors = [...level.stars.map((star) => ['star', star.tag]), ...level.items.map((item) => ['item', item.tag])];
      for (const [kind, tag] of anchors) {
        const anchor = nodes.find((n) => n.tag === tag);
        if (anchor && !seen.has(anchor)) { console.log(`  !! ${kind} ${tag} is cut off from the start`); problems++; }
      }
      const isolated = nodes.filter((n) => !seen.has(n) && !anchors.some(([, tag]) => tag === n.tag));
      if (isolated.length) console.log(`  ?? unreachable decks: ${isolated.map((n) => n.tag || n.b).join(', ')}`);
    }
  } else {
    console.log(`\n${level.id} · ${level.name}: ${chain.length}/${nodes.length} platforms chained over ${length.toFixed(0)} units, finish ${reached ? 'REACHED' : 'NOT REACHED'}`);
    if (!reached) {
      problems++;
      const reachable = [...visited];
      const nearest = reachable.length ? reachable.reduce((a, b) => (b.z < a.z ? b : a)) : null;
      console.log(`  !! route stops at ${nearest ? `${nearest.b}@z${nearest.z.toFixed(1)} top ${nearest.top.toFixed(2)}` : 'the start'}`);
    }
    for (let i = 0; i + 1 < chain.length; i++) {
      const e = edge(chain[i], chain[i + 1]);
      const tags = `${chain[i + 1].move ? '  [摆渡]' : ''}${chain[i + 1].belt ? '  [传送]' : ''}${chain[i + 1].turn ? '  [转盘]' : ''}`;
      console.log(`     ${String(chain[i].b).padEnd(10)} z${String(chain[i].z.toFixed(1)).padStart(6)} top ${chain[i].top.toFixed(2)}` +
        `  ->  gap ${e.gap.toFixed(2)}  rise ${e.rise >= 0 ? '+' : ''}${e.rise.toFixed(2)}${tags}`);
    }
    const offRoute = nodes.filter((n) => !chain.includes(n));
    if (offRoute.length) console.log(`  ?? off-route: ${offRoute.map((o) => `${o.b}@z${o.z.toFixed(1)}`).join(', ')}`);
  }

  for (const star of level.stars) {
    const anchor = nodes.find((n) => n.tag === star.tag);
    if (!anchor) { console.log(`  !! star references ${star.tag}`); problems++; continue; }
    const float = star.y - anchor.top;
    const outside = Math.abs(star.x - anchor.x) > anchor.w / 2 - 0.3 || Math.abs(star.z - anchor.z) > anchor.d / 2 - 0.3;
    console.log(`  ★ ${String(anchor.tag).padEnd(8)} on ${anchor.b}@z${anchor.z.toFixed(1)} · ${float.toFixed(2)} above the surface` +
      `${outside ? ' · off the walking line' : ''}${float > 1.5 ? ' · needs a running jump' : ''}  ${star.risk ? `(${star.risk})` : ''}`);
    // A launch pad lifts the egg by power² / (2 · gravity); the pickup reaches 1.4 m around the star, so a star
    // above a bouncer may float that far above its deck.
    const apex = anchor.bounce ? anchor.bounce.power ** 2 / (2 * 23) : 0;
    const limit = anchor.bounce ? apex + 0.2 : 2.6;
    if (float < 0.3 || float > limit) { console.log(`  !! star height is wrong (limit ${limit.toFixed(2)})`); problems++; }
  }

  console.log(`  ◎ 任务: ${level.missions.map((m) => `${m.label}(${m.kind}${m.value === undefined ? '' : `${m.kind === 'falls' || m.kind === 'rolls' ? '≤' : '≥'}${m.value}`})`).join(' / ')} → 满星 ${level.missions.length + 1}`);
  for (const goal of level.missions) {
    if (goal.kind === 'stars' && goal.value > level.stars.length) {
      console.log(`  !! stars goal asks for ${goal.value} of ${level.stars.length}`); problems++;
    }
  }

  for (const item of level.items) {
    const anchor = nodes.find((n) => n.tag === item.tag);
    if (!anchor) { console.log(`  !! item references ${item.tag}`); problems++; continue; }
    const float = item.y - anchor.top;
    const onDeck = Math.abs(item.x - anchor.x) <= anchor.w / 2 - 0.2 && Math.abs(item.z - anchor.z) <= anchor.d / 2 - 0.2;
    console.log(`  ▣ ${String(item.kind).padEnd(6)} ${item.tag}@z${anchor.z.toFixed(1)} · ${float.toFixed(2)} above the deck${onDeck ? '' : ' · HANGING OFF IT'}`);
    if (!onDeck) { console.log('  !! item is not standing on its deck'); problems++; }
    if (float < 0.3 || float > 1.6) { console.log('  !! item height is wrong'); problems++; }
  }

  for (const hazard of level.hazards) {
    const band = threat(hazard);
    const crossing = nodes.filter((n) => Math.abs(n.x - hazard.x) < 7 && Math.abs(n.z - hazard.z) < 6 &&
      n.top + CAPSULE > band.low && n.top < band.high);
    if (!crossing.length) { console.log(`  ?? ${hazard.kind} at z${hazard.z.toFixed(1)} strikes between ${band.low.toFixed(1)} and ${band.high.toFixed(1)} — nothing walks there`); problems++; }
    else console.log(`  ⚠ ${hazard.kind.padEnd(9)} z${hazard.z.toFixed(1)} band ${band.low.toFixed(1)}..${band.high.toFixed(1)} blocks ${crossing.map((c) => c.tag || c.b).join(' + ')}`);
  }
}
console.log(problems ? `\n${problems} problem(s)` : '\nall levels reachable');
process.exit(problems ? 1 : 0);
