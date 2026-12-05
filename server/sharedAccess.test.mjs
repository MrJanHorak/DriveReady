import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { initializeApp as initializeAdmin, deleteApp as deleteAdmin } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getFirestore as getAdminFirestore } from "firebase-admin/firestore";
import { initializeApp, deleteApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDocFromServer, setDoc } from "firebase/firestore";
import { createSharedAccessService } from "./sharedAccess.mjs";
import { encodeRoutePolyline, decodeRoutePolyline } from "../src/app/routePolyline.js";

let adminApp, adminAuth, db, service;
const clientApps = [];
let currentTime = Date.now();
const mapPoints = [{ lat: 33.47, lng: -82.01 }, { lat: 33.48, lng: -82.02 }];
const geometry = JSON.stringify(mapPoints);
const testRoadPolyline = "_p~iF~ps|U_ulLnnqC_mqNvxq`@";
before(() => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" || process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099") throw new Error("The local Firebase emulators on ports 8080 and 9099 are required; refusing to run against a real project.");
  adminApp = initializeAdmin({ projectId: "demo-driveready" }, "shared-access-admin");
  adminAuth = getAdminAuth(adminApp);
  db = getAdminFirestore(adminApp);
  service = createSharedAccessService({ db, auth: adminAuth, now: () => currentTime, isModerator: (email) => email.startsWith("moderator-") });
});
after(async () => { await Promise.all(clientApps.map(deleteApp)); if (adminApp) await deleteAdmin(adminApp); });

async function account(label, verified = true) {
  const email = `${label}@example.test`, password = "synthetic-password-123";
  const user = await adminAuth.createUser({ email, password, emailVerified: verified });
  const app = initializeApp({ apiKey: "demo-key", projectId: "demo-driveready", authDomain: "demo-driveready.firebaseapp.com", appId: "demo-app" }, `client-${label}`);
  clientApps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  await signInWithEmailAndPassword(auth, email, password);
  const clientDb = (await import("firebase/firestore")).getFirestore(app);
  connectFirestoreEmulator(clientDb, "127.0.0.1", 8080);
  return { uid: user.uid, email, token: await auth.currentUser.getIdToken(true), auth, db: clientDb };
}

test("verified managers can create separate spaces; unverified or forged identity cannot", async () => {
  const manager = await account("manager");
  const unverified = await account("unverified", false);
  const disabled = await account("disabled");
  await adminAuth.updateUser(disabled.uid, { disabled: true });
  await assert.rejects(service.createSpace({ idToken: unverified.token, learnerName: "Learner" }), /Not authorized/);
  await assert.rejects(service.createSpace({ idToken: "forged-token", learnerName: "Learner" }), /Not authorized/);
  await assert.rejects(service.createSpace({ idToken: disabled.token, learnerName: "Learner" }), /Not authorized/);
  const one = await service.createSpace({ idToken: manager.token, learnerName: "First learner" });
  const two = await service.createSpace({ idToken: manager.token, learnerName: "Second learner" });
  assert.notEqual(one.spaceId, two.spaceId);
  for (const spaceId of [one.spaceId, two.spaceId]) {
    assert.equal((await db.doc(`spaces/${spaceId}/members/${manager.uid}`).get()).data().role, "manager");
    assert.equal((await db.doc(`users/${manager.uid}/spaceLinks/${spaceId}`).get()).exists, true);
    assert.equal((await getDocFromServer(doc(manager.db, `spaces/${spaceId}`))).exists(), true);
  }
});

test("invitation acceptance is specific, verified, single-use and scoped to one learner", async () => {
  const manager = await account("inviter"), adult = await account("invited"), wrong = await account("wrong"), learner = await account("learner"), otherLearner = await account("other-learner"), unverified = await account("invited-unverified", false);
  const { spaceId } = await service.createSpace({ idToken: manager.token, learnerName: "Learner" });
  await db.doc(`spaces/${spaceId}/drives/synthetic`).set({ notes: "Shared history" });
  const another = await service.createSpace({ idToken: manager.token, learnerName: "Sibling" });
  await assert.rejects(service.createInvitation({ idToken: adult.token, spaceId, recipientEmail: wrong.email, role: "supervisor" }), /Not authorized/);
  await assert.rejects(service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: adult.email, role: "manager" }), /invitation role/);
  const invite = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: adult.email.toUpperCase(), role: "supervisor" });
  const inviteHash = createHash("sha256").update(invite.token).digest("hex");
  assert.equal((await db.collection(`spaces/${spaceId}/invitations`).get()).docs[0].data().recipientEmail, adult.email);
  assert.equal(JSON.stringify((await db.collection(`spaces/${spaceId}/invitations`).get()).docs[0].data()).includes(invite.token), false);
  await assert.rejects(getDocFromServer(doc(manager.db, `spaces/${spaceId}/invitations/${inviteHash}`)), /permission/i);
  await assert.rejects(getDocFromServer(doc(adult.db, `spaces/${spaceId}/invitations/${inviteHash}`)), /permission/i);
  await assert.rejects(getDocFromServer(doc(adult.db, `spaces/${spaceId}`)), /permission/i);
  await assert.rejects(service.previewInvitation({ idToken: wrong.token, spaceId, token: invite.token }), /cannot be accepted/);
  assert.deepEqual(await service.previewInvitation({ idToken: adult.token, spaceId, token: invite.token }), { learnerName: "Learner", role: "supervisor", expiresAt: invite.expiresAt });
  await assert.rejects(getDocFromServer(doc(adult.db, `spaces/${spaceId}`)), /permission/i);
  assert.equal((await db.doc(`spaces/${spaceId}/members/${adult.uid}`).get()).exists, false);
  await assert.rejects(service.acceptInvitation({ idToken: wrong.token, spaceId, token: invite.token }), /cannot be accepted/);
  await assert.rejects(service.acceptInvitation({ idToken: adult.token, spaceId: another.spaceId, token: invite.token }), /cannot be accepted/);
  const race = await Promise.allSettled([service.acceptInvitation({ idToken: adult.token, spaceId, token: invite.token }), service.acceptInvitation({ idToken: adult.token, spaceId, token: invite.token })]);
  assert.equal(race.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(race.filter((result) => result.status === "rejected").length, 1);
  assert.equal((await getDocFromServer(doc(adult.db, `spaces/${spaceId}`))).exists(), true);
  assert.equal((await getDocFromServer(doc(adult.db, `spaces/${spaceId}/drives/synthetic`))).data().notes, "Shared history");
  await assert.rejects(getDocFromServer(doc(adult.db, `spaces/${another.spaceId}`)), /permission/i);
  await assert.rejects(service.acceptInvitation({ idToken: adult.token, spaceId, token: invite.token }), /cannot be accepted/);
  const unverifiedInvite = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: unverified.email, role: "supervisor" });
  await assert.rejects(service.acceptInvitation({ idToken: unverified.token, spaceId, token: unverifiedInvite.token }), /Not authorized/);
  await adminAuth.updateUser(unverified.uid, { emailVerified: true });
  unverified.token = await unverified.auth.currentUser.getIdToken(true);
  await service.acceptInvitation({ idToken: unverified.token, spaceId, token: unverifiedInvite.token });
  const learnerInvite = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: learner.email, role: "learner" });
  await service.acceptInvitation({ idToken: learner.token, spaceId, token: learnerInvite.token });
  assert.equal((await getDocFromServer(doc(learner.db, `spaces/${spaceId}/drives/synthetic`))).data().notes, "Shared history");
  const replacement = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: otherLearner.email, role: "learner" });
  await assert.rejects(service.acceptInvitation({ idToken: otherLearner.token, spaceId, token: replacement.token }), /cannot be accepted/);
  await service.removeMember({ idToken: manager.token, spaceId, memberUid: learner.uid });
  await assert.rejects(service.acceptInvitation({ idToken: otherLearner.token, spaceId, token: replacement.token }), /cannot be accepted/);
  const reinvite = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: learner.email, role: "learner" });
  await service.acceptInvitation({ idToken: learner.token, spaceId, token: reinvite.token });
  await assert.rejects(setDoc(doc(adult.db, `spaces/${spaceId}/members/${wrong.uid}`), { role: "manager", active: true }), /permission/i);
});

test("expiry, cancellation, manager revocation, and member removal take effect", async () => {
  const manager = await account("manager-lifecycle"), adult = await account("adult-lifecycle"), other = await account("other-lifecycle"), later = await account("later-lifecycle");
  const { spaceId } = await service.createSpace({ idToken: manager.token, learnerName: "Learner" });
  const cancelled = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: adult.email, role: "supervisor" });
  const listing = await service.listInvitations({ idToken: manager.token, spaceId });
  assert.equal(listing.invitations.length, 1);
  assert.equal(listing.invitations[0].recipientEmail, adult.email);
  assert.equal(JSON.stringify(listing).includes(cancelled.token), false);
  await assert.rejects(service.listInvitations({ idToken: other.token, spaceId }), /Not authorized/);
  await assert.rejects(service.cancelInvitationById({ idToken: other.token, spaceId, invitationId: listing.invitations[0].id }), /Not authorized/);
  await assert.rejects(service.cancelInvitation({ idToken: other.token, spaceId, token: cancelled.token }), /Not authorized/);
  await service.cancelInvitationById({ idToken: manager.token, spaceId, invitationId: listing.invitations[0].id });
  assert.equal((await service.listInvitations({ idToken: manager.token, spaceId })).invitations.length, 0);
  await assert.rejects(service.previewInvitation({ idToken: adult.token, spaceId, token: cancelled.token }), /cannot be accepted/);
  await assert.rejects(service.acceptInvitation({ idToken: adult.token, spaceId, token: cancelled.token }), /cannot be accepted/);
  const expired = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: adult.email, role: "supervisor" });
  currentTime = expired.expiresAt;
  assert.equal((await service.listInvitations({ idToken: manager.token, spaceId })).invitations.length, 0);
  await assert.rejects(service.previewInvitation({ idToken: adult.token, spaceId, token: expired.token }), /cannot be accepted/);
  await assert.rejects(service.acceptInvitation({ idToken: adult.token, spaceId, token: expired.token }), /cannot be accepted/);
  const stale = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: adult.email, role: "supervisor" });
  const otherInvite = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: other.email, role: "supervisor" });
  const invite = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: adult.email, role: "supervisor" });
  await service.acceptInvitation({ idToken: adult.token, spaceId, token: invite.token });
  const changedEmail = "adult-changed@example.test";
  await adminAuth.updateUser(adult.uid, { email: changedEmail, emailVerified: true });
  await signInWithEmailAndPassword(adult.auth, changedEmail, "synthetic-password-123");
  adult.token = await adult.auth.currentUser.getIdToken(true);
  const changedAddressInvite = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: changedEmail, role: "supervisor" });
  await assert.rejects(service.removeMember({ idToken: adult.token, spaceId, memberUid: manager.uid }), /Not authorized/);
  await service.removeMember({ idToken: manager.token, spaceId, memberUid: adult.uid });
  assert.equal((await service.listInvitations({ idToken: manager.token, spaceId })).invitations.length, 0);
  assert.equal((await db.doc(`users/${adult.uid}/spaceLinks/${spaceId}`).get()).exists, false);
  await assert.rejects(getDocFromServer(doc(adult.db, `spaces/${spaceId}`)), /permission/i);
  await assert.rejects(service.acceptInvitation({ idToken: adult.token, spaceId, token: stale.token }), /cannot be accepted/);
  await assert.rejects(service.acceptInvitation({ idToken: adult.token, spaceId, token: changedAddressInvite.token }), /cannot be accepted/);
  await assert.rejects(service.acceptInvitation({ idToken: other.token, spaceId, token: otherInvite.token }), /cannot be accepted/);
  const freshOther = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: other.email, role: "supervisor" });
  await service.acceptInvitation({ idToken: other.token, spaceId, token: freshOther.token });
  const fresh = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: changedEmail, role: "supervisor" });
  await service.acceptInvitation({ idToken: adult.token, spaceId, token: fresh.token });
  await service.removeMember({ idToken: manager.token, spaceId, memberUid: adult.uid });
  await assert.rejects(service.removeMember({ idToken: manager.token, spaceId, memberUid: manager.uid }), /Not authorized/);
  const pending = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: later.email, role: "supervisor" });
  await db.doc(`spaces/${spaceId}/members/${manager.uid}`).update({ active: false });
  await assert.rejects(service.acceptInvitation({ idToken: later.token, spaceId, token: pending.token }), /cannot be accepted/);
});

