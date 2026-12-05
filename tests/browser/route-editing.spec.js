import { test, expect } from "@playwright/test";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { encodeRoutePolyline } from "../../src/app/routePolyline.js";

const password = "synthetic-password-123";

test("drawing a route: drags never add pins; pins move, insert and remove; a loop closes; start and end are optional", async ({ page }) => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" || process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099") throw new Error("Local emulators are required.");
  const app = initializeApp({ projectId: "demo-driveready" }, "route-editing-admin");
  try {
    const db = getFirestore(app);
    const manager = await getAuth(app).createUser({ email: `editing-${Date.now()}@example.test`, password, emailVerified: true });
    const space = db.collection("spaces").doc();
    await space.set({ learnerName: "Riley Loop", status: "active", managerUid: manager.uid, learnerUid: null, invitationVersion: 0 });
    await space.collection("members").doc(manager.uid).set({ role: "manager", active: true, emailAtJoining: manager.email });
    await db.doc(`users/${manager.uid}/spaceLinks/${space.id}`).set({ spaceId: space.id });
    // A stand-in road service: the "road" joins the points in a straight line, and each
    // point is moved slightly, as if onto the nearest road.
    let requests = 0;
    await page.route("https://router.project-osrm.org/**", (route) => {
      requests += 1;
      const points = new URL(route.request().url()).pathname.split("/").pop().split(";").map((pair) => { const [lng, lat] = pair.split(",").map(Number); return { lat, lng }; });
      const snapped = points.map(({ lat, lng }) => ({ lat: Number((lat + 0.0002).toFixed(5)), lng }));
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ code: "Ok", routes: [{ geometry: encodeRoutePolyline(snapped) }], waypoints: snapped.map(({ lat, lng }) => ({ location: [lng, lat] })) }) });
    });

    await page.goto("/");
    await page.getByLabel("Email", { exact: true }).fill(manager.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Routes", exact: true }).click();
    const map = page.getByRole("region", { name: "Route drawing map" });
    await map.scrollIntoViewIfNeeded();
    const box = await map.boundingBox();
    const count = page.getByText(/^\d+ \/ 50 points/);

    // Dragging the map moves it and adds nothing.
    await page.mouse.move(box.x + 200, box.y + 150);
    await page.mouse.down();
    await page.mouse.move(box.x + 260, box.y + 190, { steps: 6 });
    await page.mouse.up();
    await expect(count).toHaveText("0 / 50 points");

    await map.click({ position: { x: 160, y: 120 } });
    await map.click({ position: { x: 360, y: 120 } });
    await map.click({ position: { x: 360, y: 300 } });
    await expect(count).toHaveText("3 / 50 points");
    await page.getByRole("button", { name: "Follow roads" }).click();
    await expect(page.getByText("Road route found.", { exact: false })).toBeVisible();

    // Close the loop: the route is found again by itself.
    await page.getByRole("button", { name: "Close the loop" }).click();
    await expect(count).toHaveText("3 / 50 points, loop");
    await expect(page.getByRole("button", { name: "Loop closed" })).toBeDisabled();
    await expect(page.getByText("Road route found.", { exact: false })).toBeVisible();
    const before = requests;

    // Click the line between the first two pins to add a point there.
    const start = await page.getByTitle(/^Start and end of the loop/).boundingBox();
    const second = await page.getByTitle(/^Point 2\./).boundingBox();
    await page.mouse.click((start.x + start.width / 2 + second.x + second.width / 2) / 2, (start.y + start.height / 2 + second.y + second.height / 2) / 2);
    await expect(count).toHaveText("4 / 50 points, loop");
    await expect(page.getByTitle(/^Point 3\./)).toBeVisible();
    await expect.poll(() => requests).toBeGreaterThan(before);
    await expect(page.getByText("Road route found.", { exact: false })).toBeVisible();

    // Remove a pin from its menu.
    await page.getByTitle(/^Point 2\./).click();
    await page.getByRole("button", { name: "Remove point" }).click();
    await expect(count).toHaveText("3 / 50 points, loop");

    // Drag the loop's start pin: it moves, and the loop stays closed.
    const pin = await page.getByTitle(/^Start and end of the loop/).boundingBox();
    await page.mouse.move(pin.x + pin.width / 2, pin.y + pin.height / 2);
    await page.mouse.down();
    await page.mouse.move(pin.x + pin.width / 2 - 40, pin.y + pin.height / 2 + 30, { steps: 8 });
    await page.mouse.up();
    await expect(count).toHaveText("3 / 50 points, loop");
    await expect(page.getByText("Road route found.", { exact: false })).toBeVisible();

    // A loop needs no start or destination.
    await expect(page.getByLabel("Destination description")).toHaveCount(0);
    await page.getByLabel("Route name", { exact: true }).fill("Neighborhood loop");
    await page.getByRole("button", { name: "Save shared route" }).click();
    await expect(page.getByText("Shared route saved.")).toBeVisible();
    const list = page.getByRole("list", { name: "Shared routes" });
    await expect(list).toContainText("Neighborhood loop");
    await expect(list).toContainText("Loop, join anywhere");
    const saved = (await space.collection("routes").get()).docs[0].data();
    expect(saved.start).toBe(""); expect(saved.geometry.length).toBe(4);
    expect(saved.geometry[0]).toEqual(saved.geometry[3]);

    // Edit the saved route: its pins load into the form and keep following roads.
    await list.getByText("Neighborhood loop").click();
    await list.getByRole("button", { name: "Edit route" }).click();
    await expect(page.getByText("Edit “Neighborhood loop”")).toBeVisible();
    await expect(count).toHaveText("3 / 50 points, loop");
    await expect(page.getByLabel("Route name", { exact: true })).toHaveValue("Neighborhood loop");
    const editedFrom = requests;
    // Wait for the page to finish scrolling to the form before measuring the pins.
    let last = null;
    await expect.poll(async () => { const now = JSON.stringify(await map.boundingBox()); const still = now === last; last = now; return still; }, { intervals: [250] }).toBe(true);
    const a = await page.getByTitle(/^Start and end of the loop/).boundingBox();
    const b = await page.getByTitle(/^Point 2\./).boundingBox();
    await page.mouse.click((a.x + a.width / 2 + b.x + b.width / 2) / 2, (a.y + a.height / 2 + b.y + b.height / 2) / 2);
    await expect(count).toHaveText("4 / 50 points, loop");
    await expect.poll(() => requests).toBeGreaterThan(editedFrom);
    await expect(page.getByText("Road route found.", { exact: false })).toBeVisible();
    await page.getByLabel("Route name", { exact: true }).fill("Neighborhood loop, around the closure");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Changes saved.")).toBeVisible();
    await expect(list).toContainText("Neighborhood loop, around the closure");
    await expect(page.getByRole("button", { name: "Save shared route" })).toBeVisible();
    const edited = (await space.collection("routes").get()).docs;
    expect(edited).toHaveLength(1);
    expect(edited[0].data().revision).toBe(1); expect(edited[0].data().geometry.length).toBe(5);

    // Cancelling an edit leaves the route as it was.
    await list.getByText("Neighborhood loop, around the closure").click();
    await list.getByRole("button", { name: "Edit route" }).click();
    await page.getByLabel("Route name", { exact: true }).fill("Not saved");
    await page.getByRole("button", { name: "Cancel editing" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Stop editing" }).click();
    await expect(page.getByLabel("Route name", { exact: true })).toHaveValue("");
    await expect(list).toContainText("Neighborhood loop, around the closure");
  } finally { await deleteApp(app); }
});
