import type { Point } from "../types/models";

export function metres(a: Point, b: Point) {
  const east = (a.lng - b.lng) * Math.cos(a.lat * Math.PI / 180);
  return Math.hypot(east, a.lat - b.lat) * 111195;
}

// Advance by distance rather than vertex count so dense corners don't slow the rider.
export function advance(path: Point[], budget: number) {
  let i = 0;
  while (i + 1 < path.length) {
    const a = path[i], b = path[i + 1], length = metres(a, b);
    if (budget < length) {
      const f = budget / length;
      return [{ lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f },
        ...path.slice(i + 1)];
    }
    budget -= length;
    i++;
  }
  return path.slice(i);
}

export function lengthOf(path: Point[]) {
  let sum = 0;
  for (let i = 1; i < path.length; i++) sum += metres(path[i - 1], path[i]);
  return sum;
}

// Measured from the destination to avoid ambiguity at crossings and U-turns.
export function segment(path: Point[], before: number, after: number) {
  const part = advance(path, Math.max(0, lengthOf(path) - before));
  const result = [part[0]];
  let budget = before - after;
  for (let i = 1; i < part.length && budget > 0; i++) {
    const d = metres(part[i - 1], part[i]);
    if (budget < d) {
      result.push(advance([part[i - 1], part[i]], budget)[0]);
      break;
    }
    result.push(part[i]);
    budget -= d;
  }
  return result;
}
