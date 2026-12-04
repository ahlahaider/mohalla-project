import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Otp from '../models/Otp.js';
import Job from '../models/Job.js';
import { Dispute, Vouch } from '../models/others.js';
import { config } from '../config.js';
import { signToken, requireAuth } from '../middleware/auth.js';
import { asyncRoute, httpError, normalisePhone, isPhotoUrl } from '../lib/http.js';
import { AREAS, CATEGORIES, isValidPin, recordWrongPin, lockMinutesLeft } from '../lib/rules.js';
import { OTP, CHANNELS, makeCode, sendCode } from '../lib/otp.js';
import { normaliseEmail, maskEmail } from '../lib/email.js';

const router = Router();

const PURPOSES = ['signup', 'reset', 'change']; // change = moving an account to a new number
const APPS = ['customer', 'worker'];
const PROOF_MINUTES = 15; // a correct email code stays usable this long

// The account belongs to the other app.
function wrongApp(user, app) {
  if (!user || !APPS.includes(app) || user.role === app) return;
  throw httpError(409, user.role === 'worker'
    ? 'This number is a worker account. Use the Mohalla Worker app.'
    : 'This number is a customer account. Use the Mohalla website.', { code: 'wrong_app', role: user.role });
}

function phoneOrFail(raw) {
  const phone = normalisePhone(raw);
  if (!phone) throw httpError(400, 'Enter a mobile number like 0300 1234567', { code: 'bad_phone' });
  return phone;
}

function emailOrFail(raw) {
  const email = normaliseEmail(raw);
  if (!email) throw httpError(400, 'Enter an email address like name@gmail.com', { code: 'bad_email' });
  return email;
}

export function normaliseUsername(raw) {
  if (typeof raw !== 'string') return null;
  const username = raw.trim().toLowerCase();
  return /^[a-z][a-z0-9._]{2,19}$/.test(username) ? username : null;
}

function usernameOrFail(raw) {
  const username = normaliseUsername(raw);
  if (!username) throw httpError(400, 'Use 3 to 20 letters or numbers, starting with a letter', { code: 'bad_username' });
  return username;
}

function loginQuery(body) {
  if (body.phone != null) return { phone: phoneOrFail(body.phone) };
  const typed = String(body.username ?? body.email ?? '').trim();
  if (typed.includes('@')) return { email: emailOrFail(typed) };
  const phone = normalisePhone(typed);
  if (phone) return { phone };
  return { username: usernameOrFail(typed) };
}

const mailRequests = new Map();
function limitMail(req) {
  if (config.otp.emailMode === 'demo') return; // nothing is really sent
  const now = Date.now();
  for (const [key, entry] of mailRequests) if (entry.until <= now) mailRequests.delete(key);
  const entry = mailRequests.get(req.ip) || { count: 0, until: now + 60 * 60 * 1000 };
  if (entry.count >= 10) throw httpError(429, 'Too many codes asked for. Please try again later.', { code: 'email_rate_limit' });
  entry.count += 1;
  mailRequests.set(req.ip, entry);
}

async function waitBeforeResend(query) {
  const last = await Otp.findOne(query).sort({ createdAt: -1 });
  const waitSeconds = last ? Math.ceil(OTP.resendSeconds - (Date.now() - last.createdAt) / 1000) : 0;
  if (waitSeconds > 0) throw httpError(429, `Wait ${waitSeconds} seconds before asking again.`, { code: 'otp_wait', seconds: waitSeconds });
}

const blocked = (user) => {
  if (user.status === 'banned') throw httpError(403, 'This account is banned', { code: 'banned' });
  if (user.status === 'closed') throw httpError(403, 'This account was closed', { code: 'account_closed' });
};

const loginReply = (user) => ({
  token: signToken(user),
  user: { ...user.toPublic(), phone: user.phone, username: user.username, email: user.email, language: user.language },
});

const makeTicket = (phone, purpose) => jwt.sign({ phone, purpose: `otp-${purpose}` }, config.jwtSecret, { expiresIn: `${PROOF_MINUTES}m` });

function readTicket(ticket, purpose) {
  try {
    const payload = jwt.verify(ticket || '', config.jwtSecret);
    if (payload.purpose === `otp-${purpose}` && payload.phone) return payload.phone;
  } catch {}
  throw httpError(401, 'Your code expired. Ask for a new one.', { code: 'otp_expired' });
}

const codeExpired = () => httpError(401, 'Your code expired. Ask for a new one.', { code: 'otp_expired' });

