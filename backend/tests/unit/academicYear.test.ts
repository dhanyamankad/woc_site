import { describe, expect, it } from 'vitest';
import { academicYearFromEmail } from '../../src/utils/academicYear';

describe('academic year from verified DAU ID', () => {
  it.each([
    ['202602106@dau.ac.in', 'FIRST'],
    ['202632106@dau.ac.in', 'MASTERS'],
    ['202522106@dau.ac.in', 'MASTERS'],
    ['202501042@dau.ac.in', 'SECOND'],
    ['202401042@dau.ac.in', 'THIRD'],
    ['202301042@dau.ac.in', 'FINAL'],
    [' 202692106@DAU.AC.IN ', 'MASTERS'],
    ['20260210@dau.ac.in', null],
    ['202632106@example.com', null],
    ['staff@dau.ac.in', null],
    ['202702106@dau.ac.in', null]
  ])('classifies %s as %s', (email, expected) => {
    expect(academicYearFromEmail(email)).toBe(expected);
  });
  it('treats every nonzero fifth digit as masters', () => {
    for (let digit = 1; digit <= 9; digit++) {
      expect(academicYearFromEmail(`2026${digit}2106@dau.ac.in`)).toBe('MASTERS');
    }
  });
});
