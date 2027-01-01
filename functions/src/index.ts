import * as admin from 'firebase-admin';

admin.initializeApp();
export { contactCommand } from './contacts';

export { readInvitation, processRSVPResponse } from './rsvp';
export { sendInvitations } from './invitations';

export { sendSmsInvitations, smsAvailability } from './sms';
export { beginPayment, paymentNotification, expirePlans } from './billing';
export { cleanupDeletedAccount } from './accountCleanup';
export { eventCommand, completeScheduledEvents } from './events';

export { sendScheduledReminders } from './reminders';
export { extendInvitationLinks } from './linkExpiry';
export { adminCommand } from './admin';
export { emailCommand } from './contactMail';
