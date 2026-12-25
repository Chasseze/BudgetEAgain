import { describe, expect, it } from 'vitest';
import {
  exportToCSV,
  getDateRange,
  normaliseMoney,
  parseDateOnly,
  toDateInputValue,
  toMinorUnits,
  validateImportedDate,
} from './helpers';

describe('getDateRange', () => {
  it('returns whole calendar months rather than a trailing 30-day period', () => {
    const now = new Date();
    const { start, end } = getDateRange('month');
    expect(toDateInputValue(start)).toBe(toDateInputValue(new Date(now.getFullYear(), now.getMonth(), 1)));
    expect(toDateInputValue(end)).toBe(toDateInputValue(new Date(now.getFullYear(), now.getMonth() + 1, 0)));
  });
});

describe('date-only and money helpers', () => {
  it('keeps date-only values in local calendar time', () => {
    const date = parseDateOnly('2026-03-01');
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(2);
    expect(date.getDate()).toBe(1);
  });

  it('normalizes decimal input through integer minor units', () => {
    expect(toMinorUnits(0.1 + 0.2)).toBe(30);
    expect(normaliseMoney(10.999)).toBe(11);
  });
});

describe('CSV export', () => {
  it('neutralizes spreadsheet formulas in user-controlled cells', async () => {
    const createObjectURL = URL.createObjectURL;
    const revokeObjectURL = URL.revokeObjectURL;
    const captured: { value: Blob | MediaSource | null } = { value: null };
    URL.createObjectURL = (value) => {
      captured.value = value;
      return 'blob:test';
    };
    URL.revokeObjectURL = () => undefined;
    const originalDocument = globalThis.document;
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        createElement: () => ({ click: () => undefined }),
        body: { appendChild: () => undefined, removeChild: () => undefined },
      },
    });

    exportToCSV([{ date: '2026-09-08', type: 'expense', category: 'Other', description: '=SUM(A1:A2)', amount: 1 }]);
    if (!(captured.value instanceof Blob)) throw new Error('Expected a CSV blob');
    expect(await captured.value.text()).toContain("'=SUM(A1:A2)");

    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    Object.defineProperty(globalThis, 'document', { configurable: true, value: originalDocument });
  });
});

describe('CSV calendar dates', () => {
  it('preserves year and month boundaries as supplied', () => {
    expect(validateImportedDate('2027-01-01')).toBe('2027-01-01');
    expect(validateImportedDate('2026-12-31')).toBe('2026-12-31');
    expect(validateImportedDate('2027-03-01')).toBe('2027-03-01');
    expect(validateImportedDate(' 2024-02-29 ')).toBe('2024-02-29');
  });

  it('rejects impossible dates, ambiguous formats, timestamps and gaps', () => {
    for (const value of ['2025-02-29', '1900-02-29', '2026-04-31', '2026-00-01',
      '2026-13-01', '2026-01-00', '12/01/2026', '2026-1-1', '2026-01-01T00:00:00Z', '']) {
      expect(validateImportedDate(value)).toBeNull();
    }
    expect(validateImportedDate('2000-02-29')).toBe('2000-02-29');
  });
});
