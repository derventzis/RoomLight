# RoomLight

Προετοιμασία φωτογραφιών ακινήτων.

## Εκτέλεση (Windows και macOS)
1. Εγκατάστησε το Node.js (έκδοση LTS, 22 ή νεότερη) από το nodejs.org.
2. Αποσυμπίεσε τον φάκελο και άνοιξε τερματικό μέσα σε αυτόν.
3. Την πρώτη φορά: `npm install`
4. Κάθε φορά: `npm start`

Η πρώτη εκτέλεση χρειάζεται internet, για να κατέβει το Electron.

## Έτοιμα αρχεία από το GitHub
Κάθε push στο `main` χτίζει την εφαρμογή για Windows και macOS (Actions → Build → Artifacts, για 7 ημέρες):
- `RoomLight-Windows`: `RoomLight.exe`, χωρίς εγκατάσταση
- `RoomLight-macOS-Apple-Silicon`: Mac με επεξεργαστή M1 ή νεότερο
- `RoomLight-macOS-Intel`: παλαιότερα Mac με Intel

Χειροκίνητα: Actions → Build → Run workflow.

## Build για macOS
Γίνεται πάνω σε Mac (όχι από Windows).
1. Node.js 22 ή νεότερο από το nodejs.org.
2. Στον φάκελο του project: `npm install`
3. `npm run dist:mac`
4. Το `.dmg` βρίσκεται στον φάκελο `release/`. Φτιάχνεται για τον επεξεργαστή του Mac που κάνει το build
   (Apple Silicon ή Intel). Αν χρειαστεί και ο άλλος τύπος, θέλει ξεχωριστή ρύθμιση.

Η εφαρμογή δεν έχει υπογραφή Apple. Σε άλλον υπολογιστή το macOS θα τη μπλοκάρει στο πρώτο άνοιγμα:
Ρυθμίσεις συστήματος → Απόρρητο και ασφάλεια → «Άνοιγμα οπωσδήποτε».

## Πρόοδος
- [x] 1. Αρχική οθόνη, νέο διαμέρισμα, ανέβασμα φωτογραφιών
- [x] 2. Light & Crop
- [x] 3. Blur & Remove
- [x] 4. Αρίθμηση
- [x] 5. Ρυθμίσεις και watermark
- [ ] 6. Save & Export (φάκελοι WIP και DONE)
- [ ] 7. Αρχεία εγκατάστασης
