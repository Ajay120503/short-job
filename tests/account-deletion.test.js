const { test } = require('node:test');
const assert = require('node:assert/strict');
const cleanup = require('../utils/cloudinaryCleanup');
const User = require('../models/User');
const Post = require('../models/Post');
const Comment = require('../models/Comment');
const JobPost = require('../models/JobPost');
const Conversation = require('../models/Conversation');
const response = () => ({ statusCode:200, status(code){this.statusCode=code;return this;},json(body){this.body=body;return this;},cookie(){return this;} });

function mockCleanup(t) {
  const calls=[];
  const track=(object,method,result)=>{
    const mocked=t.mock.method(object,method,()=>result);
    calls.push(mocked);
    return mocked;
  };
  track(cleanup,'collectUserCloudinaryAssets',Promise.resolve([]));
  track(cleanup,'deleteCloudinaryAssets',Promise.resolve());
  track(JobPost,'find',{distinct:async()=>[]});
  track(Conversation,'find',{distinct:async()=>[]});
  track(Comment,'find',{distinct:async()=>[]});
  track(User,'findByIdAndDelete',Promise.resolve());
  for(const name of ['Post','Comment','Application','JobPost','Story','LoginRecord','Conversation','Message','Notification']) {
    track(require('../models/'+name),'deleteMany',Promise.resolve({deletedCount:0}));
  }
  track(Post,'updateMany',Promise.resolve());
  track(User,'updateMany',Promise.resolve());
  delete require.cache[require.resolve('../controllers/auth.controller')];
  return {calls,deleteAccount:require('../controllers/auth.controller').deleteAccount};
}

test('super admin self-deletion returns 403 before any asset or data cleanup', async t => {
  const {calls,deleteAccount}=mockCleanup(t);
  const res=response();
  await deleteAccount({user:{_id:'64b000000000000000000001',isSuperAdmin:true,isAdmin:true}},res);
  assert.equal(res.statusCode,403);
  assert.equal(res.body.message,'Super admin accounts cannot be deleted.');
  assert.ok(calls.every(call=>call.mock.callCount()===0));
});

test('regular users and ordinary admins can still delete their own accounts', async t => {
  const {deleteAccount}=mockCleanup(t);
  for(const isAdmin of [false,true]) {
    const res=response();
    await deleteAccount({user:{_id:'64b000000000000000000001',isAdmin,isSuperAdmin:false}},res);
    assert.equal(res.statusCode,200);
    assert.equal(res.body.success,true);
  }
  assert.equal(User.findByIdAndDelete.mock.callCount(),2);
});
