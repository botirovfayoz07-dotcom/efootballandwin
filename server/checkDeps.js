// Ishga tushishdan oldin kerakli paketlar o'rnatilganini tekshiradi.
// Sabab: kod fayllari yangilanib, package.json eski qolsa, server tushunarsiz xato bilan qulaydi.
const REQUIRED = ['express', 'mongoose', 'telegraf', 'dotenv', 'compression', 'socket.io', 'helmet', 'express-rate-limit'];

const missing = REQUIRED.filter((name) => {
  try {
    require.resolve(name);
    return false;
  } catch {
    return true;
  }
});

if (missing.length) {
  console.error('\n❌ O\'rnatilmagan paketlar: ' + missing.join(', '));
  console.error('   Sabab: repozitoriydagi package.json eski (yangi paketlar ro\'yxatida yo\'q).');
  console.error('   Yechim: yangi package.json ni GitHub ga yuklang va qayta deploy qiling (Render: Manual Deploy → Clear build cache & deploy).\n');
  process.exit(1);
}
