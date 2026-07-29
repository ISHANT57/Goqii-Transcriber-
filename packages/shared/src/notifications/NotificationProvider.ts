/**
 * Notification abstraction. There is no notification-SENDING feature in this
 * app today (the follow-up reminders feature is in-app only — a doctor sees
 * them when they open the Sessions page, nothing is pushed to them) — this
 * interface exists at the one place that genuinely NEEDS an alert and
 * doesn't have one: a job that permanently exhausts every retry currently
 * fails silently except for a server log line and a status column change the
 * doctor only sees if they happen to open the app.
 *
 * WHY A STUB IMPLEMENTATION IS HONEST HERE, NOT DECORATIVE: this is wired
 * into one real call site (jobs.ts's settle(), on permanent job failure) so
 * it isn't a speculative interface nobody calls — but ConsoleNotification
 * Provider genuinely only logs; it does not send an SMS/email/WhatsApp
 * message to anyone today. The interface is the honest scope: "here is
 * where you plug in Twilio/SendGrid/WhatsApp Business API", not a claim that
 * doctors currently get paged.
 */
export interface NotificationEvent {
  /** Machine-readable event kind, e.g. "job_permanently_failed". */
  type: string;
  sessionId: string;
  message: string;
}

export interface NotificationProvider {
  notify(event: NotificationEvent): Promise<void>;
}

export class ConsoleNotificationProvider implements NotificationProvider {
  async notify(event: NotificationEvent): Promise<void> {
    // eslint-disable-next-line no-console -- this IS the implementation, not a debug leftover
    console.warn(`[notify] ${event.type} (session ${event.sessionId}): ${event.message}`);
  }
}
