// Item icon registry: one stable icon ID per kind of product, service, sub-category or menu item.
// Pure module (tests: src/test/item-icons.test.ts). Rendering lives in src/components/icons/ItemIcon.tsx;
// Master Admin overrides live in the icon_assignments table and always win over these rules.

/** [stable icon id, display label, glyph key, match pattern]. Order matters: most specific first. */
type Rule = readonly [id: string, label: string, glyph: string, pattern: string];

const RULES: readonly Rule[] = [
  // Jewellery & precious metals
  ["jewel.mangalsutra", "Mangalsutra", "custom.mangalsutra", "mangalsutra|thali chain"],
  ["jewel.nose_ring", "Nose ring / pin", "custom.nose_ring", "nose ?(ring|pin)|nath"],
  ["jewel.anklet", "Anklet", "custom.anklet", "anklet|payal|toe ring"],
  ["jewel.earrings", "Earrings", "custom.earrings", "earring|jhumka|studs?\\b"],
  ["jewel.bracelet", "Bracelet", "custom.bracelet", "bracelet"],
  ["jewel.bangle", "Bangles", "custom.bangle", "bangle|kada"],
  ["jewel.necklace", "Necklace", "custom.necklace", "necklace|haram|choker|pendant"],
  ["jewel.chain", "Chain", "custom.chain", "\\bchains?\\b"],
  ["jewel.ring", "Ring", "custom.ring", "\\brings?\\b(?! ?road)|engagement ring"],
  ["jewel.gold_buy", "Gold buying & exchange", "HandCoins", "gold (buyers?|exchange|loan|takeover|closure)|old gold|pledged gold"],
  ["jewel.gold_test", "Gold testing & refining", "FlaskConical", "gold (testing|refining|melting|valuation)|appraisal"],
  ["jewel.coin", "Coins & bullion", "Coins", "coins?\\b|bullion|\\bbars?\\b|precious metal"],
  ["jewel.diamond", "Diamond & gemstones", "Diamond", "diamond|gemstone|precious stone|platinum"],
  ["jewel.silver", "Silver jewellery", "Sparkle", "silver (jewel|article)"],
  ["jewel.repair", "Jewellery repair", "Hammer", "jewell?ery (repair|customi)"],
  ["jewel.general", "Jewellery", "Gem", "jewel|gold|antique"],

  // Specific leftovers that would otherwise fall to a broader rule
  ["pro.data_recovery", "Data recovery", "DatabaseBackup", "data recovery"],
  ["fin.debt", "Debt recovery", "HandCoins", "debt recovery"],
  ["tech.managed_it", "Managed IT", "Server", "managed it"],
  ["pro.creative", "Creative & entertainment agencies", "Drama", "creative agenc|entertainment agenc|cultural"],
  ["pro.search", "Executive search", "UserSearch", "executive search"],
  ["pro.inspection", "Inspection", "ClipboardCheck", "inspection|geotechnical"],
  ["retail.sourcing", "Sourcing", "Globe", "sourcing"],
  ["food.products", "Food products", "Package", "food products|food industry"],
  ["gen.group", "Business groups", "Building2", "conglomerate|holding compan|franchise operator"],

  // Food & drink (dish level)
  ["food.biryani", "Biryani", "CookingPot", "biryani|pulao|haleem|dum\\b"],
  ["food.fried_rice", "Fried rice & noodles", "custom.noodles", "fried rice|noodle|chowmein|hakka|ramen"],
  ["food.dosa", "Dosa", "custom.dosa", "dosa|uttapam|crepe"],
  ["food.idli", "Idli & tiffin", "custom.idli", "idli|vada|tiffin|pongal|upma"],
  ["food.thali", "Thali", "custom.thali", "thali"],
  ["food.meals", "Meals", "Soup", "\\bmeals?\\b|lunch box|combo"],
  ["food.pizza", "Pizza", "Pizza", "pizza"],
  ["food.burger", "Burger", "Hamburger", "burger|fast food"],
  ["food.sandwich", "Sandwich & wraps", "Sandwich", "sandwich|wrap|sub\\b|toast"],
  ["food.ice_cream", "Ice cream", "IceCreamCone", "ice ?cream|kulfi|gelato|frozen dessert"],
  ["food.cake", "Cakes", "Cake", "\\bcakes?\\b|birthday cake"],
  ["food.bakery", "Bakery", "Croissant", "baker|bread|pastr|croissant|puff"],
  ["food.sweets", "Sweets", "Candy", "sweet|mithai|laddu|jalebi|dessert|confection"],
  ["food.juice", "Juices", "Citrus", "juice|smoothie|shake|lassi"],
  ["food.tea", "Tea", "custom.tea", "\\btea\\b|chai"],
  ["food.coffee", "Coffee & cafe", "Coffee", "coffee|cafe|espresso"],
  ["food.beverage", "Beverages", "CupSoda", "beverage|soft drink|drinks?\\b|water bottl"],
  ["food.bar", "Bar & pub", "Wine", "\\bbar\\b|pub\\b|brewer|wine|liquor"],
  ["food.starters", "Starters & snacks", "Popcorn", "starter|snack|chaat|samosa|appetiz|namkeen"],
  ["food.seafood", "Seafood & fish", "Fish", "seafood|\\bfish|prawn|shrimp"],
  ["food.meat", "Meat & chicken", "Drumstick", "\\bmeat|chicken|mutton|non-?veg|kebab|tandoor"],
  ["food.egg", "Eggs", "Egg", "\\beggs?\\b|poultry"],
  ["food.dairy", "Dairy", "Milk", "dairy|milk|paneer|curd"],
  ["food.veg", "Vegetarian & vegan", "Salad", "vegetarian|vegan|salad|organic food|health food"],
  ["food.vegetables", "Vegetables", "Carrot", "vegetable"],
  ["food.fruits", "Fruits", "Apple", "\\bfruit"],
  ["food.spices", "Spices & pickles", "Flame", "spice|pickle|masala|chilli"],
  ["food.grains", "Grains & flour", "Wheat", "grain|rice mill|flour|\\brice\\b|wheat|cereal|seed"],
  ["food.frozen", "Frozen & packaged food", "Package", "frozen food|packaged food|food packaging"],
  ["food.catering", "Catering", "HandPlatter", "catering|meal subscription|home food|home cooking|food service"],
  ["food.delivery", "Food delivery", "Bike", "food delivery"],
  ["food.truck", "Food trucks", "Truck", "food truck"],
  ["food.kitchen", "Cloud kitchen", "ChefHat", "kitchen(?! ?(appliance|ware|clean|and|equip))|chef"],
  ["food.restaurant", "Restaurant & dining", "UtensilsCrossed", "restaurant|dining|cuisine|food court|food outlet|street food|eatery|dhaba"],

  // Salon & beauty
  ["beauty.haircut", "Haircut", "Scissors", "haircut|hair ?cut|barber|men's salon|trim"],
  ["beauty.hair_colour", "Hair colouring", "Paintbrush", "hair colou?r|highlights|hair dye"],
  ["beauty.hair_spa", "Hair spa & treatment", "custom.hair_dryer", "hair (spa|treatment|straighten|smooth|keratin|styl)|blow ?dry"],
  ["beauty.hair", "Hair salon", "custom.comb", "hair|salon|parlou?r"],
  ["beauty.bridal", "Bridal makeup", "Crown", "bridal makeup|bridal"],
  ["beauty.makeup", "Makeup", "custom.lipstick", "makeup|cosmetic|lipstick"],
  ["health.skin", "Dermatology & skin consultation", "ScanFace", "derma|skin consult|skin clinic|laser"],
  ["beauty.facial", "Facial & cleanup", "custom.facial", "facial|clean ?up|skin ?care"],
  ["beauty.nails", "Manicure & nails", "custom.nail_polish", "manicure|nail"],
  ["beauty.pedicure", "Pedicure", "Footprints", "pedicure|foot care|reflexolog"],
  ["beauty.waxing", "Waxing & threading", "Feather", "wax|thread"],
  ["beauty.spa", "Spa & massage", "Flower2", "\\bspa\\b|spas\\b|massage|ayurved|wellness"],
  ["beauty.tattoo", "Tattoo & piercing", "PenTool", "tattoo|piercing"],
  ["beauty.perfume", "Perfume", "SprayCan", "perfume|fragrance|deodor"],
  ["beauty.grooming", "Grooming", "Sparkles", "groom(ing)?\\b(?! wear)|beauty"],

  // Photography & events
  ["photo.drone", "Drone coverage", "Drone", "drone"],
  ["photo.candid", "Candid photography", "Aperture", "candid"],
  ["photo.cinematic", "Cinematic video", "Clapperboard", "cinemat|film production|advertising film"],
  ["photo.video", "Videography", "Video", "video|cinematograph|youtuber|streamer"],
  ["photo.prewedding", "Pre-wedding shoot", "HeartHandshake", "pre-?wedding"],
  ["photo.maternity", "Maternity photography", "custom.maternity", "maternity"],
  ["photo.baby", "Baby photography", "Baby", "baby|newborn|infant|kid|child|toddler"],
  ["photo.album", "Album design", "BookImage", "album"],
  ["photo.retouch", "Photo editing", "Wand2", "retouch|photo edit|editing studio"],
  ["photo.print", "Photo printing", "Printer", "photo print|printing|print-on|photocopy|flex|offset|signage"],
  ["photo.portrait", "Portrait photography", "SquareUser", "portrait|passport photo"],
  ["photo.product", "Product photography", "PackageSearch", "product photo"],
  ["photo.wedding_photo", "Wedding photography", "custom.wedding_camera", "wedding photo"],
  ["photo.event_photo", "Event photography", "Focus", "event photo"],
  ["photo.camera", "Photography", "Camera", "photo|camera|studio"],
  ["event.decor", "Decoration", "Flower", "decorat|flower|garland|floricult"],
  ["event.lighting", "Lighting", "Lamp", "lighting|lights?\\b"],
  ["event.sound", "Sound & DJ", "Speaker", "sound system|\\bdj\\b|audio|speaker|home theatre"],
  ["event.music", "Music & bands", "Music", "music|band|singer|concert|guitar"],
  ["event.dance", "Dance", "PersonStanding", "dance"],
  ["event.anchor", "Anchors & performers", "Mic", "anchor|emcee|performer|artist(?!s? (supply|supplies))|podcast"],
  ["event.venue", "Halls & venues", "Landmark", "\\bhall|venue|banquet|auditorium|convention"],
  ["event.cinema", "Cinema", "Film", "cinema|multiplex|theatre(?! system)"],
  ["event.amusement", "Amusement & play", "FerrisWheel", "amusement|water park|play area|recreation|gaming cent"],
  ["event.wedding", "Weddings", "HeartHandshake", "wedding|marriage|bride|groom wear"],
  ["event.birthday", "Birthday & parties", "PartyPopper", "birthday|party|celebrat"],
  ["event.invitation", "Invitations", "MailOpen", "invitation|card print"],
  ["event.gift", "Gifts", "Gift", "\\bgifts?\\b"],
  ["event.planning", "Event management", "CalendarHeart", "event|exhibition|conference|planner"],

  // Healthcare
  ["health.dental", "Dental care", "custom.tooth", "dental|dentist|teeth|tooth|root canal|orthodont"],
  ["health.eye", "Eye care", "Eye", "\\beye|optic|optometr|spectacle|lens"],
  ["health.heart", "Cardiology", "HeartPulse", "cardio|heart"],
  ["health.bone", "Orthopaedics", "Bone", "ortho(?!dont)|bone|joint"],
  ["health.physio", "Physiotherapy", "Accessibility", "physio|rehab|mobility|wheelchair"],
  ["health.child", "Paediatrics", "Baby", "p(a)?ediatric"],
  ["health.lab", "Lab & blood tests", "TestTubes", "patholog|blood|\\blab|diagnostic|laborator|testing"],
  ["health.ultrasound", "Ultrasound", "Waves", "ultrasound|sonograph"],
  ["health.scan", "X-ray & scans", "ScanLine", "x-?ray|radiolog|imaging|scan|mri"],
  ["health.pharmacy", "Pharmacy", "Pill", "pharma|medical store|medicine|chemist"],
  ["health.vaccine", "Vaccination", "Syringe", "vaccin|injection|fertility|ivf"],
  ["health.ambulance", "Ambulance", "Ambulance", "ambulance|emergency"],
  ["health.hospital", "Hospital", "Hospital", "hospital"],
  ["health.mind", "Mental wellness", "Brain", "mental|counsel|psych|therap"],
  ["health.nursing", "Nursing & home care", "HeartHandshake", "nurs|caregiver|home care|elder|senior|assisted living"],
  ["health.vet", "Veterinary", "PawPrint", "veterin|animal|\\bpet\\b|pets\\b|livestock|cattle|goat|sheep|pig"],
  ["health.checkup", "Health checkup", "ClipboardPlus", "health check|full body check|master check"],
  ["health.consult", "Doctor consultation", "Stethoscope", "clinic|physician|doctor|consultation|health|medical|maternity cent"],

  // Vehicles
  ["auto.tyre", "Tyres & wheels", "custom.tyre", "tyre|tire|wheel align"],
  ["auto.battery", "Batteries", "BatteryCharging", "batter(y|ies)|inverter|ups system|power backup"],
  ["auto.ev", "EV charging", "EvCharger", "\\bev\\b|electric (car|two)|charging"],
  ["auto.wash", "Car wash & detailing", "Droplets", "car wash|detailing|wash"],
  ["auto.paint", "Denting & painting", "PaintRoller", "denting|painting|painters?\\b"],
  ["auto.tow", "Towing & roadside help", "LifeBuoy", "towing|roadside"],
  ["auto.bike", "Bikes & scooters", "Bike", "two-wheeler|motorcycle|scooter|\\bbikes?\\b|cycle"],
  ["auto.truck", "Trucks & commercial vehicles", "Truck", "truck|commercial vehicle|\\bvans?\\b|freight|cargo|courier|parcel|delivery|logistic|packers|shifting|relocation|transport"],
  ["auto.bus", "Buses", "Bus", "\\bbus"],
  ["auto.tractor", "Tractors & farm machines", "Tractor", "tractor|farm machin|agricultural (vehicle|equipment)"],
  ["auto.driving", "Driving school", "Gauge", "driving|drivers?\\b"],
  ["auto.parts", "Spare parts", "Cog", "spare|parts|lubricant|oem"],
  ["auto.helmet", "Helmets & safety gear", "HardHat", "helmet|safety gear"],
  ["auto.service", "Vehicle service & repair", "Wrench", "vehicle (repair|maintenance|inspection)|service cent|mechanic|garage"],
  ["auto.car", "Cars", "Car", "\\bcars?\\b|vehicle|automo|taxi|cab\\b"],

  // Electronics & IT
  ["tech.phone", "Mobile phones", "Smartphone", "phone|mobile(?! app)|sim card|recharge"],
  ["tech.laptop", "Laptops & computers", "Laptop", "laptop|computer|\\bpc\\b|desktop|workstation"],
  ["tech.tv", "TV", "Tv", "\\btv\\b|television|cable tv|dth"],
  ["tech.headphones", "Headphones", "Headphones", "headphone|earphone"],
  ["tech.watch", "Watches", "Watch", "watch"],
  ["tech.gaming", "Gaming", "Gamepad2", "gaming|console|game"],
  ["tech.fridge", "Refrigerators", "Refrigerator", "refrigerat|cold storage|cold chain"],
  ["tech.washer", "Washing machines & laundry", "WashingMachine", "washing machine|laundry|dry clean|ironing"],
  ["tech.ac", "AC & cooling", "AirVent", "\\bac\\b|air condition|air cooler|hvac"],
  ["tech.fan", "Fans", "Fan", "\\bfans?\\b"],
  ["tech.microwave", "Kitchen appliances", "Microwave", "microwave|kitchen appliance|geyser"],
  ["tech.water", "Water purifiers", "GlassWater", "water purif|\\bro\\b|water treatment|water tank"],
  ["tech.cctv", "CCTV & surveillance", "Cctv", "cctv|surveillance|camera install"],
  ["tech.wifi", "Internet & Wi-Fi", "Wifi", "wi-?fi|internet|broadband|fiber|network|telecom|isp\\b|voip"],
  ["tech.satellite", "Satellite", "SatelliteDish", "satellite|space tech"],
  ["tech.server", "Hosting & cloud", "Server", "hosting|data cent|cloud|server|devops|domain"],
  ["tech.security", "Cybersecurity", "ShieldCheck", "cyber|security|alarm|access control|guard|background verif"],
  ["tech.ai", "AI & data", "BrainCircuit", "\\bai\\b|machine learning|data science|intelligence|analytics"],
  ["tech.robot", "Robotics & IoT", "Bot", "robot|\\biot\\b|automation"],
  ["tech.vr", "AR / VR", "Glasses", "\\bar\\b and vr|virtual reality|\\bvr\\b"],
  ["tech.blockchain", "Blockchain", "Blocks", "blockchain|crypto"],
  ["tech.app", "Apps & software", "AppWindow", "app develop|software|saas|crm|erp|hrms|api|platform|portal"],
  ["tech.web", "Websites", "Globe", "web|website|online|e-?commerce|digital"],
  ["tech.repair", "Electronics repair", "Wrench", "repair|installation|technical support|it support|hardware"],
  ["tech.electronics", "Electronics", "Cpu", "electronic|microchip|semiconductor"],

  // Clothing & fashion
  ["fashion.saree", "Sarees", "custom.saree", "saree|sari\\b|lehenga|ethnic"],
  ["fashion.dress", "Women's wear", "custom.dress", "women|ladies|dress|gown|lingerie|innerwear"],
  ["fashion.kids", "Kids' wear", "Baby", "kids' clothing"],
  ["fashion.shoes", "Footwear", "Footprints", "foot ?wear|shoe|sandal|slipper"],
  ["fashion.bag", "Bags & luggage", "Handbag", "\\bbags?\\b|handbag|luggage|leather"],
  ["fashion.sunglasses", "Sunglasses", "Glasses", "sunglass|eyewear"],
  ["fashion.tailor", "Tailoring", "Scissors", "tailor|alteration|stitch|embroider"],
  ["fashion.fabric", "Fabric & textile", "Spool", "fabric|textile|garment|yarn"],
  ["fashion.uniform", "Uniforms", "Shirt", "uniform"],
  ["fashion.hanger", "Clothing", "custom.hanger", "cloth|wear|apparel|fashion|boutique|designer"],

  // Retail & shopping
  ["retail.grocery", "Grocery", "ShoppingBasket", "grocery|kirana|supermarket|hypermarket|mart\\b|marts\\b|provision"],
  ["retail.mall", "Shopping mall", "Store", "mall|department store|retail|outlet|shop|stores?\\b"],
  ["retail.cart", "Online shopping", "ShoppingCart", "marketplace|seller|dropship|resell|d2c|commerce"],
  ["retail.wholesale", "Wholesale & distribution", "Warehouse", "wholesal|distribut|stockist|warehous|c&f|dealer network|trading compan"],
  ["retail.import", "Import & export", "Ship", "import|export|customs|shipping|port\\b|marine|sea cargo|cross-border"],

  // Property & construction
  ["build.apartment", "Apartments", "Building", "apartment|flat|villa|residential|housing"],
  ["build.house", "Houses", "House", "house|home(?! (tutor|cook|nurs|care|food|healthcare))|homestay|pg\\b|hostel"],
  ["build.office", "Offices", "Building2", "office|commercial (real|construction|space)|co-?working|business cent"],
  ["build.land", "Land & plots", "LandPlot", "land|plot|survey"],
  ["build.architect", "Architecture", "DraftingCompass", "architect|structural|design(?!er)|blueprint|engineering"],
  ["build.interior", "Interiors", "Sofa", "interior|modular kitchen|furnish|curtain|blinds|carpet|rug|decor"],
  ["build.plumbing", "Plumbing", "Wrench", "plumb|pipe|sanitar"],
  ["build.electrical", "Electrical work", "Plug", "electric"],
  ["build.carpentry", "Carpentry", "Hammer", "carpent|wood|furniture repair"],
  ["build.roof", "Roofing & waterproofing", "Umbrella", "roof|waterproof"],
  ["build.floor", "Flooring & tiles", "Grid2x2", "floor|tile|marble|granite|stone"],
  ["build.bricks", "Bricks & cement", "BrickWall", "brick|cement|block|sand|aggregate|steel|concrete|building material"],
  ["build.glass", "Glass & windows", "PanelsTopLeft", "glass|window|upvc|aluminium|door"],
  ["build.crane", "Construction", "Construction", "construct|contractor|builder|infrastructure|road|bridge|renovat|civil"],
  ["build.machinery", "Heavy machinery", "Forklift", "machiner|equipment|forklift|crane"],
  ["build.solar", "Solar", "SolarPanel", "solar"],
  ["build.realty", "Property", "KeyRound", "real estate|property|propert|rental|lease|leasing|rent"],

  // Education
  ["edu.school", "Schools", "School", "school|preschool|play school|kindergarten"],
  ["edu.college", "Colleges & universities", "University", "college|universit"],
  ["edu.tuition", "Tuition & coaching", "NotebookPen", "tuition|tutor|coaching|exam|entrance"],
  ["edu.language", "Language classes", "Languages", "language|translation|interpret"],
  ["edu.coding", "Coding classes", "Code", "coding|programming|it training|computer training|developer"],
  ["edu.book", "Books", "BookOpen", "book|publish|library|newsletter|blogger|writer"],
  ["edu.stationery", "Stationery", "PencilRuler", "stationer|office supp|paper|art supplies"],
  ["edu.art", "Art & crafts", "Palette", "art\\b|arts\\b|craft|paint|sculpt|pottery|ceramic|illustrat|graphic"],
  ["edu.training", "Training & courses", "GraduationCap", "training|academ|course|educat|learning|institut|skill|class"],

  // Fitness & sport
  ["fit.gym", "Gym", "Dumbbell", "gym|fitness|crossfit|trainer|weight"],
  ["fit.yoga", "Yoga & meditation", "custom.yoga", "yoga|pilates|meditat|retreat"],
  ["fit.martial", "Martial arts & boxing", "Swords", "martial|karate|boxing|kickbox"],
  ["fit.swim", "Swimming", "WavesLadder", "swim|pool"],
  ["fit.cricket", "Cricket", "custom.cricket", "cricket"],
  ["fit.football", "Football", "Volleyball", "football|soccer|volleyball|basketball"],
  ["fit.racket", "Badminton & tennis", "custom.racket", "badminton|tennis|squash"],
  ["fit.running", "Athletics", "Footprints", "athletic|running|marathon"],
  ["fit.nutrition", "Nutrition", "Apple", "nutrition|diet"],
  ["fit.sport", "Sports", "Trophy", "sport"],

  // Travel & hospitality
  ["travel.flight", "Flights", "Plane", "flight|air|aviation|aircraft|airport"],
  ["travel.train", "Train", "TrainFront", "train|rail"],
  ["travel.hotel", "Hotels & stays", "Hotel", "hotel|resort|lodge|guest house|stay|accommodation"],
  ["travel.camp", "Camping & adventure", "Tent", "camp|adventure|trek"],
  ["travel.cruise", "Cruise & boats", "Sailboat", "cruise|boat|ship|kayak"],
  ["travel.visa", "Visa & passport", "Stamp", "visa|passport|immigration"],
  ["travel.pilgrimage", "Pilgrimage", "Church", "pilgrim|temple|religious|spiritual|puja|pooja|priest|ritual|church|mosque"],
  ["travel.tour", "Tours & travel", "Map", "tour|travel|holiday|vacation|destination|attraction"],

  // Money & professional
  ["fin.loan", "Loans", "HandCoins", "loan|microfinance|nbfc|credit"],
  ["fin.insurance", "Insurance", "Umbrella", "insurance"],
  ["fin.tax", "Tax & GST", "Receipt", "\\btax|gst|audit"],
  ["fin.account", "Accounting", "Calculator", "account|bookkeep|payroll|chartered"],
  ["fin.invest", "Investments", "TrendingUp", "invest|wealth|stock|mutual fund|trading|forex"],
  ["fin.payment", "Payments", "CreditCard", "payment|money transfer|fintech|wallet"],
  ["fin.bank", "Banking", "Landmark", "bank|financ"],
  ["pro.legal", "Legal services", "Scale", "law|legal|advocate|notary|court|patent|trademark|intellectual property"],
  ["pro.document", "Documents & registration", "FileText", "document|registration|licen[cs]e|permit|compliance|secretarial|application"],
  ["pro.recruit", "Recruitment & staffing", "UsersRound", "recruit|staffing|placement|manpower|job|talent|workforce|employee|hr\\b"],
  ["pro.marketing", "Marketing & ads", "Megaphone", "marketing|advertis|seo|ppc|ads\\b|influencer|branding|public relation|media buy|lead gen|promotion"],
  ["pro.review", "Reviews & reputation", "Star", "review|reputation"],
  ["pro.chat", "Messaging", "MessageCircle", "whatsapp|sms|chat|communication"],
  ["pro.research", "Research", "Microscope", "research|r&d|scien|biotech|testing and inspection|calibration|quality"],
  ["pro.consult", "Consulting", "Briefcase", "professional service|consult|advis|business|management|strategy|outsourc|bpo|kpo|back office|virtual assistant|data entry|freelanc"],

  // Home & local services
  ["home.pest", "Pest control", "Bug", "pest|termite"],
  ["home.clean", "Cleaning", "custom.broom", "clean|housekeep|janitor|sofa|carpet"],
  ["home.garden", "Gardening & landscaping", "Shrub", "garden|landscap|nursery|plant(?!ation)|horticult"],
  ["home.lock", "Locks & keys", "Key", "lock|key making"],
  ["home.generator", "Generators & power", "Zap", "generator|power|energy|electricity|hydro|wind"],
  ["home.recycle", "Recycling & waste", "Recycle", "recycl|waste|scrap|e-waste|sewage|pollution|carbon|sustainab|environment|climate|cleantech"],
  ["home.fire", "Fire safety", "FireExtinguisher", "fire"],
  ["home.childcare", "Childcare", "Baby", "babysit|childcare|daycare|creche"],
  ["home.help", "Domestic help", "HandHelping", "domestic|errand|helper|personal shopping"],

  // Farming & nature
  ["farm.bee", "Beekeeping", "Hexagon", "bee"],
  ["farm.mushroom", "Mushroom farming", "custom.mushroom", "mushroom"],
  ["farm.fish", "Fish farming", "Fish", "aquacult|aquarium|fishing"],
  ["farm.water", "Irrigation", "Droplet", "irrigat|hydropon"],
  ["farm.fertilizer", "Fertilisers & seeds", "Sprout", "fertili[sz]|pesticide|seed|greenhouse|agri|farm|crop|plantation|organic"],
  ["farm.mining", "Mining & minerals", "Pickaxe", "mining|mineral|quarr|coal|iron ore|geolog"],
  ["farm.factory", "Manufacturing", "Factory", "manufactur|factory|industrial|processing|fabrication|plastic|rubber|chemical|mill"],

  // Pets
  ["pet.dog", "Pet care", "Dog", "pet|dog|groom(ing)? (for )?pets?|kennel"],
  ["pet.cat", "Cats", "Cat", "\\bcats?\\b"],

  // Generic catalogue
  ["gen.furniture", "Furniture", "Armchair", "furniture|mattress|sofa|chair|table"],
  ["gen.kitchenware", "Kitchenware", "CookingPot", "kitchenware|cookware|utensil"],
  ["gen.lighting", "Lamps", "Lamp", "lamp"],
  ["gen.toys", "Toys", "ToyBrick", "toy"],
  ["gen.candle", "Candles & soaps", "Flame", "candle|soap"],
  ["gen.package", "Packaging", "Package", "packag|courier agent"],
  ["gen.community", "Communities & groups", "Users", "communit|association|group|member|cooperative|ngo|trust|foundation|non-profit|charit|welfare|chamber|self-help"],
  ["gen.government", "Government services", "Landmark", "government|municipal|public sector"],
  ["gen.startup", "Startups", "Rocket", "startup|incubator|accelerator|venture|innovation|emerging"],
  ["gen.creator", "Creators", "Video", "creator|influencer|personal brand|coach"],
  ["gen.astrology", "Astrology & vastu", "Moon", "astrolog|numerolog|vastu|horoscope"],
  ["gen.rental", "Rentals", "KeyRound", "rental|rentals|hire"],
];

