// Run ONLY with the local demo emulator configuration. Never load production .env.
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, setDoc, getDocFromServer, updateDoc } from 'firebase/firestore';
import { getStorage, connectStorageEmulator, ref, uploadBytes, getBytes } from 'firebase/storage';

const projectId = 'demo-budget-isolation';
for (const [key, expected] of Object.entries({
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
  FIREBASE_STORAGE_EMULATOR_HOST: '127.0.0.1:9199',
})) {
  if (process.env[key] !== expected) throw new Error('Missing expected local emulator: ' + key);
}
if (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== projectId) {
  throw new Error('Refusing to test a non-demo project');
}

const apps = [];
async function session(name, authenticated) {
  const app = initializeApp({ projectId, apiKey: 'demo-key', authDomain: 'localhost', storageBucket: projectId + '.appspot.com' }, name);
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', {disableWarnings: true});
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const storage = getStorage(app);
  connectStorageEmulator(storage, '127.0.0.1', 9199);
  const user = authenticated ? (await createUserWithEmailAndPassword(auth, name + '@example.invalid', 'test-only-password')).user : null;
  return {db, storage, uid: user?.uid};
}
const denied = async (op, label) => {
  await assert.rejects(op, e => /permission-denied|unauthorized|unauthenticated/.test(e.code ?? ''), label);
  console.log('PASS: blocked ' + label);
};

try {
  const a = await session('test-account-a', true);
  const b = await session('test-account-b', true);
  const anon = await session('test-guest', false);
  const transaction = (db, uid) => doc(db, 'users', uid, 'transactions', 'test-row');
  await setDoc(transaction(a.db, a.uid), {date: '2027-01-01', type: 'expense', amount: 12.34, category: 'Food'});
  assert.equal((await getDocFromServer(transaction(a.db, a.uid))).data().amount, 12.34);
  console.log('PASS: signed-in owner creates and reads fictional transaction');
  await denied(() => getDocFromServer(transaction(b.db, a.uid)), 'cross-account transaction read');
  await denied(() => setDoc(transaction(b.db, a.uid), {amount: 100}), 'cross-account transaction write');
  await denied(() => getDocFromServer(transaction(anon.db, a.uid)), 'anonymous transaction read');
  await denied(() => setDoc(transaction(anon.db, a.uid), {amount: 100}), 'anonymous transaction write');
  const pref = doc(a.db, 'users', a.uid, 'settings', 'preferences');
  await denied(() => setDoc(pref, {reportEmailVerified: true}), 'client self-verifies report address on create');
  await setDoc(pref, {currency: 'USD'});
  await denied(() => updateDoc(pref, {reportEmailVerified: true}), 'client self-verifies report address on update');
  const receipt = storage => ref(storage, 'receipts/' + a.uid + '/test.png');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==','base64');
  await uploadBytes(receipt(a.storage), png, {contentType: 'image/png'});
  assert.deepEqual(Buffer.from(await getBytes(receipt(a.storage))), png);
  console.log('PASS: owner writes and downloads fictional receipt');
  await denied(() => getBytes(receipt(b.storage)), 'cross-account receipt read');
  await denied(() => uploadBytes(receipt(b.storage), png, {contentType:'image/png'}), 'cross-account receipt write');
  await denied(() => getBytes(receipt(anon.storage)), 'anonymous receipt read');
  await denied(() => uploadBytes(ref(a.storage, 'receipts/' + a.uid + '/bad.html'), Buffer.from('<html>'), {contentType:'text/html'}), 'HTML upload');
  console.log('All synthetic isolation checks passed.');
} finally {
  await Promise.all(apps.map(deleteApp));
}
