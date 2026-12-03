import { test, expect } from "@playwright/test";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";

const password = "synthetic-password-123";

test("editing asks only when there are unsaved changes, in an in-app dialog, never a browser pop-up", async ({ page }) => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" || process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099") throw new Error("Local emulators are required.");
  const app = initializeApp({ projectId: "demo-driveready" }, "confirm-dialogs-admin");
  const nativeDialogs = [];
  page.on("dialog", (dialog) => { nativeDialogs.push(dialog.message()); void dialog.dismiss(); });
  try {
    const db = getFirestore(app);
    const manager = await getAuth(app).createUser({ email: `confirm-${Date.now()}@example.test`, password, emailVerified: true });
    const space = db.collection("spaces").doc(), batch = db.batch();
    batch.set(space, { learnerName: "Jordan Confirm", status: "active", managerUid: manager.uid, learnerUid: null, invitationVersion: 0 });
    batch.set(space.collection("members").doc(manager.uid), { role: "manager", active: true, emailAtJoining: manager.email });
    batch.set(db.doc(`users/${manager.uid}/spaceLinks/${space.id}`), { spaceId: space.id });
    for (const [date, notes] of [["2026-11-01", "First drive"], ["2026-11-02", "Second drive"]]) batch.set(space.collection("drives").doc(randomUUID()), { date, minutes: 30, nightMinutes: 0, notes, recordedByUid: manager.uid, lastEditedByUid: manager.uid, supervisorPresentUid: manager.uid, revision: 1 });
    await batch.commit();

    await page.goto("/");
    await page.getByLabel("Email", { exact: true }).fill(manager.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Driving Logs", exact: true }).click();
    const history = page.getByRole("list", { name: "Shared practice history" });
    const editButton = (text) => history.locator(":scope > li").filter({ hasText: text }).getByRole("button", { name: "Edit practice" });
    const dialog = page.getByRole("alertdialog");

    // Opening the same drive again, or another one while nothing has changed, doesn't ask.
    await editButton("First drive").click();
    await expect(page.getByLabel("Shared practice notes")).toHaveValue("First drive");
    await editButton("First drive").click();
    await editButton("Second drive").click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByLabel("Shared practice notes")).toHaveValue("Second drive");

    // With a change, it asks; keeping the change leaves the form as it was.
    await page.getByLabel("Shared practice notes").fill("Second drive, edited");
    await editButton("First drive").click();
    await expect(dialog).toHaveAccessibleName("Discard your unsaved changes?");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByLabel("Shared practice notes")).toHaveValue("Second drive, edited");
    await editButton("First drive").click();
    await dialog.getByRole("button", { name: "Discard and edit" }).click();
    await expect(page.getByLabel("Shared practice notes")).toHaveValue("First drive");
    expect(nativeDialogs).toEqual([]);
  } finally { await deleteApp(app); }
});
