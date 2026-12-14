#!/usr/bin/env node
// asc-testflight.mjs: gives every build of the app to the account holder in
// TestFlight, through an internal group that has access to all builds.
//
//   node scripts/asc-testflight.mjs ensure <bundle id> <group name>
//   node scripts/asc-testflight.mjs --self-test
//
// The release uploads each build and adds it to no group. On 2026-12-13
// TestFlight on Neb's iPhone listed Abera Alarms and not aberaTech: build 49
// had uploaded, and no internal group held it. The group is made if the app
// has none with access to all builds, and the team's account holder is put in
// it. Only the account holder: Heb joins after Neb says the app is ready for
// her (about-neb.md, 22 November 2026). Nothing is ever removed.
//
// The key comes from the environment: ASC_KEY_ID, ASC_ISSUER_ID and
// ASC_KEY_P8, the same three release.sh reads.

import { sign } from "node:crypto";

const API = "https://api.appstoreconnect.apple.com/v1";

/** The app whose bundle ID is exactly `bundleId`. */
export function exactApp(page, bundleId) {
  return page.data.find((item) => item.attributes.bundleId === bundleId) ?? null;
}

/** The internal group with access to all builds, else the internal group named `name`, else null. */
export function pickGroup(groups, name) {
  const internal = groups.filter((group) => group.attributes.isInternalGroup);
  return (
    internal.find((group) => group.attributes.hasAccessToAllBuilds) ??
    internal.find((group) => group.attributes.name === name) ??
    null
  );
}

/** The users in `wanted` whose email no tester in the group has, compared without case. */
export function absent(wanted, testers) {
  const have = new Set(testers.map((tester) => (tester.attributes.email ?? "").toLowerCase()));
  return wanted.filter((user) => !have.has((user.attributes.username ?? user.attributes.email ?? "").toLowerCase()));
}

function token() {
  const { ASC_KEY_ID: kid, ASC_ISSUER_ID: iss, ASC_KEY_P8: p8 } = process.env;
  if (!kid || !iss || !p8) throw new Error("ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_P8 are required");
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${part({ alg: "ES256", kid, typ: "JWT" })}.${part({ iss, iat: now, exp: now + 600, aud: "appstoreconnect-v1" })}`;
  const signature = sign("sha256", Buffer.from(unsigned), { key: p8, dsaEncoding: "ieee-p1363" });
  return `${unsigned}.${signature.toString("base64url")}`;
}

async function call(method, path, body) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(`${method} ${path.split("?")[0]}: ${response.status} ${await response.text()}`);
  return response.status === 204 ? null : response.json();
}

async function ensure(bundleId, name) {
  const app = exactApp(await call("GET", `/apps?filter[bundleId]=${encodeURIComponent(bundleId)}&limit=200`), bundleId);
  if (!app) throw new Error(`no app with bundle ID ${bundleId} in App Store Connect`);
  let group = pickGroup((await call("GET", `/apps/${app.id}/betaGroups?limit=200`)).data, name);
  if (!group) {
    group = (
      await call("POST", "/betaGroups", {
        data: {
          type: "betaGroups",
          attributes: { name, isInternalGroup: true, hasAccessToAllBuilds: true },
          relationships: { app: { data: { type: "apps", id: app.id } } },
        },
      })
    ).data;
    console.log(`${bundleId}: internal group "${name}" made, with access to all builds`);
  } else if (!group.attributes.hasAccessToAllBuilds) {
    await call("PATCH", `/betaGroups/${group.id}`, {
      data: { type: "betaGroups", id: group.id, attributes: { hasAccessToAllBuilds: true } },
    });
    console.log(`${bundleId}: group "${group.attributes.name}" now has access to all builds`);
  } else {
    console.log(`${bundleId}: group "${group.attributes.name}" has access to all builds`);
  }
  const holders = (await call("GET", "/users?filter[roles]=ACCOUNT_HOLDER&limit=200")).data;
  const testers = (await call("GET", `/betaGroups/${group.id}/betaTesters?limit=200`)).data;
  const add = absent(holders, testers);
  for (const user of add) {
    await call("POST", "/betaTesters", {
      data: {
        type: "betaTesters",
        attributes: {
          email: user.attributes.username,
          firstName: user.attributes.firstName,
          lastName: user.attributes.lastName,
        },
        relationships: { betaGroups: { data: [{ type: "betaGroups", id: group.id }] } },
      },
    });
  }
  console.log(`${bundleId}: account holder ${add.length ? "added to" : "already in"} the group`);
}

function selfTest() {
  const apps = {
    data: [
      { id: "W", attributes: { bundleId: "tech.abera.app.widget" } },
      { id: "A", attributes: { bundleId: "tech.abera.app" } },
    ],
  };
  const external = { id: "E", attributes: { name: "Internal", isInternalGroup: false, hasAccessToAllBuilds: true } };
  const named = { id: "N", attributes: { name: "Internal", isInternalGroup: true, hasAccessToAllBuilds: false } };
  const all = { id: "L", attributes: { name: "Team", isInternalGroup: true, hasAccessToAllBuilds: true } };
  const holder = { attributes: { username: "Owner@Example.com", firstName: "O", lastName: "W" } };
  const cases = [
    ["the exact app, not a longer bundle ID", exactApp(apps, "tech.abera.app")?.id, "A"],
    ["no app for an unknown bundle ID", exactApp(apps, "tech.abera.other"), null],
    ["an internal group with all builds comes first", pickGroup([external, named, all], "Internal")?.id, "L"],
    ["else the internal group by name", pickGroup([external, named], "Internal")?.id, "N"],
    ["an external group is never picked", pickGroup([external], "Internal"), null],
    ["the holder is added to an empty group", absent([holder], []).length, 1],
    ["and not twice, whatever the case of the email", absent([holder], [{ attributes: { email: "owner@example.com" } }]).length, 0],
  ];
  let failed = false;
  for (const [label, got, want] of cases) {
    const ok = got === want;
    failed ||= !ok;
    console.log(`self-test: ${ok ? "ok" : "FAIL"}: ${label}: ${got}${ok ? "" : ` (want ${want})`}`);
  }
  if (failed) process.exit(1);
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "--self-test") selfTest();
  else if (command === "ensure" && args.length === 2) await ensure(args[0], args[1]);
  else {
    console.error("usage: asc-testflight.mjs ensure <bundle id> <group name> | --self-test");
    process.exit(2);
  }
} catch (error) {
  console.error(`error: ${error.message}`);
  process.exit(1);
}
