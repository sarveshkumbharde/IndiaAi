import { chromium } from "playwright-core";
import assert from "node:assert/strict";
async function run() {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  const errors: string[] = [];
  try {
    async function login(role: string, index = 0) {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(process.env.WEB_URL || "http://localhost:5173");
      await page.getByRole("button", { name: role, exact: true }).click();
      await page.locator('select[name="account"]').selectOption({ index });
      await page.locator("input").fill(process.env.DEMO_PASSWORD!);
      await page.getByRole("button", { name: /Open .* workspace/ }).click();
      await page.getByText("Sign out").waitFor();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      );
      return page;
    }
    const customer = await login("Customer");
    const kitchen = await login("Restaurant");
    const rider = await login("Rider");
    const admin = await login("Admin");
    const otherRider = await login("Rider", 1);
    const otherCustomer = await login("Customer", 1);
    const otherKitchen = await login("Restaurant", 1);
    const online = (page: typeof rider) => page.waitForResponse(r =>
      r.url().endsWith("/location") && r.request().method() === "POST" && r.ok());
    const bothOnline = Promise.all([online(rider), online(otherRider)]);
    await otherRider.getByText("Demo ride").click();
    await admin.locator(".leaflet-container").waitFor();
    await rider.getByText("Demo ride").click();
    await bothOnline;
    // Deterministic synthetic bend. No public routing requests in this test.
    await rider.route("**/route/v1/driving/**", async route => {
      const pairs = new URL(route.request().url()).pathname.split("/").pop()!;
      const [start, end] = decodeURIComponent(pairs).split(";").map(p => p.split(",").map(Number));
      await route.fulfill({
        headers: { "Access-Control-Allow-Origin": "*" },
        json: { routes: [{ geometry: { coordinates: [start, [start[0], end[1]], end] } }] },
      });
    });
    await rider.getByLabel("Follow roads").check();
    await admin.getByText(/^[1-9]\d* riders online$/).waitFor();
    await customer.locator(".panel select").first().selectOption({ index: 0 });
    await customer.locator(".panel button").filter({ hasText: /^\+$/ }).first().click();
    const creation = customer.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/api/orders"),
    );
    await customer.getByText(/Place order/).click();
    const order = await (await creation).json();
    const label = "#" + order.id.slice(0, 7).toUpperCase();
    const article = (page: typeof customer) =>
      page.locator("article").filter({ hasText: label });
    await article(customer).getByText("Pay", { exact: true }).click();
    await article(kitchen).getByRole("button", { name: "ACCEPTED" }).click();
    await article(kitchen).getByRole("button", { name: "READY" }).click();
    await rider
      .locator(".item")
      .filter({ hasText: label })
      .getByRole("button", { name: /Accept ·/ })
      .click();
    await customer.locator("#tracker .planned-road").waitFor();
    await customer.locator("#tracker").getByText(/km left/).waitFor();
    await rider.getByText("At restaurant", { exact: true }).waitFor();
    await article(rider).getByRole("button", { name: "PICKED UP" }).click();
    assert.equal(await article(otherRider).count(), 0);
    assert.equal(await article(otherCustomer).count(), 0);
    assert.equal(await article(otherKitchen).count(), 0);
    await article(admin).getByRole("button", { name: "Audit" }).click();
    await admin.getByText("Rahul · slot 1 · ASSIGNED").waitFor();
    await customer.getByText("● LIVE").waitFor();
    await customer
      .locator("h2")
      .filter({ hasText: /PICKED UP\s+·\s+\d+ min/ })
      .waitFor();
    await customer
      .locator(".leaflet-tooltip")
      .filter({ hasText: "Rider" })
      .waitFor();
    await article(admin).getByText("PICKED UP").waitFor();
    await customer.locator("#tracker .planned-road").waitFor();
    const marker = customer.locator("#tracker .live-rider");
    const initial = await marker.getAttribute("d");
    await customer.waitForFunction(before => {
      const path = document.querySelector("#tracker .live-rider")?.getAttribute("d");
      return !!path && path !== before;
    }, initial);
    assert(await customer.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await customer.getByText("Where is my order?").click();
    await customer.getByText(/Order status: PICKED_UP/).waitFor();
    await article(rider).getByRole("button", { name: "DELIVERED" }).click();
    await customer.locator("h2").filter({ hasText: "DELIVERED" }).waitFor();
    await article(admin).getByText("DELIVERED").waitFor();
    assert.deepEqual(errors, []);
    console.log("Mobile demo passed for all four roles");
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
