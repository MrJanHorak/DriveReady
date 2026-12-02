// Settings for admin scripts run on your computer. Uses FIREBASE_PROJECT_ID if set,
// otherwise VITE_FIREBASE_PROJECT_ID from .env.development.local, .env.local or .env;
// and firebase-adminsdk.json in the project folder as the key when
// GOOGLE_APPLICATION_CREDENTIALS isn't set. Never prints secrets.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function fromEnvFiles(name, root) {
  for (const file of [".env.development.local", ".env.local", ".env"]) {
    const path = resolve(root, file);
    if (!existsSync(path)) continue;
    const match = readFileSync(path, "utf8").match(new RegExp(`^\\s*${name}\\s*=\\s*"?([^"\\r\\n]*)"?\\s*$`, "m"));
    if (match?.[1]?.trim()) return match[1].trim();
  }
  return "";
}

export function adminSettings(root = process.cwd()) {
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim() || fromEnvFiles("VITE_FIREBASE_PROJECT_ID", root);
  if (!projectId) throw new Error("Set FIREBASE_PROJECT_ID, or VITE_FIREBASE_PROJECT_ID in .env.development.local.");
  const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
  if (emulator !== projectId.startsWith("demo-")) throw new Error("Use a demo- project only with the emulator, and a real project only without it.");
  if (!emulator && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    const key = resolve(root, "firebase-adminsdk.json");
    if (!existsSync(key)) throw new Error("Set GOOGLE_APPLICATION_CREDENTIALS to a service-account key, or put firebase-adminsdk.json in the project folder.");
    process.env.GOOGLE_APPLICATION_CREDENTIALS = key;
  }
  return { projectId, emulator };
}
