// Office 3D's floor plan: run with `bun test web/src/office`.
import { expect, test } from "bun:test";
import { CELL, GAP, MIN_RADIUS, PAD, centreOut, gridOf, isNarrow, layoutAspect, planOffice, roomAt, seatOffset } from "../../../web/src/office/layout";

const rooms = (sizes: number[]) => sizes.map((n, r) => ({ key: `room-${r}`, desks: Array.from({ length: n }, (_, i) => ({ id: `${r}-${i}` })) }));

test("a room's grid is square-ish and never wider than 6 desks", () => {
  const g = (n: number) => Object.values(gridOf(n));
  expect([0, 1, 2, 3, 4, 5, 9, 10, 40].map(g)).toEqual([
    [1, 1],
    [1, 1],
    [2, 1],
    [2, 2],
    [2, 2],
    [3, 2],
    [3, 3],
    [4, 3],
    [6, 7],
  ]);
});

test("centre out: the first item in the middle, then either side", () => {
  expect(centreOut(1)).toEqual([0]);
  expect(centreOut(5)).toEqual([3, 1, 0, 2, 4]);
});

test("a short last row of desks is centred", () => {
  // 5 desks in 3 x 2: the back row full, the 2 in front centred
  expect([0, 1, 2, 3, 4].map((i) => seatOffset(i, 5, 3, 2).x)).toEqual([-CELL.w, 0, CELL.w, -CELL.w / 2, CELL.w / 2]);
  expect(seatOffset(0, 5, 3, 2).z).toBeLessThan(seatOffset(4, 5, 3, 2).z); // row 0 at the back
});

test("rooms never overlap and keep a corridor between them", () => {
  const p = planOffice(rooms([1, 7, 3, 12, 2, 2, 5, 9, 1, 4, 16, 6, 3]));
  for (let i = 0; i < p.rooms.length; i++)
    for (let j = i + 1; j < p.rooms.length; j++) {
      const a = p.rooms[i];
      const b = p.rooms[j];
      const gx = Math.abs(a.x - b.x) - (a.w + b.w) / 2;
      const gz = Math.abs(a.z - b.z) - (a.d + b.d) / 2;
      expect(Math.max(gx, gz)).toBeGreaterThanOrEqual(GAP - 1e-6);
    }
});

test("every desk stands inside its own room, one seat per desk", () => {
  const input = rooms([3, 8, 1, 20, 5]);
  const p = planOffice(input);
  expect(p.seats).toHaveLength(37);
  expect(new Set(p.seats.map((s) => s.id)).size).toBe(37);
  for (const s of p.seats) {
    const r = p.rooms.find((x) => x.key === s.room)!;
    expect(Math.abs(s.x - r.x)).toBeLessThanOrEqual(r.w / 2 - PAD + 1e-6);
    expect(Math.abs(s.z - r.z)).toBeLessThanOrEqual(r.d / 2 - PAD + 1e-6);
    expect(roomAt(p, s.x, s.z)?.key).toBe(s.room);
  }
});

test("the first room in line takes the middle of the floor", () => {
  const p = planOffice(rooms([4, 2, 6, 1, 3, 3, 8, 2, 5]));
  const dist = p.rooms.map((r) => Math.hypot(r.x - p.center.x, r.z - p.center.z));
  expect(dist[0]).toBe(Math.min(...dist));
  expect(p.rooms.map((r) => r.key)).toEqual(Array.from({ length: 9 }, (_, i) => `room-${i}`)); // in line order
});

test("the same rooms give the same plan; the bounds hold every room", () => {
  const a = planOffice(rooms([2, 5, 1, 9]));
  expect(planOffice(rooms([2, 5, 1, 9]))).toEqual(a);
  for (const r of a.rooms) {
    expect(r.x - r.w / 2).toBeGreaterThanOrEqual(a.bounds.minX - 1e-9);
    expect(r.z + r.d / 2).toBeLessThanOrEqual(a.bounds.maxZ + 1e-9);
  }
  expect(a.radius).toBeGreaterThanOrEqual(Math.hypot(a.bounds.maxX - a.bounds.minX, a.bounds.maxZ - a.bounds.minZ) / 2 - 1e-9);
});

test("an empty office is an empty floor", () => {
  const p = planOffice([]);
  expect(p.rooms).toEqual([]);
  expect(p.radius).toBe(MIN_RADIUS);
  expect(roomAt(p, 0, 0)).toBeNull();
});

test("the office takes the screen's shape: long on a narrow screen, compact on a wide one", () => {
  expect(isNarrow(390, 560)).toBe(true); // a phone, between the HUD and the tab bar
  expect(isNarrow(560, 960)).toBe(true); // a tablet beside the sidebar
  expect(isNarrow(1100, 680)).toBe(false); // a desktop
  const office = rooms([4, 6, 3, 2, 5, 1, 4, 3, 2, 6, 3, 2]);
  const size = (p: ReturnType<typeof planOffice>) => ({ w: p.bounds.maxX - p.bounds.minX, d: p.bounds.maxZ - p.bounds.minZ });
  const long = size(planOffice(office, layoutAspect(true)));
  const wide = size(planOffice(office, layoutAspect(false)));
  expect(long.d).toBeGreaterThan(long.w * 1.6);
  expect(wide.w / wide.d).toBeGreaterThan(0.6); // compact: about as wide as deep
  expect(wide.w / wide.d).toBeLessThan(1.7);
});
