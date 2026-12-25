const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const crypto = require("node:crypto");

function setup() {
  const saved = new Map();
  const mails = [];
  const purged = [];
  class HttpsError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }
  const ref = (name) => ({ name, delete: async () => { saved.delete(name); } });
  const db = {
    collection: (name) => ({ doc: (id) => ref(name + "/" + id) }),
    doc: ref,
    runTransaction: async (fn) => fn({
      get: async (r) => ({ data: () => saved.get(r.name) }),
      set: (r, data, options) => saved.set(r.name, options?.merge ? {...saved.get(r.name), ...data} : data),
      delete: (r) => saved.delete(r.name),
    }),
    recursiveDelete: async (r) => { purged.push(r.name); },
  };
  const Timestamp = { fromMillis: (n) => ({ toMillis: () => n }) };
  const exports = {};
  const modules = {
    "firebase-functions": { setGlobalOptions() {} },
    "firebase-functions/v2/scheduler": { onSchedule() {} },
    "firebase-functions/v2/https": { onCall: (...args) => args.at(-1), onRequest: (fn) => fn, HttpsError },
    "firebase-functions/params": { defineSecret: () => ({ value: () => "test" }) },
    "firebase-functions/logger": { info() {}, error() {} },
    "firebase-admin/app": { initializeApp() {} },
    "firebase-admin/firestore": { getFirestore: () => db, Timestamp, FieldValue: { serverTimestamp: () => ({}) } },
    "firebase-admin/storage": { getStorage: () => ({ bucket: () => ({ deleteFiles: async ({prefix}) => purged.push(prefix) }) }) },
    nodemailer: { createTransport: () => ({ sendMail: async (mail) => mails.push(mail) }) },
    crypto,
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("../index.js"), "utf8"), {
    require: (name) => modules[name], exports, process: { env: { GCLOUD_PROJECT: "test-only" } }, Date, console,
  });
  return { exports, saved, mails, purged };
}

test("report email verification enforces authentication, cooldown and daily cap", async () => {
  const { exports, saved, mails } = setup();
  const request = { auth: { uid: "alice" }, data: { email: "alice@example.com" } };
  await assert.rejects(exports.requestReportEmailVerification({data: request.data}), { code: "unauthenticated" });
  await assert.rejects(exports.requestReportEmailVerification({...request,data:{email:"alice@example.com,bob@example.com"}}), {code:"invalid-argument"});
  await exports.requestReportEmailVerification(request);
  await assert.rejects(exports.requestReportEmailVerification(request), { code: "resource-exhausted" });
  assert.equal(mails.length, 1);
  const limit = saved.get("reportVerificationLimits/alice");
  saved.set("reportVerificationLimits/alice", {...limit, count: 5, lastSentAt: 0});
  await assert.rejects(exports.requestReportEmailVerification(request), { code: "resource-exhausted" });
  assert.equal(mails.length, 1);
  assert.equal(saved.get("users/alice/settings/preferences").reportEmailVerified, false);
});

test("account purge denies stale and absent authentication; fresh auth only touches its own account", async () => {
  const { exports, purged } = setup();
  const now = Math.floor(Date.now()/1000);
  await assert.rejects(exports.purgeAccountData({}), { code: "unauthenticated" });
  await assert.rejects(exports.purgeAccountData({auth:{uid:"alice",token:{auth_time: now-301}}}), { code: "failed-precondition" });
  await assert.rejects(exports.purgeAccountData({auth:{uid:"alice",token:{}}}), { code: "failed-precondition" });
  assert.equal(purged.length, 0);
  await exports.purgeAccountData({auth:{uid:"alice",token:{auth_time:now}},data:{uid:"bob"}});
  assert.deepEqual(purged, ["users/alice","receipts/alice/"]);
});

test("report confirmation token is consumed and cannot be replayed", async () => {
  const { exports, saved } = setup();
  const token = "fake-test-token";
  saved.set("reportEmailVerifications/alice", {
    email:"alice@example.com", tokenHash: crypto.createHash("sha256").update(token).digest("hex"),
    expiresAt: {toMillis:()=>Date.now()+60_000},
  });
  const res = {statusCode:0, set(){}, status(code){this.statusCode=code;return this}, send(){}};
  await exports.confirmReportEmail({query:{uid:"alice",token:"wrong"}},res);
  assert.equal(res.statusCode,400);
  await exports.confirmReportEmail({query:{uid:"alice",token}},res);
  assert.equal(res.statusCode,200);
  assert.equal(saved.get("users/alice/settings/preferences").reportEmailVerified,true);
  await exports.confirmReportEmail({query:{uid:"alice",token}},res);
  assert.equal(res.statusCode,400);
});
