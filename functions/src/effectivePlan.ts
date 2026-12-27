// Scheduled cleanup is bookkeeping. Entitlements end at the stored instant.
export function effectivePlan(
  profile: FirebaseFirestore.DocumentData | undefined,
  now = Date.now()
) {
  if (profile?.paidUntil?.toMillis() <= now) return 'starter';
  return profile?.planType;
}
