// Original controller for the battle.training game SDK. Map navigation only uses
// the simulator's discrete cells, capture weights, and fixed-point order schema.
const CELL = 65536;
const TURN = 4096;
const STEPS = [[1, 0, 10], [0, 1, 10], [-1, 0, 10], [0, -1, 10],
  [1, 1, 14], [-1, 1, 14], [1, -1, 14], [-1, -1, 14]];
let grid, rules, side, fields, terrainCost;

function cell(x, y) {
  return Math.floor(y / CELL) * grid.width + Math.floor(x / CELL);
}

function angle(x, y) {
  return Math.round(Math.atan2(y, x) * TURN / (2 * Math.PI)) & (TURN - 1);
}

function angleDifference(from, to) {
  return ((to - from + TURN / 2) & (TURN - 1)) - TURN / 2;
}

function makeField(point) {
  const { width, height } = grid;
  const size = width * height;
  const cost = new Float64Array(size).fill(Infinity);
  const next = new Int32Array(size).fill(-1);
  const bucketCount = 97;
  const buckets = Array.from({ length: bucketCount }, () => []);
  let queueSize = 0;
  let at = 0;
  const centerX = point.x / CELL;
  const centerY = point.y / CELL;
  const radius = Math.max(0.75, point.radius / CELL * 0.48);
  for (let y = Math.max(0, Math.floor(centerY - radius)); y <= Math.min(height - 1, Math.floor(centerY + radius)); y++) {
    for (let x = Math.max(0, Math.floor(centerX - radius)); x <= Math.min(width - 1, Math.floor(centerX + radius)); x++) {
      const id = y * width + x;
      if (terrainCost[id] && Math.hypot(x + 0.5 - centerX, y + 0.5 - centerY) <= radius) {
        cost[id] = 0;
        buckets[0].push(id);
        queueSize++;
      }
    }
  }
  while (queueSize) {
    const bucket = buckets[at % bucketCount];
    if (!bucket.length) {
      at++;
      continue;
    }
    const id = bucket.pop();
    queueSize--;
    if (at !== cost[id]) continue;
    const x = id % width;
    const y = (id / width) | 0;
    for (const [dx, dy, base] of STEPS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const neighbor = ny * width + nx;
      if (!terrainCost[neighbor]) continue;
      if (dx && dy && (!terrainCost[id + dx] || !terrainCost[id + dy * width])) continue;
      const candidate = at + Math.ceil(base * (terrainCost[id] + terrainCost[neighbor]) / 20);
      if (candidate >= cost[neighbor]) continue;
      cost[neighbor] = candidate;
      next[neighbor] = id;
      buckets[candidate % bucketCount].push(neighbor);
      queueSize++;
    }
  }
  return { cost, next };
}

function choosePoint(unit, index, observation, loads) {
  const start = cell(unit.x, unit.y);
  let selected = -1;
  let best = -Infinity;
  for (let i = 0; i < fields.length; i++) {
    const p = observation.objectives[i];
    if (!p || !Number.isFinite(fields[i].cost[start])) continue;
    const inside = Math.hypot(unit.x - p.x, unit.y - p.y) < 0.75 * p.radius;
    const group = loads[i];
    const distance = fields[i].cost[start] / 10;
    const capture = unit.kind === 'apc' ? 1.18 : 1;
    const isCentre = p.weight >= 3 && fields.length >= 3;
    const locked = isCentre && observation.tick < (rules.centreOpensAt || 0);
    const active = locked && distance < 20 ? 0.68 : 1;
    let utility = p.weight * capture * active / (9 + distance + 20 * group);
    if (inside && p.owner === side) utility *= group ? 1.1 : 2.2;
    if (p.state === 'contested' && inside) utility *= 1.35;
    if (group > 1) utility *= 0.62;
    utility += ((index + i) % 3) * 0.00002;
    if (utility > best) {
      best = utility;
      selected = i;
    }
  }
  return selected;
}

function move(unit, order, point, field, observation) {
  if (!observation.canMove) return;
  const start = cell(unit.x, unit.y);
  const next = field.next[start];
  if (next < 0) return;
  let waypoint = next;
  // Skip a second cell only on a straight run. This keeps turns out of blocked cells.
  const after = field.next[next];
  if (after >= 0 && after - next === next - start) waypoint = after;
  const x = (waypoint % grid.width + 0.5) * CELL;
  const y = (Math.floor(waypoint / grid.width) + 0.5) * CELL;
  const delta = angleDifference(unit.heading, angle(x - unit.x, y - unit.y));
  const spec = rules.units[unit.kind];
  order.steer = Math.round(Math.max(-1, Math.min(1, delta / spec.turnRate)) * CELL);
  order.throttle = Math.abs(delta) > 420 ? 0 : Math.abs(delta) > 240 ? CELL / 2 : CELL;
  if (unit.blocked && Math.abs(delta) < 280) {
    order.throttle = -CELL / 2;
    order.steer = (unit.id & 1) ? CELL : -CELL;
  }
}

function standardGameFire(unit, order, observation) {
  const gun = rules.units[unit.kind].gun;
  if (gun.mode !== 'direct') return;
  let contact;
  let distance = Infinity;
  for (const candidate of observation.contacts) {
    const d = Math.hypot(unit.x - candidate.x, unit.y - candidate.y);
    if (d < distance) {
      distance = d;
      contact = candidate;
    }
  }
  if (!contact) return;
  order.aimAt = [contact.x, contact.y];
  const bearing = angle(contact.x - unit.x, contact.y - unit.y);
  if (unit.reload === 0 && unit.ammo !== 0 && distance <= gun.maxRange &&
      Math.abs(angleDifference(unit.turret, bearing)) <= gun.aimTolerance) {
    order.fire = true;
  }
}

globalThis.controller = {
  draft(h) {
    if (!h.draft) return undefined;
    const kinds = h.map.family === 'city' || h.map.family === 'bridge'
      ? ['mbt', 'apc', 'apc', 'scout']
      : ['mbt', 'mbt', 'mbt'];
    const cost = kinds.reduce((sum, kind) => sum + (h.draft.costs[kind] ?? Infinity), 0);
    return kinds.every(kind => h.draft.roster.includes(kind)) && cost <= h.draft.budget ? kinds : undefined;
  },
  hello(h) {
    grid = h.map;
    rules = h.rules;
    side = h.side;
    terrainCost = Uint8Array.from(grid.terrain, type => {
      const speed = rules.terrainSpeed[type] ?? 0;
      return speed > 0 ? Math.min(60, Math.max(5, Math.round(10 * CELL / speed))) : 0;
    });
    fields = (h.objectives || []).map(makeField);
  },
  tick(observation) {
    const loads = new Uint8Array(fields.length);
    const orders = [];
    for (const unit of observation.units) {
      if (!unit.alive) continue;
      const order = { id: unit.id };
      const index = choosePoint(unit, orders.length, observation, loads);
      if (index >= 0) {
        loads[index]++;
        move(unit, order, observation.objectives[index], fields[index], observation);
      }
      standardGameFire(unit, order, observation);
      orders.push(order);
    }
    return { units: orders };
  },
};
