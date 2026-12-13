export type AppRole = 'PARTICIPANT' | 'MENTOR' | 'ADMIN';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  roles: AppRole[];
}

export interface RegistrationSummary {
  fullName: string;
  academicYear?: 'FIRST' | 'SECOND' | 'THIRD' | 'FINAL' | 'MASTERS' | null;
  id: string;
  applicationStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  currentDomainId: string | null;
  currentDomainName?: string | null;
  preferences: string[];
  createdAt: string;
}

export interface AuthContext {
  user: AuthenticatedUser;
  accessToken: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
