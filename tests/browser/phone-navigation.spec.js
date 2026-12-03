import { test, expect } from "@playwright/test";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

test.use({ viewport: { width: 390, height: 844 } });

test("phones get a welcome page, then a tab bar with the other pages under More", async ({ page }) => {
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099") throw new Error("Local emulators are required.");
  const app = initializeApp({ projectId: "demo-driveready" }, "phone-navigation-admin");
  const email = `phone-${Date.now()}@example.test`;
  try { await getAuth(app).createUser({ email, password: "synthetic-password-123", emailVerified: true }); } finally { await deleteApp(app); }
  await page.goto("/");
  // Signed out: no app navigation, a welcome page with sign-in.
  await expect(page.getByRole("heading", { name: "Practice driving together, one route at a time." })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toHaveCount(0);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("synthetic-password-123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  const tabs = page.getByRole("navigation", { name: "Main navigation" });
  await expect(tabs).toBeVisible();
  await expect(tabs.getByRole("button")).toHaveCount(5);
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  await tabs.getByRole("button", { name: "Driving Logs" }).click();
  await expect(page.getByRole("heading", { name: "Driving Logs", level: 1 })).toBeVisible();

  await tabs.getByRole("button", { name: "More" }).click();
  const sheet = page.getByRole("dialog", { name: "More pages" });
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await tabs.getByRole("button", { name: "More" }).click();
  await sheet.getByRole("button", { name: "State Requirements" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "State Requirements", level: 1 })).toBeVisible();
  // Nothing is wider than the screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