async function emailTicket(ticket, purpose) {
  let payload;
  try { payload = jwt.verify(ticket || '', config.jwtSecret); } catch {}
  if (!payload || payload.purpose !== `otp-${purpose}` || !payload.email || !payload.otpId) throw codeExpired();
  const proof = await Otp.findOne({
    _id: payload.otpId, email: payload.email, purpose, channel: 'email', verifiedAt: { $ne: null }, expiresAt: { $gt: new Date() },
  });
  if (!proof) throw codeExpired();
  return { email: payload.email, phone: payload.phone, proof };
}

async function useUpProof(proof) {
  if (!(await Otp.findOneAndDelete({ _id: proof._id, verifiedAt: { $ne: null } }))) throw codeExpired();
}

router.post('/phone', asyncRoute(async (req, res) => {
  const phone = phoneOrFail(req.body.phone);
  const user = await User.findOne({ phone }, 'role');
  wrongApp(user, req.body.app);
  res.json({ phone, registered: Boolean(user) });
}));

router.post('/check', asyncRoute(async (req, res) => {
  const user = await User.findOne(loginQuery(req.body), 'role');
  wrongApp(user, req.body.app);
  res.json({ registered: Boolean(user) });
}));

router.post('/username/free', asyncRoute(async (req, res) => {
  const username = usernameOrFail(req.body.username);
  res.json({ username, free: !(await User.exists({ username })) });
}));

router.post('/otp/request', asyncRoute(async (req, res) => {
  const { channel, purpose = 'signup', app } = req.body;
  if (!CHANNELS.includes(channel)) throw httpError(400, 'Choose how to get the code');
  if (!PURPOSES.includes(purpose)) throw httpError(400, 'Unknown purpose');
  if (app === 'customer' && channel !== 'email' && purpose !== 'change') throw httpError(400, 'Customers get their code by email.', { code: 'email_required' });
  if (channel === 'email') return emailCode(req, res, purpose);

  const phone = phoneOrFail(req.body.phone);
  const registered = await User.findOne({ phone }, 'role');
  if (purpose === 'change' && registered) throw httpError(409, 'This number already has an account.', { code: 'number_taken' });
  if (purpose !== 'change') wrongApp(registered, app);
  if (purpose === 'reset' && registered?.role === 'admin') throw httpError(404, 'No account with this number yet.', { code: 'not_registered' });
  if (purpose === 'signup' && registered) throw httpError(409, 'This number already has an account. Enter your PIN.', { code: 'already_registered' });
  if (purpose === 'reset' && !registered) throw httpError(404, 'No account with this number yet.', { code: 'not_registered' });

  // Stop someone pressing "send again" over and over.
  await waitBeforeResend({ phone, purpose });

  const code = makeCode(channel);
  await Otp.deleteMany({ phone, purpose }); // only the newest code works
  const otp = await Otp.create({
    phone, purpose, channel, app: APPS.includes(app) ? app : undefined,
    codeHash: await bcrypt.hash(code, 8),
    expiresAt: new Date(Date.now() + OTP.validMinutes * 60 * 1000),
  });

  let sent;
  try {
    sent = await sendCode({ phone, channel, code });
  } catch (err) {
    await otp.deleteOne(); // nothing was delivered, so let them try again straight away
    throw err;
  }

  res.json({
    channel,
    validMinutes: OTP.validMinutes,
    resendSeconds: OTP.resendSeconds,
    ...(sent.demo && { demoCode: code }),
  });
}));

async function emailCode(req, res, purpose) {
  if (req.body.app !== 'customer') throw httpError(400, 'Choose SMS or WhatsApp');
  if (purpose === 'change') throw httpError(400, 'Unknown purpose');

  let email;
  let phone;
  if (purpose === 'signup') {
    email = emailOrFail(req.body.email);
    phone = phoneOrFail(req.body.phone);
    const hasNumber = await User.findOne({ phone }, 'role');
    wrongApp(hasNumber, 'customer');
    if (hasNumber) throw httpError(409, 'This number already has an account. Log in instead.', { code: 'already_registered' });
    if (await User.exists({ email })) throw httpError(409, 'This email already has an account. Log in instead.', { code: 'email_taken' });
  } else {
    const user = await User.findOne(loginQuery(req.body));
    if (!user || user.role === 'admin') throw httpError(404, 'No account with this username.', { code: 'not_registered' });
    wrongApp(user, 'customer');
    blocked(user);
    if (!user.email || !user.emailVerifiedAt) throw httpError(409, 'This account has no email yet. Contact Mohalla for help.', { code: 'no_verified_email' });
    email = user.email;
  }

  await waitBeforeResend({ email, purpose });
  limitMail(req);

  const code = makeCode('email');
  await Otp.deleteMany({ email, purpose }); // only the newest code works
  const otp = await Otp.create({
    email, phone, app: 'customer', purpose, channel: 'email',
    codeHash: await bcrypt.hash(code, 8),
    expiresAt: new Date(Date.now() + OTP.validMinutes * 60 * 1000),
  });

  let sent;
  try {
    sent = await sendCode({ email, channel: 'email', code });
  } catch (err) {
    await otp.deleteOne();
    throw err;
  }

  res.json({
    channel: 'email',
    challengeId: otp._id, // the app sends this back with the code
    recipient: maskEmail(email),
    validMinutes: OTP.validMinutes,
    resendSeconds: OTP.resendSeconds,
    ...(sent.demo && { demoCode: code }), // only when OTP_EMAIL_MODE=demo
  });
}