test("acceptance and manager cancellation cannot both succeed", async () => {
  const manager = await account("manager-cancel-race"), adult = await account("adult-cancel-race");
  const { spaceId } = await service.createSpace({ idToken: manager.token, learnerName: "Race learner" });
  const invite = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: adult.email, role: "supervisor" });
  const id = (await service.listInvitations({ idToken: manager.token, spaceId })).invitations[0].id;
  const results = await Promise.allSettled([
    service.acceptInvitation({ idToken: adult.token, spaceId, token: invite.token }),
    service.cancelInvitationById({ idToken: manager.token, spaceId, invitationId: id }),
  ]);
  assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
  assert.equal(results.filter((item) => item.status === "rejected").length, 1);
});

test("invitation pages scan past expired records and remain manager-only", async () => {
  const manager = await account("manager-pages"), outsider = await account("outsider-pages");
  const { spaceId } = await service.createSpace({ idToken: manager.token, learnerName: "Paged learner" });
  const batch = db.batch();
  for (let index = 0; index < 53; index++) {
    const id = index.toString(16).padStart(64, "0");
    batch.set(db.doc(`spaces/${spaceId}/invitations/${id}`), { status: "pending", recipientEmail: `page-${index}@example.test`, role: "supervisor", invitationVersion: 0, managerUid: manager.uid, expiresAt: currentTime + (index < 26 ? -1 : 60_000) });
  }
  await batch.commit();
  const first = await service.listInvitations({ idToken: manager.token, spaceId });
  assert.equal(first.invitations.length, 0);
  assert.ok(first.nextCursor);
  await assert.rejects(service.listInvitations({ idToken: outsider.token, spaceId, cursor: first.nextCursor }), /Not authorized/);
  await assert.rejects(service.listInvitations({ idToken: manager.token, spaceId, cursor: "bad/cursor" }), /Not authorized/);
  const second = await service.listInvitations({ idToken: manager.token, spaceId, cursor: first.nextCursor });
  assert.equal(second.invitations.length, 24);
  assert.ok(second.nextCursor);
  const third = await service.listInvitations({ idToken: manager.token, spaceId, cursor: second.nextCursor });
  assert.equal(third.invitations.length, 3);
  assert.equal(third.nextCursor, null);
  assert.equal(new Set([...second.invitations, ...third.invitations].map((item) => item.id)).size, 27);
});

test("shared drives require active supervisors, preserve attribution and reject duplicate changes", async () => {
  const suffix = randomUUID();
  const manager = await account(`manager-drive-${suffix}`), adult = await account(`adult-drive-${suffix}`), learner = await account(`learner-drive-${suffix}`), outsider = await account(`outsider-drive-${suffix}`);
  const { spaceId } = await service.createSpace({ idToken: manager.token, learnerName: "Drive learner" });
  const sibling = await service.createSpace({ idToken: manager.token, learnerName: "Other learner" });
  for (const [person, role] of [[adult, "supervisor"], [learner, "learner"]]) {
    const invite = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: person.email, role });
    await service.acceptInvitation({ idToken: person.token, spaceId, token: invite.token });
  }
  const route = await service.createRoute({ idToken: manager.token, spaceId, operationId: randomUUID(), name: "Example route", start: "Example start", destination: "Example end", geometry, roadPolyline: testRoadPolyline });
  const input = { spaceId, operationId: randomUUID(), date: "2026-10-30", minutes: "60", nightMinutes: "15", notes: "Synthetic shared notes", supervisorPresentUid: manager.uid, routeId: route.routeId };
  await assert.rejects(service.createDrive({ ...input, idToken: learner.token }), /Not authorized/);
  await assert.rejects(service.createDrive({ ...input, idToken: outsider.token }), /Not authorized/);
  await assert.rejects(service.createDrive({ ...input, idToken: adult.token, supervisorPresentUid: learner.uid }), /Not authorized/);
  await assert.rejects(service.createDrive({ ...input, idToken: adult.token, supervisorPresentUid: outsider.uid }), /Not authorized/);
  await assert.rejects(service.createDrive({ ...input, idToken: adult.token, spaceId: sibling.spaceId }), /Not authorized/);
  for (const changes of [{ date: "2026-02-30" }, { minutes: "0" }, { minutes: "1441" }, { nightMinutes: "61" }, { notes: "x".repeat(1001) }, { operationId: "bad/id" }]) {
    await assert.rejects(service.createDrive({ ...input, ...changes, idToken: adult.token }), /Invalid drive details/);
  }
  const race = await Promise.all([service.createDrive({ ...input, idToken: adult.token }), service.createDrive({ ...input, idToken: adult.token })]);
  assert.deepEqual(race.map((item) => item.created).sort(), [false, true]);
  const saved = (await getDocFromServer(doc(learner.db, `spaces/${spaceId}/drives/${input.operationId}`))).data();
  assert.equal(saved.recordedByUid, adult.uid);
  assert.equal(saved.lastEditedByUid, adult.uid);
  assert.equal(saved.supervisorPresentUid, manager.uid);
  assert.equal(saved.notes, input.notes);
  await assert.rejects(service.createDrive({ ...input, idToken: adult.token, notes: "Changed" }), /conflicts/);
  await assert.rejects(getDocFromServer(doc(outsider.db, `spaces/${spaceId}/drives/${input.operationId}`)), /permission/i);
  await assert.rejects(getDocFromServer(doc(learner.db, `spaces/${sibling.spaceId}/drives/${input.operationId}`)), /permission/i);
  await assert.rejects(setDoc(doc(adult.db, `spaces/${spaceId}/drives/forged`), { recordedByUid: manager.uid }), /permission/i);
  const self = await service.createDrive({ ...input, operationId: randomUUID(), idToken: manager.token });
  assert.equal(self.created, true);
  await service.removeMember({ idToken: manager.token, spaceId, memberUid: adult.uid });
  await assert.rejects(service.createDrive({ ...input, operationId: randomUUID(), idToken: adult.token }), /Not authorized/);
  await assert.rejects(service.createDrive({ ...input, operationId: randomUUID(), supervisorPresentUid: adult.uid, idToken: manager.token }), /Not authorized/);
  assert.equal((await getDocFromServer(doc(learner.db, `spaces/${spaceId}/drives/${input.operationId}`))).data().recordedByUid, adult.uid);
});

test("shared routes are private, member-created and retryable", async () => {
  const suffix = randomUUID();
  const manager = await account(`manager-route-${suffix}`), adult = await account(`adult-route-${suffix}`), learner = await account(`learner-route-${suffix}`), outsider = await account(`outsider-route-${suffix}`);
  const { spaceId } = await service.createSpace({ idToken: manager.token, learnerName: "Route learner" });
  const sibling = await service.createSpace({ idToken: manager.token, learnerName: "Other route learner" });
  for (const [person, role] of [[adult, "supervisor"], [learner, "learner"]]) {
    const invite = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: person.email, role });
    await service.acceptInvitation({ idToken: person.token, spaceId, token: invite.token });
  }
  const input = { spaceId, operationId: randomUUID(), name: "Fictional route", start: "Example start", destination: "Example destination", geometry, roadPolyline: testRoadPolyline };
  await assert.rejects(service.createRoute({ ...input, idToken: outsider.token }), /Not authorized/);
  await assert.rejects(service.createRoute({ ...input, idToken: adult.token, spaceId: sibling.spaceId }), /Not authorized/);
  for (const changes of [{ name: "  " }, { start: "x".repeat(161) }, { destination: "line\nbreak" }, { operationId: "bad/id" }]) await assert.rejects(service.createRoute({ ...input, ...changes, idToken: adult.token }), /Invalid route details/);
  for (const invalid of ["not-json", "[]", JSON.stringify([{ lat: 86, lng: 0 }, { lat: 0, lng: 0 }]), JSON.stringify([{ lat: 1, lng: 2 }, { lat: 1, lng: 2 }]), JSON.stringify(Array.from({ length: 51 }, (_, i) => ({ lat: i, lng: 0 })))]) await assert.rejects(service.createRoute({ ...input, geometry: invalid, idToken: adult.token }), /Invalid route map|at least two/);
  await assert.rejects(service.createRoute({ ...input, geometry: "", roadPolyline: "", idToken: adult.token }), /Draw a route/);
  await assert.rejects(service.createRoute({ ...input, operationId: randomUUID(), roadPolyline: "", idToken: adult.token }), /Find a road route/);
  const attempts = await Promise.all([service.createRoute({ ...input, idToken: adult.token }), service.createRoute({ ...input, idToken: adult.token })]);
  assert.deepEqual(attempts.map((item) => item.created).sort(), [false, true]);
  assert.equal((await getDocFromServer(doc(learner.db, `spaces/${spaceId}/routes/${input.operationId}`))).data().name, input.name);
  const roadPolyline = "_p~iF~ps|U_ulLnnqC_mqNvxq`@";
  const roadRoute = { ...input, operationId: randomUUID(), roadPolyline };
  assert.equal((await service.createRoute({ ...roadRoute, idToken: adult.token })).created, true);
  assert.equal((await service.createRoute({ ...roadRoute, idToken: adult.token })).created, false);
  await assert.rejects(service.createRoute({ ...roadRoute, roadPolyline: "??", operationId: randomUUID(), idToken: adult.token }), /Invalid route line/);
  await assert.rejects(service.createRoute({ ...roadRoute, roadPolyline: "", idToken: adult.token }), /conflicts/);
  const roadDrive = { idToken: adult.token, spaceId, operationId: randomUUID(), date: "2026-10-30", minutes: "30", nightMinutes: "0", notes: "", supervisorPresentUid: adult.uid, routeId: roadRoute.operationId };
  await service.createDrive(roadDrive);
  assert.equal((await getDocFromServer(doc(learner.db, `spaces/${spaceId}/drives/${roadDrive.operationId}`))).data().routeSnapshot.roadPolyline, roadPolyline);
  await assert.rejects(service.createRoute({ ...input, idToken: adult.token, name: "Changed" }), /conflicts/);
  await assert.rejects(getDocFromServer(doc(outsider.db, `spaces/${spaceId}/routes/${input.operationId}`)), /permission/i);
  await assert.rejects(getDocFromServer(doc(learner.db, `spaces/${sibling.spaceId}/routes/${input.operationId}`)), /permission/i);
  await assert.rejects(setDoc(doc(adult.db, `spaces/${spaceId}/routes/forged`), { name: "Forged" }), /permission/i);
  await service.removeMember({ idToken: manager.token, spaceId, memberUid: adult.uid });
  await assert.rejects(service.createRoute({ ...input, idToken: adult.token }), /Not authorized/);
});

