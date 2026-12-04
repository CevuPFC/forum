// Nalepi ovde Firebase konfiguraciju svog projekta:
// Firebase konzola > Project settings > Your apps > Web app > SDK setup and configuration > Config
//
// Dok je apiKey prazan, forum radi u DEMO režimu (podaci se čuvaju samo u tvom pregledaču).
// Ovaj ključ nije tajna: bezbednost obezbeđuju pravila u firestore.rules.

export const firebaseConfig = {
  apiKey: "AIzaSyAuiTkN46vvdis9WADJ3ssKR50Ei3yw4ps",
  authDomain: "forum-f8d36.firebaseapp.com",
  projectId: "forum-f8d36",
  storageBucket: "forum-f8d36.firebasestorage.app",
  messagingSenderId: "3751749610",
  appId: "1:3751749610:web:c7ab68623dbad1110e3493",
};

export const settings = {
  // true = objave može da vidi samo prijavljen učenik.
  // Ako uključiš ovo, u firestore.rules promeni "allow read: if true" u "allow read: if signedIn()"
  // za kolekcije posts i comments.
  requireLoginToRead: false,
};

// Obaveštenja na telefonu (push). Uputstvo: README.md, deo „Push obaveštenja“.
// Dok je bilo koje polje prazno, dugme za uključivanje samo objasni da push nije podešen.
export const pushConfig = {
  // Firebase konzola > Project settings > Cloud Messaging > Web Push certificates > Key pair
  vapidKey: "BFG9SMcYU6JRkawNpVpOFwHia2imX8SYc76dIEXxns9Zg4o3L2856H8IURyy0eY7da1wR5QdCxzQlsHz8KsMDsU",
  // Adresa tvog Vercel servera, npr. https://glas-push.vercel.app (bez / na kraju)
  server: "https://glas-push.vercel.app",
};
