import { describe, expect, it } from 'vitest';
import { academicYearFromEmail, requiresAcademicYearReview } from '../../src/utils/academicYear';

describe('academic year from verified DAU ID', () => {
  it.each([
    ['202602106@dau.ac.in', 'FIRST'],
    ['202632106@dau.ac.in', 'FIRST'],
    ['202612106@dau.ac.in', 'MASTERS'],
    ['202512106@dau.ac.in', 'MASTERS'],
    ['202531042@dau.ac.in', 'SECOND'],
    ['202501042@dau.ac.in', 'SECOND'],
    ['202401042@dau.ac.in', 'THIRD'],
    ['202301042@dau.ac.in', 'FINAL'],
    [' 202612106@DAU.AC.IN ', 'MASTERS'],
    ['20260210@dau.ac.in', null],
    ['202632106@example.com', null],
    ['staff@dau.ac.in', null],
    ['202702106@dau.ac.in', null]
  ])('classifies %s as %s', (email, expected) => {
    expect(academicYearFromEmail(email)).toBe(expected);
  });
  it('handles all ten possible programme digits', () => {
    for (let digit = 0; digit <= 9; digit++) {
      const email = `2026${digit}2106@dau.ac.in`;
      const expected = digit === 1 ? 'MASTERS' : digit === 0 || digit === 3 ? 'FIRST' : null;
      expect(academicYearFromEmail(email)).toBe(expected);
      expect(requiresAcademicYearReview(email)).toBe(expected === null);
    }
  });
  it('does not flag legacy nonnumeric or malformed emails as unknown programme codes', () => {
    expect(requiresAcademicYearReview('staff@dau.ac.in')).toBe(false);
    expect(requiresAcademicYearReview('202692106@example.com')).toBe(false);
  });
});
