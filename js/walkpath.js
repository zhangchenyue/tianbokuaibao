const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const WALL_MARGIN = 0.6;

// Dijkstra flood over the island's height field. An edge exists where a walking egg can really make the move:
// a step up no taller than `stepUp` (the game's own step-up limit, minus a little slack) or a drop it can
// survive. The goal does not have to be walkable: the reachable cell nearest to it (within `reach` metres)
// is the destination, so a click on a roof or on the tower deck still brings the egg to its foot.
export function findWalkPath(field, cell, from, to, { stepUp = 1.4, maxDrop = 8, reach = 10, blocked = null } = {}) {
  const { cols, rows, minX, minZ, data } = field;
  const top = (c, r) => (c < 0 || r < 0 || c >= cols || r >= rows ? -Infinity : data[r * cols + c]);
  const passable = (a, b) => b > -Infinity && b - a <= stepUp && b - a >= -maxDrop;
  const startCol = Math.floor((from.x - minX) / cell);
  const startRow = Math.floor((from.z - minZ) / cell);
  if (top(startCol, startRow) === -Infinity) return null;

  const total = cols * rows;
  const cost = new Float32Array(total).fill(Infinity);
  const parent = new Int32Array(total).fill(-1);
  const done = new Uint8Array(total);
  const heapCost = [];
  const heapCell = [];
  const push = (c, index) => {
    let i = heapCost.length;
    heapCost.push(c);
    heapCell.push(index);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heapCost[up] <= c) break;
      heapCost[i] = heapCost[up];
      heapCell[i] = heapCell[up];
      i = up;
    }
    heapCost[i] = c;
    heapCell[i] = index;
  };
  const pop = () => {
    const index = heapCell[0];
    const lastCost = heapCost.pop();
    const lastCell = heapCell.pop();
    const n = heapCost.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let child = i * 2 + 1;
        if (child >= n) break;
        if (child + 1 < n && heapCost[child + 1] < heapCost[child]) child++;
        if (heapCost[child] >= lastCost) break;
        heapCost[i] = heapCost[child];
        heapCell[i] = heapCell[child];
        i = child;
      }
      heapCost[i] = lastCost;
      heapCell[i] = lastCell;
    }
    return index;
  };
  const crowded = (c, r, here) => NEIGHBOURS.some(([dc, dr], i) => i < 4 && !passable(here, top(c + dc, r + dr)));

  const startIndex = startRow * cols + startCol;
  cost[startIndex] = 0;
  push(0, startIndex);
  let best = startIndex;
  let bestDistance = Infinity;
  while (heapCost.length) {
    const index = pop();
    if (done[index]) continue;
    done[index] = 1;
    const c = index % cols;
    const r = (index - c) / cols;
    const here = data[index];
    const dx = minX + (c + 0.5) * cell - to.x;
    const dz = minZ + (r + 0.5) * cell - to.z;
    const distance = Math.hypot(dx, dz);
    if (distance < bestDistance - 1e-6 || (Math.abs(distance - bestDistance) <= 1e-6 && cost[index] < cost[best])) {
      best = index;
      bestDistance = distance;
    }
    for (const [dc, dr] of NEIGHBOURS) {
      const nc = c + dc;
      const nr = r + dr;
      const there = top(nc, nr);
      if (!passable(here, there)) continue;
      if (dc !== 0 && dr !== 0 && !(passable(here, top(c + dc, r)) && passable(here, top(c, r + dr)) && !(blocked && (blocked[r * cols + c + dc] || blocked[(r + dr) * cols + c])))) continue;
      const next = nr * cols + nc;
      if (done[next] || (blocked && blocked[next])) continue;
      const drop = here - there;
      const step = (dc !== 0 && dr !== 0 ? Math.SQRT2 : 1)
        + Math.abs(there - here) * 0.3
        + (drop > 1.5 ? 2 : 0)
        + (crowded(nc, nr, there) ? WALL_MARGIN : 0);
      if (cost[index] + step < cost[next]) {
        cost[next] = cost[index] + step;
        parent[next] = index;
        push(cost[next], next);
      }
    }
  }
  if (bestDistance > reach) return null;

  const chain = [];
  for (let index = best; index !== -1; index = parent[index]) chain.push(index);
  chain.reverse();
  const exact = bestDistance <= cell * 0.75;
  const points = [];
  for (let i = 1; i < chain.length; i++) {
    const c = chain[i] % cols;
    const r = (chain[i] - c) / cols;
    const pc = chain[i - 1] % cols;
    const pr = (chain[i - 1] - pc) / cols;
    const next = chain[i + 1];
    if (next !== undefined) {
      const nc = next % cols;
      const nr = (next - nc) / cols;
      if (nc - c === c - pc && nr - r === r - pr) continue;
    }
    points.push({ x: minX + (c + 0.5) * cell, z: minZ + (r + 0.5) * cell });
  }
  if (exact) points.push({ x: to.x, z: to.z });
  if (points.length === 0) points.push(exact ? { x: to.x, z: to.z } : { x: from.x, z: from.z });
  return { points, exact };
}
