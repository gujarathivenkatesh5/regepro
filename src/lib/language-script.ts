// Single declarative Language Registry: display names, script rules, clusivity,
// honorifics, pronunciation tips, and deterministic script repair for every language.
// Stored language IDs never change; adding a new language requires only one registry entry.

export type Script =
  | "latin"
  | "devanagari"
  | "bengali"
  | "gurmukhi"
  | "gujarati"
  | "odia"
  | "tamil"
  | "telugu"
  | "kannada"
  | "malayalam"
  | "sinhala"
  | "arabic"
  | "cyrillic"
  | "thai"
  | "japanese"
  | "korean"
  | "cjk";

/** Start of each Indic Unicode block; every block shares Devanagari's layout. */
const BLOCK: Record<Exclude<Script, "latin" | "sinhala" | "arabic" | "cyrillic" | "thai" | "japanese" | "korean" | "cjk">, number> = {
  devanagari: 0x900, bengali: 0x980, gurmukhi: 0xa00, gujarati: 0xa80, odia: 0xb00,
  tamil: 0xb80, telugu: 0xc00, kannada: 0xc80, malayalam: 0xd00,
};

const SCRIPT_NAME: Record<Script, string> = {
  latin: "English (Latin)", devanagari: "Devanagari", bengali: "Bengali", gurmukhi: "Gurmukhi",
  gujarati: "Gujarati", odia: "Odia", tamil: "Tamil", telugu: "Telugu", kannada: "Kannada",
  malayalam: "Malayalam", sinhala: "Sinhala", arabic: "Arabic/Nastaliq",
  cyrillic: "Cyrillic", thai: "Thai", japanese: "Japanese", korean: "Hangul (Korean)", cjk: "Chinese (Han)",
};

export type LanguageSpec = {
  id: string;
  script: Script;
  regionStyle: "indian" | "global";
  romanLabel?: string;
  mixedLabel?: string;
  /** Exclusive first-person plural ("we/our" without the reader) for personal experience/bookings. */
  exclusiveWe?: string;
  /** Inclusive first-person plural ("we/our" including the reader) for general/reader-shared lines only. */
  inclusiveWe?: string;
  /** Respectful post-name honorifics used alone (never stacked with Mr./Ms./Mrs.). */
  honorifics?: string;
  /** Formal/textbook/newsreader words to avoid in everyday spoken reviews. */
  avoidTextbookWords?: string;
  /** Contrastive "but" word that must NOT be used in purely positive praise. */
  contrastWord?: string;
  romanExample?: string;
  /** Pronunciation, grammar, and verb rules used for both native-script and Roman/mixed drafts. */
  grammarTip: string;
};

