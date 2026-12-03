import { test, expect } from "@playwright/test";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const password = "synthetic-password-123";
const nav = (page, name) => page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name, exact: true }).click();

test("the licensing state sets the hours target, and other states show hours without one", async ({ page }) => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" || process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099") throw new Error("Local emulators are required.");
  const app = initializeApp({ projectId: "demo-driveready" }, "licensing-state-admin");
  try {
    const db = getFirestore(app), adminAuth = getAuth(app);
    const manager = await adminAuth.createUser({ email: `state-${Date.now()}@example.test`, password, emailVerified: true });
    const space = db.collection("spaces").doc();
    // An older space with no state recorded: treated as Georgia.
    await space.set({ learnerName: "Casey Example", status: "active", managerUid: manager.uid, learnerUid: null, invitationVersion: 0 });
    await space.collection("members").doc(manager.uid).set({ role: "manager", active: true, emailAtJoining: manager.email });
    await db.doc(`users/${manager.uid}/spaceLinks/${space.id}`).set({ spaceId: space.id });
    await space.collection("drives").doc().set({ date: "2026-11-30", minutes: 120, nightMinutes: 60, notes: "", createdByUid: manager.uid, supervisorPresentUid: manager.uid, revision: 1 });

    await page.goto("/");
    await page.getByLabel("Email", { exact: true }).fill(manager.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const dashboard = page.getByLabel("Practice dashboard");
    await expect(dashboard.getByRole("img", { name: "1 of 6 night hours" })).toBeVisible();
    await expect(dashboard).toContainText("Georgia DDS describes 40 supervised hours, 6 of them at night.");

    await nav(page, "People & access");
    const form = page.getByRole("form", { name: "Licensing state" });
    await form.getByLabel("State where Casey Example will be licensed").selectOption("SC");
    await expect(form).toContainText("40 hours, 10 during darkness, as SCDMV describes");
    await form.getByRole("button", { name: "Save state" }).click();
    await expect(page.getByText("Casey Example’s licensing state was updated.")).toBeVisible();

    await nav(page, "Dashboard");
    await expect(dashboard.getByRole("img", { name: "2 of 40 hrs" })).toBeVisible();
    await expect(dashboard.getByRole("img", { name: "1 of 10 night hours" })).toBeVisible();
    await expect(dashboard).toContainText("SCDMV describes 40 supervised hours, 10 of them at night.");

    await nav(page, "People & access");
    await form.getByLabel("State where Casey Example will be licensed").selectOption("OTHER");
    await form.getByRole("button", { name: "Save state" }).click();
    await expect(page.getByText("Casey Example’s licensing state was updated.")).toBeVisible();
    await nav(page, "Dashboard");
    await expect(dashboard.getByLabel("Hours logged")).toContainText("Total2hrs");
    await expect(dashboard).toContainText("This learner’s state isn’t covered yet");
    await expect(dashboard.getByText(/to go/)).toHaveCount(0);

    await nav(page, "State Requirements");
    await page.getByRole("button", { name: "South Carolina" }).click();
    await expect(page.getByRole("heading", { name: "Understanding South Carolina’s process" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Supervised driving log/i })).toHaveAttribute("href", /dmv\.sc\.gov/);
  } finally { await deleteApp(app); }
});
