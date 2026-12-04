import mongoose from 'mongoose';

const { Schema } = mongoose;

const otpSchema = new Schema({
  phone: String,
  email: String,
  app: { type: String, enum: ['customer', 'worker'] },
  purpose: { type: String, enum: ['signup', 'reset', 'change'], required: true },
  channel: { type: String, enum: ['sms', 'whatsapp', 'email'], required: true },
  codeHash: { type: String, required: true },
  tries: { type: Number, default: 0 },
  verifiedAt: Date,
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
otpSchema.index({ phone: 1, purpose: 1 });
otpSchema.index({ email: 1, purpose: 1 });

export default mongoose.model('Otp', otpSchema);