export type ItemIconRule = { id: string; label: string; glyph: string; re: RegExp };

export const ITEM_ICON_RULES: ItemIconRule[] = RULES.map(([id, label, glyph, pattern]) => ({ id, label, glyph, re: new RegExp(pattern, "i") }));

const RULE_BY_ID = new Map(ITEM_ICON_RULES.map((r) => [r.id, r]));

/** Every distinct glyph the rules use (for the admin picker and the coverage report). */
export const ITEM_GLYPHS: string[] = [...new Set(ITEM_ICON_RULES.map((r) => r.glyph))];

export function itemIconRule(id: string | null | undefined): ItemIconRule | null {
  return (id && RULE_BY_ID.get(id)) || null;
}

/** The most specific icon rule matching a product, service or sub-category name; null when nothing matches. */
export function matchItemIcon(name: string | null | undefined): ItemIconRule | null {
  const n = (name ?? "").trim();
  if (!n) return null;
  return ITEM_ICON_RULES.find((r) => r.re.test(n)) ?? null;
}

/** Normalised key for a free-text name, so one Master Admin assignment applies wherever that name appears. */
export function nameKey(name: string): string {
  return `name:${name.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 120)}`;
}

/** Stable key for a directory sub-category (and optional specific type), independent of its display label. */
export function directoryKey(categoryId: string, subId: string, item?: string): string {
  return item ? `dir:${categoryId}/${subId}/${item.trim().toLowerCase()}` : `dir:${categoryId}/${subId}`;
}