/** Single source of truth for all supported Indic base languages. */
export const LANGUAGE_REGISTRY: Record<string, LanguageSpec> = {
  Telugu: {
    id: "Telugu",
    script: "telugu",
    regionStyle: "indian",
    romanLabel: "Tenglish (Telugu in English Letters)",
    mixedLabel: "Telugu + English mix (English Letters)",
    exclusiveWe: "'memu'/'maa'/'maaku'",
    inclusiveWe: "'manam'/'mana'/'manaku'",
    honorifics: "garu",
    avoidTextbookWords: "'mariyu' (use 'and'/'inka'), 'vivaham' (use 'wedding'/'pelli'), 'prarambham' (use 'start'), 'pramukhamaina' (use 'important'/'main'), 'sambandhinchina' (use simple everyday phrasing), 'adbhutamaina' (use 'chala bagundi')",
    contrastWord: "'kani'",
    grammarTip: "Use everyday spoken Telugu (NOT newsreader/textbook words): NEVER write 'mariyu' (use 'and' or 'inka'), 'vivaham' (use 'wedding'/'pelli'), 'prarambham', or 'pramukhamaina'. Keep ONE exact first-person singular OR exclusive plural set from the first word to the last — singular: 'nenu'/'naa'/'naaku' + '-nu' verbs ('book chesanu', 'chesukunnanu', 'chestanu'); exclusive plural: 'memu'/'maa'/'maaku' + '-mu' verbs ('book chesamu', 'chesukunnamu', 'ayyamu', 'chestamu'). NEVER mix 'manam' with 'memu', 'naa'/'nenu' with 'memu', OR 'maa/memu' with singular 'chestanu'/'chesukunnanu'! NEVER use inclusive 'manam'/'mana'/'manaku' for personal actions the reader didn't join — use 'manam' ONLY for general reader-shared lines (e.g. 'manam nammakanga choose chesukovachu'). Never write melodramatic words like 'dhairyam isthu' (use simple 'support chesaru' or 'calm ga chusukunnaru' only when supported). Match non-human nouns with non-human verbs ('items/products/dishes/reports/photos/videos vachayi/bagundi', NEVER 'ocharu'/'vacharu' or 'bagunnaru'!). NEVER use 'kani' (but) between two positive clauses! Match 'garu' with 'ayana' (he), 'aavida' (she), or 'vaaru/vaari' (they/their) — never misspelled forms like 'athana', and NEVER stack double honorifics like 'Mr. X garu' (use 'X garu' alone). Keep full accurate spellings ('anipinchindi' not 'ani pinchindi', 'andariki' not 'andarki', 'rendintini' not 'renduti', 'chesukunnanu' not 'chesukunanu', 'panulu' not 'panlu', 'pettaru' not 'petru', 'vachindi/vachayi' not 'ochindi/ocharu', 'taggattu ga' not 'taggattu varaku', 'undi andi' not 'unna andi'). NEVER write SMS shorthand like 'crt', 'plz', 'thx'. Say 'vellanu'/'vellamu' ONLY for physical visits — never 'book chesina X kosam ikkadiki vellanu'.",
  },
  Hindi: {
    id: "Hindi",
    script: "devanagari",
    regionStyle: "indian",
    romanLabel: "Hinglish (Hindi in English Letters)",
    mixedLabel: "Hindi + English mix (English Letters)",
    honorifics: "ji",
    avoidTextbookWords: "'evam'/'tatha' (use 'aur'/'and'), 'kintu'/'parantu' (use 'lekin' ONLY for a real contrast), 'atyant' (use 'bahut'), 'prasann' (use 'khush'), 'kripaya', 'bhavya'",
    contrastWord: "'lekin'/'par'/'magar'",
    romanExample: "Service kaafi smooth rahi aur staff ne har baat clearly samjhayi. Time par sab kaam complete hua, bilkul tension nahi hui. Jo log bharosemand kaam dhoondh rahe hain, unke liye yeh achha option hai.",
    grammarTip: "Use everyday spoken Hindi (NOT stiff textbook/newsreader Hindi): avoid 'evam', 'tatha', 'kintu', 'parantu', 'atyant', and 'prasann'. Match respectful 'ji' with 'unhone'/'unki'/'unka'/'unke' and plural verbs (never 'woh ne' or broken gender agreement), and NEVER write 'Mr. X ji' (use 'X ji' alone). Keep ONE consistent first-person voice: singular ('main'/'mera'/'mujhe' + 'kiya/lagta hai') OR plural ('hum'/'humara'/'humein' + 'kiye/lagta hai/karenge') — never switch mid-sentence. Match verb to business type ('book kiya', 'order kiya', 'khareeda', 'kaam karwaya'; 'gaye' only for physical visits). NEVER put 'lekin'/'par' between two positive points. Check exact matras/nukta in Devanagari and proper everyday spellings in Hinglish.",
  },
  Tamil: {
    id: "Tamil",
    script: "tamil",
    regionStyle: "indian",
    romanLabel: "Tanglish (Tamil in English Letters)",
    mixedLabel: "Tamil + English mix (English Letters)",
    exclusiveWe: "'naanga'/'enga'",
    inclusiveWe: "'naama'/'namma'",
    honorifics: "avargal",
    avoidTextbookWords: "'matrum' (use 'and'/'um'), 'enave'/'aagave', 'migavum' (use 'romba'), 'melum'",
    contrastWord: "'aanaa'/'aanaal'",
    romanExample: "Service romba nalla irundhuchu. Staff ellarum friendly-a pesinanga, time-ku ellam mudichanga. Indha madhiri service theduraavangalukku kandippa useful-a irukkum.",
    grammarTip: "Use everyday spoken Tamil (NOT formal literary/newspaper Tamil): avoid 'matrum', 'enave', 'aagave', and 'migavum' (prefer 'romba', 'nalla', 'and'/'-um'). Keep endings natural ('irundhuchu', 'pesinanga', 'pannanga', 'mudichanga', 'nalla irukku'); match 'avanga'/'avargal' for respectful reference, and NEVER stack 'Mr. X avargal'. Use singular ('naan'/'en') OR exclusive 'naanga'/'enga' for personal bookings/visits/orders (NEVER inclusive 'naama'/'namma' for actions the reader didn't join — use 'naama'/'namma' ONLY for general reader-shared lines). NEVER put 'aanaa'/'aanaal' between two positive sentences. Match verb to business type ('book pannom', 'order pannom', 'vaanginom'; 'ponen' only for physical visits).",
  },
  Kannada: {
    id: "Kannada",
    script: "kannada",
    regionStyle: "indian",
    romanLabel: "Kanglish (Kannada in English Letters)",
    mixedLabel: "Kannada + English mix (English Letters)",
    exclusiveWe: "'naavu'/'namma'",
    honorifics: "avaru",
    avoidTextbookWords: "'mattu' (use 'and'/'haagu' naturally), 'aadagiyoo', 'athyanta' (use 'tumba')",
    contrastWord: "'aadare'",
    romanExample: "Service tumba chennagittu, staff ellaru friendly agi maatadidru. Kelasa time ge complete aaytu, quality kooda super agittu. Idhanna bereyavarigu khandita suggest maadtini.",
    grammarTip: "Use everyday spoken Kannada (NOT rigid textbook Kannada): avoid 'mattu', 'aadagiyoo', and 'athyanta' (use 'tumba', 'and', 'kooda'). Keep natural spoken endings ('chennagittu', 'maatadidru', 'maadidru', 'aaytu', 'anustu'); match 'avaru' for respectful reference, and NEVER stack 'Mr. X avaru'. Keep ONE consistent first-person voice ('naanu'/'nanna' or 'naavu'/'namma') and verb ending. NEVER put 'aadare' (but) between two positive points. Match verb to business type ('book maadidvi', 'order maadidvi', 'thagondu'; 'hogidde' only for physical visits).",
  },
  Malayalam: {
    id: "Malayalam",
    script: "malayalam",
    regionStyle: "indian",
    romanLabel: "Manglish (Malayalam in English Letters)",
    mixedLabel: "Malayalam + English mix (English Letters)",
    exclusiveWe: "'njangal'/'njangalude'",
    inclusiveWe: "'nammal'/'nammude'",
    avoidTextbookWords: "'enniva', 'athaayathu', 'athupole thanne' repeated",
    contrastWord: "'pakshe'/'ennal'",
    romanExample: "Service valare nannayirunnu. Staff ellarum friendly aayi samsarichu, paranja samayathu thanne ellam poorthiyakki. Ee reethiyulla service venamennullavarkku theerchayayum upayogappedum.",
    grammarTip: "Use everyday spoken Malayalam (NOT stiff literary translation): avoid 'enniva' and literal English-order clauses. Keep natural endings ('nannayirunnu', 'samsarichu', 'cheythu', 'kandu', 'kitti'); match 'avar' for respectful reference, and NEVER stack double honorifics. Use singular ('njaan'/'ente') OR exclusive 'njangal'/'njangalude' for personal bookings/visits/orders (NEVER inclusive 'nammal' for actions the reader didn't join — use 'nammal'/'nammude' ONLY for general reader-shared advice). NEVER put 'pakshe' between two positive points. Match verb to business type ('book cheythu', 'order cheythu', 'vaangi'; 'poyi' only for physical visits).",
  },
  Bengali: {
    id: "Bengali",
    script: "bengali",
    regionStyle: "indian",
    avoidTextbookWords: "'ebong' overused (vary with 'aar'/'and'), 'atyanta' (use 'khub'), 'subheccha'",
    contrastWord: "'kintu'/'tobe'",
    romanExample: "Service khub bhalo chhilo. Staff-ra onek friendly bhabe kotha bolechen aar shomoy moto shob kaaj shesh korechen. Dorkar porle nischoy abar jabo ba recommend korbo.",
    grammarTip: "Use everyday spoken Bengali (Cholit Bhasha, NOT formal Sadhu Bhasha or textbook 'ebong'/'atyanta'). Keep respectful pronouns accurate ('uni'/'onar'/'tara', verbs 'korechen', 'diyechhen', 'bhalo legeche'), and NEVER stack double honorifics. Keep ONE consistent first-person voice ('ami'/'amar' or 'amra'/'amader') with matching verbs. NEVER put 'kintu' between two positive points. Match verb to business type ('book korechi', 'order korechi', 'kinechi'; 'giyechilam' only for physical visits).",
  },
  Marathi: {
    id: "Marathi",
    script: "devanagari",
    regionStyle: "indian",
    exclusiveWe: "'amhi'/'amche'",
    inclusiveWe: "'aapan'",
    avoidTextbookWords: "'parantu'/'tathapi' (use 'pan' ONLY for real contrast), 'atyanta' (use 'khup'), 'tasech'",
    contrastWord: "'pan'/'parantu'",
    romanExample: "Service khup chhaan hoti. Staff namra ani helpful hote, sagli kaame velevarch purna zali. Vishwas thevun yancha vichar karayla kahi harkat nahi.",
    grammarTip: "Use everyday spoken Marathi (NOT formal textbook words like 'parantu', 'tathapi', 'atyanta', 'tasech'). Keep respectful pronouns accurate ('tyanni'/'tyanche', verbs 'kele', 'dile', 'chhaan vatala'), and NEVER stack double honorifics. Use singular ('mi'/'majhe') OR exclusive 'amhi'/'amche' for personal bookings/visits/orders (NEVER inclusive 'aapan' for personal actions — use 'aapan' ONLY for general reader-shared advice). Check Marathi gender agreement ('hoti/hote/hota'). NEVER put 'pan' between two positive points. Match verb to business type ('book kele', 'order kele', 'ghetle'; 'gelo' only for physical visits).",
  },
  Gujarati: {
    id: "Gujarati",
    script: "gujarati",
    regionStyle: "indian",
    exclusiveWe: "'ame'/'amaru'",
    inclusiveWe: "'aapne'",
    avoidTextbookWords: "'tatha'/'evam' (use 'ane'), 'parantu' (use 'pan' ONLY for real contrast), 'atyanta' (use 'khub'/'bahu')",
    contrastWord: "'pan'/'parantu'",
    romanExample: "Service khub saras hati. Staff bahu friendly ane helpful hata, samay par badhu kaam saras rite thayu. Jarur thi refer karish.",
    grammarTip: "Use everyday spoken Gujarati (NOT textbook 'tatha'/'parantu'/'atyanta'). Keep respectful pronouns accurate ('temne'/'temnu', verbs 'karyu', 'aapyu', 'saras lagyu'), and NEVER stack double honorifics. Use singular ('hu'/'maru') OR exclusive 'ame'/'amaru' for personal bookings/visits/orders (NEVER inclusive 'aapne' for personal actions — use 'aapne' ONLY for general reader-shared advice). NEVER put 'pan' between two positive points. Match verb to business type ('book karyu', 'order karyu', 'lidhu'; 'gayo/gayi' only for physical visits).",
  },
  Punjabi: {
    id: "Punjabi",
    script: "gurmukhi",
    regionStyle: "indian",
    honorifics: "ji",
    avoidTextbookWords: "'parantu'/'kintu', 'atyant'",
    contrastWord: "'par'",
    romanExample: "Service bahut vadiya si. Staff ne pyar naal sab samjhaya te time te kaam poora kita. Zaroor recommend karanga.",
    grammarTip: "Use everyday spoken Punjabi (accurate Gurmukhi matras/bindi/tippi/adhak when in native script). Keep respectful pronouns accurate ('uhna'/'unhan', verbs 'kita', 'ditta', 'vadiya lagga'), and NEVER stack 'Mr. X ji'. Keep ONE consistent first-person voice ('main'/'mera' or 'assi'/'sada') and verb ending. NEVER put 'par' between two positive points. Match verb to business type ('book kita', 'order kita', 'kharidya'; 'gaya/gayi' only for physical visits).",
  },
  Odia: {
    id: "Odia",
    script: "odia",
    regionStyle: "indian",
    avoidTextbookWords: "'ebam'/'tatha' overused (use 'au'), 'kintu'/'parantu'",
    contrastWord: "'kintu'",
    romanExample: "Service bahut bhala thila. Staff bahut friendly au helpful thile, samayare sabu kaama sarigala. Nischaya recommend karibi.",
    grammarTip: "Use everyday spoken Odia with accurate Odia script vowel marks and matras (never confuse with Bengali letters). Keep respectful pronouns accurate ('se'/'tankara', verbs 'kale', 'dele', 'bhala lagila'), and NEVER stack double honorifics. Keep ONE consistent first-person voice ('mu'/'mora' or 'ame'/'amara'). NEVER put 'kintu' between two positive points. Match verb to business type ('book kali', 'order kali', 'kinili'; 'jaithili' only for physical visits).",
  },
  Assamese: {
    id: "Assamese",
    script: "bengali",
    regionStyle: "indian",
    avoidTextbookWords: "'aru' is natural (never Bengali 'ebong'/'o' filler), 'kintu' in positive praise",
    contrastWord: "'kintu'",
    romanExample: "Service bahut bhal asil. Staff bahut friendly aru helpful asil, homoyote kamto xex hoise. Nischoy recommend korim.",
    grammarTip: "Use genuine everyday Assamese — use Assamese letterforms (ৰ and ৱ, NOT Bengali র!) and natural Assamese words ('bhal', 'asil', 'aru', 'korile', 'homoyote') — NEVER drift into Bengali vocabulary ('chhilo', 'korbo', 'bhalo')! Keep respectful pronouns accurate ('teon'/'teor'), NEVER stack double honorifics, keep ONE consistent first-person voice ('moi'/'mor' or 'ami'/'amar'), and NEVER put 'kintu' between two positive points. Match verb to business type ('book korilu', 'order korilu', 'kinilu'; 'goisilu' only for physical visits).",
  },
  Urdu: {
    id: "Urdu",
    script: "arabic",
    regionStyle: "indian",
    honorifics: "sahab/ji",
    avoidTextbookWords: "overly poetic/Persianized words nobody uses in daily reviews",
    contrastWord: "'lekin'/'magar'",
    romanExample: "Service bahut achhi thi aur staff kaafi friendly aur madadgar tha. Waqt par saara kaam mukammal hua. Zaroor recommend karenge.",
    grammarTip: "Use everyday polite spoken Urdu (natural Nastaliq/Urdu script with proper spellings — NOT Hindi Devanagari words or overly formal literary Persian). Keep respectful pronouns accurate ('unhon'/'unke', verbs 'kiya', 'diya', 'achha laga'), NEVER stack double honorifics, keep ONE consistent first-person voice ('main'/'mera' or 'hum'/'hamara'), and NEVER put 'lekin'/'magar' between two positive points. Match verb to business type ('book kiya', 'order kiya', 'kharida'; 'gaye' only for physical visits).",
  },
  Konkani: {
    id: "Konkani",
    script: "devanagari",
    regionStyle: "indian",
    avoidTextbookWords: "pure Marathi/Hindi drift — keep genuine Konkani verbs and postpositions",
    contrastWord: "'pun'/'matr'",
    grammarTip: "Use genuine everyday spoken Konkani in Devanagari script (do NOT slip into standard Marathi or Hindi sentences!). Keep endings, gender agreement, and respectful pronouns natural. Use ONE consistent first-person voice ('hanv'/'mhaje' or 'amhi'/'amche'), NEVER stack double honorifics, NEVER use 'pun' between two positive points, and match the action verb to the business delivery mode.",
  },
  Sanskrit: {
    id: "Sanskrit",
    script: "devanagari",
    regionStyle: "indian",
    grammarTip: "Use clear, simple, grammatically correct Sanskrit in Devanagari with proper vibhakti, lakara verb conjugation, gender/number agreement, and sandhi — avoid clumsy English word-order translations or invented compounds. Keep ONE consistent first-person voice ('aham'/'mama' or 'vayam'/'asmakam'), match the verb to the business delivery mode, and keep sentences short and readable.",
  },
  Nepali: {
    id: "Nepali",
    script: "devanagari",
    regionStyle: "indian",
    honorifics: "ji",
    avoidTextbookWords: "Hindi verb drift (use Nepali 'garnubhayo', 'ramro', 'thiyo', NOT Hindi 'kiya'/'achha'/'tha')",
    contrastWord: "'tara'",
    grammarTip: "Use genuine everyday spoken Nepali in Devanagari script (do NOT drift into Hindi words like 'achha', 'bahut', 'tha', 'kiya' — use 'ramro', 'dherai', 'thiyo', 'garnubhayo'!). Match respectful honorifics ('uhã'/'wahan'), NEVER stack 'Mr. X ji', keep ONE consistent first-person voice ('ma'/'mero' or 'hami'/'hamro'), NEVER use 'tara' between two positive points, and match the verb to the business type ('book gare', 'order gare', 'kine'; 'gaye' only for physical visits).",
  },
  // ---------- Worldwide languages (same spoken-register, pronoun & diversity standards as India) ----------
  Spanish: {
    id: "Spanish",
    script: "latin",
    regionStyle: "global",
    honorifics: "Sr./Sra.",
    avoidTextbookWords: "'sin embargo'/'además'/'por consiguiente'/'en conclusión' (use 'y'/'también'/plain direct sentences)",
    contrastWord: "'pero'/'sin embargo'",
    grammarTip: "Write natural everyday spoken Spanish with correct accents (á, é, í, ó, ú, ñ) and neutral tone (not stiff translated English). Keep address form consistent (usted/tú) and ONE first-person voice ('yo'/'mi' or 'nosotros'/'nuestro') — avoid starting sentence 1 with 'Mi experiencia' or 'Fui a'. Match verb to delivery mode ('reservé/contraté', 'pedí', 'compré'; 'fui/visité' only for in-person visits).",
  },
  French: {
    id: "French",
    script: "latin",
    regionStyle: "global",
    honorifics: "M./Mme",
    avoidTextbookWords: "'cependant'/'néanmoins'/'par ailleurs'/'en somme'/'hautement recommandé' (use simple everyday French)",
    contrastWord: "'mais'/'cependant'",
    grammarTip: "Write natural everyday spoken French with accurate accents (é, è, ê, ç, à, ù). Keep polite register consistent (vous/on/je) and avoid stiff corporate prose or repeating 'Mon expérience' / 'J'ai visité' as sentence 1. Match verb to delivery mode ('réservé', 'commandé', 'acheté'; 'allé/passé' only for in-person visits).",
  },
  German: {
    id: "German",
    script: "latin",
    regionStyle: "global",
    honorifics: "Herr/Frau",
    avoidTextbookWords: "'darüber hinaus'/'zudem'/'nichtsdestotrotz'/'äußerst empfehlenswert' (use plain everyday German)",
    contrastWord: "'aber'/'jedoch'",
    grammarTip: "Write natural everyday spoken German with proper noun capitalization and umlauts (ä, ö, ü, ß). Keep 'ich'/'wir' and polite 'Sie' consistent — never force 'Meine Erfahrung' or 'Ich war bei' to open sentence 1. Match verb to delivery mode ('gebucht', 'bestellt', 'gekauft'; 'besucht' only for in-person visits).",
  },
  Portuguese: {
    id: "Portuguese",
    script: "latin",
    regionStyle: "global",
    honorifics: "Sr./Sra.",
    avoidTextbookWords: "'outrossim'/'contudo'/'além disso'/'em suma' (use natural everyday Portuguese)",
    contrastWord: "'mas'/'contudo'",
    grammarTip: "Write natural everyday spoken Portuguese with accurate diacritics (ã, õ, ç, é, ê, ó). Keep ONE consistent voice ('eu'/'meu' or 'nós'/'nosso') — avoid opening with 'Minha experiência' or 'Visitei'. Match verb to delivery mode ('agendei/contratei', 'pedi', 'comprei'; 'fui' only for in-person visits).",
  },
  Italian: {
    id: "Italian",
    script: "latin",
    regionStyle: "global",
    honorifics: "Sig./Sig.ra",
    avoidTextbookWords: "'tuttavia'/'pertanto'/'inoltre'/'altamente consigliato' (use warm everyday Italian)",
    contrastWord: "'ma'/'tuttavia'",
    grammarTip: "Write natural everyday spoken Italian with accurate accents (è, é, à, ò, ù). Keep ONE consistent voice ('io'/'noi') and gender/number agreement — avoid opening with 'La mia esperienza'. Match verb to delivery mode ('prenotato', 'ordinato', 'acquistato'; 'passato' only for in-person visits).",
  },
  Dutch: {
    id: "Dutch",
    script: "latin",
    regionStyle: "global",
    honorifics: "dhr./mevr.",
    avoidTextbookWords: "'echter'/'bovendien'/'desondanks'/'zeer aan te bevelen' (use plain everyday Dutch)",
    contrastWord: "'maar'/'echter'",
    grammarTip: "Write natural everyday spoken Dutch (not stiff English word order). Keep ONE consistent voice ('ik'/'mijn' or 'wij'/'ons') — avoid opening with 'Mijn ervaring'. Match verb to delivery mode ('geboekt', 'besteld', 'gekocht'; 'langsgeweest' only for in-person visits).",
  },
  Russian: {
    id: "Russian",
    script: "cyrillic",
    regionStyle: "global",
    avoidTextbookWords: "'тем не менее'/'более того'/'однако'/'настоятельно рекомендую' (use warm everyday Russian)",
    contrastWord: "'но'/'однако'",
    grammarTip: "Write natural everyday spoken Russian in Cyrillic script only with accurate cases and gender agreement. Keep polite 'Вы' consistent and ONE first-person voice ('я'/'мы') — avoid opening with 'Мой опыт' or 'Я посетил'. Match verb to delivery mode ('заказали', 'оформили', 'купили'; 'приходили' only for physical visits).",
  },
  Arabic: {
    id: "Arabic",
    script: "arabic",
    regionStyle: "global",
    honorifics: "أستاذ/أستاذة",
    avoidTextbookWords: "'علاوة على ذلك'/'ومع ذلك'/'بصرف النظر'/'أوصي بشدة' (use warm everyday polite Arabic)",
    contrastWord: "'لكن'/'إلا أن'",
    grammarTip: "Write natural, polite, modern everyday Arabic in Arabic script only (accessible across Gulf, Levant, and North Africa — NOT stiff classical prose or literal English translation). Keep respectful gender/number agreement accurate, use ONE consistent first-person voice ('أنا'/'نحن'), avoid opening with 'تجربتي كانت', and match the verb to the business delivery mode ('حجزت/طلبت/اشتريت').",
  },
  Turkish: {
    id: "Turkish",
    script: "latin",
    regionStyle: "global",
    honorifics: "Bey/Hanım",
    avoidTextbookWords: "'bununla birlikte'/'ayrıca'/'netice itibarıyla'/'kesinlikle tavsiye ederim' (use everyday spoken Turkish)",
    contrastWord: "'ama'/'fakat'",
    grammarTip: "Write natural everyday spoken Turkish with exact diacritics (ç, ğ, ı, İ, ö, ş, ü) and correct vowel harmony. Place post-name honorifics properly ('Ali Bey', 'Ayşe Hanım') — never stack 'Mr. X Bey'. Keep ONE consistent voice ('ben'/'biz') and avoid opening with 'Deneyimim'. Match verb to delivery mode ('rezervasyon yaptırdım', 'sipariş verdim', 'aldım').",
  },
  Indonesian: {
    id: "Indonesian",
    script: "latin",
    regionStyle: "global",
    exclusiveWe: "'kami'",
    inclusiveWe: "'kita'",
    honorifics: "Pak/Bu",
    avoidTextbookWords: "'akan tetapi'/'oleh karena itu'/'selain itu'/'sangat direkomendasikan' (use natural everyday Indonesian)",
    contrastWord: "'tetapi'/'namun'",
    grammarTip: "Write natural everyday spoken Bahasa Indonesia (not stiff textbook or translated English). ALWAYS use exclusive 'kami' for your own booking/order/experience — NEVER inclusive 'kita' for actions the reader did not join! Place 'Pak/Bu' naturally (never stack 'Mr. X Pak'). Avoid opening with 'Pengalaman saya'. Match verb to delivery mode ('pesan', 'booking', 'beli'; 'datang' only for physical visits).",
  },
  Malay: {
    id: "Malay",
    script: "latin",
    regionStyle: "global",
    exclusiveWe: "'kami'",
    inclusiveWe: "'kita'",
    honorifics: "Encik/Puan",
    avoidTextbookWords: "'namun demikian'/'justeru'/'di samping itu' and Indonesian slang drift (keep genuine everyday Malay)",
    contrastWord: "'tetapi'/'tapi'",
    grammarTip: "Write natural everyday spoken Bahasa Melayu (do NOT drift into Indonesian slang like 'banget'/'gak'). ALWAYS use exclusive 'kami' for your own booking/order/experience — NEVER inclusive 'kita' for actions the reader did not join! Avoid opening with 'Pengalaman saya'. Match verb to delivery mode ('tempah', 'order', 'beli'; 'datang' only for physical visits).",
  },
  Vietnamese: {
    id: "Vietnamese",
    script: "latin",
    regionStyle: "global",
    honorifics: "anh/chị",
    avoidTextbookWords: "'tuy nhiên'/'hơn nữa'/'tóm lại'/'rất khuyến khích' (use warm everyday Vietnamese)",
    contrastWord: "'nhưng'/'tuy nhiên'",
    grammarTip: "Write natural everyday spoken Vietnamese with exact tone marks (do NOT drop diacritics!). Keep respectful pronouns consistent and never guess unknown gender (use 'nhân viên'/'đội ngũ' or name). Avoid opening with 'Trải nghiệm của tôi'. Match verb to delivery mode ('đặt lịch', 'đặt món', 'mua'; 'ghé' only for physical visits).",
  },
  Thai: {
    id: "Thai",
    script: "thai",
    regionStyle: "global",
    honorifics: "คุณ",
    avoidTextbookWords: "'อย่างไรก็ตาม'/'นอกจากนี้'/'ขอแนะนำเป็นอย่างยิ่ง' (use warm everyday spoken Thai)",
    contrastWord: "'แต่'/'อย่างไรก็ตาม'",
    grammarTip: "Write natural everyday spoken Thai in Thai script only (NOT formal newsreader Thai or translated English). Use neutral polite phrasing when reviewer gender is unknown (avoid assuming ครับ/ค่ะ blindly — neutral endings or consistent polite tone). Avoid opening every draft with 'ประสบการณ์ของฉัน'. Match verb to delivery mode ('จอง', 'สั่ง', 'ซื้อ').",
  },
  Japanese: {
    id: "Japanese",
    script: "japanese",
    regionStyle: "global",
    honorifics: "さん",
    avoidTextbookWords: "'さらに'/'しかしながら'/'大変おすすめです' and stiff 'である' prose (use natural everyday です/ます)",
    contrastWord: "'しかし'/'でも'",
    grammarTip: "Write natural everyday polite Japanese (です/ます form) using standard Kanji/Hiragana/Katakana. Drop unnecessary subjects naturally — do NOT spam '私は/私たちの' at the start of sentences! Use 'さん' after staff names (never stack Mr./Ms. + さん). Match verb to delivery mode ('予約した', '注文した', '購入した'; '来店/伺った' only for physical visits).",
  },
  Korean: {
    id: "Korean",
    script: "korean",
    regionStyle: "global",
    honorifics: "님",
    avoidTextbookWords: "'게다가'/'그러나'/'강력히 추천합니다' and stiff press-release phrasing (use natural everyday 해요체)",
    contrastWord: "'하지만'/'그런데'",
    grammarTip: "Write natural everyday polite Korean (해요체 — e.g. '좋았어요', '편했어요', '잘 챙겨주셨어요') in Hangul script only. Drop unnecessary pronouns naturally — do NOT open repeatedly with '저는/저희는/제 경험은'. Use '님' respectfully after names (never stack Mr./Ms.). Match verb to delivery mode ('예약했어요', '주문했어요', '구매했어요'; '방문했어요' only for physical visits).",
  },
  "Chinese (Simplified)": {
    id: "Chinese (Simplified)",
    script: "cjk",
    regionStyle: "global",
    honorifics: "先生/女士",
    avoidTextbookWords: "'此外'/'然而'/'总而言之'/'强烈推荐' (use natural everyday Simplified Chinese)",
    contrastWord: "'但是'/'然而'",
    grammarTip: "Write natural everyday spoken Simplified Chinese (NOT literal translated English). Drop unnecessary '我/我的/我们' sentence-1 openers naturally. Never invent gender honorifics when unknown (use staff name or '工作人员/团队'). Match verb to delivery mode ('预约了', '点了', '买了'; '去了/到店' only for physical visits).",
  },
  Filipino: {
    id: "Filipino",
    script: "latin",
    regionStyle: "global",
    exclusiveWe: "'kami'",
    inclusiveWe: "'tayo'",
    honorifics: "Sir/Ma'am",
    avoidTextbookWords: "'gayunpaman'/'bukod dito'/'lubos kong inirerekomenda' (use natural everyday Filipino/Taglish)",
    contrastWord: "'pero'/'gayunpaman'",
    grammarTip: "Write natural everyday spoken Filipino/Tagalog (respectful 'po' where natural). ALWAYS use exclusive 'kami' for your own booking/order/experience — NEVER inclusive 'tayo' for actions the reader did not join! Avoid opening with 'Ang karanasan ko'. Match verb to delivery mode ('nagpa-book', 'umorder', 'bumili'; 'pumunta' only for physical visits).",
  },
  Swahili: {
    id: "Swahili",
    script: "latin",
    regionStyle: "global",
    honorifics: "Bw./Bi.",
    avoidTextbookWords: "'hata hivyo'/'zaidi ya hayo'/'napendekeza sana' (use warm everyday Kiswahili)",
    contrastWord: "'lakini'/'hata hivyo'",
    grammarTip: "Write natural everyday Kiswahili with accurate noun-class and tense agreement (not stiff literal English). Keep ONE consistent first-person voice ('mimi'/'sisi') and avoid opening with 'Uzoefu wangu'. Match verb to delivery mode ('niliweka nafasi', 'niliagiza', 'nilinunua'; 'nilitembelea' only for physical visits).",
  },
  Sinhala: {
    id: "Sinhala",
    script: "sinhala",
    regionStyle: "global",
    exclusiveWe: "'api'/'ape' (personal experience)",
    honorifics: "mahatha/mahathmiya",
    avoidTextbookWords: "'namuth'/'ese namuth'/'ithamath' and stiff formal written Sinhala (prefer warm everyday spoken Sinhala)",
    contrastWord: "'namuth'/'හැබැයි'",
    grammarTip: "Write natural everyday spoken Sinhala in Sinhala script only with accurate vowel signs and conjunct letters (NOT stiff literary written Sinhala or literal English translation). Keep respectful phrasing natural without stacking Mr./Ms. honorifics, keep ONE consistent first-person voice ('mama'/'mage' or 'api'/'ape'), avoid opening with 'මගේ අත්දැකීම', and match the action verb to the business delivery mode.",
  },
};