test("a shared drive can reference only a route in the same space and preserves its description", async () => {
  const suffix = randomUUID();
  const manager = await account(`manager-drive-route-${suffix}`), learner = await account(`learner-drive-route-${suffix}`);
  const { spaceId } = await service.createSpace({ idToken: manager.token, learnerName: "Route and drive learner" });
  const other = await service.createSpace({ idToken: manager.token, learnerName: "Other space" });
  const invite = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: learner.email, role: "learner" });
  await service.acceptInvitation({ idToken: learner.token, spaceId, token: invite.token });
  const makeRoute = (space) => service.createRoute({ idToken: manager.token, spaceId: space, operationId: randomUUID(), name: "Original name", start: "Example start", destination: "Example destination", geometry, roadPolyline: testRoadPolyline });
  const route = await makeRoute(spaceId), otherRoute = await makeRoute(other.spaceId);
  const drive = { idToken: manager.token, spaceId, operationId: randomUUID(), date: "2026-10-30", minutes: "30", nightMinutes: "5", notes: "Fictional notes", supervisorPresentUid: manager.uid, routeId: route.routeId };
  await assert.rejects(service.createDrive({ ...drive, routeId: "bad/id" }), /Invalid drive details/);
  await assert.rejects(service.createDrive({ ...drive, routeId: otherRoute.routeId }), /Route is unavailable/);
  await assert.rejects(service.createDrive({ ...drive, routeId: randomUUID() }), /Route is unavailable/);
  const oldRouteId = randomUUID();
  await db.doc(`spaces/${spaceId}/routes/${oldRouteId}`).set({ name: "Older text-only route", start: "Old start", destination: "Old end", createdByUid: manager.uid });
  await assert.rejects(service.createDrive({ ...drive, operationId: randomUUID(), routeId: oldRouteId }), /mapped route/);
  await assert.rejects(service.createDrive({ ...drive, idToken: learner.token }), /Not authorized/);
  assert.equal((await service.createDrive(drive)).created, true);
  await db.doc(`spaces/${spaceId}/routes/${route.routeId}`).update({ name: "Changed later" });
  assert.equal((await service.createDrive(drive)).created, false);
  await assert.rejects(service.createDrive({ ...drive, routeId: "" }), /conflicts/);
  const saved = (await getDocFromServer(doc(learner.db, `spaces/${spaceId}/drives/${drive.operationId}`))).data();
  assert.equal(saved.routeId, route.routeId);
  assert.deepEqual(saved.routeSnapshot, { name: "Original name", start: "Example start", destination: "Example destination", geometry: mapPoints, roadPolyline: testRoadPolyline });
  const legacy = { ...drive, operationId: randomUUID() };
  delete legacy.routeId;
  await assert.rejects(service.createDrive(legacy), /Choose a saved route/);
  await db.doc(`spaces/${spaceId}/drives/${legacy.operationId}`).set({ date: legacy.date, minutes: 30, nightMinutes: 5, notes: legacy.notes, recordedByUid: manager.uid, lastEditedByUid: manager.uid, supervisorPresentUid: manager.uid });
  assert.equal((await service.createDrive({ ...legacy, routeId: "" })).created, false);
});

test("shared drive edits enforce roles, preserve attribution, reject stale changes and retry safely", async () => {
  const suffix = randomUUID();
  const manager = await account(`manager-edit-${suffix}`), author = await account(`author-edit-${suffix}`), other = await account(`other-edit-${suffix}`), learner = await account(`learner-edit-${suffix}`), outsider = await account(`outsider-edit-${suffix}`);
  const { spaceId } = await service.createSpace({ idToken: manager.token, learnerName: "Edit learner" });
  for (const [person, role] of [[author, "supervisor"], [other, "supervisor"], [learner, "learner"]]) {
    const invite = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: person.email, role });
    await service.acceptInvitation({ idToken: person.token, spaceId, token: invite.token });
  }
  const route = await service.createRoute({ idToken: manager.token, spaceId, operationId: randomUUID(), name: "Original route", start: "Fictional start", destination: "Fictional end", geometry, roadPolyline: testRoadPolyline });
  const create = { idToken: author.token, spaceId, operationId: randomUUID(), date: "2026-10-30", minutes: "60", nightMinutes: "15", notes: "Original", supervisorPresentUid: manager.uid, routeId: route.routeId };
  await service.createDrive(create);
  const edit = { idToken: author.token, spaceId, driveId: create.operationId, operationId: randomUUID(), expectedRevision: "0", date: "2026-10-31", minutes: "45", nightMinutes: "10", notes: "Corrected" };
  for (const person of [learner, other, outsider]) await assert.rejects(service.editDrive({ ...edit, idToken: person.token }), /Not authorized/);
  for (const changes of [{ expectedRevision: "-1" }, { date: "2026-02-30" }, { minutes: "0" }, { nightMinutes: "46" }, { notes: "x".repeat(1001) }]) await assert.rejects(service.editDrive({ ...edit, ...changes }), /Invalid drive details/);
  const competing = { ...edit, idToken: manager.token, operationId: randomUUID(), notes: "Manager correction" };
  const race = await Promise.allSettled([service.editDrive(edit), service.editDrive(competing)]);
  assert.equal(race.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(race.filter((result) => result.status === "rejected").length, 1);
  const winner = race[0].status === "fulfilled" ? edit : competing;
  assert.equal((await service.editDrive(winner)).updated, false);
  await assert.rejects(service.editDrive({ ...winner, notes: "Changed retry" }), /conflicts/);
  const saved = (await getDocFromServer(doc(learner.db, `spaces/${spaceId}/drives/${create.operationId}`))).data();
  assert.equal(saved.recordedByUid, author.uid);
  assert.equal(saved.lastEditedByUid, winner.idToken === author.token ? author.uid : manager.uid);
  assert.equal(saved.supervisorPresentUid, manager.uid);
  assert.equal(saved.routeSnapshot.name, "Original route");
  assert.equal(saved.revision, 1);
  assert.equal(saved.notes, winner.notes);
  await assert.rejects(getDocFromServer(doc(learner.db, `spaces/${spaceId}/driveEditOperations/${winner.operationId}`)), /permission/i);
  await assert.rejects(setDoc(doc(author.db, `spaces/${spaceId}/drives/${create.operationId}`), { notes: "forged" }), /permission/i);
  await service.removeMember({ idToken: manager.token, spaceId, memberUid: author.uid });
  await assert.rejects(service.editDrive({ ...edit, expectedRevision: "1", operationId: randomUUID() }), /Not authorized/);
  const later = { ...edit, idToken: manager.token, expectedRevision: "1", operationId: randomUUID(), notes: "Manager after removal" };
  assert.equal((await service.editDrive(later)).updated, true);
  assert.equal((await service.editDrive(competing.idToken === winner.idToken ? winner : later)).updated, false);
});

test("shared drives store only catalog skills and conditions, in catalog order, and edits replace them", async () => {
  const suffix = randomUUID();
  const manager = await account(`manager-tags-${suffix}`);
  const { spaceId } = await service.createSpace({ idToken: manager.token, learnerName: "Tagged learner" });
  const route = await service.createRoute({ idToken: manager.token, spaceId, operationId: randomUUID(), name: "Tag route", start: "Fictional start", destination: "Fictional end", geometry, roadPolyline: testRoadPolyline });
  const create = { idToken: manager.token, spaceId, operationId: randomUUID(), date: "2026-10-30", minutes: "40", nightMinutes: "0", notes: "", supervisorPresentUid: manager.uid, routeId: route.routeId,
    practicedSkills: JSON.stringify(["Lane changes", "Turns"]), practicedConditions: JSON.stringify(["Rain"]) };
  for (const bad of [{ practicedSkills: JSON.stringify(["Drifting"]) }, { practicedSkills: JSON.stringify(["Turns", "Turns"]) }, { practicedSkills: "not json" }, { practicedConditions: JSON.stringify(["Turns"]) }, { practicedSkills: JSON.stringify({ a: 1 }) }]) {
    await assert.rejects(service.createDrive({ ...create, ...bad, operationId: randomUUID() }), /Invalid practice tags/);
  }
  assert.equal((await service.createDrive(create)).created, true);
  assert.equal((await service.createDrive(create)).created, false);
  await assert.rejects(service.createDrive({ ...create, practicedConditions: "" }), /conflicts/);
  let saved = (await db.doc(`spaces/${spaceId}/drives/${create.operationId}`).get()).data();
  assert.deepEqual(saved.practicedSkills, ["Turns", "Lane changes"]);
  assert.deepEqual(saved.practicedConditions, ["Rain"]);
  const edit = { idToken: manager.token, spaceId, driveId: create.operationId, operationId: randomUUID(), expectedRevision: "0", date: "2026-10-30", minutes: "40", nightMinutes: "0", notes: "", practicedSkills: JSON.stringify(["Parking"]) };
  assert.equal((await service.editDrive(edit)).updated, true);
  await assert.rejects(service.editDrive({ ...edit, practicedSkills: JSON.stringify(["Turns"]) }), /conflicts/);
  saved = (await db.doc(`spaces/${spaceId}/drives/${create.operationId}`).get()).data();
  assert.deepEqual(saved.practicedSkills, ["Parking"]);
  assert.deepEqual(saved.practicedConditions, []);
});

