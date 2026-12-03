// One-time codes for sign-up, "forgot PIN" and changing number. The code itself
// is stored hashed (like a PIN), and MongoDB deletes each document by itself once
// expiresAt passes (the TTL index below), so old codes never pile up.
//   Customers: sent to an email address. Workers: sent to a phone (SMS / WhatsApp).
// An email code that was typed correctly is kept (verifiedAt) for 15 minutes as
// proof, and is used up when the account is made or the PIN is reset.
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
