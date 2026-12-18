import { getYearlyDiscountPercent, PLAN_PRICING } from './plans';

describe('getYearlyDiscountPercent', () => {
  it('derives the discount from current pricing (290 vs 12 × 29)', () => {
    expect(getYearlyDiscountPercent(PLAN_PRICING)).toBe(17);
  });

  it('follows price changes', () => {
    expect(
      getYearlyDiscountPercent({
        starter: { monthly: 0, yearly: 0 },
        pro: { monthly: 30, yearly: 270 },
        enterprise: { monthly: 100, yearly: 1000 },
      })
    ).toBe(25);
  });

  it('returns 0 when there are no paid plans', () => {
    expect(
      getYearlyDiscountPercent({
        starter: { monthly: 0, yearly: 0 },
        pro: { monthly: 0, yearly: 0 },
        enterprise: { monthly: 0, yearly: 0 },
      })
    ).toBe(0);
  });
});
