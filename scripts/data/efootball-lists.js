// eFootball 2026 ro'yxatlari: klublar (faqat nom) va davlatlar (nom + bayroq).
// Bayroqlar flagcdn.com dan olinadi (ISO 3166-1 kodi bo'yicha). Admin panelda istalgan davlat bayrog'ini almashtirish mumkin.

const flag = (iso) => `https://flagcdn.com/w160/${iso}.png`;

const CLUBS = [
  // Premyer Liga (Angliya)
  'Arsenal', 'Aston Villa', 'AFC Bournemouth', 'Brentford', 'Brighton & Hove Albion', 'Burnley',
  'Chelsea', 'Crystal Palace', 'Everton', 'Fulham', 'Leeds United', 'Liverpool', 'Manchester City',
  'Manchester United', 'Newcastle United', 'Nottingham Forest', 'Sunderland', 'Tottenham Hotspur',
  'West Ham United', 'Wolverhampton Wanderers',
  // Championship / boshqa ingliz klublari
  'Leicester City', 'Ipswich Town', 'Southampton', 'Sheffield United', 'Watford', 'Norwich City',
  'Middlesbrough', 'Blackburn Rovers', 'Stoke City', 'West Bromwich Albion', 'Coventry City',
  'Hull City', 'Swansea City', 'Preston North End', 'Queens Park Rangers', 'Millwall',

  // La Liga (Ispaniya)
  'Athletic Club', 'Atlético Madrid', 'Barcelona', 'Celta Vigo', 'Elche', 'Espanyol', 'Getafe',
  'Girona', 'Levante', 'Mallorca', 'Osasuna', 'Rayo Vallecano', 'Real Betis', 'Real Madrid',
  'Real Oviedo', 'Real Sociedad', 'Sevilla', 'Valencia', 'Villarreal', 'Alavés',
  // Segunda
  'Real Valladolid', 'Deportivo La Coruña', 'Racing Santander', 'Las Palmas', 'Cádiz', 'Granada',

  // Serie A (Italiya)
  'Atalanta', 'Bologna', 'Cagliari', 'Como', 'Cremonese', 'Fiorentina', 'Genoa', 'Inter', 'Juventus',
  'Lazio', 'Lecce', 'AC Milan', 'Napoli', 'Parma', 'Pisa', 'Roma', 'Sassuolo', 'Torino', 'Udinese',
  'Hellas Verona',

  // Bundesliga (Germaniya)
  'Bayern Munich', 'Borussia Dortmund', 'RB Leipzig', 'Bayer Leverkusen', 'Eintracht Frankfurt',
  'VfB Stuttgart', 'VfL Wolfsburg', 'SC Freiburg', 'Borussia Mönchengladbach', 'TSG Hoffenheim',
  'Werder Bremen', '1. FC Union Berlin', '1. FSV Mainz 05', 'FC Augsburg', 'Hamburger SV', '1. FC Köln',
  '1. FC Heidenheim', 'FC St. Pauli',

  // Ligue 1 (Fransiya)
  'Paris Saint-Germain', 'Olympique Marseille', 'Olympique Lyonnais', 'AS Monaco', 'LOSC Lille',
  'RC Lens', 'OGC Nice', 'Stade Rennais', 'RC Strasbourg', 'Toulouse FC', 'Stade Brestois',
  'FC Nantes', 'AJ Auxerre', 'Angers SCO', 'Le Havre AC', 'FC Metz', 'Paris FC', 'FC Lorient',

  // Portugaliya, Niderlandiya, Belgiya
  'Benfica', 'FC Porto', 'Sporting CP', 'SC Braga', 'Vitória Guimarães',
  'Ajax', 'PSV Eindhoven', 'Feyenoord', 'AZ Alkmaar', 'FC Twente', 'FC Utrecht',
  'Club Brugge', 'Anderlecht', 'Union Saint-Gilloise', 'KRC Genk', 'Standard Liège',

  // Shotlandiya, Turkiya, Gretsiya, Avstriya, Shveysariya, Chexiya, Ukraina, Ruminiya
  'Celtic', 'Rangers', 'Galatasaray', 'Fenerbahçe', 'Beşiktaş', 'Trabzonspor', 'İstanbul Başakşehir',
  'Olympiacos', 'Panathinaikos', 'AEK Athens', 'PAOK', 'Red Bull Salzburg', 'Sturm Graz', 'Rapid Wien',
  'BSC Young Boys', 'FC Basel', 'Servette FC', 'Sparta Prague', 'Slavia Prague', 'Viktoria Plzeň',
  'Shakhtar Donetsk', 'Dynamo Kyiv', 'FCSB', 'CFR Cluj',

  // Skandinaviya, Balkan, Sharqiy Yevropa
  'FC Copenhagen', 'FC Midtjylland', 'Malmö FF', 'IFK Göteborg', 'Rosenborg', 'Molde FK',
  'Dinamo Zagreb', 'Hajduk Split', 'Red Star Belgrade', 'Partizan', 'Ferencváros', 'Legia Warsaw',
  'Lech Poznań', 'Zenit Saint Petersburg', 'Spartak Moscow', 'CSKA Moscow', 'Dynamo Moscow',
  'Sheriff Tiraspol', 'Qarabağ', 'Pyunik',

  // Saudiya, BAA, Qatar, Osiyo
  'Al Hilal', 'Al Nassr', 'Al Ittihad', 'Al Ahli', 'Al Qadsiah', 'Al Shabab', 'Al Ettifaq',
  'Al Fateh', 'Al Taawoun', 'Al Hazm', 'Al Riyadh', 'Al Wehda', 'Al Khaleej',
  'Al Ain', 'Al Wahda', 'Al Nasr', 'Al Sharjah', 'Shabab Al Ahli Dubai',
  'Al Sadd', 'Al Duhail', 'Al Rayyan', 'Al Gharafa', 'Al Arabi', 'Al Wakrah',
  'Persepolis', 'Esteghlal', 'Sepahan', 'Tractor', 'Al Ahly Benghazi',
  'Jeonbuk Hyundai Motors', 'Ulsan HD', 'Pohang Steelers', 'Yokohama F. Marinos', 'Kashima Antlers',
  'Urawa Red Diamonds', 'Vissel Kobe', 'FC Tokyo', 'Gamba Osaka', 'Pakhtakor', 'Navbahor',
  'Nasaf', 'Lokomotiv Tashkent', 'Shanghai Port', 'Shandong Taishan', 'Beijing Guoan',

  // Janubiy Amerika
  'Flamengo', 'Palmeiras', 'Corinthians', 'São Paulo', 'Santos', 'Fluminense', 'Vasco da Gama',
  'Grêmio', 'Internacional', 'Botafogo', 'Atlético Mineiro', 'Cruzeiro', 'Athletico Paranaense',
  'Bahia', 'Fortaleza', 'Red Bull Bragantino',
  'Boca Juniors', 'River Plate', 'Independiente', 'Racing Club', 'San Lorenzo', 'Estudiantes',
  'Vélez Sarsfield', 'Newell\'s Old Boys', 'Rosario Central', 'Talleres', 'Lanús',
  'Colo-Colo', 'Universidad de Chile', 'Club Libertad', 'Olimpia', 'Peñarol', 'Nacional',
  'Emelec', 'Barcelona SC', 'LDU Quito', 'Independiente del Valle', 'Sporting Cristal', 'Alianza Lima',
  'Atlético Nacional', 'Millonarios', 'América de Cali', 'Deportivo Cali', 'Junior',

  // Meksika va Shimoliy Amerika (MLS)
  'Club América', 'Guadalajara', 'Cruz Azul', 'Tigres UANL', 'CF Monterrey', 'UNAM Pumas', 'Santos Laguna',
  'Toluca', 'Atlas', 'León', 'Pachuca', 'Club Tijuana', 'Querétaro', 'Necaxa',
  'Inter Miami', 'LA Galaxy', 'Los Angeles FC', 'New York Red Bulls', 'New York City FC', 'Atlanta United',
  'Seattle Sounders', 'Portland Timbers', 'Toronto FC', 'Vancouver Whitecaps', 'Columbus Crew',
  'Philadelphia Union', 'Orlando City', 'FC Cincinnati', 'Nashville SC', 'Austin FC', 'Charlotte FC',
  'Real Salt Lake', 'Colorado Rapids', 'Minnesota United', 'Chicago Fire', 'D.C. United', 'Sporting Kansas City',
];

