const mongoose = require('mongoose');
const { Schema } = mongoose;

// Online qidiruvdagi foydalanuvchilar. userId unique — bir kishi bir vaqtda faqat bitta qidiruvda.
const matchQueueSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  },
  { timestamps: true }
);

matchQueueSchema.index({ createdAt: 1 });

module.exports = mongoose.model('MatchQueue', matchQueueSchema);