// A space with a manager, an invited supervisor and a learner, built through the service.
async function deletionFixture(tag) {
  const suffix = randomUUID().slice(0, 8);
  const manager = await account(`del-manager-${tag}-${suffix}`), supervisor = await account(`del-supervisor-${tag}-${suffix}`), learner = await account(`del-learner-${tag}-${suffix}`), outsider = await account(`del-outsider-${tag}-${suffix}`);
  const { spaceId } = await service.createSpace({ idToken: manager.token, learnerName: "Deletion learner" });
  for (const [person, role] of [[supervisor, "supervisor"], [learner, "learner"]]) {
    const invite = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: person.email, role });
    await service.acceptInvitation({ idToken: person.token, spaceId, token: invite.token });
  }
  const route = await service.createRoute({ idToken: supervisor.token, spaceId, operationId: randomUUID(), name: "Supervisor route", start: "Fictional start", destination: "Fictional end", geometry, roadPolyline: testRoadPolyline });
  const drive = async (person) => {
    const operationId = randomUUID();
    await service.createDrive({ idToken: person.token, spaceId, operationId, date: "2026-11-01", minutes: "30", nightMinutes: "0", notes: "", supervisorPresentUid: person.uid, routeId: route.routeId });
    return operationId;
  };
  return { manager, supervisor, learner, outsider, spaceId, routeId: route.routeId, drive };
}

test("drives can be deleted by the manager or the supervisor who recorded them, only at the current revision", async () => {
  const { manager, supervisor, learner, outsider, spaceId, drive } = await deletionFixture("drive");
  const managersDrive = await drive(manager), supervisorsDrive = await drive(supervisor);
  for (const person of [learner, outsider]) await assert.rejects(service.deleteDrive({ idToken: person.token, spaceId, driveId: supervisorsDrive, expectedRevision: "0" }), /Not authorized/);
  await assert.rejects(service.deleteDrive({ idToken: supervisor.token, spaceId, driveId: managersDrive, expectedRevision: "0" }), /Not authorized/);
  await assert.rejects(service.deleteDrive({ idToken: supervisor.token, spaceId, driveId: supervisorsDrive, expectedRevision: "1" }), /changed on another device/);
  await assert.rejects(service.deleteDrive({ idToken: supervisor.token, spaceId, driveId: supervisorsDrive, expectedRevision: "x" }), /Invalid drive/);
  assert.deepEqual(await service.deleteDrive({ idToken: supervisor.token, spaceId, driveId: supervisorsDrive, expectedRevision: "0" }), { deleted: true });
  assert.deepEqual(await service.deleteDrive({ idToken: supervisor.token, spaceId, driveId: supervisorsDrive, expectedRevision: "0" }), { deleted: false }, "repeating is harmless");
  assert.equal((await db.doc(`spaces/${spaceId}/drives/${supervisorsDrive}`).get()).exists, false);
  const another = await drive(supervisor);
  assert.deepEqual(await service.deleteDrive({ idToken: manager.token, spaceId, driveId: another, expectedRevision: "0" }), { deleted: true }, "the manager may delete any drive");
  assert.equal((await db.doc(`spaces/${spaceId}/drives/${managersDrive}`).get()).exists, true);
});

test("routes can be deleted by their creator or the manager; logged drives keep their route snapshot", async () => {
  const { manager, supervisor, learner, spaceId, routeId, drive } = await deletionFixture("route");
  const driveId = await drive(supervisor);
  const otherSupervisor = await account(`del-other-${randomUUID().slice(0, 8)}`);
  const invite = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: otherSupervisor.email, role: "supervisor" });
  await service.acceptInvitation({ idToken: otherSupervisor.token, spaceId, token: invite.token });
  for (const person of [learner, otherSupervisor]) await assert.rejects(service.deleteRoute({ idToken: person.token, spaceId, routeId }), /Not authorized/);
  assert.deepEqual(await service.deleteRoute({ idToken: supervisor.token, spaceId, routeId }), { deleted: true });
  assert.equal((await db.doc(`spaces/${spaceId}/routes/${routeId}`).get()).exists, false);
  assert.equal((await db.doc(`spaces/${spaceId}/drives/${driveId}`).get()).data().routeSnapshot.name, "Supervisor route");
  const managersRoute = await service.createRoute({ idToken: otherSupervisor.token, spaceId, operationId: randomUUID(), name: "Other route", start: "A", destination: "B", geometry, roadPolyline: testRoadPolyline });
  assert.deepEqual(await service.deleteRoute({ idToken: manager.token, spaceId, routeId: managersRoute.routeId }), { deleted: true });
});

test("supervisors and learners can leave a space; the manager cannot", async () => {
  const { manager, supervisor, learner, spaceId } = await deletionFixture("leave");
  await assert.rejects(service.leaveSpace({ idToken: manager.token, spaceId }), /Not authorized/);
  for (const person of [supervisor, learner]) {
    assert.deepEqual(await service.leaveSpace({ idToken: person.token, spaceId }), { left: true });
    assert.equal((await db.doc(`spaces/${spaceId}/members/${person.uid}`).get()).data().active, false);
    assert.equal((await db.doc(`users/${person.uid}/spaceLinks/${spaceId}`).get()).exists, false);
    await assert.rejects(getDocFromServer(doc(person.db, `spaces/${spaceId}`)));
    await assert.rejects(service.leaveSpace({ idToken: person.token, spaceId }), /Not authorized/, "leaving twice");
  }
});

test("the manager can delete a whole space after confirming the learner's name; nothing is left behind", async () => {
  const { manager, supervisor, learner, outsider, spaceId, drive } = await deletionFixture("space");
  await drive(supervisor); await drive(manager);
  await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: outsider.email, role: "supervisor" });
  for (const person of [supervisor, learner, outsider]) await assert.rejects(service.deleteSpace({ idToken: person.token, spaceId, confirmName: "Deletion learner" }), /Not authorized/);
  await assert.rejects(service.deleteSpace({ idToken: manager.token, spaceId, confirmName: "deletion learner" }), /exactly/);
  await assert.rejects(service.deleteSpace({ idToken: manager.token, spaceId }), /exactly/);
  assert.deepEqual(await service.deleteSpace({ idToken: manager.token, spaceId, confirmName: "  Deletion learner " }), { deleted: true });
  assert.equal((await db.doc(`spaces/${spaceId}`).get()).exists, false);
  for (const sub of ["members", "drives", "routes", "invitations"]) assert.equal((await db.collection(`spaces/${spaceId}/${sub}`).get()).size, 0, sub);
  for (const person of [manager, supervisor, learner]) assert.equal((await db.doc(`users/${person.uid}/spaceLinks/${spaceId}`).get()).exists, false);
  assert.deepEqual(await service.deleteSpace({ idToken: manager.token, spaceId, confirmName: "Deletion learner" }), { deleted: false }, "repeating is harmless");
});

test("an interrupted space deletion blocks other changes and can be finished by the manager", async () => {
  const { manager, supervisor, spaceId, routeId } = await deletionFixture("resume");
  await db.doc(`spaces/${spaceId}`).update({ status: "deleting" });
  await assert.rejects(service.createDrive({ idToken: supervisor.token, spaceId, operationId: randomUUID(), date: "2026-11-01", minutes: "30", nightMinutes: "0", notes: "", supervisorPresentUid: supervisor.uid, routeId }), /Not authorized/);
  await assert.rejects(service.deleteSpace({ idToken: supervisor.token, spaceId, confirmName: "Deletion learner" }), /Not authorized/);
  assert.deepEqual(await service.deleteSpace({ idToken: manager.token, spaceId, confirmName: "" }), { deleted: true }, "resuming needs no second confirmation");
  assert.equal((await db.doc(`spaces/${spaceId}`).get()).exists, false);
});

test("failed cleanup keeps the manager's deletion record and can be retried", async () => {
  currentTime = Date.now();
  const { manager, spaceId } = await deletionFixture("cleanup-retry");
  let fail = true;
  const wrapped = new Proxy(db, { get(target, key) {
    if (key === "recursiveDelete") return async (...args) => { if (fail) { fail = false; throw new Error("simulated cleanup failure"); } return target.recursiveDelete(...args); };
    const value = Reflect.get(target, key, target);
    return typeof value === "function" ? value.bind(target) : value;
  } });
  const failingService = createSharedAccessService({ db: wrapped, auth: adminAuth, now: () => currentTime });
  await assert.rejects(failingService.deleteSpace({ idToken: manager.token, spaceId, confirmName: "Deletion learner" }), /simulated/);
  const link = await db.doc(`users/${manager.uid}/spaceLinks/${spaceId}`).get();
  assert.equal(link.data().deleting, true);
  // Recursive deletion may already have removed the parent before failing.
  await db.doc(`spaces/${spaceId}`).delete();
  await assert.rejects(failingService.deleteAccount({ idToken: manager.token, confirmEmail: manager.email }), /Delete the learner spaces/);
  assert.deepEqual(await failingService.deleteSpace({ idToken: manager.token, spaceId }), { deleted: true });
  assert.equal((await link.ref.get()).exists, false);
  assert.equal((await db.collection(`spaces/${spaceId}/members`).get()).size, 0);
});

test("people can delete their own account after confirming; managers delete their spaces first", async () => {
  const { manager, supervisor, learner, outsider, spaceId, drive } = await deletionFixture("account");
  currentTime = Date.now();
  const driveId = await drive(supervisor);
  await db.doc(`users/${supervisor.uid}/learners/retired`).set({ name: "Old record" });
  await assert.rejects(service.deleteAccount({ idToken: supervisor.token, confirmEmail: outsider.email }), /exactly/);
  await assert.rejects(service.deleteAccount({ idToken: supervisor.token }), /exactly/);
  await assert.rejects(service.deleteAccount({ idToken: manager.token, confirmEmail: manager.email }), /manage first/);
  currentTime = Date.now() + 11 * 60 * 1000;
  await assert.rejects(service.deleteAccount({ idToken: learner.token, confirmEmail: learner.email }), /Sign in again/);
  currentTime = Date.now();
  const before = (await db.doc(`spaces/${spaceId}`).get()).data().invitationVersion;
  assert.deepEqual(await service.deleteAccount({ idToken: supervisor.token, confirmEmail: ` ${supervisor.email.toUpperCase()} ` }), { deleted: true });
  await assert.rejects(adminAuth.getUser(supervisor.uid), (error) => error.code === "auth/user-not-found");
  const membership = (await db.doc(`spaces/${spaceId}/members/${supervisor.uid}`).get()).data();
  assert.equal(membership.active, false);
  assert.equal(membership.emailAtJoining, undefined);
  assert.equal((await db.doc(`spaces/${spaceId}`).get()).data().invitationVersion, before + 1);
  assert.equal((await db.collection(`users/${supervisor.uid}/spaceLinks`).get()).size, 0);
  assert.equal((await db.collection(`users/${supervisor.uid}/learners`).get()).size, 0);
  assert.equal((await db.doc(`spaces/${spaceId}/drives/${driveId}`).get()).exists, true, "the learner keeps the practice history");
  await assert.rejects(service.createDrive({ idToken: supervisor.token, spaceId, operationId: randomUUID(), date: "2026-11-02", minutes: "30", nightMinutes: "0", notes: "", supervisorPresentUid: supervisor.uid }), /Not authorized/);

  // Leaving or being removed also drops the stored email.
  await service.removeMember({ idToken: manager.token, spaceId, memberUid: learner.uid });
  assert.equal((await db.doc(`spaces/${spaceId}/members/${learner.uid}`).get()).data().emailAtJoining, undefined);

  // Once the manager has deleted the space, their account can go too.
  await service.deleteSpace({ idToken: manager.token, spaceId, confirmName: "Deletion learner" });
  assert.deepEqual(await service.deleteAccount({ idToken: manager.token, confirmEmail: manager.email }), { deleted: true });
  await assert.rejects(adminAuth.getUser(manager.uid), (error) => error.code === "auth/user-not-found");
});

