import { describe, expect, it } from 'vitest';
import { dropIndex } from '../../src/ui/sort';

describe('dropIndex', () => {
  /** Rows of 50 px, 8 px apart; the third, a superset, is 80 px tall. */
  const rows = [
    { top: 0, height: 50 },
    { top: 58, height: 50 },
    { top: 116, height: 80 },
    { top: 204, height: 50 },
  ];

  it('passes a row once half of it is covered, both ways', () => {
    expect(dropIndex(rows, 0, 0)).toBe(0);
    expect(dropIndex(rows, 0, 33)).toBe(0);
    expect(dropIndex(rows, 0, 34)).toBe(1);
    expect(dropIndex(rows, 0, 204)).toBe(3);
    expect(dropIndex(rows, 3, -48)).toBe(3);
    expect(dropIndex(rows, 3, -49)).toBe(2);
    expect(dropIndex(rows, 3, -204)).toBe(0);
  });

  it('moves a tall row like the others', () => {
    expect(dropIndex(rows, 2, 33)).toBe(2);
    expect(dropIndex(rows, 2, 58)).toBe(3);
    expect(dropIndex(rows, 2, -116)).toBe(0);
  });
});
