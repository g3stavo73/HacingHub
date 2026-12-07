import { describe, expect, it } from 'vitest';
import { bytes, formatCost, formatMs, formatNumber, initials, sentenceCase, statusTone } from './format.js';

describe('format helpers', () => {
  it('formats counts with compact units', () => {
    expect(formatNumber(999)).toBe('999');
    expect(formatNumber(1_500)).toBe('1.5k');
    expect(formatNumber(2_400_000)).toBe('2.40M');
    expect(formatNumber(null)).toBe('—');
  });

  it('formats costs without inventing precision', () => {
    expect(formatCost(0)).toBe('$0.0000');
    expect(formatCost(0.0000004)).toBe('<$0.000001');
    expect(formatCost(0.0024)).toBe('$0.002400');
    expect(formatCost(1.2345)).toBe('$1.2345');
    expect(formatCost(undefined)).toBe('—');
  });

  it('formats latency in milliseconds and seconds', () => {
    expect(formatMs(940)).toBe('940 ms');
    expect(formatMs(1570)).toBe('1.57 s');
    expect(formatMs(null)).toBe('—');
  });

  it('maps execution states to consistent tones', () => {
    expect(statusTone('succeeded')).toBe('ok');
    expect(statusTone('approval_required')).toBe('warn');
    expect(statusTone('failed')).toBe('danger');
    expect(statusTone('unknown-state')).toBe('neutral');
  });

  it('derives initials and sentence labels', () => {
    expect(initials('Demo Operator')).toBe('DO');
    expect(initials('hacinghub')).toBe('H');
    expect(sentenceCase('agent_system')).toBe('Agent system');
  });

  it('formats byte sizes', () => {
    expect(bytes(512)).toBe('512 B');
    expect(bytes(2048)).toBe('2.0 KB');
    expect(bytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
