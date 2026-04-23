import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyCanvXRdlJ00KIC6uvn_0WanbULImPAWb0",
  authDomain: "vince-kitchen-delights.firebaseapp.com",
  projectId: "vince-kitchen-delights",
  storageBucket: "vince-kitchen-delights.firebasestorage.app",
  messagingSenderId: "3370744604",
  appId: "1:3370744604:web:001f2632f29ec4212298d9",
  measurementId: "G-E07GKLHVTC"
};

// Initialize Firebase and Firestore Database
const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);