router.post('/otp/verify', asyncRoute(async (req, res) => {
  const { purpose = 'signup' } = req.body;
  if (!PURPOSES.includes(purpose)) throw httpError(400, 'Unknown purpose');
  if (req.body.challengeId !== undefined) return verifyEmailCode(req, res, purpose);

  const phone = phoneOrFail(req.body.phone);
  const otp = await Otp.findOne({ phone, purpose, channel: { $ne: 'email' } }).sort({ createdAt: -1 });
  if (!otp || otp.expiresAt < new Date()) throw httpError(400, 'This code expired. Ask for a new one.', { code: 'otp_expired' });
  if (otp.tries >= OTP.maxTries) throw httpError(429, 'Too many wrong codes. Ask for a new one.', { code: 'otp_too_many' });

  if (!(await bcrypt.compare(String(req.body.code ?? ''), otp.codeHash))) {
    otp.tries += 1;
    await otp.save();
    throw httpError(400, 'That code is not right. Check the message and try again.', { code: 'otp_wrong', triesLeft: OTP.maxTries - otp.tries });
  }

  await otp.deleteOne(); // a code works once
  res.json({ ticket: makeTicket(phone, purpose) });
}));

async function verifyEmailCode(req, res, purpose) {
  const { challengeId } = req.body;
  const expired = () => httpError(400, 'This code expired. Ask for a new one.', { code: 'otp_expired' });
  if (!mongoose.isValidObjectId(challengeId)) throw expired();
  const now = new Date();
  const found = await Otp.findOne({ _id: challengeId, purpose, channel: 'email', verifiedAt: null, expiresAt: { $gt: now } });
  if (!found) throw expired();
  if (found.tries >= OTP.maxTries) throw httpError(429, 'Too many wrong codes. Ask for a new one.', { code: 'otp_too_many' });

  const otp = await Otp.findOneAndUpdate(
    { _id: found._id, verifiedAt: null, tries: { $lt: OTP.maxTries } },
    { $inc: { tries: 1 } },
    { new: true },
  );
  if (!otp) throw httpError(429, 'Too many wrong codes. Ask for a new one.', { code: 'otp_too_many' });
  if (!(await bcrypt.compare(String(req.body.code ?? ''), otp.codeHash))) {
    throw httpError(400, 'That code is not right. Check the email and try again.', { code: 'otp_wrong', triesLeft: OTP.maxTries - otp.tries });
  }

  const verified = await Otp.findOneAndUpdate(
    { _id: otp._id, verifiedAt: null },
    { verifiedAt: now, expiresAt: new Date(now.getTime() + PROOF_MINUTES * 60 * 1000) },
    { new: true },
  );
  if (!verified) throw expired();
  const ticket = jwt.sign({ email: otp.email, phone: otp.phone, otpId: String(otp._id), purpose: `otp-${purpose}` }, config.jwtSecret, { expiresIn: `${PROOF_MINUTES}m` });
  res.json({ ticket, ...(purpose === 'reset' && { recipient: maskEmail(otp.email) }) });
}