const LABELS: Record<string, string> = {};
for (const spec of Object.values(LANGUAGE_REGISTRY)) {
  if (spec.romanLabel) LABELS[`${spec.id} (Roman script)`] = spec.romanLabel;
  if (spec.mixedLabel) LABELS[`${spec.id} + English`] = spec.mixedLabel;
}
LABELS["Hinglish (Hindi + English)"] = "Hindi + English mix (English Letters)";
LABELS["Tanglish (Tamil + English)"] = "Tamil + English mix (English Letters)";

const NATIVE_NAMES: Record<string, string> = {
  Telugu: "తెలుగు",
  Hindi: "हिन्दी",
  Tamil: "தமிழ்",
  Kannada: "ಕನ್ನಡ",
  Malayalam: "മലയാളം",
  Bengali: "বাংলা",
  Marathi: "मराठी",
  Gujarati: "ગુજરાતી",
  Punjabi: "ਪੰਜਾਬੀ",
  Odia: "ଓଡ଼ିଆ",
  Assamese: "অসমীয়া",
  Urdu: "اردو",
  Konkani: "कोंकणी",
  Sanskrit: "संस्कृतम्",
  Nepali: "नेपाली",
  Arabic: "العربية",
  Russian: "Русский",
  Japanese: "日本語",
  Korean: "한국어",
  "Chinese (Simplified)": "简体中文",
  Thai: "ไทย",
  Sinhala: "සිංහල",
};