test("account deletion revokes other sessions before removing anything", async () => {
  const { learner, spaceId } = await deletionFixture("revoke");
  currentTime = Date.now();
  const otherTab = learner.token;
  await new Promise((resolve) => setTimeout(resolve, 1100)); // revocation has one-second resolution
  let revokedFirst = false;
  const watching = createSharedAccessService({ db, now: () => currentTime, auth: new Proxy(adminAuth, { get(target, key) {
    if (key === "revokeRefreshTokens") return async (uid) => { revokedFirst = (await db.doc(`users/${uid}/spaceLinks/${spaceId}`).get()).exists; await target.revokeRefreshTokens(uid); throw new Error("simulated outage"); };
    const value = target[key]; return typeof value === "function" ? value.bind(target) : value;
  } }) });
  await assert.rejects(watching.deleteAccount({ idToken: learner.token, confirmEmail: learner.email }), /simulated outage/);
  assert.equal(revokedFirst, true, "nothing was removed before the revocation");
  await assert.rejects(service.leaveSpace({ idToken: otherTab, spaceId }), /Not authorized/, "earlier sessions stop working");
  await new Promise((resolve) => setTimeout(resolve, 1100));
  await signInWithEmailAndPassword(learner.auth, learner.email, "synthetic-password-123");
  const fresh = await learner.auth.currentUser.getIdToken(true);
  assert.deepEqual(await service.deleteAccount({ idToken: fresh, confirmEmail: learner.email }), { deleted: true });
});

test("a learner's route is a proposal until the manager approves it", async () => {
  const { manager, supervisor, learner, outsider, spaceId, routeId: supervisorRoute } = await deletionFixture("proposal");
  currentTime = Date.now();
  const route = (operationId, name) => ({ spaceId, operationId, name, start: "Fictional start", destination: "Fictional end", geometry, roadPolyline: testRoadPolyline });
  const proposedId = randomUUID(), declinedId = randomUUID();
  assert.deepEqual(await service.createRoute({ ...route(proposedId, "Learner idea"), idToken: learner.token }), { routeId: proposedId, created: true, status: "proposed" });
  assert.equal((await db.doc(`spaces/${spaceId}/routes/${supervisorRoute}`).get()).data().status, "approved", "adults' routes need no approval");
  const drive = (routeId) => ({ idToken: supervisor.token, spaceId, operationId: randomUUID(), date: "2026-11-02", minutes: "30", nightMinutes: "0", notes: "", supervisorPresentUid: supervisor.uid, routeId });
  await assert.rejects(service.createDrive(drive(proposedId)), /waiting for the managing supervisor/);

  for (const person of [supervisor, learner, outsider]) await assert.rejects(service.reviewRoute({ idToken: person.token, spaceId, routeId: proposedId, decision: "approve" }), /Not authorized/);
  await assert.rejects(service.reviewRoute({ idToken: manager.token, spaceId, routeId: proposedId, decision: "maybe" }), /Invalid review/);
  await assert.rejects(service.reviewRoute({ idToken: manager.token, spaceId, routeId: supervisorRoute, decision: "decline" }), /Only a proposed route/);
  assert.deepEqual(await service.reviewRoute({ idToken: manager.token, spaceId, routeId: proposedId, decision: "approve" }), { status: "approved", updated: true });
  assert.deepEqual(await service.reviewRoute({ idToken: manager.token, spaceId, routeId: proposedId, decision: "approve" }), { status: "approved", updated: false }, "repeating is harmless");
  await assert.rejects(service.reviewRoute({ idToken: manager.token, spaceId, routeId: proposedId, decision: "decline" }), /Only a proposed route/);
  assert.equal((await service.createDrive(drive(proposedId))).created, true);

  await service.createRoute({ ...route(declinedId, "Busy road"), idToken: learner.token });
  assert.deepEqual(await service.reviewRoute({ idToken: manager.token, spaceId, routeId: declinedId, decision: "decline", reason: "  Too busy at rush hour  " }), { status: "declined", updated: true });
  const declined = (await db.doc(`spaces/${spaceId}/routes/${declinedId}`).get()).data();
  assert.equal(declined.status, "declined");
  assert.equal(declined.declineReason, "Too busy at rush hour");
  await assert.rejects(service.createDrive(drive(declinedId)), /waiting for the managing supervisor/);
  await assert.rejects(service.deleteRoute({ idToken: supervisor.token, spaceId, routeId: declinedId }), /Not authorized/);
  assert.deepEqual(await service.deleteRoute({ idToken: learner.token, spaceId, routeId: declinedId }), { deleted: true }, "learners can remove their own routes");
  await assert.rejects(service.deleteRoute({ idToken: learner.token, spaceId, routeId: supervisorRoute }), /Not authorized/);
});

test("learners can add their own reflection to a drive without changing the record", async () => {
  const { manager, supervisor, learner, outsider, spaceId, drive } = await deletionFixture("reflection");
  currentTime = Date.now();
  const driveId = await drive(supervisor);
  for (const person of [manager, supervisor, outsider]) await assert.rejects(service.setReflection({ idToken: person.token, spaceId, driveId, reflection: "Not mine" }), /Not authorized/);
  await assert.rejects(service.setReflection({ idToken: learner.token, spaceId, driveId, reflection: "x".repeat(1001) }), /Invalid reflection/);
  await assert.rejects(service.setReflection({ idToken: learner.token, spaceId, driveId: "missing", reflection: "Hi" }), /Not authorized/);
  assert.deepEqual(await service.setReflection({ idToken: learner.token, spaceId, driveId, reflection: "  Left turns felt easier.  " }), { saved: true });
  let saved = (await getDocFromServer(doc(supervisor.db, `spaces/${spaceId}/drives/${driveId}`))).data();
  assert.equal(saved.learnerReflection, "Left turns felt easier.");
  assert.equal(saved.learnerReflectionByUid, learner.uid);
  assert.equal(saved.revision ?? 0, 0, "the supervisor's record and its revision are unchanged");
  assert.equal(saved.recordedByUid, supervisor.uid);
  await service.editDrive({ idToken: supervisor.token, spaceId, driveId, operationId: randomUUID(), expectedRevision: "0", date: "2026-11-01", minutes: "35", nightMinutes: "0", notes: "Good", practicedSkills: "", practicedConditions: "" });
  assert.equal((await db.doc(`spaces/${spaceId}/drives/${driveId}`).get()).data().learnerReflection, "Left turns felt easier.", "supervisor edits keep the reflection");
  await service.setReflection({ idToken: learner.token, spaceId, driveId, reflection: "   " });
  saved = (await db.doc(`spaces/${spaceId}/drives/${driveId}`).get()).data();
  assert.equal(saved.learnerReflection, undefined);
  assert.equal(saved.learnerReflectionAt, undefined);
});

