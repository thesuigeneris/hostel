import { describe, expect, test } from 'bun:test';
import { newSaveId } from '../src/ids';
import { issueInputSchema, photoInputSchema, postInputSchema, roomTypeUpdateSchema } from '../src/schemas';

describe('room save ids', () => {
  test('every generated id is accepted, and ids differ between forms', () => {
    const ids = Array.from({ length: 1000 }, newSaveId);
    expect(new Set(ids).size).toBe(1000);
    for (const saveId of ids) expect(roomTypeUpdateSchema.safeParse({ saveId }).success).toBe(true);
  });

  test('a blank, short or over-long id is refused', () => {
    for (const saveId of ['', '       ', 'abc1234', 'x'.repeat(65)]) expect(roomTypeUpdateSchema.safeParse({ saveId }).success).toBe(false);
    expect(roomTypeUpdateSchema.safeParse({}).success).toBe(true);
  });
});

describe('photos', () => {
  const receipt = 'pho_0123456789abcdef.jpg.0123456789abcdef0123456789abcdef';

  test('are upload receipts, never links', () => {
    expect(photoInputSchema.safeParse({ photo: receipt }).success).toBe(true);
    for (const photo of ['https://example.com/a.jpg', '/uploads/pho_0123456789abcdef.jpg', 'javascript:alert(1)', 'data:image/png;base64,AAAA']) {
      expect(photoInputSchema.safeParse({ photo }).success).toBe(false);
      expect(issueInputSchema.safeParse({ category: 'wifi', title: 'No wifi', photo }).success).toBe(false);
      expect(postInputSchema.safeParse({ body: 'hi', photo }).success).toBe(false);
    }
    expect(issueInputSchema.safeParse({ category: 'wifi', title: 'No wifi', photo: receipt.replace('pho_', 'att_') }).success).toBe(true);
    expect(postInputSchema.safeParse({ body: 'hi', photo: null }).success).toBe(true);
  });
});
