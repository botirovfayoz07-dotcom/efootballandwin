function errorHandler(err, req, res, next) {
  if (err.status) return res.status(err.status).json({ error: err.message });
  if (err.name === 'ValidationError') {
    const msg = Object.values(err.errors).map((e) => e.message).join('; ');
    return res.status(400).json({ error: msg });
  }
  if (err.name === 'CastError') return res.status(400).json({ error: "Noto'g'ri ID" });
  if (err.code === 11000) return res.status(409).json({ error: "Bu ma'lumot allaqachon mavjud" });
  console.error('Server xatosi:', err);
  res.status(500).json({ error: 'Serverda xatolik yuz berdi' });
}
module.exports = { errorHandler };
