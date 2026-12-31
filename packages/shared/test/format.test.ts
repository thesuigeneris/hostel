import { describe, expect, test } from 'bun:test';
import { addressLabel, dateLabel, monthLabel, notCountedLabel, payoutsGeneratedText, refundMessage, rupees, timeAgo, titleCase, weekday } from '../src/format';
import { REFUND_WITHIN_DAYS } from '../src/pricing';

describe('format', () => {
  test('rupees use Indian grouping', () => {
    expect(rupees(150000)).toBe('₹1,50,000');
    expect(rupees(null)).toBe('—');
  });
  test('dates', () => {
    expect(dateLabel('2026-11-09')).toBe('9 Nov 2026');
    expect(dateLabel('2026-11-09T10:00:00Z')).toBe('9 Nov 2026');
    expect(monthLabel('2026-02')).toBe('Feb 2026');
    expect(weekday('2026-11-09')).toBe('Mon');
  });
  test('timeAgo and titleCase', () => {
    const now = Date.parse('2026-11-09T12:00:00Z');
    expect(timeAgo('2026-11-09T11:59:30Z', now)).toBe('just now');
    expect(timeAgo('2026-11-09T09:00:00Z', now)).toBe('3 h ago');
    expect(timeAgo('2026-11-07T12:00:00Z', now)).toBe('2 d ago');
    expect(titleCase('lost_found')).toBe('Lost Found');
  });
  test('money left out of the figures is named, and nothing is said when there is none', () => {
    expect(notCountedLabel({ simulated: 0, test: 0 })).toBeNull();
    expect(notCountedLabel({ simulated: 26000, test: 0 })).toBe('Not counted: ₹26,000 simulated (no real money moved)');
    expect(notCountedLabel({ simulated: 1000, test: 1999 })).toBe('Not counted: ₹1,000 simulated · ₹1,999 Razorpay test mode (no real money moved)');
  });
  test('a late payment tells the payer what happened to their money', () => {
    const late = { amount: 10000, reason: 'bed_taken' as const, status: 'refund_due' as const, refundedAt: null, paymentMode: 'razorpay_live' as const };
    expect(refundMessage(late)).toBe(
      `We received ₹10,000, but your bed hold ran out and the last bed was taken before the payment reached us. We'll refund it to the account you paid from within ${REFUND_WITHIN_DAYS} days.`,
    );
    // Refunded at 20:00 UTC on 1 Dec is 2 Dec in India.
    expect(refundMessage({ ...late, status: 'refunded', refundedAt: '2026-12-01T20:00:00.000Z' })).toEndWith('We refunded it on 2 Dec 2026.');
    expect(refundMessage({ ...late, paymentMode: 'simulated' })).toEndWith('It was a simulated payment, so no money moved.');
  });
});

describe('address line', () => {
  test('names the city once, whether or not the owner typed it into the address', () => {
    const h = { address: 'Plot 21, Telecom Nagar, Gachibowli', area: 'Gachibowli', city: 'Hyderabad' };
    expect(addressLabel(h)).toBe('Plot 21, Telecom Nagar, Gachibowli, Hyderabad');
    expect(addressLabel({ ...h, address: 'Plot 21, Telecom Nagar, Gachibowli, hyderabad, ' })).toBe('Plot 21, Telecom Nagar, Gachibowli, hyderabad');
    expect(addressLabel({ ...h, address: '' })).toBe('Gachibowli, Hyderabad');
  });
});

describe('payouts generated', () => {
  test('says there is nothing to pay out when no real money came in, and counts the payouts otherwise', () => {
    expect(payoutsGeneratedText(0, '2026-11')).toBe('Nothing to pay out for Nov 2026: no bills were paid through live Razorpay that month.');
    expect(payoutsGeneratedText(1, '2026-11')).toBe('1 payout for Nov 2026');
    expect(payoutsGeneratedText(3, '2026-11')).toBe('3 payouts for Nov 2026');
  });
});

describe('failure titles', () => {
  test('a server fault, a refused request and a lost connection read differently', async () => {
    const { ApiError, failureTitle } = await import('../src/client');
    expect(failureTitle(new ApiError(500, 'internal', 'Something went wrong'))).toBe('Hostels is having trouble');
    expect(failureTitle(new ApiError(404, 'not_found', 'Not found'))).toBe('Something went wrong');
    expect(failureTitle(new TypeError('fetch failed'))).toBe("Can't reach Hostels");
  });
});