test("managers publish approved routes without anything that identifies the family; anyone can save or report them", async () => {
  const { manager, supervisor, learner, outsider, spaceId, routeId } = await deletionFixture("public");
  currentTime = Date.now();
  const publish = (person, changes = {}) => service.publishRoute({ idToken: person.token, spaceId, routeId, name: "Riverside practice loop", description: "Quiet roads with a few four-way stops.", area: "North Augusta", practicedSkills: JSON.stringify(["Turns"]), practicedConditions: "", confirmPrivacy: "yes", ...changes });
  for (const person of [supervisor, learner, outsider]) await assert.rejects(publish(person), /Not authorized/);
  await assert.rejects(publish(manager, { name: "Two\nlines" }), /Invalid public route/);
  await assert.rejects(publish(manager, { area: "" }), /Invalid public route/);
  await assert.rejects(publish(manager, { confirmPrivacy: "no" }), /Confirm that/);

  // Proposed routes can't be shared.
  const proposed = randomUUID();
  await service.createRoute({ idToken: learner.token, spaceId, operationId: proposed, name: "Idea", start: "A", destination: "B", geometry, roadPolyline: testRoadPolyline });
  await assert.rejects(service.publishRoute({ idToken: manager.token, spaceId, routeId: proposed, name: "Idea", area: "Augusta", confirmPrivacy: "yes" }), /approved route/);

  const { publicRouteId, created } = await publish(manager);
  assert.equal(created, true);
  assert.deepEqual(await publish(manager), { publicRouteId, created: false }, "publishing twice is harmless");
  const item = (await db.doc(`publicRoutes/${publicRouteId}`).get()).data();
  assert.deepEqual(Object.keys(item).sort(), ["area", "centerLat", "centerLng", "description", "difficultyTotal", "driveCount", "lengthKm", "line", "name", "practicedConditions", "practicedCount", "practicedSkills", "publishedAt", "ratingCount", "reportCount", "saveCount", "starsTotal", "tipReportCount"]);
  assert.equal(item.name, "Riverside practice loop");
  assert.deepEqual(item.practicedSkills, ["Turns"]);
  const original = decodeRoutePolyline(testRoadPolyline), shared = decodeRoutePolyline(item.line);
  assert.deepEqual([shared[0], shared.at(-1)], [original[0], original.at(-1)], "the whole route is shared, start and end included");
  const source = (await db.doc(`spaces/${spaceId}/routes/${routeId}`).get()).data();
  assert.deepEqual(source.suggestedSkills, ["Turns"], "the family's own route keeps the skills for its drive form");
  assert.equal(JSON.stringify(item).includes(spaceId), false);
  assert.equal(JSON.stringify(item).includes("Deletion learner"), false);
  assert.equal((await db.doc(`publicRouteSources/${publicRouteId}`).get()).data().spaceId, spaceId);
  assert.equal((await db.doc(`spaces/${spaceId}/routes/${routeId}`).get()).data().publicRouteId, publicRouteId);

  // Another family saves it as an ordinary approved route.
  const other = await account(`public-other-${randomUUID().slice(0, 8)}`);
  const { spaceId: otherSpace } = await service.createSpace({ idToken: other.token, learnerName: "Other family learner" });
  const operationId = randomUUID();
  await assert.rejects(service.savePublicRoute({ idToken: outsider.token, publicRouteId, spaceId: otherSpace, operationId }), /Not authorized/);
  assert.deepEqual(await service.savePublicRoute({ idToken: other.token, publicRouteId, spaceId: otherSpace, operationId }), { routeId: operationId, created: true });
  assert.deepEqual(await service.savePublicRoute({ idToken: other.token, publicRouteId, spaceId: otherSpace, operationId }), { routeId: operationId, created: false });
  const copy = (await db.doc(`spaces/${otherSpace}/routes/${operationId}`).get()).data();
  assert.equal(copy.status, "approved");
  assert.equal(copy.roadPolyline, item.line);
  assert.deepEqual(copy.suggestedSkills, ["Turns"], "saved copies suggest the route's skills");
  assert.deepEqual(copy.suggestedConditions, []);
  assert.ok(copy.geometry.length >= 2 && copy.geometry.length <= 50);
  assert.equal((await service.createDrive({ idToken: other.token, spaceId: otherSpace, operationId: randomUUID(), date: "2026-11-03", minutes: "25", nightMinutes: "0", notes: "", supervisorPresentUid: other.uid, routeId: operationId })).created, true);

  // Reports: one per account, counted, visible only to moderators.
  await assert.rejects(service.reportPublicRoute({ idToken: other.token, publicRouteId, reason: "spam" }), /Invalid report/);
  assert.deepEqual(await service.reportPublicRoute({ idToken: other.token, publicRouteId, reason: "unsafe", note: "Blind corner near the bridge" }), { reported: true });
  assert.deepEqual(await service.reportPublicRoute({ idToken: other.token, publicRouteId, reason: "unsafe" }), { reported: false });
  await service.reportPublicRoute({ idToken: outsider.token, publicRouteId, reason: "private" });
  assert.equal((await db.doc(`publicRoutes/${publicRouteId}`).get()).data().reportCount, 2);
  const mod = await account(`moderator-${randomUUID().slice(0, 8)}`);
  assert.deepEqual(await service.moderationStatus({ idToken: mod.token }), { moderator: true });
  assert.deepEqual(await service.moderationStatus({ idToken: manager.token }), { moderator: false });
  await assert.rejects(service.listReportedRoutes({ idToken: manager.token }), /Not authorized/);
  const listed = (await service.listReportedRoutes({ idToken: mod.token })).routes.find((route) => route.id === publicRouteId);
  assert.equal(listed.reportCount, 2);
  assert.deepEqual(listed.reports.map((report) => report.reason).sort(), ["private", "unsafe"]);
  assert.deepEqual(await service.moderatePublicRoute({ idToken: mod.token, publicRouteId, action: "dismiss", expectedReportCount: String(listed.reportCount), expectedReportRevision: String(listed.reportRevision) }), { dismissed: true });
  assert.equal((await db.doc(`publicRoutes/${publicRouteId}`).get()).data().reportCount, 0);
  assert.equal((await db.collection(`publicRoutes/${publicRouteId}/reports`).get()).size, 0);
  // Concurrent reports and dismissal must leave the queue count consistent.
  await service.reportPublicRoute({ idToken: other.token, publicRouteId, reason: "unsafe" });
  const beforeRace = (await db.doc(`publicRoutes/${publicRouteId}`).get()).data();
  await Promise.allSettled([
    service.moderatePublicRoute({ idToken: mod.token, publicRouteId, action: "dismiss", expectedReportCount: String(beforeRace.reportCount), expectedReportRevision: String(beforeRace.reportRevision) }),
    service.reportPublicRoute({ idToken: outsider.token, publicRouteId, reason: "private" }),
  ]);
  assert.equal((await db.doc(`publicRoutes/${publicRouteId}`).get()).data().reportCount, (await db.collection(`publicRoutes/${publicRouteId}/reports`).get()).size);

  // Moderator removal takes it down and clears the family's link to it.
  await assert.rejects(service.moderatePublicRoute({ idToken: manager.token, publicRouteId, action: "remove" }), /Not authorized/);
  assert.deepEqual(await service.moderatePublicRoute({ idToken: mod.token, publicRouteId, action: "remove" }), { removed: true });
  assert.equal((await db.doc(`publicRoutes/${publicRouteId}`).get()).exists, false);
  assert.equal((await db.doc(`publicRouteSources/${publicRouteId}`).get()).exists, false);
  assert.equal((await db.doc(`spaces/${spaceId}/routes/${routeId}`).get()).data().publicRouteId, undefined);
  assert.equal((await db.doc(`spaces/${otherSpace}/routes/${operationId}`).get()).exists, true, "saved copies stay with the families who saved them");
});

test("unpublishing, deleting the route or deleting the space removes the public copy", async () => {
  const { manager, supervisor, spaceId, routeId } = await deletionFixture("unpublish");
  currentTime = Date.now();
  const publish = (id) => service.publishRoute({ idToken: manager.token, spaceId, routeId: id, name: "Shared loop", area: "Augusta", confirmPrivacy: "yes" });
  const first = (await publish(routeId)).publicRouteId;
  await assert.rejects(service.unpublishRoute({ idToken: supervisor.token, spaceId, routeId }), /Not authorized/);
  let fail = true;
  const wrapped = new Proxy(db, { get(target, key) {
    if (key === "recursiveDelete") return async (...args) => { if (fail) { fail = false; throw new Error("simulated cleanup failure"); } return target.recursiveDelete(...args); };
    const value = Reflect.get(target, key, target);
    return typeof value === "function" ? value.bind(target) : value;
  } });
  const failingService = createSharedAccessService({ db: wrapped, auth: adminAuth, now: () => currentTime });
  await assert.rejects(failingService.unpublishRoute({ idToken: manager.token, spaceId, routeId }), /simulated/);
  assert.equal((await db.doc(`spaces/${spaceId}/routes/${routeId}`).get()).data().publicRouteId, first);
  await assert.rejects(publish(routeId), /Finish removing/);
  assert.deepEqual(await service.unpublishRoute({ idToken: manager.token, spaceId, routeId }), { unpublished: true });
  assert.equal((await db.doc(`publicRoutes/${first}`).get()).exists, false);
  assert.deepEqual(await service.unpublishRoute({ idToken: manager.token, spaceId, routeId }), { unpublished: false });

  const second = (await publish(routeId)).publicRouteId;
  assert.notEqual(second, first);
  await service.deleteRoute({ idToken: manager.token, spaceId, routeId });
  assert.equal((await db.doc(`publicRoutes/${second}`).get()).exists, false);
  assert.equal((await db.doc(`publicRouteSources/${second}`).get()).exists, false);

  const another = randomUUID();
  await service.createRoute({ idToken: supervisor.token, spaceId, operationId: another, name: "Another", start: "A", destination: "B", geometry, roadPolyline: testRoadPolyline });
  const third = (await publish(another)).publicRouteId;
  await service.deleteSpace({ idToken: manager.token, spaceId, confirmName: "Deletion learner" });
  assert.equal((await db.doc(`publicRoutes/${third}`).get()).exists, false);
  assert.equal((await db.doc(`publicRouteSources/${third}`).get()).exists, false);
});


