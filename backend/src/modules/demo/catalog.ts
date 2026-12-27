import type { Actor, Role } from "@prisma/client";

function kitchen(index: number, name: string, lat: number, lng: number, dishes: [string, number][]) {
  return {
    id: demoId("RESTAURANT", index), name, lat, lng,
    menu: dishes.map(([name, price]) => ({ name, price: price * 100 })),
  };
}

// Preserve the original first account IDs and their order histories.
function demoId(role: Role, index: number) {
  return "demo-" + role + (index ? "-" + String(index + 1).padStart(2, "0") : "");
}

export const kitchens = [
  kitchen(0, "The Spice Kitchen", 18.5200, 73.8560, [
    ["Paneer tikka bowl", 249], ["Masala dosa", 139], ["Mango lassi", 89],
  ]),
  kitchen(1, "Deccan Dosa House", 18.5163, 73.8414, [
    ["Podi dosa", 155], ["Idli sambar", 110], ["Filter coffee", 65],
  ]),
  kitchen(2, "Basil & Brick", 18.5302, 73.8444, [
    ["Margherita pizza", 299], ["Pesto pasta", 245], ["Garlic bread", 119],
  ]),
  kitchen(3, "Camp Biryani", 18.5136, 73.8780, [
    ["Dum biryani", 320], ["Veg pulao", 195], ["Phirni", 99],
  ]),
  kitchen(4, "Bund Garden Bowls", 18.5372, 73.8762, [
    ["Tofu bowl", 229], ["Corn salad", 149], ["Fresh lime", 69],
  ]),
];

const riders = ["Rahul", "Amit", "Neha", "Kabir", "Isha", "Sahil", "Riya", "Dev",
  "Meera", "Om", "Asha", "Arun", "Tanvi", "Jay", "Veer", "Raj", "Aditi", "Anil", "Maya", "Yash"];
const customers = ["Ananya", "Vikram", "Sara", "Nikhil", "Kavya", "Sana", "Rohan", "Tara", "Ravi", "Priya"];

export function accounts(): Actor[] {
  const result: Actor[] = [];
  function add(role: Role, i: number, name: string, lat: number, lng: number) {
    result.push({ id: demoId(role, i), name, role, lat, lng, demo: true, capacity: role === "RIDER" ? 2 : 1 });
  }
  kitchens.forEach((k, i) => add("RESTAURANT", i, k.name, k.lat, k.lng));
  customers.forEach((name, i) => {
    const k = kitchens[i % kitchens.length];
    add("CUSTOMER", i, name, i ? k.lat + (i < 5 ? 0.006 : -0.008) : 18.536,
      i ? k.lng + 0.004 + i * 0.0004 : 73.87);
  });
  riders.forEach((name, i) => {
    const k = kitchens[Math.floor(i / 4)];
    const d = (i % 4 + 1) * 0.001;
    add("RIDER", i, name, k.lat + d, k.lng - d);
  });
  add("ADMIN", 0, "Pune operations", 0, 0);
  return result;
}
