const User = require('../models/User');
const adminSettings = require('./adminSettings');
const { getIO } = require('../config/socket');

// Count a job only once, even when edits or concurrent moderation passes recheck it.
async function enforceFakeJobLimit(job, result) {
  if (result?.decision !== 'reject' || result.approved !== false || !job?._id || !job.postedBy) return null;
  const settings = await adminSettings.getAdminSettings();
  if (settings.autoBlockFakeJobs !== true) return null;
  const owner = job.postedBy._id || job.postedBy;
  const eligible = { _id: owner, isAdmin: { $ne: true }, isSuperAdmin: { $ne: true }, isBlocked: { $ne: true } };
  await User.updateOne(
    { ...eligible, fakeJobIds: { $ne: job._id } },
    { $addToSet: { fakeJobIds: job._id }, $inc: { fakeJobStrikeCount: 1 } }
  );
  const threshold = Math.min(50, Math.max(1, Math.floor(Number(settings.autoBlockThreshold) || 3)));
  const user = await User.findOneAndUpdate(
    { ...eligible, fakeJobStrikeCount: { $gte: threshold } },
    { $set: { isBlocked: true, blockedAt: new Date(), blockedReason: `Automatically suspended after ${threshold} distinct jobs were detected as fake by safety checks.` } },
    { returnDocument: 'after' }
  ).select('name email profilePic badges category isBlocked blockedReason blockedAt adminNotes');
  if (!user) return null;
  try {
    const room = getIO().to(user._id.toString());
    room.emit('force_logout', { message: 'Your account has been suspended.', reason: user.blockedReason, user });
    room.disconnectSockets(true);
  } catch { /* HTTP authentication still blocks the account without a socket server. */ }
  return user;
}

module.exports = { enforceFakeJobLimit };
