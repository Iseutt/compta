import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, collection, doc, updateDoc, deleteDoc, setDoc,
  onSnapshot, deleteField,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

export const isConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

let auth, db;
if (isConfigured) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
}

export const onUser = (cb) => onAuthStateChanged(auth, cb);
export const login = () => signInWithPopup(auth, new GoogleAuthProvider());
export const logout = () => signOut(auth);

const uid = () => auth.currentUser.uid;
const betsCol = () => collection(db, 'users', uid(), 'bets');
const betDoc = (id) => doc(db, 'users', uid(), 'bets', id);
const settingsDoc = () => doc(db, 'users', uid(), 'settings', 'main');

export function watchBets(cb, onError) {
  return onSnapshot(betsCol(), (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
  }, onError);
}

export function watchSettings(cb, onError) {
  return onSnapshot(settingsDoc(), (snap) => cb(snap.exists() ? snap.data() : {}), onError);
}

// Returns immediately: the listener shows the bet right away (local write);
// `write` resolves when the server confirms, or rejects on error.
export function addBet(bet) {
  const ref = doc(betsCol());
  const write = setDoc(ref, { ...bet, status: 'pending', createdAt: new Date().toISOString() });
  return { id: ref.id, write };
}

export const settleBet = (id, won) =>
  updateDoc(betDoc(id), { status: won ? 'won' : 'lost', settledAt: new Date().toISOString() });

export const reopenBet = (id) =>
  updateDoc(betDoc(id), { status: 'pending', settledAt: deleteField() });

export const removeBet = (id) => deleteDoc(betDoc(id));

export const saveSettings = (s) => setDoc(settingsDoc(), s, { merge: true });
