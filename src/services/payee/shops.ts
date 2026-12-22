// SPEC.md section 5, "Which kind of shop": the shops bapp ships with, and the shop-type words.
// Data only; the matching is in `match.ts`. Written by hand. Update it with app builds: a payee is
// never looked up online.
//
// Legal names (a bank message can carry one instead of the brand) were checked for Swiggy, Zomato,
// Ola, DMart and Rapido (.scratch/payee-category/research.md, section 3). The others come from
// general knowledge and the names shops print on bills; the Category check screen measures them.
import type { CategoryTag } from '@/types/ledger';

export type ShopTerms = {
  /**
   * Found anywhere in the payee, and sure: a person's name or another business must not match. Of 5
   * or more letters, they also match the start of one longer word. Write a name with its spaces:
   * "ola cabs" finds "olacabs" too, and "d mart" finds "DMart".
   */
  brands: readonly string[];
  /** Everyday words or first names that are also shops: they match only as the whole payee name. */
  names: readonly string[];
  /** Shop-type words. Whole words only, and only a guess (`likely`). */
  words: readonly string[];
};

/** A comma or a line break separates terms. */
const list = (text: string): string[] => text.split(/[,\n]/).map((term) => term.trim()).filter(Boolean);

export const SHOPS: Record<CategoryTag, ShopTerms> = {
  food: {
    brands: list(`
      swiggy, bundl technologies, zomato, eternal limited, eternal ltd, eatsure, rebel foods, faasos, behrouz biryani, oven story, eat club, box8, freshmenu, eatfit, curefoods, dineout, eazydiner
      domino s, domino pizza, jubilant foodworks, mcdonald s, hardcastle restaurants, connaught plaza restaurants, starbucks, kfc, devyani international, sapphire foods, pizza hut, burger king, restaurant brands asia
      subway, taco bell, dunkin, krispy kreme, baskin robbins, popeyes, wendys, papa john s, la pinoz, pizza express, wow momo, burger singh, jumbo king, goli vada pav, rolls mania, california burrito
      cafe coffee day, coffee day global, chaayos, sunshine teahouse, chai point, mountain trail foods, chai sutta bar, mba chai wala, bombay cutting chai, blue tokai, third wave coffee, tim hortons, costa coffee, indian coffee house
      haldiram, bikanervala, bikano, sagar ratna, saravana bhavan, adyar ananda bhavan, rameshwaram cafe, dindigul thalappakatti, anjappar, barbeque nation, absolute barbecue, paradise biryani, biryani by kilo, biryani blues, meghana foods, mainland china, punjab grill, hard rock cafe, nandos chicken, beijing bites, indira canteen
      karachi bakery, theobroma, monginis, mio amore, mad over donuts, belgian waffle, natural ice cream, naturals ice cream, havmor, giani ice cream, keventers, cream stone, ibaco, polar bear ice cream, kwality walls, corner house ice cream`),
    names: list('barista, social, empire, a2b, mcdonald, nandos'),
    words: list('tea, chai, coffee, cafe, restaurant, restaurants, bakery, bakers, biryani, biriyani, dhaba, canteen, juice, juices, sweets, tiffin, tiffins, mess, pizza, burger, burgers, dosa, idli, snacks, eatery, caterers, momos, chaat, lassi, kulfi, icecream'),
  },
  groceries: {
    brands: list(`
      instamart, swiggy instamart, blinkit, blink commerce, grofers, zepto, kiranakart, bigbasket, supermarket grocery supplies, innovative retail concepts, bbnow, bbdaily, d mart, avenue supermarts, avenue e commerce, jiomart, amazon fresh, amazon now, flipkart minutes
      reliance fresh, reliance smart, smart bazaar, big bazaar, more supermarket, more retail, more megastore, star bazaar, trent hypermarket, spencers, nature s basket, nature basket, spar hypermarket, lulu hypermarket, metro cash and carry, metro cash carry, metro wholesale
      ratnadeep supermarket, ratnadeep retail, vijetha supermarket, ushodaya supermarket, heritage fresh, heritage foods, nilgiris supermarket, nilgiris 1905, namdharis, namdhari fresh, easyday, le marche, modern bazaar, osia hypermart, freshpik, supplyco, kpn farm fresh, pazhamudir, pazhamudhir, needs supermarket
      country delight, milkbasket, supr daily, akshayakalpa, otipy, fraazo, pluckk, dealshare, licious, fresh to home, tendercuts, meatigo, zappfresh, mother dairy, nandini milk, amul parlour, amul parlours, hatsun`),
    names: list('more, spar, safal, amul, milma, aavin, foodhall, lulu, nilgiris'),
    words: list('kirana, kiranas, supermarket, supermarkets, hypermarket, grocery, groceries, vegetable, vegetables, fruit, fruits, provision, provisions, dairy, milk, departmental'),
  },
  entertainment: {
    brands: list(`
      bookmyshow, bigtree entertainment, paytm insider, district by zomato, pvr inox, pvr cinemas, inox leisure, inox movies, inox cinemas, cinepolis, carnival cinemas, miraj cinemas, wonderla holidays, wonderla amusement, imagicaa, smaaash
      netflix, spotify, hotstar, jiohotstar, novi digital, prime video, amazon prime, sony liv, zee5, sun nxt, jiocinema, youtube, google play, apple services, apple media, itunes, jiosaavn, saavn, audible, kindle, playstation, steampowered`),
    names: list('pvr, inox, district, timezone, steam, xbox, disney, wonderla, gaana'),
    words: list('cinema, cinemas, multiplex, movies, gaming, bowling'),
  },
  travel: {
    brands: list(`
      uber, ola cabs, ani technologies, rapido, roppen transportation, namma yatri, blusmart, indrive, zoomcar, yulu, meru cabs
      irctc, indian railways, redbus, abhibus, makemytrip, goibibo, ixigo, le travenues, cleartrip, yatra online, easemytrip, indigo airlines, goindigo, interglobe aviation, air india, akasa air, spicejet, alliance air aviation
      ksrtc, tsrtc, tgsrtc, apsrtc, msrtc, tnstc, upsrtc, gsrtc, bmtc, dmrc, delhi metro, bmrcl, bangalore metro, bengaluru metro, namma metro, mumbai metro, chennai metro, hyderabad metro, kochi metro, pune metro, noida metro
      fastag, park plus, iocl, indian oil, bpcl, bharat petroleum, hpcl, hindustan petroleum, hp petrol, hp petroleum, nayara energy, jio bp, shell petrol, shell india markets, essar oil
      oyo rooms, oravel stays, treebo, fabhotels, airbnb, agoda, zostel`),
    names: list('ola, yatra, indigo, shell, oyo, vistara, nayara'),
    words: list('petrol, petroleum, petroleums, diesel, fuel, fuels, cab, cabs, taxi, taxis, travels, tours, parking, toll, railway, railways'),
  },
  shopping: {
    brands: list(`
      amazon, flipkart, myntra, ajio, meesho, fashnear technologies, nykaa, fsn e commerce, tata cliq, tata neu, snapdeal, firstcry, lenskart, purplle, mamaearth, honasa consumer, sugar cosmetics, forest essentials, the body shop, bewakoof, souled store, zivame
      croma, infiniti retail, reliance digital, vijay sales, girias, sangeetha mobiles, poorvika mobile, poorvika mobiles, samsung, xiaomi, oneplus technology
      reliance trends, trends footwear, pantaloons, shoppers stop, zudio, trent limited, max fashion, lifestyle international, vishal mega mart, v mart, brand factory, fabindia, manyavar, peter england, van heusen, allen solly, louis philippe, aditya birla fashion, uniqlo, marks spencer, marks and spencer
      decathlon, bata india, metro shoes, metro brands, khadims, adidas, skechers, nike india, puma sports, levis
      tanishq jewellery, tanishq jewellers, titan company, titan eye, titan eyeplus, caratlane, bluestone jewellery, kalyan jewellers, malabar gold, joyalukkas
      ikea, pepperfry, urban ladder, home centre, asian paints, indigo paints, crossword bookstores, higginbothams, sapna book, miniso, hamleys, american tourister`),
    names: list('lifestyle, max, trends, trent, bata, nike, puma, zara, biba, raymond, jockey, snitch, crossword, titan, tanishq, poorvika, clovia, oneplus, westside'),
    words: list('textile, textiles, garments, footwear, footwears, jewellers, jewellery, electronics, silks, sarees, boutique, fashion, fashions, clothing, toys, stationery, stationers, furniture'),
  },
  bills: {
    brands: list(`
      airtel, bharti airtel, reliance jio, jio prepaid, jio postpaid, jio fiber, jio infocomm, vodafone, vi prepaid, vi postpaid, bsnl, mtnl, act fibernet, atria convergence, hathway, excitel, tata play, tata sky, dish tv, sun direct, videocon d2h, d2h, asianet broadband, tikona
      bescom, hescom, gescom, mescom, tangedco, tneb, msedcl, mahavitaran, uppcl, bses, tata power, adani electricity, tsspdcl, tgspdcl, tsnpdcl, apspdcl, apepdcl, kseb, cesc, torrent power, dhbvn, uhbvn, pspcl, jvvnl, mgvcl, dgvcl, pgvcl, ugvcl, wbsedcl
      bwssb, delhi jal board, indraprastha gas, mahanagar gas, adani total gas, gail gas, gujarat gas, indane, bharat gas, hp gas`),
    names: list('jio, vi, act'),
    words: list('electricity, broadband, recharge'),
  },
  health: {
    brands: list(`
      apollo pharmacy, apollo pharmacies, apollo 247, apollo hospital, apollo hospitals, apollo clinic, apollo clinics, apollo diagnostics, medplus, netmeds, pharmeasy, axelia solutions, tata 1 mg, 1mg, amazon pharmacy, flipkart health, wellness forever, frank ross, davaindia, jan aushadhi, zeelab, truemeds, guardian pharmacy, practo
      fortis hospital, fortis hospitals, fortis healthcare, manipal hospital, manipal hospitals, narayana health, narayana hrudayalaya, max healthcare, max hospital, max hospitals, aster pharmacy, aster hospital, aster hospitals, aster dm healthcare, medanta, cloudnine hospital, cloudnine hospitals, rainbow children s hospital, rainbow childrens medicare, dr agarwals, vasan eye, sankara eye, clove dental, sabka dentist
      lal path labs, thyrocare, metropolis healthcare, agilus diagnostics, srl diagnostics, redcliffe labs, redcliffe lifetech, healthians, cult fit, curefit, gold s gym`),
    names: list('fortis, aster'),
    words: list('pharmacy, pharma, medical, medicals, medicos, hospital, hospitals, clinic, clinics, chemist, chemists, druggist, druggists, diagnostics, dental, dentist, pathology'),
  },
};

/**
 * Payees that carry a shop's name or a shop-type word but are something else. A name here wins over
 * a shorter shop name (Airtel Payments Bank is not a phone bill), and a word here cancels a
 * shop-type word (a medical college is not a pharmacy).
 */
export const NOT_SHOPS: ShopTerms = {
  brands: list('airtel payments bank, airtel finance, jio payments bank, jio financial, jio finance, amazon web services, amazon pay later, flipkart pay later, samsung finance, swiggy money, titan capital'),
  names: [],
  words: list('bank, college, school, university, academy, trust, foundation, insurance, finance, finserv, loan, loans, society, association, temple'),
};

/** Dropped from the end of a payee name before `names` are compared, so "TRENT LIMITED" is Trent. */
export const COMPANY_WORDS: readonly string[] = ['pvt', 'private', 'ltd', 'limited', 'llp', 'india', 'inc', 'co'];
