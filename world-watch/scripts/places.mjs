/* Finds the country a headline is about. Names come from geo/countries.json; EXTRA adds people, cities and short names. */
import { readFileSync } from 'node:fs';
const LIST = JSON.parse(readFileSync(new URL('../geo/countries.json', import.meta.url), 'utf8'));
export const COUNTRIES = Object.fromEntries(LIST.map(([code, name, lat, lng]) => [code, { code, name, lat, lng }]));

const EXTRA = {
  UA: 'Ukrainian Ukrainians Kyiv Kiev Kharkiv Odesa Odessa Zaporizhzhia Donetsk Donbas Crimea Kherson Dnipro Lviv Zelensky Zelenskyy',
  RU: 'Russian Russians Moscow Kremlin Putin Belgorod', US: 'United_States American Americans Washington Pentagon White_House Trump Congress FBI CISA Florida Texas California New_York',
  IL: 'Israeli Israelis Tel_Aviv Netanyahu Eisenkot Jerusalem IDF', PS: 'Gaza West_Bank Palestinian Palestinians Hamas Rafah Khan_Younis Ramallah Jenin',
  IR: 'Iranian Iranians Tehran Hormuz IRGC', LB: 'Lebanese Beirut Hezbollah', YE: 'Yemeni Houthi Houthis Sanaa Aden Hodeidah Taiz', SY: 'Syrian Syrians Damascus Aleppo',
  SA: 'Saudi Saudis Riyadh Jeddah', IQ: 'Iraqi Baghdad', QA: 'Qatari Doha', AE: 'UAE Emirati Dubai Abu_Dhabi', KW: 'Kuwaiti', OM: 'Omani', BH: 'Bahraini', JO: 'Jordanian Amman',
  TR: 'Turkish Türkiye Ankara Istanbul Erdogan', EG: 'Egyptian Cairo', SD: 'Sudanese Khartoum Darfur El_Fasher Kordofan RSF', SS: 'South_Sudanese Juba', ET: 'Ethiopian Addis_Ababa Tigray Amhara', ER: 'Eritrean Asmara',
  SO: 'Somali Somalis Mogadishu al-Shabaab Somaliland', KE: 'Kenyan Nairobi', CD: 'DRC Congolese Kinshasa Goma Bukavu M23 Democratic_Republic_of_Congo Democratic_Republic_of_the_Congo', RW: 'Rwandan Kigali', UG: 'Ugandan Kampala',
  NG: 'Nigerian Nigerians Abuja Lagos Boko_Haram', ML: 'Malian Bamako JNIM', BF: 'Burkinabe Ouagadougou', NE: 'Nigerien Niamey', LY: 'Libyan Tripoli Benghazi', TN: 'Tunisian', DZ: 'Algerian Algiers', MA: 'Moroccan Rabat', CM: 'Cameroonian',
  ZA: 'South_African Johannesburg Pretoria', ZW: 'Zimbabwean Harare', MZ: 'Mozambican Cabo_Delgado', GH: 'Ghanaian', SN: 'Senegalese Dakar',
  CN: 'Chinese Beijing Xi_Jinping Shanghai', TW: 'Taiwanese Taipei', JP: 'Japanese Tokyo', KR: 'South_Korean Seoul', KP: 'North_Korean Pyongyang Kim_Jong_Un Lazarus', IN: 'Indian New_Delhi Delhi Modi Kashmir Mumbai', PK: 'Pakistani Islamabad Karachi Balochistan', AF: 'Afghan Afghans Kabul Taliban Kandahar',
  BD: 'Bangladeshi Dhaka', LK: 'Sri_Lankan Colombo', MM: 'Burma Burmese Rohingya Yangon Naypyidaw Rakhine', TH: 'Thai Bangkok', KH: 'Cambodian Phnom_Penh', VN: 'Vietnamese Hanoi', PH: 'Philippine Filipino Manila', ID: 'Indonesian Jakarta', MY: 'Malaysian Kuala_Lumpur', AU: 'Australian Canberra Sydney', NZ: '',
  GB: 'UK Britain British London England Scotland Starmer', IE: 'Irish Dublin', FR: 'French Paris Macron', DE: 'German Berlin Merz', IT: 'Italian Rome Meloni', ES: 'Spanish Madrid', PT: 'Portuguese Lisbon', NL: 'Dutch Amsterdam The_Hague', BE: 'Belgian Brussels', CH: 'Swiss Geneva', AT: 'Austrian Vienna', PL: 'Polish Warsaw', CZ: 'Czech Prague',
  HU: 'Hungarian Budapest Orban', RO: 'Romanian Bucharest', BG: 'Bulgarian', GR: 'Greek Athens', RS: 'Serbian Belgrade', XK: 'Kosovar Pristina', MD: 'Moldovan Chisinau', BY: 'Belarusian Minsk Lukashenko', GE: 'Georgian Tbilisi', AM: 'Armenian Yerevan', AZ: 'Azerbaijani Baku',
  FI: 'Finnish Helsinki', SE: 'Swedish Stockholm', NO: 'Norwegian Oslo', DK: 'Danish Copenhagen', GL: 'Nuuk', LT: 'Lithuanian Vilnius', LV: 'Latvian Riga', EE: 'Estonian Tallinn', KZ: 'Kazakh Astana',
  CA: 'Canadian Ottawa Toronto Carney', MX: 'Mexican Sheinbaum', GT: 'Guatemalan', HN: 'Honduran', SV: 'Salvadoran Bukele', NI: 'Nicaraguan Ortega', CR: 'Costa_Rican', PA: 'Panamanian', CU: 'Cuban Cubans Havana Diaz-Canel Guantanamo', HT: 'Haitian Haitians Port-au-Prince', DO: 'Dominican_Republic',
  CO: 'Colombian Colombians Bogota Bogotá Cauca Catatumbo Medellin Medellín ELN FARC Petro Espriella', VE: 'Venezuelan Venezuelans Caracas Maduro', EC: 'Ecuadorian Quito Guayaquil Noboa', PE: 'Peruvian Lima', BO: 'Bolivian La_Paz', BR: 'Brazilian Brasilia Lula', AR: 'Argentine Argentinian Buenos_Aires Milei', CL: 'Chilean Santiago', PY: 'Paraguayan Asuncion', UY: 'Uruguayan'
};
/* Names that are also everyday words, people or US places. They count only through EXTRA. */
const SKIP = new Set(['GE', 'JE', 'TG', 'AQ', 'IM', 'GS', 'TF', 'HM', 'IO', 'WS']);
const words = [];
for (const [code, name] of LIST) {
  const names = SKIP.has(code) ? [] : [name];
  for (const w of (EXTRA[code] || '').split(' ')) if (w) names.push(w.replace(/_/g, ' '));
  for (const n of names) words.push([n, code]);
}
words.push(['Congo', 'CD'], ['Vatican', 'VA'], ['Burma', 'MM']);
const codeOf = new Map(words.map(([n, c]) => [n.toLowerCase(), c]));
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RE = new RegExp('(?<![\\p{L}\\p{N}])(' + words.map((w) => w[0]).sort((a, b) => b.length - a.length).map(reEsc).join('|') + ')(?![\\p{L}\\p{N}])', 'gu');
const US_RE = /(?<![\p{L}\p{N}.])(US|U\.S\.|USA)(?![\p{L}\p{N}])/gu;
/* "strikes on X", "in X": the place it happened, not who did it */
const PLACE = /(?:\b(?:in|on|near|at|across|inside|against|over|into|hits?|hitting|strikes?|struck|bombs?|bombed|invades?|attacks?|off|outside|around)\s+(?:the\s+|central\s+|northern\s+|southern\s+|eastern\s+|western\s+|occupied\s+)*)$/i;

/* Returns a country code, or '' when the text names none. */
export function findCountry(text) {
  const t = String(text || '').replace(/Latin Americans?/gi, 'Latam').replace(/Washington (Post|Times)|New York Times|Indian Ocean/g, '');
  const score = new Map();
  const add = (code, i) => {
    let s = 10 - Math.min(5, i / 40);
    if (PLACE.test(t.slice(Math.max(0, i - 40), i))) s += 6;
    if (code === 'US') s -= 7; /* most stories name the US; the event is usually elsewhere */
    score.set(code, Math.max(s, score.get(code) ?? -99) + (score.has(code) ? 0.5 : 0));
  };
  for (const m of t.matchAll(RE)) add(codeOf.get(m[1].toLowerCase()), m.index);
  for (const m of t.matchAll(US_RE)) add('US', m.index);
  let best = '', top = -99;
  for (const [c, s] of score) if (s > top) { top = s; best = c; }
  return best;
}
/* GDELT writes places as "City, Region, Country" */
export function countryFromPlace(place) {
  const last = String(place || '').split(',').pop().trim().toLowerCase();
  return codeOf.get(last) || '';
}
