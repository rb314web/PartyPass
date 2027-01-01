// Scheduled cleanup is bookkeeping. Entitlements end at the stored instant.
export function effectivePlan(
  profile: FirebaseFirestore.DocumentData | undefined,
  now = Date.now()
) {
  if (profile?.paidUntil?.toMillis() <= now) return 'starter';
  return profile?.planType;
}

// Dzienny limit e-maili na organizatora (UTC). Wspólny limit serwisu jest w mailer.ts.
const DAILY_EMAILS: Record<string, number> = { pro: 1000, enterprise: 3000 };

export function dailyEmailLimit(
  profile: FirebaseFirestore.DocumentData | undefined
) {
  return DAILY_EMAILS[effectivePlan(profile)] ?? 100;
}
