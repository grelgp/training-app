import { describe, expect, it } from 'vitest';
import { normalizeSession } from '../../src/core/session';
import type { Session } from '../../src/core/types';
import { watchOf } from '../../src/core/watch';
import { IMPORTED_ID, importedRun } from '../support/fixtures';

const withWatch = (watch: unknown): Session => ({ ...(normalizeSession(JSON.parse(importedRun('2026-12-16')), IMPORTED_ID) as Session), watch });

describe('the watch record of an imported run', () => {
  it('reads the run and its laps', () => {
    const w = watchOf(normalizeSession(JSON.parse(importedRun('2026-12-16')), IMPORTED_ID) as Session);
    expect(w).toMatchObject({ name: 'Intervals 6x800', km: 9.84, sec: 2795, hr: 151, hrMax: 178, cad: 171, up: 42, down: 39 });
    expect(w?.laps).toHaveLength(2);
    expect(w?.laps[0]).toEqual({ m: 801, sec: 182, hr: 162, hrMax: 170, cad: 180, up: 3, net: -4 });
  });

  it('keeps a climb of 0, and leaves out what an older or a treadmill run does not have', () => {
    const w = watchOf(withWatch({ name: 'Tempo', km: 7, sec: 2000, hr: 160, up: 0, work: [{ m: 1000, sec: 250, hr: 165 }] }));
    expect(w?.up).toBe(0);
    expect(w?.down).toBeUndefined();
    expect(w?.cad).toBeUndefined();
    expect(w?.laps[0]?.net).toBeUndefined();
  });

  it('ignores odd values and laps without a distance or a time', () => {
    expect(watchOf(undefined)).toBeNull();
    expect(watchOf(withWatch('x'))).toBeNull();
    const w = watchOf(withWatch({ name: 3, km: '7', hr: -1, work: [null, { m: 0, sec: 1 }, { m: 500 }, { m: 500, sec: 120, net: '<b>' }] }));
    expect(w).toMatchObject({ name: '', km: undefined, hr: undefined });
    expect(w?.laps).toEqual([{ m: 500, sec: 120 }]);
  });
});