router.post('/register', asyncRoute(async (req, res) => {
  const { role, name, language } = req.body;
  if (!APPS.includes(role)) throw httpError(400, 'Choose customer or worker');
  if (req.body.phone !== undefined) phoneOrFail(req.body.phone); // a typo'd number fails early
  const proofFor = role === 'customer' ? await emailTicket(req.body.ticket, 'signup') : { phone: readTicket(req.body.ticket, 'signup') };
  if (!name?.trim()) throw httpError(400, 'Enter your name', { code: 'no_name' });
  if (!isValidPin(req.body.pin)) throw httpError(400, 'Choose 4 numbers for your PIN', { code: 'bad_pin' });

  const fields = {
    role,
    name: name.trim(),
    // bcrypt stores a one-way hash, so even we can't read the PIN back.
    passwordHash: await bcrypt.hash(req.body.pin, 10),
    language: ['en', 'roman-ur'].includes(language) ? language : undefined,
  };

  if (role === 'customer') {
    const username = usernameOrFail(req.body.username);
    if (await User.exists({ username })) throw httpError(409, 'Someone already has this username. Try another.', { code: 'username_taken' });
    if (await User.exists({ email: proofFor.email })) throw httpError(409, 'This email already has an account. Log in instead.', { code: 'email_taken' });
    if (!proofFor.phone) throw codeExpired(); // an old code from before numbers were asked: start again
    if (await User.exists({ phone: proofFor.phone })) throw httpError(409, 'That number already has an account', { code: 'already_registered' });
    if (req.body.area && !AREAS[req.body.area]) throw httpError(400, 'Unknown area');
    Object.assign(fields, { username, email: proofFor.email, emailVerifiedAt: proofFor.proof.verifiedAt, phone: proofFor.phone, area: req.body.area });
    await useUpProof(proofFor.proof); // one code, one account
  } else {
    if (await User.exists({ phone: proofFor.phone })) throw httpError(409, 'That number already has an account', { code: 'already_registered' });
    Object.assign(fields, { phone: proofFor.phone }, workerFields(req.body));
  }

  let user;
  try {
    user = await User.create(fields);
  } catch (err) {
    // Two people picking the same username at the same moment.
    if (err.code === 11000 && err.keyPattern?.username) throw httpError(409, 'Someone already has this username. Try another.', { code: 'username_taken' });
    if (err.code === 11000) throw httpError(409, 'That number or email already has an account', { code: 'already_registered' });
    throw err;
  }
  res.status(201).json(loginReply(user));
}));

// Checks the work details a new worker filled in.
function workerFields({ workerProfile: p = {}, assistedBy, photoUrl }) {
  const skills = [...new Set(p.skills || [])].filter((c) => CATEGORIES.includes(c));
  const areasServed = [...new Set(p.areasServed || [])].filter((a) => AREAS[a]);
  if (!skills.length) throw httpError(400, 'Choose the work you do', { code: 'no_skills' });
  if (!areasServed.length) throw httpError(400, 'Choose the areas you work in', { code: 'no_areas' });
  const priceMin = p.priceMin == null || p.priceMin === '' ? undefined : Number(p.priceMin);
  if (priceMin !== undefined && (!Number.isFinite(priceMin) || priceMin < 0)) throw httpError(400, 'Enter your starting price in rupees', { code: 'bad_price' });

  const fields = {
    area: areasServed[0],
    photoUrl: isPhotoUrl(photoUrl) ? photoUrl : undefined,
    workerProfile: {
      skills,
      areasServed,
      priceMin,
      priceMax: p.priceMax == null ? undefined : Number(p.priceMax) || undefined,
      gender: ['female', 'male'].includes(p.gender) ? p.gender : 'unspecified',
      availableToday: true, // new workers start "working today" so customers can find them
    },
  };

  if (assistedBy?.name?.trim()) {
    const helperPhone = assistedBy.phone ? normalisePhone(assistedBy.phone) : undefined;
    if (assistedBy.phone && !helperPhone) throw httpError(400, "The helper's number doesn't look right", { code: 'bad_helper_phone' });
    fields.assistedBy = {
      name: assistedBy.name.trim().slice(0, 80),
      phone: helperPhone,
      relation: ['shop', 'friend', 'family'].includes(assistedBy.relation) ? assistedBy.relation : 'other',
    };
  }
  return fields;
}

router.post('/login', asyncRoute(async (req, res) => {
  let query;
  try { query = loginQuery(req.body); } catch { query = null; } // badly typed = no such account
  const user = query && await User.findOne(query).select('+passwordHash');
  const secret = String(req.body.pin ?? req.body.password ?? '');

  if (user) {
    wrongApp(user, req.body.app);
    const minutes = lockMinutesLeft(user);
    if (minutes) throw httpError(423, `Too many wrong tries. Try again in ${minutes} minutes.`, { code: 'pin_locked', minutes });
  }

  const ok = user && await bcrypt.compare(secret, user.passwordHash);
  if (!ok) {
    if (user) {
      const result = recordWrongPin(user);
      await user.save();
      if (result.locked) throw httpError(423, `Too many wrong tries. Try again in ${result.minutes} minutes.`, { code: 'pin_locked', minutes: result.minutes });
      throw httpError(401, 'Wrong details or PIN', { code: 'pin_wrong', triesLeft: result.triesLeft });
    }
    throw httpError(401, 'Wrong details or PIN', { code: 'pin_wrong' });
  }
  blocked(user);

  if (user.failedLogins || user.lockedUntil) {
    user.failedLogins = 0;
    user.lockedUntil = undefined;
    await user.save();
  }
  res.json(loginReply(user));
}));

