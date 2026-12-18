/** Klucze pytań FAQ (`landing.faq.items.<key>`) — wspólne dla sekcji i JSON-LD FAQPage. */
export const FAQ_ITEMS = ['freePlan', 'guestAccount', 'emailInvites', 'changePlan', 'rsvpLink'] as const;

export type FaqItemKey = (typeof FAQ_ITEMS)[number];
