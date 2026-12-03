// Where a family usually practices, used only to find community routes nearby.
// It is rounded to about 1 km and kept in this browser, never sent to DriveReady's
// service or stored with the learner's space. A typed town or ZIP code is looked up
// with a geocoding service (public OpenStreetMap Nominatim by default).
import { coarse, validPoint } from "./nearby.js";

export const DEFAULT_GEOCODING_URL = "https://nominatim.openstreetmap.org";
const loopback = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

/** A Nominatim-compatible search service. https only, except on this computer. */
export function geocodingBase(value) {
  if (!value) return { url: DEFAULT_GEOCODING_URL, custom: false, valid: true };
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback(url))) throw new Error("insecure");
    if (url.username || url.password || url.hash) throw new Error("unsupported");
    return { url: url.toString().replace(/\/+(?=\?|$)/, ""), custom: true, valid: true };
  } catch { return { url: "", custom: true, valid: false }; }
}

export const validPlaceQuery = (text) => typeof text === "string" && text.trim().length >= 2 && text.trim().length <= 80 && !/[\u0000-\u001f]/.test(text);

/** Search request for a US town, city or ZIP code. Keeps any path or key in the base. */
export function geocodeRequest(base, text) {
  const url = new URL(base);
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/search`;
  for (const [key, value] of Object.entries({ q: text.trim(), format: "jsonv2", countrycodes: "us", limit: "1", addressdetails: "0" })) url.searchParams.set(key, value);
  return url;
}

/** The first result as a coarse point, or null. */
export function parseGeocode(results) {
  const first = Array.isArray(results) ? results[0] : null;
  const point = first ? { lat: Number(first.lat), lng: Number(first.lon) } : null;
  return point && validPoint(point) ? { lat: coarse(point.lat), lng: coarse(point.lng) } : null;
}

export function parseStoredLocation(text) {
  try {
    const value = JSON.parse(text ?? "");
    if (!value || typeof value.label !== "string" || !value.label.trim() || value.label.length > 80) return null;
    const point = { lat: Number(value.lat), lng: Number(value.lng) };
    return validPoint(point) ? { label: value.label.trim(), lat: coarse(point.lat), lng: coarse(point.lng) } : null;
  } catch { return null; }
}

const env = import.meta.env ?? {};
export const geocoding = geocodingBase(env.VITE_GEOCODING_URL);
const storageKey = (uid) => `driveready.practiceLocation.v1.${uid}`;

export function loadPracticeLocation(uid) {
  try { return parseStoredLocation(window.localStorage.getItem(storageKey(uid))); } catch { return null; }
}
export function savePracticeLocation(uid, location) {
  const value = { label: location.label, lat: coarse(location.lat), lng: coarse(location.lng) };
  try { window.localStorage.setItem(storageKey(uid), JSON.stringify(value)); } catch { /* storage unavailable: kept for this visit only */ }
  window.dispatchEvent(new CustomEvent("driveready-location", { detail: uid }));
  return value;
}
export function forgetPracticeLocation(uid) {
  try { window.localStorage.removeItem(storageKey(uid)); } catch { /* nothing stored */ }
  window.dispatchEvent(new CustomEvent("driveready-location", { detail: uid }));
}

export async function lookUpPlace(text) {
  if (!geocoding.valid) throw new Error("The place search isn't configured correctly.");
  if (!validPlaceQuery(text)) throw new Error("Enter a town, city or ZIP code.");
  const response = await fetch(geocodeRequest(geocoding.url, text), { headers: { Accept: "application/json" }, credentials: "omit", referrerPolicy: "strict-origin" });
  if (!response.ok) throw new Error("The place search is unavailable. Try again later or use your current location.");
  const point = parseGeocode(await response.json());
  if (!point) throw new Error("No US place matched. Try a ZIP code or a nearby town.");
  return { label: text.trim(), ...point };
}

export function currentDeviceLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error("This browser can't share its location. Enter a town or ZIP code instead.")); return; }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ label: "Near my current location", lat: coarse(position.coords.latitude), lng: coarse(position.coords.longitude) }),
      () => reject(new Error("Location wasn't shared. Enter a town or ZIP code instead.")),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 },
    );
  });
}