/** The name people see for a stored language ID — native script alongside English for native languages. */
export function languageLabel(id: string): string {
  if (LABELS[id]) return LABELS[id];
  const native = NATIVE_NAMES[id];
  return native ? `${native} · ${id}` : id;
}

/** The base language behind an ID ("Telugu (Roman script)" → "Telugu"). */
export function baseLanguage(id: string): string {
  if (LANGUAGE_REGISTRY[id]) return id;
  if (id.startsWith("Hinglish")) return "Hindi";
  if (id.startsWith("Tanglish")) return "Tamil";
  return id.replace(/\s*\(.*\)\s*$/, "").replace(/\s*\+\s*English$/, "").trim();
}

export type LanguageMode = "english" | "native" | "roman" | "mixed";

export function languageMode(id: string): LanguageMode {
  if (id === "English" || id === "Indian English") return "english";
  if (id.includes("Roman")) return "roman";
  if (id.includes("+")) return "mixed";
  return "native";
}

/** True when a language ID uses right-to-left native script (Arabic or Urdu, not Romanized Urdu). */
export function isRtlLanguage(id?: string | null): boolean {
  if (!id || id === "match") return false;
  return languageMode(id) === "native" && targetScript(id) === "arabic";
}

// Urdu-exclusive Perso-Arabic letters vs Arabic-exclusive letters (e.g. ta marbuta ة, Arabic yeh ي, Arabic kaf ك).
const URDU_ONLY_RE = /[پچژگٹڈڑںےھۃ]/;
const ARABIC_ONLY_RE = /[ةضصطظذثيك]/;

