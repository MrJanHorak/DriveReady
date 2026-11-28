import { test, expect } from "@playwright/test";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { randomUUID } from "node:crypto";

test("new accounts need a 12-character password while existing short passwords can sign in", async ({ page }) => {
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099") throw new Error("Local Auth emulator required.");
  const app = initializeApp({ projectId: "demo-driveready" }, `account-security-${randomUUID()}`);
  try {
    const auth = getAuth(app);
    const oldEmail = `old-${randomUUID()}@example.test`;
    await auth.createUser({ email: oldEmail, password: "short1", emailVerified: true });
    await page.goto("/");
    const email = page.getByLabel("Email", { exact: true });
    const password = page.getByLabel("Password", { exact: true });
    await email.fill(oldEmail);
    await password.fill("short1");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Account", exact: true }).click();
    await expect(page.getByText(`Signed in as ${oldEmail}`)).toBeVisible();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("button", { name: "Create an account" }).click();
    const newEmail = `new-${randomUUID()}@example.test`;
    await email.fill(newEmail);
    await password.fill("short1");
    await expect(page.getByText("Use at least 12 characters.", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    expect(await password.evaluate((input) => input.validity.tooShort)).toBe(true);
    await assertNoUser(auth, newEmail);
    await password.fill("a longer passphrase");
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await page.getByRole("button", { name: "Account", exact: true }).click();
    await expect(page.getByText(`Signed in as ${newEmail}`)).toBeVisible();
  } finally { await deleteApp(app); }
});

async function assertNoUser(auth, email) {
  try { await auth.getUserByEmail(email); throw new Error("Unexpected account creation"); }
  catch (error) { if (error.code !== "auth/user-not-found") throw error; }
}