export type IconSource = "assigned" | "matched" | "category";
export type ResolvedIcon = { glyph: string | null; customKey: string | null; source: IconSource; ruleId: string | null };

/**
 * Resolution order: Master Admin assignment (stable key first, then name) → name rule → category icon.
 * An assignment value is a rule id, a glyph key, or "custom:<svg icon key>".
 */
export function resolveItemIcon(
  input: { name: string; keys?: string[] },
  assignments: ReadonlyMap<string, string> | null,
): ResolvedIcon {
  const keys = [...(input.keys ?? []), nameKey(input.name)];
  for (const k of keys) {
    const v = assignments?.get(k);
    if (!v) continue;
    if (v.startsWith("custom:")) return { glyph: null, customKey: v.slice(7), source: "assigned", ruleId: null };
    const rule = itemIconRule(v);
    return { glyph: rule ? rule.glyph : v, customKey: null, source: "assigned", ruleId: rule?.id ?? null };
  }
  const m = matchItemIcon(input.name);
  if (m) return { glyph: m.glyph, customKey: null, source: "matched", ruleId: m.id };
  return { glyph: null, customKey: null, source: "category", ruleId: null };
}

export type CoverageEntry = { key: string; categoryId: string; label: string; parent: string | null; ruleId: string | null; glyph: string | null; source: IconSource };

/** Every directory sub-category and specific type with the icon it gets (used by the admin coverage report). */
export function directoryCoverage(
  categories: { id: string; label: string; subcategories: { id: string; label: string; items?: string[] }[] }[],
  assignments: ReadonlyMap<string, string> | null,
): CoverageEntry[] {
  const out: CoverageEntry[] = [];
  for (const c of categories) {
    for (const s of c.subcategories) {
      const r = resolveItemIcon({ name: s.label, keys: [directoryKey(c.id, s.id)] }, assignments);
      out.push({ key: directoryKey(c.id, s.id), categoryId: c.id, label: s.label, parent: null, ruleId: r.ruleId, glyph: r.customKey ? `custom:${r.customKey}` : r.glyph, source: r.source });
      for (const it of s.items ?? []) {
        const ri = resolveItemIcon({ name: it, keys: [directoryKey(c.id, s.id, it)] }, assignments);
        out.push({ key: directoryKey(c.id, s.id, it), categoryId: c.id, label: it, parent: s.label, ruleId: ri.ruleId, glyph: ri.customKey ? `custom:${ri.customKey}` : ri.glyph, source: ri.source });
      }
    }
  }
  return out;
}