/** Distinguishes Arabic vs Urdu text inside the shared Arabic Unicode block (defaults to Urdu when ambiguous). */
export function detectArabicOrUrdu(text: string): "Arabic" | "Urdu" {
  const s = text ?? "";
  if (URDU_ONLY_RE.test(s)) return "Urdu";
  if (ARABIC_ONLY_RE.test(s)) return "Arabic";
  return "Urdu";
}

/** True when a language ID uses Indian/South Asian cultural honorifics and style. */
export function isIndianLanguage(id: string, opts?: { includeIndianEnglish?: boolean }): boolean {
  if (id === "Indian English") return opts?.includeIndianEnglish ?? true;
  const spec = LANGUAGE_REGISTRY[baseLanguage(id)];
  return spec?.regionStyle === "indian";
}

/** Compact clusivity summary derived straight from LANGUAGE_REGISTRY (empty for languages without clusivity). */
export function clusivityPromptNote(id: string): string {
  const mode = languageMode(id);
  if (mode === "english") return "";
  const spec = LANGUAGE_REGISTRY[baseLanguage(id)];
  if (!spec?.exclusiveWe || !spec?.inclusiveWe) return "";
  return ` — in ${spec.id}, use exclusive ${spec.exclusiveWe} for your OWN booking/visit/order/experience (never ${spec.inclusiveWe} for actions the reader did not join); you may use inclusive ${spec.inclusiveWe} ONLY when speaking generally with the reader (e.g. recommendations)`;
}

