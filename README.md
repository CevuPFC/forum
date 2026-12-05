# Glas

Glas je mesto gde mladi pokreću teme o igricama, muzici, filmovima, sportu, mimovima i svemu ostalom. Radi kao Redit: forumi po temama, objave (tekst, link ili slika), komentari u nitima, glasanje, pretraga, tamna i svetla tema i moderacija.

Sajt je običan HTML/CSS/JS bez build koraka, pa može direktno na GitHub Pages. Podaci se čuvaju u Firebase-u (Authentication + Firestore). Radi i na telefonu, sa donjom navigacijom.

## Šta Glas ima

- 10 foruma: Novosti (samo administratori), Opšte, Gaming, Muzika, Filmovi i serije, Sport, Mimovi, Pitanja i saveti, Tehnika i kod, Škola. Lista ugrađenih je u `communities.js`. Svaki prijavljen korisnik može da napravi novi forum (levo, dugme „+ Novi forum“: naziv, opis, ikonica, boja; moderatori mogu još da odrede da objavljuju samo moderatori). Forum brišu njegov autor i moderatori, a naziv, opis, ikonicu i boju menja autor (moderator menja i ugrađene forume; njih ne može da obriše, samo da preimenuje). Notifikacije: zvonce gore pokazuje broj novih kad neko komentariše tvoju objavu ili odgovori na tvoj komentar (kolekcija `users/{uid}/notifications`). Radi dok je sajt otvoren; push obaveštenja kad je sajt zatvoren ne postoje. Profilnu sliku svako menja na svom profilu (kliknuti na svoje ime gore desno > „Dodaj sliku“); slika se smanji na 128×128 i čuva u bazi, pa ne treba Firebase Storage. Moderator može da ukloni tuđu sliku sa njegovog profila. Novi forumi se čuvaju u kolekciji `forums`.
- Objave sa naslovom, tekstom i opcionim linkom. Link do slike (.jpg, .png, .gif, .webp) prikazuje se direktno u objavi.
- Komentari u nitima (odgovor na odgovor), sakrivanje niti
- Glasanje za objave i komentare, po jedan glas po članu
- Redosled: Popularno, Novo, Najbolje
- Pretraga po naslovu, tekstu i autoru
- Registracija i prijava (email + lozinka), jedinstveno korisničko ime
- Prijavljivanje neprimerenog sadržaja i stranica „Prijave“ za administratore
- Brisanje sopstvenih objava i komentara; administrator briše sve
- Tamna neon tema (podrazumevana) i svetla tema
- Igre (meni „Igre“, adresa `#/igre`): šah protiv računara (tri nivoa, sva pravila uključujući rokadu, en passant i promociju), zmijice, Block Blast i iks-oks. Rade u pregledaču bez servera; rekordi se čuvaju samo na tom uređaju (localStorage). Protiv računara ne traže nikakvu promenu u Firebase-u.
- Online partije (šah i iks-oks): na stranici „Igre“ upišeš korisničko ime prijatelja i izabereš igru. Poziv mu stiže čim otvori Glas (broj pored „Igre“ i obaveštenje), a kad prihvati, igrate u realnom vremenu. Partije su u kolekciji `matches` i vide ih samo oba igrača. Za ovo moraš da objaviš novi `firestore.rules`. Pravila baze čuvaju ko sme da menja partiju i čiji je red, a da li je potez po pravilima šaha proveravaju aplikacije igrača (ko izmeni kod u pregledaču može da vara). Ne postoji push obaveštenje: poziv i potez se vide dok je Glas otvoren.

## Izgled: Dark Matter

Glas koristi hladnu, tamnu „staklenu“ temu po uzoru na Dark Matter (Discord temu). Izgled je u dva fajla:

- `darkmatter.css`: boje, pozadina, uglovi, animacije. Učitava se posle `style.css`, pa `style.css` može da ostane netaknut.
- `customize.js`: panel **Prilagodi izgled** (ikonica sa klizačima gore desno), logo u kartici pregledača, čestice u pozadini i animacije.

Panel ima šest kartica:

