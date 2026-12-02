import { test, expect } from "@playwright/test";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { encodeRoutePolyline } from "../../src/app/routePolyline.js";
import { lineCenter } from "../../src/app/nearby.js";

const password = "synthetic-password-123";
const nearLine = Array.from({ length: 11 }, (_, i) => ({ lat: Number((33.47 + i * 0.002).toFixed(5)), lng: -82.01 }));
const farLine = Array.from({ length: 11 }, (_, i) => ({ lat: Number((33.75 + i * 0.002).toFixed(5)), lng: -84.39 }));
const nav = (page, name) => page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name, exact: true }).click();

async function signIn(page, email) {
  await page.goto("/");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
}

test("supervisors set a starting point, find routes near them, and learners see the same suggestions", async ({ browser }) => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" || process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099") throw new Error("Local emulators are required.");
  const app = initializeApp({ projectId: "demo-driveready" }, "where-to-start-admin");
  const db = getFirestore(app), adminAuth = getAuth(app);
  const contexts = [];
  try {
    const stamp = Date.now();
    const [manager, learner, newcomer] = await Promise.all([`start-manager-${stamp}`, `start-learner-${stamp}`, `start-new-${stamp}`].map((name) => adminAuth.createUser({ email: `${name}@example.test`, password, emailVerified: true })));
    const batch = db.batch();
    const space = db.collection("spaces").doc();
    batch.set(space, { learnerName: "Pat Example", status: "active", managerUid: manager.uid, learnerUid: learner.uid, invitationVersion: 0 });
    batch.set(space.collection("members").doc(manager.uid), { role: "manager", active: true, emailAtJoining: manager.email });
    batch.set(space.collection("members").doc(learner.uid), { role: "learner", active: true, emailAtJoining: learner.email });
    for (const user of [manager, learner]) batch.set(db.doc(`users/${user.uid}/spaceLinks/${space.id}`), { spaceId: space.id });
    for (const [name, points] of [[`Near loop ${stamp}`, nearLine], [`Far loop ${stamp}`, farLine]]) {
      const center = lineCenter(points);
      batch.set(db.collection("publicRoutes").doc(), { ...(name.startsWith("Near") ? { curated: true } : {}), name, description: "", area: "Example area", practicedSkills: ["Turns"], practicedConditions: [], line: encodeRoutePolyline(points), lengthKm: 2.2, centerLat: center.lat, centerLng: center.lng, reportCount: 0, saveCount: 0, practicedCount: 0, driveCount: 0, ratingCount: 0, starsTotal: 0, difficultyTotal: 0, tipReportCount: 0, publishedAt: FieldValue.serverTimestamp() });
    }
    await batch.commit();

    // The managing supervisor answers the questions and saves the starting point.
    const context = await browser.newContext({ geolocation: { latitude: 33.4735, longitude: -82.0105 }, permissions: ["geolocation"] });
    contexts.push(context);
    const page = await context.newPage();
    await signIn(page, manager.email);
    await expect(page.getByLabel("Ideas for your next drive")).toBeVisible();
    await nav(page, "Where to start");
    await expect(page.getByRole("heading", { name: "About Pat Example" })).toBeVisible();
    await page.getByLabel("A few times in a parking lot").check();
    await page.getByRole("group", { name: "Anything you'd like to focus on?", exact: false }).getByRole("button", { name: "Rain", exact: true }).click();
    await expect(page.getByText("Not saved yet", { exact: false })).toBeVisible();
    const steps = page.getByLabel("Next three steps");
    await expect(steps).toContainText("Quiet residential streets");
    await page.getByRole("button", { name: "Save starting point" }).click();
    await expect(page.getByText("Saved. Everyone in Pat Example's space sees these suggestions.")).toBeVisible();

    await page.getByRole("button", { name: "Use my location" }).click();
    await expect(page.getByText("Practising around", { exact: false }).first()).toBeVisible();
    await expect(page.getByText("Near my current location").first()).toBeVisible();

    // The suggested community search opens near the saved location.
    await page.getByRole("button", { name: "Find a community route" }).click();
    await expect(page.getByRole("button", { name: "Near me" })).toHaveAttribute("aria-pressed", "true");
    const list = page.getByRole("list", { name: "Community route list" });
    await expect(list).toContainText(`Near loop ${stamp}`);
    await expect(list).toContainText("away");
    await expect(list.getByRole("listitem").filter({ hasText: `Near loop ${stamp}` })).toContainText("Added by DriveReady");
    await expect(list).not.toContainText(`Far loop ${stamp}`);
    await page.getByRole("button", { name: "Anywhere" }).click();
    await expect(list).toContainText(`Far loop ${stamp}`);

    // The learner sees the saved starting point read-only.
    const learnerContext = await browser.newContext();
    contexts.push(learnerContext);
    const learnerPage = await learnerContext.newPage();
    await signIn(learnerPage, learner.email);
    await nav(learnerPage, "Where to start");
    await expect(learnerPage.getByRole("heading", { name: "Ideas to try with your supervisor" })).toBeVisible();
    await expect(learnerPage.getByLabel("Starting point")).toContainText("Starting point: Has practised in a parking lot");
    await expect(learnerPage.getByLabel("Starting point")).toContainText("Rain");
    await expect(learnerPage.getByRole("button", { name: "Save starting point" })).toHaveCount(0);

    // Someone with no learner yet lands on Where to start.
    const newContext = await browser.newContext();
    contexts.push(newContext);
    const newPage = await newContext.newPage();
    await signIn(newPage, newcomer.email);
    await expect(newPage.getByRole("heading", { name: "Where to start", level: 1 })).toBeVisible();
    await expect(newPage.getByRole("heading", { name: "First, add your learner" })).toBeVisible();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    await deleteApp(app);
  }
});
