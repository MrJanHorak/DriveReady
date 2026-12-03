import { test, expect } from "@playwright/test";

test("the privacy notice is reachable before signing in, from the welcome page and the sign-in panel", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Privacy", exact: true }).first().click();
  const notice = page.getByRole("main", { name: "Privacy notice" });
  await expect(notice.getByRole("heading", { name: "What DriveReady keeps, and who can see it" })).toBeVisible();
  for (const text of ["Google Firebase", "Railway", "Vercel", "OpenStreetMap", "OSRM", "no advertising or analytics trackers", "Notes are shared"]) await expect(notice).toContainText(text);
  await expect(notice.getByRole("link", { name: "privacy@driveready.example" })).toHaveAttribute("href", "mailto:privacy@driveready.example");
  await expect(notice).toContainText("placeholder");
  await page.getByRole("button", { name: "Back to sign in" }).click();
  await expect(notice).toBeHidden();
  await expect(page.getByRole("heading", { name: "Practice driving together, one route at a time." })).toBeVisible();
  await page.getByRole("region", { name: "Account" }).getByRole("button", { name: "Privacy" }).click();
  await expect(notice).toBeVisible();
});
