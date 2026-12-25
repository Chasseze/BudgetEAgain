import { describe, expect, it } from 'vitest';
import { formatSignedCurrency } from './helpers';
import { recurringOccurrenceId, type Occurrence } from './recurring';
import { ownedReceiptPath, receiptImageBlob } from './receipts';

describe('budget display and privacy', () => {
  it('preserves expense-only deficits and currency decimals', () => {
    expect(formatSignedCurrency(-129.12, '$')).toBe('-$129.12');
    expect(formatSignedCurrency(0, '$')).toBe('$0.00');
    expect(formatSignedCurrency(112.5, '₦')).toBe('₦112.50');
  });
  it('allows a canonical receipt only in the signed-in account', () => {
    expect(ownedReceiptPath({ receiptPath: 'receipts/alice/photo.jpg' }, 'alice', 'my-bucket')).toBe('receipts/alice/photo.jpg');
    expect(ownedReceiptPath({ receiptPath: 'receipts/bob/photo.jpg' }, 'alice', 'my-bucket')).toBeNull();
    expect(ownedReceiptPath({ receiptPath: 'receipts/alice/../bob.jpg' }, 'alice', 'my-bucket')).toBeNull();
  });
  it('recovers a same-bucket legacy path without using the bearer URL', () => {
    const receipt = 'https://firebasestorage.googleapis.com/v0/b/my-bucket/o/receipts%2Falice%2Fphoto.jpg?alt=media&token=test';
    expect(ownedReceiptPath({ receipt }, 'alice', 'my-bucket')).toBe('receipts/alice/photo.jpg');
    expect(ownedReceiptPath({ receipt }, 'alice', 'other-bucket')).toBeNull();
    expect(ownedReceiptPath({ receipt }, 'bob', 'my-bucket')).toBeNull();
    expect(ownedReceiptPath({ receipt: 'https://example.com/image.jpg' }, 'alice', 'my-bucket')).toBeNull();
  });
  it('restores a missing or generic browser blob MIME only from valid storage metadata', () => {
    const raw = new Blob(['abc']);
    expect(receiptImageBlob(raw, 'image/png', 3).type).toBe('image/png');
    expect(receiptImageBlob(new Blob(['abc'], {type:'application/octet-stream'}), 'image/webp', 3).type).toBe('image/webp');
    expect(() => receiptImageBlob(raw, 'text/html', 3)).toThrow();
    expect(() => receiptImageBlob(raw, 'image/svg+xml', 3)).toThrow();
    expect(() => receiptImageBlob(new Blob(['abc'], {type:'text/html'}), 'image/png', 3)).toThrow();
    expect(() => receiptImageBlob(raw, 'image/png', 4)).toThrow();
  });
  it('makes concurrent recurring posts refer to the same series and date', async () => {
    const first: Occurrence = { type: 'expense', amount: 21.32, category: 'Bills', description: 'Test service', date: '2026-12-24', recurringFrequency: 'monthly', recurringSeriesId: 'test-series' };
    expect(await recurringOccurrenceId(first)).toBe(await recurringOccurrenceId({...first, amount: 30, description: 'Edited service'}));
    expect(await recurringOccurrenceId(first)).not.toBe(await recurringOccurrenceId({...first, date: '2027-01-24'}));
    expect(await recurringOccurrenceId({...first, recurringSeriesId: null})).not.toBe(await recurringOccurrenceId({...first, recurringSeriesId: null, amount: 23}));
  });
});

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import OverviewCards from '../components/OverviewCards';

describe('dashboard summary', () => {
  it('renders a negative net cash flow and recognizes no recorded income', () => {
    const html = renderToStaticMarkup(createElement(OverviewCards, {
      totalIncome: 0, totalExpenses: 129.12, remaining: -129.12, budgetUsedPercent: 5, darkMode: false,
    }));
    expect(html).toContain('Net cash flow');
    expect(html).toContain('-$129.12');
    expect(html).toContain('No income recorded');
  });
  it('does not mislabel a balanced month as no income', () => {
    const html = renderToStaticMarkup(createElement(OverviewCards, {
      totalIncome: 50, totalExpenses: 50, remaining: 0, budgetUsedPercent: 5, darkMode: false,
    }));
    expect(html).toContain('Income and expenses are balanced');
  });
});
