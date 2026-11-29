import mongoose from 'mongoose';

const translationCacheSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    targetLang: {
      type: String,
      enum: ['si', 'en'],
      required: true,
    },
    sourceText: {
      type: String,
      required: true,
    },
    translatedText: {
      type: String,
      required: true,
    },
  },
  { timestamps: true }
);

export default mongoose.model('TranslationCache', translationCacheSchema);
