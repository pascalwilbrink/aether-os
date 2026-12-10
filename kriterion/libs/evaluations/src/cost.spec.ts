import { micros, reached, sumUsd, usd, usdOrNull } from './cost.js';

describe('dollar amounts', () => {
  it('reads and writes them in millionths', () => {
    expect(micros('12.5')).toBe(12_500_000n);
    expect(micros('0.000001')).toBe(1n);
    expect(micros('3')).toBe(3_000_000n);
    expect(micros('0.1234567')).toBe(123_456n);
    expect(usd(12_500_000n)).toBe('12.5');
    expect(usd(1n)).toBe('0.000001');
    expect(usd(0n)).toBe('0');
    expect(usdOrNull('2.500000')).toBe('2.5');
    expect(usdOrNull(null)).toBeNull();
    expect(() => micros('-1')).toThrow();
  });

  it('adds them exactly, unknown when any is', () => {
    expect(sumUsd(['0.1', '0.2'])).toBe('0.3');
    expect(sumUsd([])).toBe('0');
    expect(sumUsd(['0.1', null])).toBeNull();
  });

  it('compares a cost with its limit', () => {
    expect(reached('1', '1.000000')).toBe(true);
    expect(reached('0.999999', '1')).toBe(false);
    expect(reached('1.5', '1')).toBe(true);
  });
});