test("community totals count saves, families and drives; only families who drove a route can rate it or leave a tip", async () => {
  const { manager, supervisor, learner, outsider, spaceId, routeId } = await deletionFixture("reviews");
  currentTime = Date.now();
  const { publicRouteId } = await service.publishRoute({ idToken: manager.token, spaceId, routeId, name: "Review loop", area: "Augusta", confirmPrivacy: "yes" });
  const stats = async () => (await db.doc(`publicRoutes/${publicRouteId}`).get()).data();

  // Another family saves it twice (two learners would be two saves; the same space counts once).
  const other = await account(`reviews-other-${randomUUID().slice(0, 8)}`);
  const { spaceId: otherSpace } = await service.createSpace({ idToken: other.token, learnerName: "Reviewing learner" });
  const copy = randomUUID();
  await service.savePublicRoute({ idToken: other.token, publicRouteId, spaceId: otherSpace, operationId: copy });
  await service.savePublicRoute({ idToken: other.token, publicRouteId, spaceId: otherSpace, operationId: randomUUID() });
  assert.equal((await stats()).saveCount, 1);

  // Before driving it, nobody can review it.
  assert.equal((await service.myRouteReview({ idToken: other.token, publicRouteId })).canReview, false);
  await assert.rejects(service.rateRoute({ idToken: other.token, publicRouteId, stars: "5", difficulty: "2" }), /Log a drive/);
  await assert.rejects(service.setRouteTip({ idToken: other.token, publicRouteId, text: "Hi" }), /Log a drive/);

  // Drives on the saved copy and on the original both count; each family once.
  const drive = (person, space, route) => service.createDrive({ idToken: person.token, spaceId: space, operationId: randomUUID(), date: "2026-11-05", minutes: "20", nightMinutes: "0", notes: "", supervisorPresentUid: person.uid, routeId: route });
  const first = await drive(other, otherSpace, copy);
  await drive(other, otherSpace, copy);
  await drive(supervisor, spaceId, routeId);
  let totals = await stats();
  assert.equal(totals.driveCount, 3);
  assert.equal(totals.practicedCount, 2);
  const firstDrive = (await db.doc(`spaces/${otherSpace}/drives/${first.driveId}`).get()).data();
  assert.equal(firstDrive.countedPublicRouteId, publicRouteId);
  await service.deleteDrive({ idToken: other.token, spaceId: otherSpace, driveId: first.driveId, expectedRevision: "0" });
  assert.equal((await stats()).driveCount, 2, "deleting a drive takes it off the count");

  // Ratings: validated, one per account, changeable; totals give the averages.
  assert.equal((await service.myRouteReview({ idToken: other.token, publicRouteId })).canReview, true);
  await assert.rejects(service.rateRoute({ idToken: other.token, publicRouteId, stars: "6", difficulty: "2" }), /Invalid rating/);
  await assert.rejects(service.rateRoute({ idToken: outsider.token, publicRouteId, stars: "4", difficulty: "2" }), /Log a drive/);
  assert.deepEqual(await service.rateRoute({ idToken: other.token, publicRouteId, stars: "4", difficulty: "2" }), { saved: true, updated: false });
  assert.deepEqual(await service.rateRoute({ idToken: learner.token, publicRouteId, stars: "5", difficulty: "4" }), { saved: true, updated: false }, "the learner in a family that drove it can rate it");
  assert.deepEqual(await service.rateRoute({ idToken: other.token, publicRouteId, stars: "3", difficulty: "3" }), { saved: true, updated: true });
  totals = await stats();
  assert.equal(totals.ratingCount, 2);
  assert.equal(totals.starsTotal, 8);
  assert.equal(totals.difficultyTotal, 7);
  assert.deepEqual((await service.myRouteReview({ idToken: other.token, publicRouteId })).rating, { stars: 3, difficulty: 3 });

  // Tips: one per account, anonymous, editable, removable; reports reach moderators.
  await assert.rejects(service.setRouteTip({ idToken: other.token, publicRouteId, text: "x".repeat(281) }), /Invalid tip/);
  const { tipId } = await service.setRouteTip({ idToken: other.token, publicRouteId, text: "  Go on Sunday mornings; the lot is empty.  " });
  await service.setRouteTip({ idToken: other.token, publicRouteId, text: "Sunday mornings are quietest." });
  const tips = await db.collection(`publicRoutes/${publicRouteId}/tips`).get();
  assert.equal(tips.size, 1);
  assert.deepEqual(Object.keys(tips.docs[0].data()).sort(), ["createdAt", "reportCount", "text", "updatedAt"]);
  assert.equal(tips.docs[0].data().text, "Sunday mornings are quietest.");
  assert.equal(JSON.stringify(tips.docs[0].data()).includes(other.uid), false);
  assert.equal((await service.myRouteReview({ idToken: other.token, publicRouteId })).tip, "Sunday mornings are quietest.");
  assert.deepEqual(await service.reportTip({ idToken: outsider.token, publicRouteId, tipId, reason: "inappropriate" }), { reported: true });
  assert.deepEqual(await service.reportTip({ idToken: outsider.token, publicRouteId, tipId, reason: "inappropriate" }), { reported: false });
  const mod = await account(`moderator-${randomUUID().slice(0, 8)}`);
  const listed = (await service.listReportedRoutes({ idToken: mod.token })).routes.find((route) => route.id === publicRouteId);
  assert.deepEqual(listed.tips.map((tip) => tip.text), ["Sunday mornings are quietest."]);
  await assert.rejects(service.moderatePublicRoute({ idToken: mod.token, publicRouteId, action: "keepTip", tipId, expectedTipRevision: String(listed.tipReportRevision + 1) }), /changed/);
  await service.moderatePublicRoute({ idToken: mod.token, publicRouteId, action: "keepTip", tipId, expectedTipRevision: String(listed.tipReportRevision) });
  assert.equal((await stats()).tipReportCount, 0);
  await service.reportTip({ idToken: manager.token, publicRouteId, tipId, reason: "other" });
  assert.deepEqual(await service.setRouteTip({ idToken: other.token, publicRouteId, text: "" }), { saved: false, removed: true });
  assert.equal((await stats()).tipReportCount, 0, "removing your tip clears its pending report count");
  assert.equal((await db.collection(`publicRoutes/${publicRouteId}/tips/${tipId}/reports`).get()).size, 0);
  assert.equal((await service.myRouteReview({ idToken: other.token, publicRouteId })).tip, "");
  await service.setRouteTip({ idToken: other.token, publicRouteId, text: "A new tip" });
  assert.deepEqual(await service.reportTip({ idToken: manager.token, publicRouteId, tipId, reason: "other" }), { reported: true }, "a new tip can be reported by someone who reported its predecessor");
  assert.deepEqual(await service.moderatePublicRoute({ idToken: mod.token, publicRouteId, action: "removeTip", tipId }), { removed: true });
  assert.equal((await db.doc(`publicRoutes/${publicRouteId}/tips/${tipId}`).get()).data().text, undefined);
  assert.equal((await stats()).tipReportCount, 0);
  await service.setRouteTip({ idToken: other.token, publicRouteId, text: "Another tip" });
  assert.deepEqual(await service.reportTip({ idToken: manager.token, publicRouteId, tipId, reason: "other" }), { reported: true });
  assert.deepEqual(await service.setRouteTip({ idToken: learner.token, publicRouteId, text: "" }), { saved: false, removed: false });
  await service.moderatePublicRoute({ idToken: mod.token, publicRouteId, action: "remove" });
});

test("refusals that change nothing say why; permission failures stay generic", async () => {
  const { manager, outsider, spaceId, routeId } = await deletionFixture("rejections");
  currentTime = Date.now();
  await assert.rejects(service.publishRoute({ idToken: manager.token, spaceId, routeId, name: "Loop", area: "Augusta", confirmPrivacy: "no" }), (error) => error.rejected === true && /doesn't start, end or pass/.test(error.message));
  await assert.rejects(service.publishRoute({ idToken: outsider.token, spaceId, routeId, name: "Loop", area: "Augusta", confirmPrivacy: "yes" }), (error) => error.rejected !== true && error.message === "Not authorized.");
});

test("moderation reports when its bounded queue or details omit pending work", async () => {
  const mod = await account(`moderator-overflow-${randomUUID().slice(0, 8)}`);
  const batch = db.batch();
  const route = db.collection("publicRoutes").doc(`overflow-${randomUUID()}`);
  batch.set(route, { name: "Overflow", area: "Augusta", reportCount: 21, tipReportCount: 21 });
  for (let i = 0; i < 21; i++) {
    batch.set(route.collection("reports").doc(`report-${i}`), { reason: "other", createdAt: new Date() });
    batch.set(route.collection("tips").doc(`tip-${i}`), { text: "Tip", reportCount: 1 });
  }
  for (let i = 0; i < 50; i++) batch.set(db.collection("publicRoutes").doc(`overflow-${randomUUID()}`), { name: "Overflow", area: "Augusta", reportCount: 1, tipReportCount: 0 });
  await batch.commit();
  const result = await service.listReportedRoutes({ idToken: mod.token });
  const details = result.routes.find((item) => item.id === route.id);
  assert.equal(result.moreRoutes, true);
  assert.equal(details.moreReports, true);
  assert.equal(details.moreTips, true);
  assert.equal(details.reports.length, 20);
  assert.equal(details.tips.length, 20);
  const queuePage = await service.listReportedRoutes({ idToken: mod.token, routeCursor: result.routeCursor, tipCursor: result.tipCursor });
  assert.ok(queuePage.routes.length > 0, "the remaining reported routes can be loaded");
  assert.ok(queuePage.routes.some((item) => !result.routes.some((first) => first.id === item.id)), "the next page reaches routes outside the first page");
  await assert.rejects(service.listReportedRoutes({ idToken: mod.token, routeCursor: "invalid" }), /Invalid moderation cursor/);
  const tipsPage = await service.listReportedTipsPage({ idToken: mod.token, publicRouteId: route.id, offset: "20", expectedTipRevision: "0" });
  assert.equal(tipsPage.tips.length, 1);
  assert.equal(tipsPage.moreTips, false);
  await assert.rejects(service.listReportedTipsPage({ idToken: "forged", publicRouteId: route.id, offset: "20", expectedTipRevision: "0" }), /Not authorized/);
  await route.update({ tipReportRevision: 1 });
  await assert.rejects(service.listReportedTipsPage({ idToken: mod.token, publicRouteId: route.id, offset: "20", expectedTipRevision: "0" }), /changed/);
  await assert.rejects(service.listRouteReportsPage({ idToken: "forged", publicRouteId: route.id, offset: "20", expectedReportCount: "21", expectedReportRevision: "0" }), /Not authorized/);
  const page = await service.listRouteReportsPage({ idToken: mod.token, publicRouteId: route.id, offset: "20", expectedReportCount: "21", expectedReportRevision: "0" });
  assert.equal(page.reports.length, 1);
  assert.equal(page.moreReports, false);
  await assert.rejects(service.moderatePublicRoute({ idToken: mod.token, publicRouteId: route.id, action: "dismiss", expectedReportCount: "20", expectedReportRevision: "0" }), /Reports changed/);
  await db.doc(route.path).update({ reportRevision: 1 });
  await assert.rejects(service.listRouteReportsPage({ idToken: mod.token, publicRouteId: route.id, offset: "20", expectedReportCount: "21", expectedReportRevision: "0" }), /Reports changed/);
  await assert.rejects(service.moderatePublicRoute({ idToken: mod.token, publicRouteId: route.id, action: "dismiss", expectedReportCount: "21", expectedReportRevision: "0" }), /Reports changed/);
});

test("the starting point is set by supervisors, read by every member and checked against the catalog", async () => {
  const suffix = randomUUID();
  const manager = await account(`manager-start-${suffix}`), adult = await account(`adult-start-${suffix}`), learner = await account(`learner-start-${suffix}`), outsider = await account(`outsider-start-${suffix}`);
  const { spaceId } = await service.createSpace({ idToken: manager.token, learnerName: "Start learner" });
  for (const [person, role] of [[adult, "supervisor"], [learner, "learner"]]) {
    const invite = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: person.email, role });
    await service.acceptInvitation({ idToken: person.token, spaceId, token: invite.token });
  }
  await assert.rejects(service.setStartPlan({ idToken: learner.token, spaceId, stage: "lot" }), /Not authorized/);
  await assert.rejects(service.setStartPlan({ idToken: outsider.token, spaceId, stage: "lot" }), /Not authorized/);
  await assert.rejects(service.setStartPlan({ idToken: manager.token, spaceId, stage: "expert" }), /Invalid starting point/);
  await assert.rejects(service.setStartPlan({ idToken: manager.token, spaceId, stage: "lot", focus: JSON.stringify(["Drifting"]) }), /Invalid starting point/);
  assert.deepEqual(await service.setStartPlan({ idToken: manager.token, spaceId, stage: "lot", focus: JSON.stringify(["Rain", "Parking"]) }), { saved: true, cleared: false });
  const learnerView = await getDocFromServer(doc(learner.db, "spaces", spaceId));
  assert.equal(learnerView.data().startPlan.stage, "lot");
  assert.deepEqual(learnerView.data().startPlan.focus, ["Parking", "Rain"]);
  await service.setStartPlan({ idToken: adult.token, spaceId, stage: "quiet" });
  const updated = (await db.collection("spaces").doc(spaceId).get()).data().startPlan;
  assert.equal(updated.stage, "quiet"); assert.equal(updated.updatedByUid, adult.uid); assert.deepEqual(updated.focus, []);
  assert.deepEqual(await service.setStartPlan({ idToken: manager.token, spaceId, stage: "" }), { saved: true, cleared: true });
  assert.equal((await db.collection("spaces").doc(spaceId).get()).data().startPlan, undefined);
});