/** The only script a draft in this language may use (besides digits and punctuation). */
export function targetScript(id: string): Script {
  return languageMode(id) === "native" ? (LANGUAGE_REGISTRY[id]?.script ?? "latin") : "latin";
}

/** Returns the single right post-name honorific for a language (never mixes e.g. 'ji' into Telugu). */
export function honorificFor(id: string): string {
  const spec = LANGUAGE_REGISTRY[baseLanguage(id)];
  return spec?.honorifics ?? "Sir/Madam";
}

/** Crisp, language-derived naturalness checklist injected for EVERY non-English language (Indian + Worldwide). */
export function indicNaturalnessBlock(id: string): string {
  const mode = languageMode(id);
  if (mode === "english") return "";
  const spec = LANGUAGE_REGISTRY[baseLanguage(id)];
  if (!spec) return "";
  const heading = spec.regionStyle === "indian" ? "Indic Language Quality Rules" : "Language Naturalness Rules";
  const lines = [
    `Modern everyday spoken ${spec.id} ONLY — write the exact casual, natural words people actually use nowadays on WhatsApp and Google Maps. Strictly avoid grandhika (literary/bookish), classical, poetic, newsreader, or literal English-translation phrasing.`,
    spec.avoidTextbookWords ? `Avoid stiff/textbook words: ${spec.avoidTextbookWords}.` : "",
    spec.contrastWord ? `Do NOT put ${spec.contrastWord} ("but") between two positive observations — only use a contrast word when there is a real downside or complaint.` : "",
    `Verb & subject agreement: keep singular/plural 1st-person pronouns AND verb endings matched throughout (never mix "my/I" with "we" or singular pronouns with plural verbs). Use non-human verbs for non-human items (e.g. photos, videos, food, outputs, products).`,
    `No SMS shorthand (never 'crt', 'plz', 'thx', 'gr8', 'awsm', 'nyc', 'vry'), no split compound words, and keep real-world step order exact for the business type (never blend two separate steps like preparation vs serving, diagnosis vs fixing, consultation vs billing, or capturing vs editing into one nonsensical verb).`,
    mode === "roman" || mode === "mixed"
      ? `Romanized spelling accuracy (STRICT): spell every ${spec.id} word in its standard, widely understood phonetic Roman spelling (accurate vowel length, double consonants, and verb endings — e.g. 'bagundi', 'chesaru', 'bahut', 'accha', 'nalla', 'chennagi', 'valare' — never dropped letters, random spellings, or garbled words). Spell every English word used inside Romanized/mixed text accurately with zero typos.`
      : "",
  ].filter(Boolean);
  return `\n**${heading} (${spec.id}):**\n- ${lines.join("\n- ")}\n`;
}

