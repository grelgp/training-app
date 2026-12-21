import { describe, expect, it } from 'vitest';
import { normalizeCoach, themeName } from '../../src/core/coach';
import { parseLink, pickTheme, touchIcon } from '../../src/core/theme';
import { coachText } from '../support/fixtures';

describe('theme', () => {
  it('reads a known colour from coach.json, in any case', () => {
    const raw = JSON.parse(coachText()) as Record<string, unknown>;
    expect(normalizeCoach({ ...raw, theme: 'purple' }).theme).toBe('purple');
    expect(normalizeCoach({ ...raw, theme: ' Purple ' }).theme).toBe('purple');
    expect(normalizeCoach({ ...raw, theme: 'red' }).theme).toBe('red');
  });

  it('ignores a missing or unknown colour', () => {
    const raw = JSON.parse(coachText()) as Record<string, unknown>;
    expect(normalizeCoach(raw).theme).toBeUndefined();
    expect('theme' in normalizeCoach(raw)).toBe(false);
    expect(normalizeCoach({ ...raw, theme: 'teal' }).theme).toBeUndefined();
    expect(normalizeCoach({ ...raw, theme: 3 }).theme).toBeUndefined();
    expect(themeName(null)).toBeUndefined();
  });

  it("prefers coach.json's colour, then the setup link's, then red", () => {
    expect(pickTheme('red', 'purple')).toBe('red');
    expect(pickTheme('purple', undefined)).toBe('purple');
    expect(pickTheme(undefined, 'purple')).toBe('purple');
    expect(pickTheme(undefined, undefined)).toBe('red');
  });

  it('names the home screen icon of each colour', () => {
    expect(touchIcon('red')).toBe('apple-touch-icon.png');
    expect(touchIcon('purple')).toBe('apple-touch-icon-purple.png');
  });
});

describe('setup link', () => {
  it('reads the colour and the repo name', () => {
    expect(parseLink('?theme=purple&repo=training-data-sam')).toEqual({ theme: 'purple', repo: 'training-data-sam' });
    expect(parseLink('?repo=my.data_2')).toEqual({ repo: 'my.data_2' });
    expect(parseLink('?theme=Purple')).toEqual({ theme: 'purple' });
  });

  it('ignores anything else', () => {
    expect(parseLink('')).toEqual({});
    expect(parseLink('?theme=teal&repo=')).toEqual({});
    expect(parseLink('?repo=a/b')).toEqual({});
    expect(parseLink('?repo=..')).toEqual({});
    expect(parseLink('?repo=' + 'x'.repeat(101))).toEqual({});
    expect(parseLink('?token=github_pat_x')).toEqual({});
  });
});
