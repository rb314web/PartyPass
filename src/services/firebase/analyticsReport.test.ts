import { describe, expect, it, vi } from 'vitest';
import { AnalyticsService, buildAnalyticsDateRange } from './analyticsService';
vi.mock('../../config/firestore', () => ({ db: {} }));
const data = {
  events: [
    { id: 'one', date: new Date(2026, 1, 1), title: 'Ślub', location: 'Łódź' },
    { id: 'two', date: new Date(2026, 2, 1), title: 'Bal', location: 'Poznań' },
  ],
  guests: [
    {
      eventId: 'one',
      status: 'accepted',
      invitedSeatCount: 2,
      attendingCount: 1,
    },
    { eventId: 'two', status: 'pending' },
  ],
  filterOptions: { eventTypes: [], locations: [] },
};
const period = {
  startDate: new Date(2026, 0, 1),
  endDate: new Date(2026, 11, 31),
};
describe('raport wydarzeń', () => {
  it('oddziela miejsca od odpowiedzi na zaproszenia', () => {
    const report = AnalyticsService.buildReport(data, period);
    expect(report).toMatchObject({
      totalGuests: 3,
      averageGuestsPerEvent: 1.5,
      rsvpRate: 50,
      guestEngagement: { confirmed: 1, pending: 1 },
    });
    expect(report.monthlyTrends).toHaveLength(12);
    expect(report.monthlyTrends[1].guests).toBe(2);
  });
  it('łączy wyszukiwanie i zakres liczby osób', () => {
    expect(
      AnalyticsService.buildReport(data, {
        ...period,
        searchQuery: 'slub lodz',
        guestCountMin: 2,
      })
    ).toMatchObject({ totalEvents: 1, totalGuests: 2, rsvpRate: 100 });
    expect(
      AnalyticsService.buildReport(data, { ...period, guestCountMax: 0 })
        .totalEvents
    ).toBe(0);
  });
  it('liczy bieżący dzień jako pierwszy dzień zakresu', () => {
    const { startDate, endDate } = buildAnalyticsDateRange(7);
    startDate.setDate(startDate.getDate() + 6);
    expect(startDate.toDateString()).toBe(endDate.toDateString());
  });
});
