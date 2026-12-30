import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import type { PublicUser, User, UserRole } from '../src/shared/types.ts';

// Ephemeral in-memory fallback when SESSION_SECRET env var is not configured.
const SESSION_SECRET = process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
  ? process.env.SESSION_SECRET
  : crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export interface TokenPayload {
  userId: string;
  role: UserRole;
  exp: number;
}

export function signToken(user: Pick<User, 'id' | 'role'>): string {
  const payload: TokenPayload = {
    userId: user.id,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  try {
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!payload.userId || !payload.role || typeof payload.exp !== 'number') return null;
    if (Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function toPublicUser(u: User): PublicUser {
  return {
    id: u.id,
    email: u.email,
    phone: u.phone,
    fullName: u.fullName,
    nameEn: u.nameEn || u.fullName,
    nameHi: u.nameHi || u.fullName,
    nameTe: u.nameTe || u.fullName,
    role: u.role,
    preferredLanguage: u.preferredLanguage,
    organizationName: u.organizationName,
    organizationNameHi: u.organizationNameHi,
    organizationNameTe: u.organizationNameTe,
    district: u.district,
    districtHi: u.districtHi || u.district,
    districtTe: u.districtTe || u.district,
    state: u.state,
    stateHi: u.stateHi || u.state,
    stateTe: u.stateTe || u.state,
    village: u.village,
    villageHi: u.villageHi,
    villageTe: u.villageTe,
    fpoId: u.fpoId,
    farmerId: u.farmerId,
    avatarUrl: u.avatarUrl,
    isDemo: Boolean(u.isDemo),
    verified: u.verified,
    completedContracts: u.completedContracts ?? 0,
    trustScore: u.trustScore,
    createdAt: u.createdAt,
  };
}

export interface AuthedRequest extends Request {
  auth?: TokenPayload;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    return token.length > 0 ? token : null;
  }
  return null;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid' });
    return;
  }
  req.auth = payload;
  next();
}
