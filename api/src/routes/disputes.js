import { Router } from 'express';
import Job from '../models/Job.js';
import User from '../models/User.js';
import { Dispute, Vouch } from '../models/others.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncRoute, httpError, photoList } from '../lib/http.js';
import { applyStrike, agreementTotal, daysAgo, UNRESOLVED_FLAG, VOUCH } from '../lib/rules.js';

const router = Router();

const isParty = (d, user) => d.openedBy.equals(user._id) || d.against.equals(user._id);

router.post('/:id/statements', requireAuth('customer', 'worker'), asyncRoute(async (req, res) => {
  const dispute = await Dispute.findById(req.params.id);
  if (!dispute) throw httpError(404, 'Dispute not found');
  if (!isParty(dispute, req.user)) throw httpError(403, 'Not your dispute');
  if (dispute.status !== 'open') throw httpError(409, 'This dispute is closed');
  if (!req.body.text?.trim()) throw httpError(400, 'Say what happened');

  dispute.statements.push({ by: req.user._id, text: req.body.text.trim(), evidenceUrls: photoList(req.body.evidenceUrls, 3) });
  await dispute.save();
  res.status(201).json({ statements: dispute.statements.length });
}));

router.get('/', requireAuth('admin'), asyncRoute(async (req, res) => {
  const status = req.query.status || 'open';
  const filter = status === 'all'
    ? {}
    : status === 'closed'
      ? { status: { $in: ['upheld', 'unresolved', 'settled'] } }
      : { status };
  const sort = status === 'open' ? { createdAt: 1 } : { updatedAt: -1 };

  const disputes = await Dispute.find(filter)
    .sort(sort)
    .limit(100)
    .populate('openedBy', 'name role strikes')
    .populate('against', 'name role strikes')
    .populate('statements.by', 'name role')
    .populate('ruling.against', 'name role')
    .populate('ruling.admin', 'name')
    .populate('job');

  res.json({
    disputes: disputes.map((d) => ({
      id: d._id, type: d.type, status: d.status, createdAt: d.createdAt, respondBy: d.respondBy,
      openedBy: { id: d.openedBy._id, name: d.openedBy.name, role: d.openedBy.role, strikes: d.openedBy.strikes.length },
      against: { id: d.against._id, name: d.against.name, role: d.against.role, strikes: d.against.strikes.length },
      statements: d.statements.map((s) => ({ by: s.by?.name, role: s.by?.role, text: s.text, evidenceUrls: s.evidenceUrls, at: s.at })),
      record: d.job && {
        id: d.job._id, status: d.job.status, category: d.job.category, description: d.job.description,
        agreement: d.job.agreement, total: agreementTotal(d.job.agreement), payment: d.job.payment,
        onTime: d.job.onTime, completedAt: d.job.completedAt,
      },
      ruling: d.ruling?.at ? {
        against: d.ruling.against?._id,
        againstName: d.ruling.against?.name,
        note: d.ruling.note,
        adminName: d.ruling.admin?.name,
        at: d.ruling.at,
      } : undefined,
    })),
  });
}));

// POST /api/disputes/:id/ruling  { outcome, againstId?, note }
router.post('/:id/ruling', requireAuth('admin'), asyncRoute(async (req, res) => {
  const { outcome, againstId, note } = req.body;
  if (!['upheld', 'unresolved', 'settled'].includes(outcome)) throw httpError(400, 'Choose upheld, unresolved or settled');

  const dispute = await Dispute.findById(req.params.id);
  if (!dispute) throw httpError(404, 'Dispute not found');
  if (dispute.status !== 'open') throw httpError(409, 'Already ruled');

  let strike = null;
  let struck = null;

  if (outcome === 'upheld') {
    if (![dispute.openedBy.toString(), dispute.against.toString()].includes(String(againstId))) {
      throw httpError(400, 'Choose which party the record goes against');
    }
    struck = await User.findById(againstId);
    strike = applyStrike(struck, { reason: dispute.type, dispute: dispute._id });
    await struck.save();
    await penaliseVouchers(struck);
  }

  if (dispute.type === 'misconduct') {
    const suspendedId = dispute.against;
    const stillStruck = struck && struck._id.equals(suspendedId);
    if (!stillStruck) {
      await User.updateOne({ _id: suspendedId, status: 'suspended', suspendedUntil: { $exists: false } }, { status: 'active' });
    }
  }

  dispute.status = outcome;
  dispute.ruling = { against: outcome === 'upheld' ? againstId : undefined, note, admin: req.user._id, at: new Date() };
  await dispute.save();

  if (outcome === 'unresolved') await flagRepeatUnresolved([dispute.openedBy, dispute.against]);

  res.json({ status: dispute.status, strike });
}));

async function penaliseVouchers(worker) {
  if (worker.role !== 'worker' || worker.stats.jobsCompleted >= VOUCH.probationJobs) return;
  const vouches = await Vouch.find({ to: worker._id, active: true });
  for (const v of vouches) {
    const voucher = await User.findById(v.from);
    if (!voucher) continue;
    voucher.vouchWarnings += 1;
    if (voucher.vouchWarnings >= 2) voucher.vouchingRevoked = true;
    await voucher.save();
  }
}

async function flagRepeatUnresolved(userIds) {
  for (const id of userIds) {
    const count = await Dispute.countDocuments({
      status: 'unresolved',
      $or: [{ openedBy: id }, { against: id }],
      updatedAt: { $gte: daysAgo(UNRESOLVED_FLAG.withinDays) },
    });
    if (count >= UNRESOLVED_FLAG.count) await User.updateOne({ _id: id }, { flaggedForReview: true });
  }
}

router.get('/mine', requireAuth('customer', 'worker'), asyncRoute(async (req, res) => {
  const disputes = await Dispute.find({ $or: [{ openedBy: req.user._id }, { against: req.user._id }] })
    .sort({ createdAt: -1 }).populate('statements.by', 'name role');
  res.json({ disputes });
}));

export default router;