/** Strict script and natural-wording instruction for the AI prompt (works for any selected language). */
export function languageInstruction(id: string): string {
  const base = baseLanguage(id);
  const spec = LANGUAGE_REGISTRY[base];
  const mode = languageMode(id);
  if (mode === "english") {
    return `Write in clear, natural ${id === "Indian English" ? "Indian English" : "English"}, using English letters only. Use simple, real, everyday words with proper grammar and capitalization — never invent words, repeat filler, or add unrelated statements.`;
  }
  if (mode === "native") {
    if (!spec) {
      return `Write the whole text in natural, everyday ${base} using its standard script only. Use real, commonly understood spoken words with correct grammar and proper capitalization — never stiff literal translation, invented words, or unrelated filler. Keep only official business, brand, or product names as written.`;
    }
    if (spec.regionStyle === "global" && spec.script === "latin") {
      return `Write the whole text in natural, everyday ${base} using its standard Latin alphabet and accents only. Use real, commonly understood spoken words with correct grammar and proper capitalization — never stiff literal translation, invented words, or unrelated filler. Keep only official business, brand, or product names as written. ${spec.grammarTip}`;
    }
    const script = SCRIPT_NAME[spec.script];
    return `Write the whole text in ${base} using ${script} script only. Do not write ${base} words in English letters, do not add words in any other script, and never switch scripts partway through. Use simple, everyday spoken ${base} with exact native spellings, vowel marks/matras, respectful pronoun agreement, and double consonants so every word reads and sounds right aloud — NOT stiff textbook, overly formal, or word-for-word machine-translated phrasing. Every single word must be a real, correct, commonly understood ${base} word; never invent words, garble suffixes, drop vowel marks, or add random unrelated filler. Only official business, brand, or product names may stay as written. ${spec.grammarTip}`;
  }
  const native = spec ? SCRIPT_NAME[spec.script] : "native";
  // B.5: Keep Roman/mixed prompts free of native-script vowel-mark / matra instructions.
  const rawTip = spec?.grammarTip ?? "";
  const romanTip = rawTip
    .replace(/[^.]*\b(?:matras?|vowel marks?|vowel signs?|nukta|bindi|tippi|adhak|conjuncts?)\b[^.]*\.\s*/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const core =
    mode === "roman"
      ? `Write ${base} phonetically in English (Latin) letters — this is transliteration, not translation: EVERY sentence must be written in ${base} grammar, spelled with a–z. Common single English nouns/adjectives (service, staff, quality, friendly, experience, helpful, recommend) may appear naturally inside ${base} sentences, but NEVER write a whole sentence in English (especially never an English closing sentence).`
      : `Mix ${base} and English naturally, the way people actually type on their phones, written entirely in English (Latin) letters. Keep the main sentence flow natural in ${base} + English, without pasting a stiff textbook English closing line.`;
  return `${core} Use plain English letters (a–z/A–Z), digits, and standard punctuation only — never any ${native} script characters, accents, or combining marks. Keep phonetic spellings consistent, natural, and widely understood (avoid clipped SMS shorthand like 'crt', 'plz', 'thx'), and spell any English words and proper names accurately with standard capitalization. Every ${base} word MUST be a real, everyday spoken word whose meaning fits the sentence — NEVER invent syllables, garble grammar, or paste awkward literal translations. When unsure of a ${base} word or phrasing, use a simpler everyday ${base} word or a plain English word instead of guessing. Do NOT reuse any canned opening sentence — compose sentence 1 freshly using the randomized Writing Plan (Opening style & Sentence-1 shape) exactly as you would in English.${romanTip ? ` ${romanTip}` : ""}`;
}

// ---------- Script repair (deterministic, no extra AI call) ----------

const CONS: Record<number, string> = {
  0x15: "k", 0x16: "kh", 0x17: "g", 0x18: "gh", 0x19: "ng",
  0x1a: "ch", 0x1b: "chh", 0x1c: "j", 0x1d: "jh", 0x1e: "ny",
  0x1f: "t", 0x20: "th", 0x21: "d", 0x22: "dh", 0x23: "n",
  0x24: "t", 0x25: "th", 0x26: "d", 0x27: "dh", 0x28: "n", 0x29: "n",
  0x2a: "p", 0x2b: "ph", 0x2c: "b", 0x2d: "bh", 0x2e: "m",
  0x2f: "y", 0x30: "r", 0x31: "r", 0x32: "l", 0x33: "l", 0x34: "zh", 0x35: "v",
  0x36: "sh", 0x37: "sh", 0x38: "s", 0x39: "h",
  0x58: "q", 0x59: "kh", 0x5a: "gh", 0x5b: "z", 0x5c: "r", 0x5d: "rh", 0x5e: "f", 0x5f: "y",
};
const VOWEL: Record<number, string> = {
  0x05: "a", 0x06: "aa", 0x07: "i", 0x08: "ee", 0x09: "u", 0x0a: "oo", 0x0b: "ru", 0x0c: "lu",
  0x0d: "e", 0x0e: "e", 0x0f: "e", 0x10: "ai", 0x11: "o", 0x12: "o", 0x13: "o", 0x14: "au",
  0x60: "ru", 0x61: "lu", 0x72: "", 0x73: "",
};
const MATRA: Record<number, string> = {
  0x3e: "a", 0x3f: "i", 0x40: "ee", 0x41: "u", 0x42: "oo", 0x43: "ru", 0x44: "ru",
  0x45: "e", 0x46: "e", 0x47: "e", 0x48: "ai", 0x49: "o", 0x4a: "o", 0x4b: "o", 0x4c: "au",
};
const CHILLU: Record<number, string> = { 0xd7a: "n", 0xd7b: "n", 0xd7c: "r", 0xd7d: "l", 0xd7e: "l", 0xd7f: "k", 0xd54: "m", 0xd55: "y", 0xd56: "zh" };
const NORTH = new Set<Script>(["devanagari", "bengali", "gurmukhi", "gujarati", "odia"]);

type IndicScript = Exclude<Script, "latin" | "sinhala" | "arabic" | "cyrillic" | "thai" | "japanese" | "korean" | "cjk">;

function scriptOf(cp: number): IndicScript | null {
  if (cp < 0x900 || cp > 0xd7f) return null;
  for (const [name, start] of Object.entries(BLOCK) as [IndicScript, number][]) {
    if (cp >= start && cp < start + 0x80) return name;
  }
  return null;
}

/** Spell Indian-script words in casual English letters (e.g. "చాలా మంచి" → "chala manchi"). */
export function transliterateToLatin(text: string): string {
  const cps = Array.from(text, (c) => c.codePointAt(0) ?? 0);
  let out = "";
  for (let i = 0; i < cps.length; i++) {
    const cp = cps[i] ?? 0;
    const chillu = CHILLU[cp];
    if (chillu !== undefined) { out += chillu; continue; }
    const script = scriptOf(cp);
    if (!script) { out += String.fromCodePoint(cp); continue; }
    const off = cp - BLOCK[script];
    if (off === 0x64 || off === 0x65) { out += "."; continue; }
    if (off >= 0x66 && off <= 0x6f) { out += String(off - 0x66); continue; }
    if (off === 0x01 || off === 0x02 || (script === "gurmukhi" && off === 0x70)) {
      const next = cps[i + 1] ?? 0;
      const nScript = scriptOf(next);
      const nOff = nScript ? next - BLOCK[nScript] : -1;
      out += nOff >= 0x2a && nOff <= 0x2e ? "m" : "n";
      continue;
    }
    if (off === 0x03) { out += "h"; continue; }
    if (script === "bengali" && off === 0x4e) { out += "t"; continue; }
    const vowel = VOWEL[off];
    if (vowel !== undefined) { out += vowel; continue; }
    const cons = CONS[off];
    if (cons !== undefined) {
      let j = i + 1;
      while (j < cps.length && (cps[j] ?? 0) === BLOCK[script] + 0x3c) j++; // nukta
      const next = cps[j] ?? 0;
      const nOff = scriptOf(next) === script ? next - BLOCK[script] : -1;
      const matra = MATRA[nOff];
      if (nOff === 0x4d) { out += cons; i = j; continue; }
      if (matra !== undefined) { out += cons + matra; i = j; continue; }
      // Inherent vowel; north Indian scripts drop it at the end of a word.
      const wordEnds = nOff < 0 || !(CONS[nOff] !== undefined || VOWEL[nOff] !== undefined || nOff === 0x01 || nOff === 0x02 || nOff === 0x03);
      const nextIsMark = nOff === 0x01 || nOff === 0x02;
      out += cons + (NORTH.has(script) && wordEnds && !nextIsMark ? "" : "a");
      i = j - 1;
      continue;
    }
  }
  return out;
}

/** Move letters typed in another Indian script into the target script where the same letter exists. */
function convertIndic(text: string, target: IndicScript): string {
  return Array.from(text, (ch) => {
    const cp = ch.codePointAt(0) ?? 0;
    const script = scriptOf(cp);
    if (!script || script === target) return ch;
    const mapped = String.fromCodePoint(BLOCK[target] + (cp - BLOCK[script]));
    return /\p{Assigned}/u.test(mapped) ? mapped : ch;
  }).join("");
}

function counts(text: string) {
  let latin = 0; let indic = 0; let sinhala = 0; let arabic = 0;
  let cyrillic = 0; let thai = 0; let kana = 0; let hangul = 0; let han = 0;
  const byScript: Partial<Record<Script, number>> = {};
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (/[A-Za-z]/.test(ch)) latin++;
    else if (cp >= 0xd80 && cp <= 0xdff) { if (/\p{L}/u.test(ch)) sinhala++; }
    else if (cp >= 0x600 && cp <= 0x6ff) arabic++;
    else if (cp >= 0x400 && cp <= 0x4ff) cyrillic++;
    else if (cp >= 0xe00 && cp <= 0xe7f) thai++;
    else if ((cp >= 0x3040 && cp <= 0x309f) || (cp >= 0x30a0 && cp <= 0x30ff)) kana++;
    else if (cp >= 0xac00 && cp <= 0xd7af) hangul++;
    else if (cp >= 0x4e00 && cp <= 0x9fff) han++;
    else {
      const s = scriptOf(cp);
      if (s && /\p{L}/u.test(ch)) { indic++; byScript[s] = (byScript[s] ?? 0) + 1; }
    }
  }
  return { latin, indic, sinhala, arabic, cyrillic, thai, kana, hangul, han, byScript };
}