- **Tema**: 6 gotovih tema (Dark Matter, Neon Glas, Aurora, Matrica, Žar, Sakura), font, veličina teksta i avatara, zbijen raspored.
- **Boje**: glavna boja (ponuđene ili bilo koja), druga boja za prelive, boja panela, boja obaveštenja, jačina sjaja.
- **Pozadina**: 7 gotovih pozadina, link do slike ili GIF-a, slika sa uređaja, zamućenje, zatamnjenje, zasićenost, pomeranje pozadine, providnost i zamućenje panela.
- **Oblik**: uglovi od potpuno oštrih do okruglih (menja sve na sajtu, i logo), oblik avatara (krug, obli kvadrat, kvadrat, šestougao), širina sajta i levog menija.
- **Animacije**: uključene ili isključene, brzina, čestice (sneg, zvezde, svici, mehurići) i njihova količina, naginjanje objava, svetlo i iskrice za kursorom, pojavljivanje objava pri skrolovanju.
- **Napredno**: kod izgleda za deljenje sa drugarima, nasumičan izgled, svoj CSS.

Podešavanja se čuvaju samo u tom pregledaču (`localStorage`, ključ `glas.dm`) i ne idu u Firebase. Ko u sistemu ima uključeno „smanji pokrete“, animacije su mu automatski ugašene.

Na računaru se levi meni (forumi i zabava) i desna kolona skroluju odvojeno od objava. Logo u ćošku, ikonica u kartici pregledača i boja trake na telefonu prate izabranu boju i uglove. Ikonice za instaliranu aplikaciju su u folderu `icons`.

Podrazumevane vrednosti menjaš u `DEFAULTS` na vrhu `customize.js`.

## Isprobaj odmah (demo režim)

Dok je `firebase-config.js` prazan, forum radi u demo režimu: podaci se čuvaju samo u tvom pregledaču. Demo nalozi:

- `admin@demo.rs` / `admin123` (administrator)
- `luka_g@demo.rs` / `demo123`

Moduli ne rade sa `file://`, pa fajl ne otvaraj dvoklikom. Pokreni ga preko Live Server-a u VS Code-u (desni klik na `index.html`, „Open with Live Server“).

## Povezivanje sa Firebase-om