router.post('/pin/reset', asyncRoute(async (req, res) => {
  let byEmail = false;
  try { byEmail = Boolean(jwt.verify(req.body.ticket || '', config.jwtSecret).email); } catch {}

  let user;
  let proof;
  if (byEmail) {
    const t = await emailTicket(req.body.ticket, 'reset');
    proof = t.proof;
    user = await User.findOne({ email: t.email, emailVerifiedAt: { $ne: null }, role: 'customer' });
  } else {
    user = await User.findOne({ phone: readTicket(req.body.ticket, 'reset'), role: { $in: APPS } });
  }
  if (!isValidPin(req.body.pin)) throw httpError(400, 'Choose 4 numbers for your PIN', { code: 'bad_pin' });
  if (!user) throw httpError(404, 'No account with these details.', { code: 'not_registered' });
  wrongApp(user, req.body.app);
  blocked(user);
  if (proof) await useUpProof(proof);

  user.passwordHash = await bcrypt.hash(req.body.pin, 10);
  user.failedLogins = 0;
  user.lockedUntil = undefined;
  await user.save();
  res.json(loginReply(user));
}));

async function checkPin(userId, pin) {
  const user = await User.findById(userId).select('+passwordHash');
  const minutes = lockMinutesLeft(user);
  if (minutes) throw httpError(423, `Too many wrong tries. Try again in ${minutes} minutes.`, { code: 'pin_locked', minutes });
  if (!(await bcrypt.compare(String(pin ?? ''), user.passwordHash))) {
    const result = recordWrongPin(user);
    await user.save();
    if (result.locked) throw httpError(423, `Too many wrong tries. Try again in ${result.minutes} minutes.`, { code: 'pin_locked', minutes: result.minutes });
    throw httpError(401, 'Wrong PIN', { code: 'pin_wrong', triesLeft: result.triesLeft });
  }
  if (user.failedLogins) { user.failedLogins = 0; await user.save(); }
  return user;
}

router.post('/pin/change', requireAuth('customer', 'worker'), asyncRoute(async (req, res) => {
  if (!isValidPin(req.body.newPin)) throw httpError(400, 'Choose 4 numbers for your PIN', { code: 'bad_pin' });
  const user = await checkPin(req.user._id, req.body.pin);
  user.passwordHash = await bcrypt.hash(req.body.newPin, 10);
  await user.save();
  res.json({ ok: true });
}));

router.post('/phone/change', requireAuth('customer', 'worker'), asyncRoute(async (req, res) => {
  const phone = readTicket(req.body.ticket, 'change');
  if (await User.exists({ phone })) throw httpError(409, 'This number already has an account.', { code: 'number_taken' });
  req.user.phone = phone;
  await req.user.save();
  res.json({ phone });
}));

router.post('/close', requireAuth('customer', 'worker'), asyncRoute(async (req, res) => {
  await checkPin(req.user._id, req.body.pin);
  const me = req.user._id;
  const side = req.user.role === 'worker' ? 'worker' : 'customer';
  if (await Job.exists({ [side]: me, status: { $in: ['accepted', 'agreed'] } })) {
    throw httpError(409, 'Finish or cancel your jobs first', { code: 'active_jobs' });
  }
  if (await Dispute.exists({ status: 'open', $or: [{ openedBy: me }, { against: me }] })) {
    throw httpError(409, 'Wait until Mohalla decides your open problem report', { code: 'open_dispute' });
  }

  if (side === 'customer') {
    await Job.updateMany({ customer: me, status: { $in: ['requested', 'open'] } }, { status: 'cancelled', cancelledBy: me });
  } else {
    await Job.updateMany({ worker: me, status: 'requested' }, { status: 'declined' });
    await Vouch.updateMany({ from: me, active: true }, { active: false });
    req.user.workerProfile.availableToday = false;
  }
  req.user.status = 'closed';
  req.user.closedAt = new Date();
  await req.user.save();
  res.json({ ok: true });
}));

// GET /auth/me - who am I? The apps call this on start-up.
router.get('/me', requireAuth(), (req, res) => {
  res.json({ user: { ...req.user.toPublic(), phone: req.user.phone, username: req.user.username, email: req.user.email, address: req.user.address, language: req.user.language, strikes: req.user.strikes.length, assistedBy: req.user.assistedBy?.name ? { name: req.user.assistedBy.name, relation: req.user.assistedBy.relation } : undefined } });
});

export default router;