export type ScriptCheck = { text: string; changed: boolean; problem: string | null };

/**
 * Make a finished draft follow its language's script without another AI call:
 * English/Roman/mixed modes get any stray Indian-script words spelled in English letters,
 * native modes get letters from other Indian scripts moved into the right script.
 * Non-Indic world languages keep their native scripts intact and flag clear script mismatches.
 */
export function enforceScript(text: string, language: string): ScriptCheck {
  const spec = LANGUAGE_REGISTRY[language];
  const mode = languageMode(language);
  if ((!spec || (spec.regionStyle === "global" && spec.script === "latin")) && mode === "native") {
    return { text, changed: false, problem: null };
  }
  const target = targetScript(language);
  if (target === "latin") {
    const before = counts(text);
    if (!before.indic) {
      if (before.arabic) return { text, changed: false, problem: "contains Arabic/Urdu script in an English-letters language" };
      if (before.sinhala) return { text, changed: false, problem: "contains Sinhala script in an English-letters language" };
      return { text, changed: false, problem: null };
    }
    const fixed = transliterateToLatin(text);
    return { text: fixed, changed: fixed !== text, problem: null };
  }
  if (target === "sinhala") {
    const c = counts(text);
    return { text, changed: false, problem: c.sinhala === 0 || c.sinhala < c.latin ? `not written in ${SCRIPT_NAME.sinhala} script` : null };
  }
  if (target === "arabic") {
    const c = counts(text);
    return { text, changed: false, problem: c.arabic < c.latin + c.indic ? `not written in ${SCRIPT_NAME.arabic} script` : null };
  }
  if (target === "cyrillic") {
    const c = counts(text);
    return { text, changed: false, problem: c.cyrillic === 0 || c.cyrillic < c.latin ? `not written in ${SCRIPT_NAME.cyrillic} script` : null };
  }
  if (target === "thai") {
    const c = counts(text);
    return { text, changed: false, problem: c.thai === 0 || c.thai < c.latin ? `not written in ${SCRIPT_NAME.thai} script` : null };
  }
  if (target === "japanese") {
    const c = counts(text);
    return { text, changed: false, problem: c.kana + c.han === 0 || c.kana + c.han < c.latin ? `not written in ${SCRIPT_NAME.japanese} script` : null };
  }
  if (target === "korean") {
    const c = counts(text);
    return { text, changed: false, problem: c.hangul === 0 || c.hangul < c.latin ? `not written in ${SCRIPT_NAME.korean} script` : null };
  }
  if (target === "cjk") {
    const c = counts(text);
    return { text, changed: false, problem: c.han === 0 || c.han < c.latin ? `not written in ${SCRIPT_NAME.cjk} script` : null };
  }
  const fixed = convertIndic(text, target);
  const c = counts(fixed);
  const own = c.byScript[target] ?? 0;
  const problem = own === 0 || c.latin > own ? `written mostly in English letters instead of ${SCRIPT_NAME[target]} script` : null;
  return { text: fixed, changed: fixed !== text, problem };
}

/** Apply the script rule when a specific language was asked for ("match" keeps the review's own language). */
export function applyScript(text: string, language: string | null | undefined): string {
  if (!language || language === "match") return text;
  return enforceScript(text, language).text;
}

export type DetectedLanguage = {
  script: Script;
  /** True when both Latin and a non-Latin script appear noticeably in the text. */
  isMixedScript: boolean;
  /** Human-readable description safe to inject into prompts (never invents an unverified language name). */
  label: string;
};

const SCRIPT_LABEL: Record<Script, string> = {
  latin: "Latin / English letters",
  devanagari: "Devanagari script (e.g. Hindi/Marathi/Nepali/Konkani)",
  bengali: "Bengali/Assamese script",
  gurmukhi: "Gurmukhi script (Punjabi)",
  gujarati: "Gujarati script",
  odia: "Odia script",
  tamil: "Tamil script",
  telugu: "Telugu script",
  kannada: "Kannada script",
  malayalam: "Malayalam script",
  sinhala: "Sinhala script",
  arabic: "Arabic/Nastaliq script (e.g. Arabic/Urdu)",
  cyrillic: "Cyrillic script (e.g. Russian)",
  thai: "Thai script",
  japanese: "Japanese script",
  korean: "Korean Hangul script",
  cjk: "Chinese (Han) script",
};

/**
 * Deterministically detects the dominant Unicode script (and mixed-script usage) of customer
 * review or input text so reply matching and validation never silently switch scripts or languages.
 */
export function detectInputLanguage(text: string): DetectedLanguage {
  const c = counts(text ?? "");
  const candidates: [Script, number][] = [
    ...(Object.entries(c.byScript) as [Script, number][]),
    ["sinhala", c.sinhala],
    ["arabic", c.arabic],
    ["cyrillic", c.cyrillic],
    ["thai", c.thai],
    ["japanese", c.kana > 0 ? c.kana + c.han : 0],
    ["korean", c.hangul],
    ["cjk", c.kana === 0 ? c.han : 0],
  ];
  let dominant: Script | null = null;
  let dominantCount = 0;
  for (const [script, count] of candidates) {
    if (count > dominantCount) {
      dominant = script;
      dominantCount = count;
    }
  }
  if (!dominant || dominantCount === 0) {
    return { script: "latin", isMixedScript: false, label: SCRIPT_LABEL.latin };
  }
  const isMixedScript = c.latin >= 3 && dominantCount >= 3;
  return {
    script: dominant,
    isMixedScript,
    label: isMixedScript ? `${SCRIPT_LABEL[dominant]} mixed with English words` : SCRIPT_LABEL[dominant],
  };
}
