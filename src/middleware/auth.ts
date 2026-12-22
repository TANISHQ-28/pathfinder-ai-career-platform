import type { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  getOrCreateGoogleUser,
  getUserBySessionToken,
  type SafeUser,
} from '../db/repository.ts';

export interface AuthRequest extends Request {
  authUser?: SafeUser;
  authToken?: string;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Please sign in first.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Missing credentials token.' });
    return;
  }

  // 1. Check PostgreSQL opaque session token (Email / Password accounts)
  try {
    const sessionUser = await getUserBySessionToken(token);
    if (sessionUser) {
      req.authUser = sessionUser;
      req.authToken = token;
      next();
      return;
    }
  } catch (error) {
    console.error('[Auth] Session token lookup failed:', error);
    res.status(500).json({ error: 'Authentication check failed. Please try again.' });
    return;
  }

  // 2. Fallback to Firebase ID token verification (Google Sign-In accounts)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email ?? '';
    if (!email) {
      res.status(401).json({ error: 'Unauthorized: Verified account has no email address.' });
      return;
    }
    const fullName = decoded.name || email.split('@')[0] || 'Student';
    req.authUser = await getOrCreateGoogleUser(decoded.uid, email, fullName);
    req.authToken = token;
    next();
  } catch {
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session. Please sign in again.' });
  }
};
