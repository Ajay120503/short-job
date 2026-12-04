const { test } = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/User');
const settings = require('../utils/adminSettings');
const email = require('../utils/email');
const Post = require('../models/Post');
const Notification = require('../models/Notification');
const id = '64b000000000000000000001';
const notification = { recipient: id, type: 'content_rejected', message: 'Please correct the contact details.', link: `/post/${id}` };

test('notification email honors admin switches and skips unavailable recipients', async t => {
  let current = {emailNotifications:false,notifyCreators:true}, recipient = {email:'member@example.com',name:'Member'};
  t.mock.method(settings, 'getAdminSettings', async()=>current);
  const { sendNotificationEmail: send } = require('../utils/notificationEmail');
  const lookup=t.mock.method(User,'findById',()=>({select:async()=>recipient}));
  const delivery=t.mock.method(email,'sendNotificationEmail',async()=>{});
  await send(notification); assert.equal(lookup.mock.callCount(),0);
  current={emailNotifications:true,notifyCreators:false};
  await send(notification); assert.equal(delivery.mock.callCount(),0);
  await send({...notification,type:'application_status'}); assert.equal(delivery.mock.callCount(),1);
  current.notifyCreators=true;
  await send(notification); assert.equal(delivery.mock.callCount(),2);
  assert.deepEqual(delivery.mock.calls[1].arguments,['member@example.com','Member',{type:notification.type,message:notification.message,link:notification.link}]);
  for (const unavailable of [null,{email:'member@example.com',isBlocked:true},{email:'member@example.com',isActive:false}]) {
    recipient=unavailable; await send(notification);
  }
  assert.equal(delivery.mock.callCount(),2);
  recipient={email:'member@example.com'};
  delivery.mock.mockImplementation(async()=>{throw new Error('private SMTP details');});
  const warning=t.mock.method(console,'warn',()=>{});
  await assert.doesNotReject(send(notification));
  assert.equal(warning.mock.callCount(),1);
  assert.ok(!warning.mock.calls[0].arguments.join(' ').includes('private'));
});

test('admin approval emails creator even when no socket server is initialized', async t => {
  t.mock.method(settings,'getAdminSettings',async()=>({emailNotifications:true,notifyCreators:true}));
  const content={_id:id,author:id,text:'Example post',status:'pending_review',save:async()=>{}};
  t.mock.method(Post,'findById',async()=>content);
  t.mock.method(Notification,'create',async data=>({...data,_id:id}));
  t.mock.method(User,'findById',()=>({select:async()=>({email:'member@example.com',name:'Member'})}));
  const delivery=t.mock.method(email,'sendNotificationEmail',async()=>{});
  delete require.cache[require.resolve('../controllers/admin.controller')];
  const {approveContent}=require('../controllers/admin.controller');
  const res={statusCode:200,status(code){this.statusCode=code;return this;},json(body){this.body=body;return this;}};
  await approveContent({params:{type:'post',id},body:{},user:{_id:id}},res);
  assert.equal(res.statusCode,200);assert.equal(res.body.success,true);
  assert.equal(content.status,'approved');assert.equal(delivery.mock.callCount(),1);
  assert.equal(delivery.mock.calls[0].arguments[2].type,'content_approved');
  await approveContent({params:{type:'post',id},body:{},user:{_id:id}},res);
  assert.equal(delivery.mock.callCount(),1);
});

test('application status emails the applicant and mail failure preserves success', async t => {
  t.mock.method(settings,'getAdminSettings',async()=>({emailNotifications:true,notifyCreators:true}));
  const application={_id:id,applicant:id,jobPost:{_id:id,postedBy:id,title:'Teacher'},status:'applied',save:async()=>{}};
  t.mock.method(require('../models/Application'),'findById',()=>({populate(){return this;},then(resolve){return Promise.resolve(application).then(resolve);}}));
  t.mock.method(Notification,'create',async data=>({...data,_id:id}));
  t.mock.method(User,'findById',()=>({select:async()=>({email:'member@example.com',name:'Member'})}));
  const delivery=t.mock.method(email,'sendNotificationEmail',async()=>{});
  const {updateApplicationStatus}=require('../controllers/job.controller');
  const run=async status=>{
    const res={statusCode:200,status(code){this.statusCode=code;return this;},json(body){this.body=body;return this;}};
    await updateApplicationStatus({params:{id},body:{status},user:{_id:id}},res);
    assert.equal(res.statusCode,200);assert.equal(res.body.success,true);assert.equal(application.status,status);
  };
  await run('shortlisted');
  assert.equal(delivery.mock.calls[0].arguments[2].type,'application_status');
  delivery.mock.mockImplementation(async()=>{throw new Error('SMTP unavailable');});
  const warning=t.mock.method(console,'warn',()=>{});
  await run('selected');assert.equal(warning.mock.callCount(),1);
});
