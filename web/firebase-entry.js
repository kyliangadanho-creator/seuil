/* Seuil — ce que le site utilise du SDK Firebase (comptes + base de données, version légère).
 * Assemblé en un seul fichier par tools/build.js ; rien d'autre du SDK n'est embarqué.
 */
import { initializeApp } from 'firebase/app';
import {
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
  reload,
  deleteUser,
  reauthenticateWithCredential,
  updatePassword,
  EmailAuthProvider,
  connectAuthEmulator,
  getIdToken,
  getIdTokenResult,
} from 'firebase/auth';
import { initializeFirestore, connectFirestoreEmulator, doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, FieldPath, setLogLevel } from 'firebase/firestore/lite';

window.SeuilFirebase = {
  app: { initializeApp },
  auth: {
    initializeAuth,
    indexedDBLocalPersistence,
    browserLocalPersistence,
    onAuthStateChanged,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    sendEmailVerification,
    sendPasswordResetEmail,
    signOut,
    reload,
    deleteUser,
    reauthenticateWithCredential,
    updatePassword,
    EmailAuthProvider,
    connectAuthEmulator,
    getIdToken,
    getIdTokenResult,
  },
  fs: { initializeFirestore, connectFirestoreEmulator, doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, FieldPath, setLogLevel },
};
