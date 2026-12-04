const subjects = {
  content_approved: 'Content approved - ShortJob',
  content_rejected: 'Content rejected - ShortJob',
  job_applied: 'New job application - ShortJob',
  application_status: 'Application status updated - ShortJob',
};
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

function notificationMessage(notification, name, appUrl) {
  if (!notification || typeof notification !== 'object' || Array.isArray(notification) ||
      !Object.hasOwn(subjects, notification.type) ||
      typeof notification.message !== 'string' || !notification.message.trim() || notification.message.length > 2000 ||
      typeof notification.link !== 'string' || !/^\/(?:jobs\/[a-f0-9]{24}(?:\/applicants)?|post\/[a-f0-9]{24}|feed)$/.test(notification.link) ||
      Object.keys(notification).some(key => !['type', 'message', 'link'].includes(key))) {
    throw new Error('Invalid notification');
  }
  const base = new URL(appUrl);
  if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password ||
      (base.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(base.hostname))) {
    throw new Error('Invalid application URL');
  }
  const link = new URL(notification.link, base.origin).href;
  const subject = subjects[notification.type];
  return {
    subject,
    text: `${name ? `Hello ${name},\n\n` : ''}${notification.message}\n\nView update: ${link}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:32px"><h1 style="color:#0d9488">ShortJob</h1><h2>${subject}</h2>${name ? `<p>Hello ${escape(name)},</p>` : ''}<p>${escape(notification.message)}</p><a href="${escape(link)}">View update</a></div>`,
  };
}
module.exports = { notificationMessage };
