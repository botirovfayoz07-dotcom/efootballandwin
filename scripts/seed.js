// Ishlatish: node scripts/seed.js  — test uchun 12 ta o'yinchi va 2 ta pack
require('dotenv').config();
const mongoose = require('mongoose');
const Player = require('../server/models/Player');
const Pack = require('../server/models/Pack');

const SAMPLE = [
  ['Kylian Mbappe', 'PSG', 'France', 'ST', 91, 2500, 'Great'],
  ['Erling Haaland', 'Man City', 'Norway', 'ST', 92, 2800, 'Great'],
  ['Jude Bellingham', 'Real Madrid', 'England', 'CM', 90, 2300, 'Good'],
  ['Lamine Yamal', 'Barcelona', 'Spain', 'RW', 88, 2000, 'Good'],
  ['Kevin De Bruyne', 'Man City', 'Belgium', 'CAM', 89, 2200, 'Normal'],
  ['Virgil van Dijk', 'Liverpool', 'Netherlands', 'CB', 88, 1800, 'Good'],
  ['Thibaut Courtois', 'Real Madrid', 'Belgium', 'GK', 89, 1700, 'Normal'],
  ['Alphonso Davies', 'Bayern', 'Canada', 'LB', 84, 1100, 'Normal'],
  ['Rodri', 'Man City', 'Spain', 'CDM', 90, 2100, 'Great'],
  ['Bukayo Saka', 'Arsenal', 'England', 'RW', 87, 1600, 'Good'],
  ['Florian Wirtz', 'Leverkusen', 'Germany', 'CAM', 86, 1400, 'Normal'],
  ['Achraf Hakimi', 'PSG', 'Morocco', 'RB', 87, 1500, 'Good'],
];

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  await Player.deleteMany({});
  await Pack.deleteMany({});

  const players = [];
  for (let i = 0; i < SAMPLE.length; i++) {
    const [name, club, country, position, rating, price, mood] = SAMPLE[i];
    players.push(await Player.create({
      code: i + 1, name, club, country, position, rating, price, mood,
      points: rating * 10, category: 'box',
      photoUrl: '',
    }));
  }

  await Pack.create({
    name: 'Standart Box',
    category: 'box',
    price: 500,
    description: "Har xil reytingli o'yinchilar",
    entries: players.map((p) => ({ player: p._id, weight: null })),
  });

  console.log(`Seed tayyor: ${players.length} ta o'yinchi, 1 ta pack`);
  await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
