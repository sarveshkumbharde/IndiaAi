import test from "node:test";
import assert from "node:assert/strict";
import { accounts, kitchens } from "../../src/modules/demo/catalog";

test("demo identities, starting coordinates and restaurant menus are distinct", () => {
  const all = accounts();
  assert.equal(new Set(all.map(a => a.id)).size, 36);
  for (const [role, count] of Object.entries({ RIDER: 20, CUSTOMER: 10, RESTAURANT: 5, ADMIN: 1 })) {
    const people = all.filter(a => a.role === role);
    assert.equal(people.length, count);
    assert.equal(new Set(people.map(p => [p.lat, p.lng].join(","))).size, count);
  }
  assert.equal(new Set(kitchens.map(k => k.menu[0].name)).size, 5);
  assert.ok(all.filter(a => a.role === "RIDER").every(a => a.capacity === 2));
});
