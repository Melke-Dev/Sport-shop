# የስፖርት ሱቅ — ደመና ስሪት (Vercel + Turso)

ዳታው (ምርቶች፣ ሽያጮች፣ ተጠቃሚዎች) በደመና ዳታቤዝ ውስጥ ይቀመጣል — በ browser ውስጥ አይደለም። ስለዚህ፦
- browser ቢጸዳ ወይም ስልክ ቢጠፋ ምንም አይጠፋም።
- ባለቤትና ሻጮች ከየትኛውም ስልክ/ኮምፒውተር/browser በመግባት **ተመሳሳይ ዳታ** ያያሉ (ባለቤቱ የሻጭን ሽያጭ ወዲያው ያያል)።
- ሪፖርቶች እንደ **PDF** ይቀመጣሉ።

ሁለቱም ነጻ ናቸው፦ **Vercel** (ድረ-ገጽ) + **Turso** (ዳታቤዝ፤ ነጻ እቅድ 5 GB፣ ክሬዲት ካርድ አያስፈልግም)።

## ማዋቀር (አንድ ጊዜ ብቻ፣ ~15 ደቂቃ)

### 1. ዳታቤዙን መፍጠር (Turso)
1. https://turso.tech ላይ ይመዝገቡ።
2. አዲስ **Database** ይፍጠሩ (ስም: `shop`)።
3. የዳታቤዙን **URL** (`libsql://shop-…turso.io` የሚመስል) እና **Auth Token** ይቅዱ (በዳታቤዙ ገጽ ላይ token መፍጠሪያ አለ)።
   ሰንጠረዦቹ (tables) ሲስተሙ ሲነሳ በራሱ ይፈጠራሉ — እርስዎ ምንም SQL መጻፍ አያስፈልግም።

### 2. ፋይሎቹን GitHub ላይ ማስቀመጥ
1. github.com ላይ አዲስ repository ይፍጠሩ።
2. የዚህን ዚፕ **ውስጥ ያሉትን ፋይሎች** ይጫኑ። **`index.html`፣ `api`፣ `lib`፣ `js`፣ `css`፣ `package.json`፣ `vercel.json` በ repository የመጀመሪያ ገጽ ላይ በቀጥታ መታየት አለባቸው** (በሌላ ፎልደር ውስጥ መሆን የለባቸውም)።

### 3. Vercel ላይ ማስቀመጥ
1. vercel.com ላይ በ GitHub ይግቡ → **Add New → Project** → repository ይምረጡ።
2. **Deploy** ከመጫንዎ በፊት **Environment Variables** ውስጥ እነዚህን ያስገቡ፦

| ስም | እሴት |
|---|---|
| `TURSO_DATABASE_URL` | ከ Turso የቀዱት URL |
| `TURSO_AUTH_TOKEN` | ከ Turso የቀዱት token |
| `AUTH_SECRET` | ረጅም ሚስጥራዊ ቃል (ቢያንስ 16 ፊደል፣ ለምሳሌ ብዙ የተደባለቁ ፊደላት/ቁጥሮች) — ለማንም አያጋሩ |
| `SETUP_CODE` | የመጀመሪያውን የባለቤት መለያ ለመፍጠር የሚጠየቅ የራስዎ ኮድ (ቃል ይምረጡ) |
| `TZ_OFFSET_MIN` | (አማራጭ) ነባሪ 180 = ኢትዮጵያ |

3. **Deploy** ይጫኑ። (Environment Variables ከ deploy በኋላ ካስገቡ → **Deployments → ⋯ → Redeploy** ያድርጉ፤ አለበለዚያ አይነበቡም።)
4. `https://የእርስዎ-ስም.vercel.app` ይክፈቱ → «የመጀመሪያ ቅንብር» → የሱቅ ስም፣ ስምዎ፣ የተጠቃሚ ስም፣ የይለፍ ቃል እና `SETUP_CODE` ያስገቡ። ይህ የባለቤት መለያዎ ነው።

