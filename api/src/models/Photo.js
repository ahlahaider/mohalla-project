import mongoose from 'mongoose';

const { Schema } = mongoose;

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const PHOTO_MAX_BYTES = 2.5 * 1024 * 1024;

const photoSchema = new Schema({
  key: { type: String, required: true, unique: true },
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  mime: { type: String, enum: PHOTO_TYPES, required: true },
  data: { type: Buffer, required: true },
  size: Number,
}, { timestamps: true });

export default mongoose.model('Photo', photoSchema);
