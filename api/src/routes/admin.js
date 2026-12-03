// Admin tools plus the public "report" endpoint.
import { Router } from 'express';
import User from '../models/User.js';
import Job from '../models/Job.js';
import { Report } from '../models/others.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncRoute, httpError, normalisePhone } from '../lib/http.js';
import { daysFromNow } from '../lib/rules.js';

export const adminRouter = Router();
export const reportsRouter = Router();

// GET /api/admin/users?phone=0300...&flagged=true&role=worker
adminRouter.get('/users', requireAuth('admin'), asyncRoute(async (req, res) => {
  const filter = {};
  if (req.query.phone) filter.phone = normalisePhone(req.query.phone);
  if (req.query.flagged === 'true') filter.flaggedForReview = true;
  if (req.query.role) filter.role = req.query.role;
  if (req.query.status) filter.status = req.query.status;
  const users = await User.find(filter).sort({ createdAt: -1 }).limit(100);
  res.json({
    users: users.map((u) => ({
      ...u.toPublic(), phone: u.phone, username: u.username, email: u.email, strikes: u.strikes, flaggedForReview: u.flaggedForReview,
      suspendedUntil: u.suspendedUntil,
    })),
  });
}));

// PATCH /api/admin/users/:id  { verified?, founding?, featured?, action?: 'suspend'|'ban'|'reinstate', days? }
adminRouter.patch('/users/:id', requireAuth('admin'), asyncRoute(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw httpError(404, 'User not found');
  const { verified, founding, featured, action, days, clearFlag } = req.body;

  if (verified !== undefined) user.badges.verified = Boolean(verified);
  if (founding !== undefined) user.badges.founding = Boolean(founding);
  if (featured !== undefined && user.workerProfile) user.workerProfile.featured = Boolean(featured);
  if (clearFlag) user.flaggedForReview = false;

  if (action === 'suspend') {
    user.status = 'suspended';
    user.suspendedUntil = days ? daysFromNow(Number(days)) : undefined;
  } else if (action === 'ban') {
    user.status = 'banned';
  } else if (action === 'reinstate') {
    user.status = 'active';
    user.suspendedUntil = undefined;
  }

  await user.save();
  res.json({ user: { ...user.toPublic(), phone: user.phone } });
}));

// GET /api/admin/reports?status=open|closed|all
adminRouter.get('/reports', requireAuth('admin'), asyncRoute(async (req, res) => {
  const status = req.query.status || 'open';
  const filter = status === 'all' ? {} : { status: ['open', 'closed'].includes(status) ? status : 'open' };
  const reports = await Report.find(filter)
    .sort({ createdAt: -1 })
    .limit(100)
    .populate('from', 'name role phone')
    .populate('against', 'name role status phone');
  res.json({ reports });
}));

adminRouter.patch('/reports/:id', requireAuth('admin'), asyncRoute(async (req, res) => {
  const nextStatus = req.body?.status === 'open' ? 'open' : 'closed';
  const report = await Report.findByIdAndUpdate(req.params.id, { status: nextStatus }, { new: true });
  if (!report) throw httpError(404, 'Report not found');
  res.json({ report });
}));

// POST /api/reports  { againstId? | phone?, reason, safety }
// Anyone logged in can report anyone (by user id or mobile number). A safety
// report pauses the account straight away until an admin looks at it, but only
// when the two have had a job together, so nobody can pause a stranger's account
// just by typing their number. Other safety reports go to the admin queue marked "safety".
reportsRouter.post('/', requireAuth('customer', 'worker'), asyncRoute(async (req, res) => {
  const { againstId, phone: rawPhone, reason, safety = false } = req.body;
  if (!reason?.trim()) throw httpError(400, 'Say what happened');

  let against = null;
  if (againstId) {
    against = await User.findById(againstId);
  } else if (rawPhone) {
    const phone = normalisePhone(rawPhone);
    if (!phone) throw httpError(400, 'Enter a mobile number like 0300 1234567', { code: 'bad_phone' });
    against = await User.findOne({ phone, role: { $in: ['customer', 'worker'] } });
  } else {
    throw httpError(400, 'Choose who to report or enter their mobile number');
  }

  if (!against) throw httpError(404, 'No user found with that account or number', { code: 'not_registered' });
  if (against._id.equals(req.user._id)) throw httpError(400, "You can't report yourself");

  const report = await Report.create({ from: req.user._id, against: against._id, reason: reason.trim().slice(0, 1000), safety: Boolean(safety) });
  const metThem = await Job.exists({
    $or: [{ customer: req.user._id, worker: against._id }, { customer: against._id, worker: req.user._id }],
  });
  if (safety && metThem && against.status === 'active' && against.role !== 'admin') {
    against.status = 'suspended';
    against.suspendedUntil = undefined;
    await against.save();
  }
  res.status(201).json({ report: { id: report._id, against: { id: against._id, name: against.name } } });
}));
