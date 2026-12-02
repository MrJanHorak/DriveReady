import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_GEOCODING_URL, geocodeRequest, geocodingBase, parseGeocode, parseStoredLocation, validPlaceQuery } from "./practiceLocation.js";

test("geocoding base defaults to Nominatim and refuses insecure or credentialed URLs", () => {
  assert.deepEqual(geocodingBase(""), { url: DEFAULT_GEOCODING_URL, custom: false, valid: true });
  assert.equal(geocodingBase("http://example.com").valid, false);
  assert.equal(geocodingBase("https://user:pw@example.com").valid, false);
  assert.equal(geocodingBase("http://localhost:8088/").url, "http://localhost:8088");
  assert.equal(geocodingBase("https://geo.example.com/v1/?key=abc").url, "https://geo.example.com/v1?key=abc");
});

test("requests search US places and keep a provider key", () => {
  const url = geocodeRequest("https://geo.example.com/v1?key=abc", " 30909 ");
  assert.equal(url.pathname, "/v1/search");
  assert.equal(url.searchParams.get("key"), "abc");
  assert.equal(url.searchParams.get("q"), "30909");
  assert.equal(url.searchParams.get("countrycodes"), "us");
  assert.equal(url.searchParams.get("limit"), "1");
});

test("results and stored locations are rounded to about 1 km", () => {
  assert.deepEqual(parseGeocode([{ lat: "33.47354", lon: "-82.01057" }]), { lat: 33.47, lng: -82.01 });
  assert.equal(parseGeocode([]), null);
  assert.equal(parseGeocode([{ lat: "x", lon: "1" }]), null);
  assert.deepEqual(parseStoredLocation(JSON.stringify({ label: "Augusta", lat: 33.4735, lng: -82.0105 })), { label: "Augusta", lat: 33.47, lng: -82.01 });
  assert.equal(parseStoredLocation("{bad"), null);
  assert.equal(parseStoredLocation(JSON.stringify({ label: "", lat: 1, lng: 1 })), null);
});

test("place queries are short single lines", () => {
  assert.ok(validPlaceQuery("Augusta, GA"));
  assert.ok(!validPlaceQuery("a"));
  assert.ok(!validPlaceQuery("x".repeat(81)));
  assert.ok(!validPlaceQuery("line\nbreak"));
});
