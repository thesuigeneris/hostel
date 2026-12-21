import { describe, expect, test } from 'bun:test';
import { checkBudget, checkDeliveryFee, checkOrderItem, checkOrderStart, checkPrice, parseRupees } from '../lib/households';

// PRP-25: the household money forms refuse what the API would refuse, with a message naming the field.

describe('typed rupees', () => {
  test('digits alone, spaces around them allowed; anything else is not a whole number', () => {
    expect(parseRupees('120')).toBe(120);
    expect(parseRupees(' 120 ')).toBe(120);
    expect(parseRupees('0')).toBe(0);
    for (const v of ['', ' ', '12.5', '-3', '1e3', '12abc', '₹50', '1,000']) expect(parseRupees(v)).toBeNull();
  });
});

describe('household money forms', () => {
  test('a budget is 1 to 10,000,000 rupees', () => {
    expect(checkBudget('groceries', '5000')).toEqual({ ok: true, value: { category: 'groceries', amount: 5000 } });
    expect(checkBudget('groceries', '1').ok).toBe(true);
    expect(checkBudget('groceries', '10000000').ok).toBe(true);
    expect(checkBudget('groceries', '0')).toMatchObject({ ok: false, error: expect.stringContaining('Amount') });
    expect(checkBudget('groceries', '10000001').ok).toBe(false);
    expect(checkBudget('groceries', 'abc')).toEqual({ ok: false, error: 'Amount: enter a whole number of rupees' });
  });

  test('a price needs an item of 1 to 80 characters and 1 to 1,000,000 rupees; the item is trimmed', () => {
    const base = { item: '  Toned milk 1 litre ', merchant: 'zepto', price: '62', delivery: 'instant' } as const;
    expect(checkPrice(base)).toEqual({ ok: true, value: { item: 'Toned milk 1 litre', merchant: 'zepto', price: 62, delivery: 'instant' } });
    expect(checkPrice({ ...base, item: '   ' })).toMatchObject({ ok: false, error: expect.stringContaining('Item') });
    expect(checkPrice({ ...base, item: 'a'.repeat(80) }).ok).toBe(true);
    expect(checkPrice({ ...base, item: 'a'.repeat(81) }).ok).toBe(false);
    expect(checkPrice({ ...base, price: '0' })).toMatchObject({ ok: false, error: 'Price: Enter a price above zero' });
    expect(checkPrice({ ...base, price: '1000000' }).ok).toBe(true);
    expect(checkPrice({ ...base, price: '1000001' }).ok).toBe(false);
  });

  test('an order needs a title; an item is 1 to 50,000 rupees', () => {
    expect(checkOrderStart(' Weekend groceries ', 'blinkit')).toEqual({ ok: true, value: { title: 'Weekend groceries', merchant: 'blinkit' } });
    expect(checkOrderStart('', 'blinkit')).toMatchObject({ ok: false, error: expect.stringContaining('What for') });
    expect(checkOrderItem('Bread', '50000')).toEqual({ ok: true, value: { item: 'Bread', amount: 50000 } });
    expect(checkOrderItem('Bread', '50001').ok).toBe(false);
    expect(checkOrderItem('Bread', '0')).toMatchObject({ ok: false, error: 'Amount: Enter an amount above zero' });
    expect(checkOrderItem('', '40')).toMatchObject({ ok: false, error: expect.stringContaining('Item') });
  });

  test('a delivery fee is 0 to 10,000 rupees, and an empty field is no fee', () => {
    expect(checkDeliveryFee('')).toEqual({ ok: true, value: 0 });
    expect(checkDeliveryFee('40')).toEqual({ ok: true, value: 40 });
    expect(checkDeliveryFee('10000')).toEqual({ ok: true, value: 10000 });
    expect(checkDeliveryFee('10001').ok).toBe(false);
    expect(checkDeliveryFee('forty')).toEqual({ ok: false, error: 'Delivery fee: enter a whole number of rupees' });
  });
});
