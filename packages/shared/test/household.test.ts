import { describe, expect, test } from 'bun:test';
import { balances, equalShares, exactSharesProblem, expenseInputSchema, type LedgerEntry, settleUp, upiIdSchema, upiPayLink } from '../src/household';

// PRP-15: the household ledger's arithmetic. Whole rupees; it records who owes whom and never moves money.

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** A small, repeatable random source, so a failing case can be replayed. */
function random(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s % n;
  };
}

describe('splitting an expense', () => {
  test('equal shares add up to the rupee; leftover rupees go to the first people, one each', () => {
    expect(equalShares(1000, ['a', 'b', 'c'])).toEqual([
      { memberId: 'a', amount: 334 },
      { memberId: 'b', amount: 333 },
      { memberId: 'c', amount: 333 },
    ]);
    expect(equalShares(7, ['a', 'b'])).toEqual([
      { memberId: 'a', amount: 4 },
      { memberId: 'b', amount: 3 },
    ]);
    expect(() => equalShares(0, ['a'])).toThrow();
    expect(() => equalShares(10.5, ['a'])).toThrow();
    expect(() => equalShares(10, [])).toThrow();
    expect(() => equalShares(10, ['a', 'a'])).toThrow();
  });

  test('exact shares must be whole rupees, for different people, adding up to the amount', () => {
    expect(exactSharesProblem(500, [{ memberId: 'a', amount: 300 }, { memberId: 'b', amount: 200 }])).toBeNull();
    expect(exactSharesProblem(500, [{ memberId: 'a', amount: 300 }, { memberId: 'b', amount: 100 }])).toBe('The shares add up to ₹400, not ₹500.');
    expect(exactSharesProblem(500, [{ memberId: 'a', amount: 500 }, { memberId: 'a', amount: 0 }])).toBe('Each person can appear once.');
    expect(exactSharesProblem(500, [{ memberId: 'a', amount: 499.5 }, { memberId: 'b', amount: 0.5 }])).toBe('Shares are whole rupees.');
    expect(exactSharesProblem(500, [{ memberId: 'a', amount: 600 }, { memberId: 'b', amount: -100 }])).toBe('Shares are whole rupees.');
    expect(exactSharesProblem(500, [])).toBe('Choose who shares it.');
  });
});

describe('balances', () => {
  test('rent and everything else are kept apart, and each adds up to zero', () => {
    const entries: LedgerEntry[] = [
      // Asha paid the ₹30,000 rent; three share it.
      { type: 'expense', bucket: 'rent', paidBy: 'asha', shares: equalShares(30000, ['asha', 'ravi', 'kiran']) },
      // Ravi bought ₹900 of groceries that Ravi and Kiran used.
      { type: 'expense', bucket: 'expenses', paidBy: 'ravi', shares: equalShares(900, ['ravi', 'kiran']) },
      // Kiran paid Asha ₹5,000 towards rent.
      { type: 'payment', bucket: 'rent', from: 'kiran', to: 'asha', amount: 5000 },
    ];
    const b = balances(entries);
    expect(Object.fromEntries(b.rent)).toEqual({ asha: 15000, ravi: -10000, kiran: -5000 });
    expect(Object.fromEntries(b.expenses)).toEqual({ ravi: 450, kiran: -450 });
    expect(sum([...b.rent.values()])).toBe(0);
    expect(sum([...b.expenses.values()])).toBe(0);
  });
});

describe('settling up', () => {
  test('pays the largest debt to the largest credit first', () => {
    const net = new Map([['asha', 15000], ['ravi', -10000], ['kiran', -5000]]);
    expect(settleUp(net)).toEqual([
      { from: 'ravi', to: 'asha', amount: 10000 },
      { from: 'kiran', to: 'asha', amount: 5000 },
    ]);
    expect(settleUp(new Map([['a', 0], ['b', 0]]))).toEqual([]);
  });

  test('on 500 random households, the suggested payments clear every balance in at most people − 1 steps', () => {
    const pick = random(20261120);
    for (let round = 0; round < 500; round++) {
      const people = Array.from({ length: 2 + pick(7) }, (_, i) => `m${i}`);
      const entries: LedgerEntry[] = Array.from({ length: 1 + pick(12) }, () => {
        const users = people.filter(() => pick(2) === 0);
        const sharers = users.length ? users : [people[0]!];
        return { type: 'expense', bucket: 'expenses', paidBy: people[pick(people.length)]!, shares: equalShares(1 + pick(5000), sharers) };
      });
      const net = balances(entries).expenses;
      const payments = settleUp(net);
      expect(payments.length).toBeLessThanOrEqual(Math.max(0, people.length - 1));
      const after = balances([...entries, ...payments.map((p) => ({ type: 'payment' as const, bucket: 'expenses' as const, ...p }))]).expenses;
      expect([...after.values()].every((v) => v === 0)).toBe(true);
      expect(payments.every((p) => p.amount > 0 && p.from !== p.to)).toBe(true);
    }
  });
});

describe('paying a person and the inputs', () => {
  test('the UPI link fills in the payee, amount and note, encoded', () => {
    expect(upiPayLink({ upiId: 'asha@okbank', name: 'Asha R' }, 2000, 'Rent, Nov')).toBe('upi://pay?pa=asha%40okbank&pn=Asha%20R&am=2000.00&cu=INR&tn=Rent%2C%20Nov');
  });

  test('a UPI ID looks like name@bank; an expense needs a whole-rupee amount, a real date and who shares it', () => {
    expect(upiIdSchema.safeParse({ upiId: 'asha.r@okbank' }).success).toBe(true);
    expect(upiIdSchema.safeParse({ upiId: null }).success).toBe(true);
    expect(upiIdSchema.safeParse({ upiId: 'not a upi' }).success).toBe(false);
    const ok = { description: 'Milk', amount: 60, category: 'groceries', spentOn: '2026-11-20', paidBy: 'm1', split: { type: 'equal', members: ['m1', 'm2'] } };
    expect(expenseInputSchema.safeParse(ok).success).toBe(true);
    expect(expenseInputSchema.safeParse({ ...ok, amount: 60.5 }).success).toBe(false);
    expect(expenseInputSchema.safeParse({ ...ok, spentOn: '2026-02-30' }).success).toBe(false);
    expect(expenseInputSchema.safeParse({ ...ok, split: { type: 'equal', members: [] } }).success).toBe(false);
  });
});