const COUNTRIES = [
  // Yevropa
  ['England', 'gb-eng'], ['Scotland', 'gb-sct'], ['Wales', 'gb-wls'], ['Northern Ireland', 'gb-nir'],
  ['Republic of Ireland', 'ie'], ['France', 'fr'], ['Germany', 'de'], ['Spain', 'es'], ['Italy', 'it'],
  ['Portugal', 'pt'], ['Netherlands', 'nl'], ['Belgium', 'be'], ['Croatia', 'hr'], ['Denmark', 'dk'],
  ['Sweden', 'se'], ['Norway', 'no'], ['Finland', 'fi'], ['Iceland', 'is'], ['Switzerland', 'ch'],
  ['Austria', 'at'], ['Poland', 'pl'], ['Czechia', 'cz'], ['Slovakia', 'sk'], ['Slovenia', 'si'],
  ['Hungary', 'hu'], ['Romania', 'ro'], ['Bulgaria', 'bg'], ['Greece', 'gr'], ['Türkiye', 'tr'],
  ['Ukraine', 'ua'], ['Serbia', 'rs'], ['Montenegro', 'me'], ['Bosnia and Herzegovina', 'ba'],
  ['North Macedonia', 'mk'], ['Albania', 'al'], ['Kosovo', 'xk'], ['Georgia', 'ge'], ['Armenia', 'am'],
  ['Azerbaijan', 'az'], ['Belarus', 'by'], ['Moldova', 'md'], ['Israel', 'il'], ['Cyprus', 'cy'],
  ['Malta', 'mt'], ['Luxembourg', 'lu'], ['Latvia', 'lv'], ['Lithuania', 'lt'], ['Estonia', 'ee'],
  ['Faroe Islands', 'fo'], ['Gibraltar', 'gi'], ['Andorra', 'ad'], ['San Marino', 'sm'], ['Liechtenstein', 'li'],
  ['Kazakhstan', 'kz'], ['Russia', 'ru'],

  // Janubiy Amerika
  ['Argentina', 'ar'], ['Brazil', 'br'], ['Uruguay', 'uy'], ['Colombia', 'co'], ['Ecuador', 'ec'],
  ['Paraguay', 'py'], ['Peru', 'pe'], ['Chile', 'cl'], ['Bolivia', 'bo'], ['Venezuela', 've'],

  // Shimoliy Amerika, Karib havzasi, Markaziy Amerika
  ['United States', 'us'], ['Mexico', 'mx'], ['Canada', 'ca'], ['Panama', 'pa'], ['Costa Rica', 'cr'],
  ['Honduras', 'hn'], ['Jamaica', 'jm'], ['Haiti', 'ht'], ['Curaçao', 'cw'], ['Guatemala', 'gt'],
  ['El Salvador', 'sv'], ['Nicaragua', 'ni'], ['Trinidad and Tobago', 'tt'], ['Cuba', 'cu'],
  ['Dominican Republic', 'do'], ['Suriname', 'sr'],

  // Osiyo
  ['Japan', 'jp'], ['South Korea', 'kr'], ['China', 'cn'], ['Australia', 'au'], ['Iran', 'ir'],
  ['Iraq', 'iq'], ['Saudi Arabia', 'sa'], ['Qatar', 'qa'], ['United Arab Emirates', 'ae'], ['Uzbekistan', 'uz'],
  ['Jordan', 'jo'], ['Bahrain', 'bh'], ['Oman', 'om'], ['Kuwait', 'kw'], ['Syria', 'sy'], ['Lebanon', 'lb'],
  ['Palestine', 'ps'], ['Indonesia', 'id'], ['Thailand', 'th'], ['Vietnam', 'vn'], ['Malaysia', 'my'],
  ['Philippines', 'ph'], ['India', 'in'], ['Hong Kong', 'hk'], ['Chinese Taipei', 'tw'], ['Kyrgyzstan', 'kg'],
  ['Tajikistan', 'tj'], ['Turkmenistan', 'tm'],

  // Afrika
  ['Morocco', 'ma'], ['Senegal', 'sn'], ['Egypt', 'eg'], ['Algeria', 'dz'], ['Tunisia', 'tn'], ['Nigeria', 'ng'],
  ['Ghana', 'gh'], ['Cameroon', 'cm'], ['Ivory Coast', 'ci'], ['Mali', 'ml'], ['South Africa', 'za'],
  ['DR Congo', 'cd'], ['Cape Verde', 'cv'], ['Burkina Faso', 'bf'], ['Guinea', 'gn'], ['Benin', 'bj'],
  ['Togo', 'tg'], ['Libya', 'ly'], ['Sudan', 'sd'], ['Mauritania', 'mr'], ['Gabon', 'ga'], ['Angola', 'ao'],
  ['Zambia', 'zm'], ['Kenya', 'ke'], ['Uganda', 'ug'], ['Tanzania', 'tz'], ['Zimbabwe', 'zw'],
  ['Mozambique', 'mz'], ['Madagascar', 'mg'], ['Namibia', 'na'], ['Botswana', 'bw'], ['Ethiopia', 'et'],
  ['Rwanda', 'rw'], ['Burundi', 'bi'], ['Equatorial Guinea', 'gq'], ['Central African Republic', 'cf'],
  ['Comoros', 'km'], ['Mauritius', 'mu'], ['Seychelles', 'sc'],

  // Okeaniya
  ['New Zealand', 'nz'], ['Papua New Guinea', 'pg'], ['Fiji', 'fj'], ['Solomon Islands', 'sb'],
];

module.exports = {
  CLUBS: [...new Set(CLUBS)],
  COUNTRIES: COUNTRIES.map(([name, iso]) => ({ name, flagUrl: flag(iso) })),
};
