// Where everything stands on the office floor. Rooms are packed in rows, and the first rooms in line (pinned, the most
// urgent) take the middle: row 0 sits in the centre, the next rows behind and in front of it, and inside a row the first
// room is in the middle with the others to either side. Desks stand in a grid inside their room, oldest session at the
// back. Plain numbers in world units: the floor is x/z, y is up. Tested with bun (layout.test.ts).

export const CELL = { w: 2.4, d: 2.7 }; // one desk's floor space: desk, chair, cat
export const PAD = 0.8; // inside a room, around its desks
export const GAP = 1.8; // the corridor between rooms
export const MIN_RADIUS = 6;

export type RoomPlan = { key: string; x: number; z: number; w: number; d: number; cols: number; rows: number };
export type SeatPlan = { id: string; room: string; x: number; z: number };
export type Bounds = { minX: number; maxX: number; minZ: number; maxZ: number };
export type Plan = { rooms: RoomPlan[]; seats: SeatPlan[]; bounds: Bounds; center: { x: number; z: number }; radius: number };

// a room's desk grid: square-ish, wider than deep when it cannot be square, at most 6 desks across
export function gridOf(n: number) {
  if (n <= 1) return { cols: 1, rows: 1 };
  const cols = Math.min(6, Math.ceil(Math.sqrt(n)));
  return { cols, rows: Math.ceil(n / cols) };
}

export function roomSize(n: number) {
  const g = gridOf(n);
  return { ...g, w: g.cols * CELL.w + 2 * PAD, d: g.rows * CELL.d + 2 * PAD };
}

// k things from the middle out: the item indices from left to right, e.g. 5 -> [3, 1, 0, 2, 4]
export function centreOut(k: number): number[] {
  const slots: number[] = [];
  for (let i = 0; i < k; i++) {
    if (i % 2 === 1) slots.unshift(i);
    else slots.push(i);
  }
  return slots;
}

// desk i of n in a room of this grid, relative to the room's centre: row 0 at the back (-z), a short last row centred
export function seatOffset(i: number, n: number, cols: number, rows: number) {
  const row = Math.floor(i / cols);
  const inRow = Math.min(cols, n - row * cols);
  const col = i - row * cols;
  return { x: (col - (inRow - 1) / 2) * CELL.w, z: (row - (rows - 1) / 2) * CELL.d };
}

// The office's shape follows the screen's. A wide canvas sees the office as an isometric diamond, which shows any
// layout at the same width-to-height, so it gets a compact one; a narrow canvas (taller than wide: a phone, a tablet
// beside the sidebar; w and h are the band the HUD leaves free, in CSS px) gets a long office, seen from near its
// front end (runOffice.ts), so it fills the screen top to bottom.
export const isNarrow = (w: number, h: number) => w < h * 0.9;
export const layoutAspect = (narrow: boolean) => (narrow ? 0.45 : 1.3);

// aspect: the office's width over its depth, roughly
export function planOffice(rooms: { key: string; desks: { id: string }[] }[], aspect = 1.2): Plan {
  if (!rooms.length) return { rooms: [], seats: [], bounds: { minX: 0, maxX: 0, minZ: 0, maxZ: 0 }, center: { x: 0, z: 0 }, radius: MIN_RADIUS };
  const sized = rooms.map((r) => ({ key: r.key, desks: r.desks, ...roomSize(r.desks.length) }));
  const area = sized.reduce((a, r) => a + (r.w + GAP) * (r.d + GAP), 0);
  const target = Math.max(Math.max(...sized.map((r) => r.w)), Math.sqrt(area * Math.min(2.2, Math.max(0.25, aspect))));

  // shelf rows, in line order
  type Row = { items: typeof sized; width: number; depth: number };
  const rows: Row[] = [];
  for (const r of sized) {
    const row = rows[rows.length - 1];
    if (row && row.width + GAP + r.w <= target + 1e-6) {
      row.items.push(r);
      row.width += GAP + r.w;
      row.depth = Math.max(row.depth, r.d);
    } else rows.push({ items: [r], width: r.w, depth: r.d });
  }

  const out: RoomPlan[] = [];
  const seats: SeatPlan[] = [];
  const depth = rows.reduce((a, r) => a + r.depth, 0) + GAP * (rows.length - 1);
  let z = -depth / 2;
  for (const ri of centreOut(rows.length)) {
    const row = rows[ri];
    const rz = z + row.depth / 2;
    let x = -row.width / 2;
    for (const ii of centreOut(row.items.length)) {
      const r = row.items[ii];
      const plan: RoomPlan = { key: r.key, x: x + r.w / 2, z: rz, w: r.w, d: r.d, cols: r.cols, rows: r.rows };
      out.push(plan);
      r.desks.forEach((d, i) => {
        const o = seatOffset(i, r.desks.length, r.cols, r.rows);
        seats.push({ id: d.id, room: r.key, x: plan.x + o.x, z: plan.z + o.z });
      });
      x += r.w + GAP;
    }
    z += row.depth + GAP;
  }
  // back in line order, so rooms[i] is the i-th room asked for
  const index = new Map(rooms.map((r, i) => [r.key, i]));
  out.sort((a, b) => index.get(a.key)! - index.get(b.key)!);

  const bounds: Bounds = {
    minX: Math.min(...out.map((r) => r.x - r.w / 2)),
    maxX: Math.max(...out.map((r) => r.x + r.w / 2)),
    minZ: Math.min(...out.map((r) => r.z - r.d / 2)),
    maxZ: Math.max(...out.map((r) => r.z + r.d / 2)),
  };
  const center = { x: (bounds.minX + bounds.maxX) / 2, z: (bounds.minZ + bounds.maxZ) / 2 };
  const radius = Math.max(MIN_RADIUS, Math.hypot(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2);
  return { rooms: out, seats, bounds, center, radius };
}

// the room under a point of the floor, if any
export function roomAt(plan: { rooms: RoomPlan[] }, x: number, z: number): RoomPlan | null {
  for (const r of plan.rooms) if (Math.abs(x - r.x) <= r.w / 2 && Math.abs(z - r.z) <= r.d / 2) return r;
  return null;
}