1. U [Firebase konzoli](https://console.firebase.google.com) otvori svoj projekat.
2. **Authentication > Sign-in method**: uključi **Email/Password**.
3. **Firestore Database**: napravi bazu (Create database), izaberi lokaciju blizu (npr. `eur3`).
4. **Firestore Database > Rules**: obriši postojeći sadržaj, nalepi ceo `firestore.rules` i klikni **Publish**. Pravila moraš ponovo da objaviš kad god se promene (npr. posle ovog ažuriranja, zbog novih foruma). Ako menjaš ugrađene forume u `communities.js`, ažuriraj i `builtinForum()` u pravilima.
5. **Project settings > Your apps > Web app**: kopiraj `firebaseConfig` i nalepi vrednosti u `firebase-config.js`.
6. Osveži stranicu. Žuta traka „Demo režim“ nestaje.

### Prvi administrator

1. Registruj nalog na forumu (to bude tvoj nalog).
2. U Firebase konzoli: **Authentication > Users**, kopiraj **User UID** tog naloga.
3. **Firestore Database > Start collection**: ID kolekcije `admins`, ID dokumenta je taj UID, dodaj bilo koje polje (npr. `role` = `admin`).
4. Odjavi se pa se prijavi ponovo. U levom meniju pojaviće se „Prijave“, a na forumu „Novosti“ možeš da objavljuješ.

Administratore ne može da doda niko preko sajta, samo ti u konzoli.

## Slike i video

Preporučeno: **Cloudinary** (besplatan nalog, bez kartice; slike do 10 MB, video do 100 MB). Fajlovi se čuvaju kod njih, a u Firebase ide samo adresa.

1. Napravi besplatan nalog na cloudinary.com.
2. U **Dashboard** (ili Settings > API Keys) nađi **Cloud name**.
3. **Settings > Upload > Upload presets > Add upload preset**: ime npr. `glas_unsigned`, **Signing mode = Unsigned**. U **Allowed formats** možeš da upišeš `jpg,png,gif,webp,heic,mp4,mov,webm`. Sačuvaj.
4. U `uploads-config.js` upiši `cloudName` i `uploadPreset` i okači fajl na GitHub.
5. Na formi „Šta ima novo?“ dugme postaje „Dodaj fajl“ (slika, video ili audio, npr. mp3, m4a, wav; audio ima plejer u objavi). Slika se pre slanja smanji na najviše 1600 px.

Besplatan nalog ima mesečno ograničenje (oko 25 GB prostora i prenosa). Fajlove koje korisnici otpreme brišeš u Cloudinary konzoli (**Media Library**); brisanje objave na Glasu ne briše fajl tamo.

Dok `uploads-config.js` ostane prazan, Glas radi i bez Cloudinary-ja: slike se smanje i čuvaju u Firestore kolekciji `images` (oko 100–250 KB po slici), a video je moguć samo kao YouTube link (prikazuje se kao plejer). Profilne slike se uvek čuvaju u kolekciji `profiles`.

## Objava na GitHub Pages

1. Okači sve fajlove iz ovog foldera u GitHub repozitorijum (`index.html` mora biti u korenu).
2. **Settings > Pages**: Source = *Deploy from a branch*, branch `main`, folder `/ (root)`.
3. U Firebase konzoli: **Authentication > Settings > Authorized domains** dodaj `tvojeime.github.io`. Bez ovoga prijava na objavljenom sajtu ne radi.

Firebase `apiKey` u `firebase-config.js` nije tajna i sme da bude javan. Zaštitu daju pravila u `firestore.rules`.

## Moderacija i privatnost

Ovo je forum za maloletne učenike, pa razmisli o ovome pre otvaranja:

- Pošalji pravila foruma učenicima i nastavniku koji će biti moderator. Podesi bar dva administratora.
- Ako želiš da objave vide samo prijavljeni učenici, u `firebase-config.js` postavi `requireLoginToRead: true`, a u `firestore.rules` za `posts` i `comments` promeni `allow read: if true` u `allow read: if signedIn()`.
- Ako želiš da se registruju samo učenici škole, uključi proveru emaila (Firebase šalje link) ili podeli nalog preko nastavnika. Trenutno može da se registruje bilo ko ko zna adresu sajta.
- Forum ne čuva ništa osim korisničkog imena, emaila (u Firebase Authentication) i sadržaja objava.

## Poznata ograničenja

- Prikazuje se poslednjih 300 objava. Za školu je to dovoljno; za više bi trebalo dodati straničenje.
- Nema upload-a slika (Firebase Storage zahteva plaćeni plan). Slike se dodaju kao link, a pregledač svakog posetioca učitava ih direktno sa tog sajta. Zato imaj na umu koje slike linkuješ.
- Nema zaštite od spama (ograničenja učestalosti objava). Za to treba Cloud Functions ili Firebase App Check.
- Kad se obriše objava, njeni komentari ostaju u bazi, ali se više ne prikazuju.
- Ocene se čuvaju na samoj objavi i proverava ih pravilo u bazi, pa jedan nalog ne može da glasa dvaput. Ko napravi više naloga ipak može.

## Fajlovi

| Fajl | Čemu služi |
| --- | --- |
| `index.html`, `style.css` | Stranica i izgled |
| `app.js` | Ceo interfejs foruma |
| `db.js` | Veza sa Firebase-om i demo režim |
| `uploads-config.js` | Podaci za Cloudinary (slike i video) |
| `communities.js` | Lista foruma, emoji i boje |
| `games.js` | Igre: šah (interfejs), zmijice, Block Blast, iks-oks |
| `chess-engine.js` | Šahovska pravila i računar (alfa-beta pretraga) |
| `chat.js` | Četovi: spisak, privatne poruke, grupe |
| `native.js` | Veza sa Android aplikacijom (glas-app): obaveštenja i dugme Nazad |
| `seed.js` | Probne objave za demo režim |
| `firebase-config.js` | Tvoja Firebase konfiguracija |
| `firestore.rules` | Pravila baze (ko sme šta) |

## Četovi

Meni „Četovi“ (adresa `#/cet`): privatne poruke (upišeš korisničko ime) i grupe do 20 članova. Poruke se čuvaju 7 dana (`CHAT_DAYS` u `db.js`). Istekle poruke se ne prikazuju, a briše ih aplikacija čim neko od članova otvori čet (Firebase sam od sebe briše dokumente samo uz uključenu naplatu). Poruke vide samo članovi četa, a moderatori ih ne mogu čitati. Zato svaka poruka ima dugme „Prijavi“, koje u prijave šalje tekst te poruke. Za rad su potrebna najnovija pravila u `firestore.rules`.

## Prijatelji

Na profilu drugog korisnika (`#/u/<ime>`) dugme „Dodaj u prijatelje“ stavlja njegovo ime na tvoju listu (najviše 100, `FRIENDS_MAX` u `db.js`). Lista je lična: druga strana ne dobija ništa i ne mora da prihvati. Prijatelji se pojavljuju kao dugmići u Četovima (klik otvara privatnu poruku, u formi za grupu dodaje ime u polje, a u „Dodaj člana“ upisuje ime) i u Igrama (klik odmah šalje poziv za izabranu igru). Čuvaju se u `users/{uid}/friends`, a za to je potreban novi blok u `firestore.rules`.

## Tabela rezultata

Zmijice i Block Blast imaju tabelu deset najboljih rezultata (`scores/{igra}/players/{ime}`). Svako ima jedan unos po igri i rezultat može samo da raste. Rezultat računa aplikacija u pregledaču, pa ga ko hoće može lažirati preko konzole; zato moderator na tabeli ima dugme „Ukloni“. Rekord koji već postoji na uređaju upisuje se u tabelu čim se prijavljen korisnik otvori igru.

## Pretraga korisnika

Strana „Ljudi“ (`#/ljudi`) traži korisnike po početku imena (najmanje 2 slova) u kolekciji `usernames`. Polje `name` u tom dokumentu čuva ispravno pisanje imena. Stariji nalozi ga dobijaju sami, jednom po uređaju, čim se prijave sa novom verzijom (zato moraju da budu objavljena najnovija pravila).

## Potvrda email adrese (obavezna)

Pri registraciji Firebase šalje mejl sa linkom, a nepotvrđeni nalozi vide traku „Potvrdi email adresu“ sa dugmadima „Pošalji ponovo“ i „Potvrdio sam“. Dok adresa nije potvrđena, nalog može samo da čita: ne može da objavljuje, komentariše, glasa, piše poruke, zove u igru, pravi forume ni upisuje rezultate. To proveravaju i aplikacija i pravila (funkcija `emailOk()` u `firestore.rules`). Poruka može da završi u spamu. Dugme „Potvrdio sam“ osvežava i dozvolu na serveru, pa pisanje proradi odmah, bez nove prijave. Potvrda dokazuje da korisnik ima pristup adresi, a ne da je učenik. Mejl sa linkom se šalje na svaku adresu uneta pri registraciji, to se ne može izbeći. Da bi se potvrda isključila, u `emailOk()` stavi `return true;`.

## Blokiranje

Na profilu (i u privatnoj poruci) dugme „Blokiraj“ stavlja korisnika na tvoju listu (`users/{uid}/blocks`, najviše 200). Pravila sprečavaju blokiranog da ti pošalje poruku, otvori čet, doda te u grupu ili te pozove u igru. Kod tebe se skrivaju njegove objave, komentari i poruke, a čet sa njim nestaje iz spiska. Blokiranog možeš da odblokiraš na dnu strane Četovi ili na njegovom profilu. Blokirani korisnik dobija poruku da „te je možda blokirao“.

## Izmena objave

Autor na svojoj objavi ima dugme „Izmeni“ (naslov, tekst, link). Forum i slika ostaju isti, a pored objave piše „izmenjeno“.

## @spominjanje, nivoi i Pitanje dana

- **@spominjanje:** napiši `@ime` u objavi ili komentaru. Ime postaje link na profil, a ta osoba dobija notifikaciju u zvoncetu, i na telefon ako je uključila push.
- **Nivoi i bedževi:** na profilu se vidi nivo (od 🌱 Novajlija do 👑 Glas Glasa), traka napretka i bedževi. XP se računa ovako: tema 10, komentar 3, svaki glas na tvojim objavama 2. Ništa se posebno ne upisuje u bazu, sve se računa iz objava i komentara.
- **Pitanje dana:** na vrhu „Sve objave“ svaki dan je novo pitanje (lista je u `app.js`, konstanta `QOTD`, možeš da dopišeš svoja). Svako ima jedan odgovor dnevno i može da ga izmeni. Odgovori se čuvaju u `qotd/{dan}/answers`, a briše ih autor ili moderator. Administrator može da postavi današnje pitanje sam (dugme „✏️ Postavi pitanje“ na kartici, 🎲 bira nasumično iz liste); ako ga ne postavi, ostaje automatsko. U ponoć adminima stiže push podsetnik (vidi glas-push README).

Posle ove verzije objavi nova `firestore.rules` (dodati su `mention` i `qotd`). Ako koristiš push, ponovo otpremi i `glas-push` jer sada šalje i spominjanja.

## Push obaveštenja na telefonu (besplatno)

Obaveštenja stižu i kad je Glas zatvoren: za novu poruku u četu, za igru (poziv, prihvaćen poziv, tvoj potez) i za komentar ili odgovor na tvoju objavu. Svako ih uključuje sam: zvonce → **📱 Obaveštenja na telefonu**, i tu bira šta želi.

Kako radi: Glas pošalje malom serveru na Vercel-u samo ID onoga što se desilo. Server proveri u bazi da je to stvarno uradio prijavljeni korisnik, napravi tekst i pošalje ga preko Firebase Cloud Messaging-a. Firebase ostaje na besplatnom Spark planu, a Vercel Hobby je besplatan i ne traži karticu. Kod servera je u posebnom folderu **glas-push** (vidi njegov README).

Podešavanje u kratkim crtama:
1. Firebase konzola → Project settings → Cloud Messaging → Web Push certificates → **Generate key pair**. Ključ upiši u `pushConfig.vapidKey` u `firebase-config.js`.
2. Project settings → Service accounts → **Generate new private key**. Taj JSON je tajna: ide samo na Vercel, nikad na GitHub.
3. Postavi glas-push na Vercel sa promenljivama `FIREBASE_SERVICE_ACCOUNT` (ceo JSON) i `ALLOWED_ORIGIN` (`https://cevupfc.github.io`).
4. Adresu servera (npr. `https://glas-push.vercel.app`) upiši u `pushConfig.server`.
5. Objavi nova `firestore.rules` (dodata je kolekcija `push`).

Ograničenja: na iPhone-u obaveštenja rade samo kad je Glas dodat na početni ekran (iOS 16.4+). Vercel Hobby je za nekomercijalne projekte.

## Instalacija kao aplikacija (PWA i APK)

Sajt ima `manifest.json`, `sw.js` i ikonice u folderu `icons/`, pa može da se instalira kao aplikacija.

- **Bez APK-a:** na telefonu otvori sajt u Chrome-u, tri tačke > „Instaliraj aplikaciju“ (ili „Dodaj na početni ekran“).
- **Prava Android aplikacija (preporučeno):** repo `glas-app` (Capacitor). GitHub sam pravi APK, a obaveštenja su prava Android obaveštenja. Uputstvo je u README.md tog repo-a. Za to na sajtu služi `native.js`: kad je Glas otvoren u aplikaciji, uzima token od telefona umesto od pregledača i podešava dugme Nazad. U pregledaču ne radi ništa. Na Android pregledaču, u prozoru „Obaveštenja na telefonu“ stoji link za preuzimanje aplikacije.
- **APK preko PWABuilder-a (stariji način):** otvori pwabuilder.com, unesi adresu sajta (npr. `https://cevupfc.github.io/forum/`), klikni Start pa Package for stores > Android. Skini zip, u njemu je `.apk` (za instalaciju direktno na telefon) i `.aab` (za Play Store). Sačuvaj ključ za potpisivanje (`signing.keystore` i lozinke) jer ti treba za svako ažuriranje APK-a.
- Aplikacija je uvek isti sajt: kad otpremiš nove fajlove na GitHub, vidi se nova verzija bez ponovne instalacije APK-a.
- Ako je sajt u podfolderu (`/forum/`), APK će iznad aplikacije pokazati Chrome traku. Da nestane, sajt mora da bude na korenu domena (repozitorijum `cevupfc.github.io` ili sopstveni domen) i da se u koren stavi fajl `.well-known/assetlinks.json` koji PWABuilder generiše.
