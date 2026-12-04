const User = require('../models/User');
const adminSettings = require('./adminSettings');
const email = require('./email');

// Notification email is supplementary: a mail outage must not undo a saved action.
async function sendNotificationEmail(notification) {
  try {
    const settings = await adminSettings.getAdminSettings();
    if (!settings.emailNotifications) return;
    if (['content_approved', 'content_rejected'].includes(notification.type) && !settings.notifyCreators) return;
    const recipient = await User.findById(notification.recipient).select('name email isActive isBlocked');
    if (!recipient?.email || recipient.isActive === false || recipient.isBlocked) return;
    await email.sendNotificationEmail(recipient.email, recipient.name || '', {
      type: notification.type,
      message: notification.message.slice(0, 2000),
      link: notification.link,
    });
  } catch {
    console.warn('Notification email delivery failed; the saved action and in-app notification are preserved.');
  }
}

module.exports = { sendNotificationEmail };
