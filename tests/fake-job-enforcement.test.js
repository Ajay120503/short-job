const { test } = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/User');
const settings = require('../utils/adminSettings');
const { enforceFakeJobLimit } = require('../utils/fakeJobEnforcement');
const rejected = { approved: false, decision: 'reject' };
const owner = '64b000000000000000000001';
const job = n => ({ _id: String(n).padStart(24, '0'), postedBy: owner });

function setup(t, config = {}) {
  const current = { autoBlockFakeJobs: true, autoBlockThreshold: 3, ...config };
  const user = { _id: owner, isBlocked: false, fakeJobStrikeCount: 0, ids: new Set() };
  let blocks = 0;
  t.mock.method(settings, 'getAdminSettings', async () => current);
  const eligible = filter => filter._id === user._id && !user.isBlocked && !user.isAdmin && !user.isSuperAdmin;
  const record = t.mock.method(User, 'updateOne', async (filter, update) => {
    assert.deepEqual(filter.isAdmin, { $ne: true });
    assert.deepEqual(filter.isSuperAdmin, { $ne: true });
    assert.deepEqual(filter.isBlocked, { $ne: true });
    assert.equal(filter.fakeJobIds.$ne, update.$addToSet.fakeJobIds);
    assert.equal(update.$inc.fakeJobStrikeCount, 1);
    if (!eligible(filter) || user.ids.has(filter.fakeJobIds.$ne)) return {modifiedCount:0};
    user.ids.add(update.$addToSet.fakeJobIds);
    user.fakeJobStrikeCount++;
    return {modifiedCount:1};
  });
  t.mock.method(User, 'findOneAndUpdate', (filter, update, options) => ({select:async () => {
    assert.equal(options.returnDocument, 'after');
    assert.deepEqual(filter.isBlocked, { $ne: true });
    if (!eligible(filter) || user.fakeJobStrikeCount < filter.fakeJobStrikeCount.$gte) return null;
    blocks++;
    Object.assign(user, update.$set);
    return user;
  }}));
  return { user, current, record, blocks: () => blocks };
}

test('disabled setting, approved jobs and caution-only jobs never add strikes', async t => {
  const {record,current}=setup(t,{autoBlockFakeJobs:false});
  await enforceFakeJobLimit(job(1),rejected);
  current.autoBlockFakeJobs=true;
  await enforceFakeJobLimit(job(1),{approved:true,decision:'review'});
  await enforceFakeJobLimit(job(1),{approved:true,decision:'approve'});
  await enforceFakeJobLimit(job(1),null);
  assert.equal(record.mock.callCount(),0);
});

test('three distinct fake jobs block the owner; repeated checks count once', async t => {
  const {user,blocks}=setup(t);
  await enforceFakeJobLimit(job(1),rejected);
  await enforceFakeJobLimit(job(1),rejected);
  assert.equal(user.fakeJobStrikeCount,1);assert.equal(user.isBlocked,false);
  await enforceFakeJobLimit(job(2),rejected);
  assert.equal(user.isBlocked,false);
  const blocked=await enforceFakeJobLimit({...job(3),postedBy:{_id:owner}},rejected);
  assert.equal(blocked,user);assert.equal(user.fakeJobStrikeCount,3);assert.equal(user.isBlocked,true);
  assert.match(user.blockedReason,/3 distinct jobs/);assert.ok(user.blockedAt instanceof Date);
  await enforceFakeJobLimit(job(3),rejected);
  assert.equal(blocks(),1);
});

test('concurrent duplicate detections cannot inflate strikes or block twice', async t => {
  const {user,blocks}=setup(t);
  await Promise.all(Array.from({length:10},()=>enforceFakeJobLimit(job(1),rejected)));
  assert.equal(user.fakeJobStrikeCount,1);assert.equal(user.isBlocked,false);
  await Promise.all([2,3,4,5].map(n=>enforceFakeJobLimit(job(n),rejected)));
  assert.equal(user.isBlocked,true);assert.equal(blocks(),1);
});

test('configured threshold is used, and resetting strikes does not recount old jobs', async t => {
  const {user}=setup(t,{autoBlockThreshold:2});
  await enforceFakeJobLimit(job(1),rejected);await enforceFakeJobLimit(job(2),rejected);
  assert.equal(user.isBlocked,true);
  user.isBlocked=false;user.fakeJobStrikeCount=0;
  await enforceFakeJobLimit(job(1),rejected);
  assert.equal(user.fakeJobStrikeCount,0);assert.equal(user.isBlocked,false);
  await enforceFakeJobLimit(job(3),rejected);
  assert.equal(user.fakeJobStrikeCount,1);assert.equal(user.isBlocked,false);
});

test('administrators are excluded from automatic suspension', async t => {
  const {user}=setup(t,{autoBlockThreshold:1});
  user.isAdmin=true;
  await enforceFakeJobLimit(job(1),rejected);
  user.isAdmin=false;user.isSuperAdmin=true;
  await enforceFakeJobLimit(job(2),rejected);
  assert.equal(user.fakeJobStrikeCount,0);assert.equal(user.isBlocked,false);
});

test('only super admins can change enforcement settings', () => {
  const { requireSuperAdmin } = require('../middlewares/role.middleware');
  for (const account of [{}, {isAdmin:true}, {isSuperAdmin:true}]) {
    let allowed=false;
    const res={status(code){this.code=code;return this;},json(){return this;}};
    requireSuperAdmin({user:account},res,()=>{allowed=true;});
    assert.equal(allowed,Boolean(account.isSuperAdmin));
    if(!allowed)assert.equal(res.code,403);
  }
});

test('super admin settings persist the switch and integer threshold', async t => {
  const AdminSettings=require('../models/AdminSettings');
  let stored={};
  t.mock.method(AdminSettings,'findOneAndUpdate',async (_filter,update)=>{
    stored={...stored,...(update.$setOnInsert || {}),...(update.$set || {})};
    return stored;
  });
  const defaults=await settings.getAdminSettings();
  assert.equal(defaults.autoBlockFakeJobs,false);assert.equal(defaults.autoBlockThreshold,3);
  const updated=await settings.updateAdminSettings({autoBlockFakeJobs:true,autoBlockThreshold:3.7});
  assert.equal(updated.autoBlockFakeJobs,true);assert.equal(updated.autoBlockThreshold,3);
});

test('enabling enforcement runs job safety checks even when optional content rules are off', async t => {
  const AdminSettings=require('../models/AdminSettings');
  t.mock.method(AdminSettings,'findOneAndUpdate',async()=>({autoBlockFakeJobs:true,contentModerationRules:false,moderationContentTypes:{jobs:false}}));
  const result=await settings.applyInitialRuleModeration({title:'Guaranteed income',description:'Pay registration fee and security deposit before joining. Guaranteed income. Send OTP and bank account details.',contactEmail:'scam@example.com'},'job',{status:'pending_review',moderationMeta:{}});
  assert.ok(result.moderationResult);assert.equal(result.moderationResult.decision,'reject');
});
