// Gives Firebase the same shape as the claude.ai page database, so online.js can use either.
import * as F from '../vendor/firebase.min.js';

// Firestore holds writes back for as long as it is offline. Report that instead of waiting.
const soon = (p) => Promise.race([p, new Promise((_, no) => { setTimeout(() => no(new Error('timeout')), 12000); })]);
const live = { includeMetadataChanges: true };

export async function connect({ emulator, ...config }) {
  const app = F.initializeApp(config);
  const auth = F.getAuth(app);
  const store = F.getFirestore(app);
  if (emulator) {
    F.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    F.connectFirestoreEmulator(store, '127.0.0.1', 8085);
  }

  const doc = (path) => {
    const ref = F.doc(store, path);
    return {
      set: (data) => soon(F.setDoc(ref, data)),
      update: (data) => soon(F.setDoc(ref, data, { merge: true })),
      delete: () => soon(F.deleteDoc(ref)),
      onSnapshot: (next, error) => F.onSnapshot(ref, live, next, error),
    };
  };
  const collection = (path) => ({
    onSnapshot: (next, error) => F.onSnapshot(F.collection(store, path), live, next, error),
  });

  const user = {
    async id() { await auth.authStateReady(); return auth.currentUser?.uid ?? null; },
    // Players get a nameless account the first time they submit something.
    async join() { return (await soon(F.signInAnonymously(auth))).user.uid; },
    // Admins use Google. The database says whether this one is an admin.
    async signIn() { return (await F.signInWithPopup(auth, new F.GoogleAuthProvider())).user.uid; },
    async canEdit() {
      await auth.authStateReady();
      if (!auth.currentUser || auth.currentUser.isAnonymous) return false;
      try {
        await soon(F.getDocsFromServer(F.query(F.collection(store, 'submissions'), F.limit(1))));
        return true;
      } catch (e) { if (e.code === 'permission-denied') return false; throw e; }
    },
  };
  return { db: { doc, collection }, user };
}