test("a learner space records its licensing state, which only the managing supervisor changes", async () => {
  const suffix = randomUUID();
  const manager = await account(`manager-state-${suffix}`), adult = await account(`adult-state-${suffix}`);
  const plain = await service.createSpace({ idToken: manager.token, learnerName: "Default state learner" });
  assert.equal((await db.collection("spaces").doc(plain.spaceId).get()).data().practiceState, "GA");
  await assert.rejects(service.createSpace({ idToken: manager.token, learnerName: "Bad state", practiceState: "TX" }), /Choose the state/);
  const { spaceId } = await service.createSpace({ idToken: manager.token, learnerName: "SC learner", practiceState: "SC" });
  assert.equal((await db.collection("spaces").doc(spaceId).get()).data().practiceState, "SC");
  const invite = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: adult.email, role: "supervisor" });
  await service.acceptInvitation({ idToken: adult.token, spaceId, token: invite.token });
  await assert.rejects(service.setSpaceState({ idToken: adult.token, spaceId, practiceState: "GA" }), /Not authorized/);
  await assert.rejects(service.setSpaceState({ idToken: manager.token, spaceId, practiceState: "Georgia" }), /Choose the state/);
  assert.deepEqual(await service.setSpaceState({ idToken: manager.token, spaceId, practiceState: "OTHER" }), { practiceState: "OTHER", updated: true });
  assert.deepEqual(await service.setSpaceState({ idToken: manager.token, spaceId, practiceState: "OTHER" }), { practiceState: "OTHER", updated: false });
  const adultView = await getDocFromServer(doc(adult.db, "spaces", spaceId));
  assert.equal(adultView.data().practiceState, "OTHER");
});

test("invitation emails go only to the invited address, when asked, within the per-account limit", async () => {
  const suffix = randomUUID();
  const manager = await account(`manager-email-${suffix}`);
  const sent = [];
  let allowed = 1;
  const emailing = createSharedAccessService({ db, auth: adminAuth, now: () => currentTime, sendInvitationEmail: async (details) => { sent.push(details); return details.to !== `bounce-${suffix}@example.test`; }, allowInvitationEmail: () => allowed-- > 0 });
  const { spaceId } = await emailing.createSpace({ idToken: manager.token, learnerName: "Email learner" });
  const quiet = await emailing.createInvitation({ idToken: manager.token, spaceId, recipientEmail: `quiet-${suffix}@example.test`, role: "supervisor" });
  assert.equal(quiet.emailed, undefined); assert.equal(sent.length, 0);
  const result = await emailing.createInvitation({ idToken: manager.token, spaceId, recipientEmail: `Aunt-${suffix}@Example.test`, role: "supervisor", sendEmail: "yes" });
  assert.equal(result.emailed, "sent");
  assert.deepEqual(sent[0], { to: `aunt-${suffix}@example.test`, inviterEmail: manager.email, learnerName: "Email learner", role: "supervisor", spaceId, token: result.token });
  assert.equal((await emailing.createInvitation({ idToken: manager.token, spaceId, recipientEmail: `more-${suffix}@example.test`, role: "supervisor", sendEmail: "yes" })).emailed, "limited");
  allowed = 5;
  assert.equal((await emailing.createInvitation({ idToken: manager.token, spaceId, recipientEmail: `bounce-${suffix}@example.test`, role: "learner", sendEmail: "yes" })).emailed, "failed");
  await assert.rejects(emailing.createInvitation({ idToken: manager.token, spaceId, recipientEmail: `x-${suffix}@example.test`, role: "supervisor", sendEmail: "please" }), /Invalid invitation/);
  // Without a configured sender the invitation is still created and the manager is told.
  const noEmail = await service.createInvitation({ idToken: manager.token, spaceId, recipientEmail: `plain-${suffix}@example.test`, role: "supervisor", sendEmail: "yes" });
  assert.equal(noEmail.emailed, "unavailable"); assert.match(noEmail.token, /^[A-Za-z0-9_-]{43}$/);
});

test("routes may leave out start and destination, and a loop may end where it starts", async () => {
  const manager = await account(`manager-loop-${randomUUID()}`);
  const { spaceId } = await service.createSpace({ idToken: manager.token, learnerName: "Loop learner" });
  const loop = JSON.stringify([{ lat: 33.47, lng: -82.01 }, { lat: 33.48, lng: -82.02 }, { lat: 33.49, lng: -82.01 }, { lat: 33.47, lng: -82.01 }]);
  const result = await service.createRoute({ idToken: manager.token, spaceId, operationId: randomUUID(), name: "Neighborhood loop", start: "", destination: "", geometry: loop, roadPolyline: testRoadPolyline });
  assert.equal(result.created, true);
  const saved = (await db.collection("spaces").doc(spaceId).collection("routes").doc(result.routeId).get()).data();
  assert.equal(saved.start, ""); assert.equal(saved.destination, "");
  assert.deepEqual(saved.geometry[0], saved.geometry[3]);
  await assert.rejects(service.createRoute({ idToken: manager.token, spaceId, operationId: randomUUID(), name: "  ", start: "", destination: "", geometry: loop, roadPolyline: testRoadPolyline }), /Invalid route details/);
});

test("routes can be edited by the manager or their creator; community copies become the family's own version", async () => {
  const { manager, supervisor, learner, outsider, spaceId, routeId } = await deletionFixture("edit");
  const otherPoints = [{ lat: 33.47, lng: -82.01 }, { lat: 33.5, lng: -82.05 }, { lat: 33.52, lng: -82.03 }];
  const otherLine = encodeRoutePolyline(otherPoints);
  const thirdPoints = [{ lat: 33.46, lng: -82.0 }, { lat: 33.44, lng: -82.04 }];
  const route = async (id = routeId, space = spaceId) => (await db.doc(`spaces/${space}/routes/${id}`).get()).data();
  const edit = (person, changes = {}) => service.editRoute({ idToken: person.token, spaceId, routeId, operationId: randomUUID(), expectedRevision: "0", name: "Supervisor route", start: "Fictional start", destination: "Fictional end", geometry, roadPolyline: testRoadPolyline, ...changes });

  for (const person of [outsider, learner]) await assert.rejects(edit(person), /Not authorized/);
  await assert.rejects(edit(supervisor, { name: " " }), /Invalid route details/);
  await assert.rejects(edit(supervisor, { roadPolyline: "" }), /Find a road route/);
  const operationId = randomUUID();
  const first = await edit(supervisor, { operationId, name: "Around the closure", geometry: JSON.stringify(otherPoints), roadPolyline: otherLine, start: "", destination: "" });
  assert.deepEqual(first, { routeId, updated: true, status: "approved", publicUpdated: false });
  assert.equal((await edit(supervisor, { operationId, name: "Around the closure", geometry: JSON.stringify(otherPoints), roadPolyline: otherLine, start: "", destination: "" })).updated, false, "a retry is harmless");
  await assert.rejects(edit(manager, { name: "Stale" }), /changed on another device/);
  let saved = await route();
  assert.equal(saved.name, "Around the closure"); assert.equal(saved.revision, 1); assert.equal(saved.roadPolyline, otherLine); assert.equal(saved.start, "");
  await edit(manager, { expectedRevision: "1", name: "Manager renamed", geometry: JSON.stringify(otherPoints), roadPolyline: otherLine });
  assert.equal((await route()).name, "Manager renamed");

  // A learner's edit goes back for approval.
  const idea = randomUUID();
  await service.createRoute({ idToken: learner.token, spaceId, operationId: idea, name: "Idea", start: "", destination: "", geometry, roadPolyline: testRoadPolyline });
  await service.reviewRoute({ idToken: manager.token, spaceId, routeId: idea, decision: "decline", reason: "Too busy" });
  await service.editRoute({ idToken: learner.token, spaceId, routeId: idea, operationId: randomUUID(), expectedRevision: "0", name: "Quieter idea", start: "", destination: "", geometry: JSON.stringify(otherPoints), roadPolyline: otherLine });
  saved = await route(idea);
  assert.equal(saved.status, "proposed"); assert.equal(saved.declineReason, undefined);

  // The manager can update the community version; its ratings and tips stay.
  const { publicRouteId } = await service.publishRoute({ idToken: manager.token, spaceId, routeId, name: "Closure loop", area: "Augusta", confirmPrivacy: "yes" });
  await db.doc(`publicRoutes/${publicRouteId}`).update({ ratingCount: 2, starsTotal: 9 });
  const publicLine = async () => (await db.doc(`publicRoutes/${publicRouteId}`).get()).data();
  const before = await publicLine();
  assert.equal((await edit(manager, { expectedRevision: "2", geometry, roadPolyline: testRoadPolyline, updatePublic: "no" })).publicUpdated, false);
  assert.equal((await publicLine()).line, before.line, "not updated unless asked");
  assert.equal((await edit(manager, { expectedRevision: "3", geometry: JSON.stringify(thirdPoints), roadPolyline: encodeRoutePolyline(thirdPoints), updatePublic: "yes" })).publicUpdated, true);
  const after = await publicLine();
  assert.notEqual(after.line, before.line); assert.ok(after.updatedAt); assert.equal(after.ratingCount, 2); assert.equal(after.name, "Closure loop");

  // Another family's saved copy: blank start and end, can't be re-shared as is.
  const other = await account(`edit-other-${randomUUID().slice(0, 8)}`);
  const { spaceId: otherSpace } = await service.createSpace({ idToken: other.token, learnerName: "Other family learner" });
  const copyId = randomUUID();
  await service.savePublicRoute({ idToken: other.token, publicRouteId, spaceId: otherSpace, operationId: copyId });
  let copy = await route(copyId, otherSpace);
  assert.equal(copy.start, ""); assert.equal(copy.destination, ""); assert.equal(copy.sourceName, "Closure loop");
  await assert.rejects(service.publishRoute({ idToken: other.token, spaceId: otherSpace, routeId: copyId, name: "Copy", area: "Augusta", confirmPrivacy: "yes" }), /already in the community library/);
  const editCopy = (revision, changes) => service.editRoute({ idToken: other.token, spaceId: otherSpace, routeId: copyId, operationId: randomUUID(), expectedRevision: revision, name: copy.name, start: "", destination: "", geometry: JSON.stringify(copy.geometry), roadPolyline: copy.roadPolyline, updatePublic: "yes", ...changes });
  await editCopy("0", { name: "Our name for it" });
  assert.equal((await route(copyId, otherSpace)).sourcePublicRouteId, publicRouteId, "a rename keeps it linked to the original");
  await editCopy("1", { geometry, roadPolyline: testRoadPolyline });
  copy = await route(copyId, otherSpace);
  assert.equal(copy.sourcePublicRouteId, undefined); assert.equal(copy.basedOnPublicRouteId, publicRouteId); assert.equal(copy.basedOnName, "Closure loop");
  assert.equal((await publicLine()).line, after.line, "editing a copy never changes the original");
  const { publicRouteId: version } = await service.publishRoute({ idToken: other.token, spaceId: otherSpace, routeId: copyId, name: "Closure loop, our way", area: "Augusta", confirmPrivacy: "yes" });
  const shared = (await db.doc(`publicRoutes/${version}`).get()).data();
  assert.equal(shared.basedOnPublicRouteId, publicRouteId); assert.equal(shared.basedOnName, "Closure loop"); assert.equal(shared.ratingCount, 0);
});