## አጠቃቀም
- **ባለቤት፦** ምርቶች ያስገባል፣ ሻጮችን በ «ተጠቃሚዎች» ይፈጥራል፣ ሽያጭ ይመዘግባል፣ ሁሉንም ሪፖርት (ዕለታዊ/ሳምንታዊ/ወርሃዊ/አመታዊ) ያያል።
- **ሻጭ፦** በራሱ የተጠቃሚ ስም/የይለፍ ቃል ከማንኛውም መሳሪያ ይገባል፤ ሽያጭ ይመዘግባል፣ የራሱን የዛሬ ሽያጭ ያያል፤ የግዢ ዋጋና ትርፍ አያይም።
- **PDF፦** «ሪፖርቶች» (ባለቤት) ወይም «የሽያጭ ታሪክ» / «የዛሬ ሽያጬ» ገጽ ላይ **📄 PDF ሪፖርት** → ቅድመ እይታ ይታያል → **PDF አውርድ** → በሚከፈተው መስኮት መድረሻ ላይ **«Save as PDF»** ይምረጡ → Save።
  (ስልክ ላይ፦ Chrome → «Save as PDF» / iPhone → ማጋሪያው ላይ «Save to Files»።)

## ማወቅ ያለብዎት
- ዲዛይኑ ለስልክ፣ ለታብሌትና ለኮምፒውተር ራሱን ያስተካክላል። ፊደላት (Big Shoulders፣ Figtree፣ Noto Sans Ethiopic) ከ Google Fonts ይጫናሉ — ኢንተርኔት ከሌለ ነባሪ ፊደል ይታያል።
- ዳታው በ Turso ላይ ነው። ባለቤቱ ወርሃዊ PDF ሪፖርቶችን ማስቀመጡ ተጨማሪ መዝገብ ይሆናል።
- ነጻ እቅዶች ጥቅም ላይ ካልዋሉ ለጥቂት ጊዜ ቆይተው ሲከፈቱ የመጀመሪያው ጥያቄ 1–3 ሰከንድ ሊዘገይ ይችላል።
- የነጻ እቅዶች ደንብ ሊቀየር ይችላል (Turso፣ Vercel) — የአሁኑን ደንብ በድረ-ገጾቻቸው ያረጋግጡ።
- የይለፍ ቃሎች በ scrypt ተመስጥረው ይቀመጣሉ፤ 5 ጊዜ የተሳሳተ መግቢያ ለ15 ደቂቃ ያግዳል።

## ችግር ሲያጋጥም
- **404 NOT_FOUND፦** `index.html` በ repository ዋና ደረጃ ላይ የለም → ፋይሎቹን ወደ ዋናው ደረጃ ያንቀሳቅሱ (ወይም Vercel → Settings → General → **Root Directory** ያስተካክሉ)።
- **«AUTH_SECRET አልተቀመጠም» / «ዳታቤዝ አልተገናኘም»፦** Environment Variables ጎድለዋል → ያስገቡ እና **Redeploy** ያድርጉ።
- **ስልክ ላይ ይለፍ ቃል ረስተዋል፦** ባለቤቱ «ተጠቃሚዎች» → «አርም» ላይ አዲስ የይለፍ ቃል ያስቀምጥለታል።

## በራስ ኮምፒውተር ለመሞከር (አማራጭ፣ Node.js 22+)
```
node dev.js        → http://localhost:3000   (ዳታ በ dev-data.db ፋይል ውስጥ፤ Turso አያስፈልግም)
```

## ፋይሎች
```
index.html · css/ · js/        ← የሚታየው ገጽ (js/pdf.js = PDF ሪፖርት)
api/rpc.js                     ← Vercel function (ሁሉም ጥያቄዎች በዚህ ያልፋሉ)
lib/app.js                     ← ሎጂክ እና ዳታቤዝ ትዕዛዞች
lib/db.js                      ← Turso ማገናኛ (ለሙከራ: Node SQLite)
package.json · vercel.json
```
