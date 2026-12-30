export type AcademicYear = 'FIRST' | 'SECOND' | 'THIRD' | 'FINAL' | 'MASTERS';

// WoC 9.0 uses the 2026 intake as the first-year undergraduate cohort.
// The fifth digit of a nine-digit DAU student ID identifies the programme.
export function academicYearFromEmail(email: string): AcademicYear | null {
  const match = email.trim().match(/^([0-9]{4})([0-9])[0-9]{4}@dau[.]ac[.]in$/i);
  if (!match) return null;
  if (match[2] !== '0') return 'MASTERS';
  switch (match[1]) {
    case '2026': return 'FIRST';
    case '2025': return 'SECOND';
    case '2024': return 'THIRD';
    case '2023': return 'FINAL';
    default: return null;
  }
}
