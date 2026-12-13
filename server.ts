import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const DATA_DIR = path.resolve(__dirname, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_PATH = path.resolve(DATA_DIR, 'foliovault.db');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Initialize SQLite database with strict safety & WAL persistence
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    custom_name TEXT NOT NULL,
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL UNIQUE,
    mime_type TEXT NOT NULL,
    extension TEXT NOT NULL,
    file_type TEXT NOT NULL CHECK (file_type IN ('photo', 'pdf')),
    size_bytes INTEGER NOT NULL,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    is_trashed INTEGER NOT NULL DEFAULT 0,
    trashed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_files_user_trashed ON files(user_id, is_trashed);
  CREATE INDEX IF NOT EXISTS idx_files_user_type ON files(user_id, file_type);
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
`);

// Security helpers
const SESSION_COOKIE_NAME = 'fv_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB per file
const MAX_CUSTOM_NAME_LENGTH = 160;

type UserRow = {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  created_at: string;
};

type FileRow = {
  id: string;
  user_id: string;
  custom_name: string;
  original_name: string;
  stored_name: string;
  mime_type: string;
  extension: string;
  file_type: 'photo' | 'pdf';
  size_bytes: number;
  is_favorite: number;
  is_trashed: number;
  trashed_at: string | null;
  created_at: string;
  updated_at: string;
};

type AuthenticatedRequest = Request & {
  user?: {
    id: string;
    name: string;
    email: string;
    createdAt: string;
  };
  authMethod?: 'bearer' | 'cookie';
  sessionTokenHash?: string;
};

function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(`${salt}:${derivedKey.toString('hex')}`);
    });
  });
}

function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const parts = storedHash.split(':');
    if (parts.length !== 2) {
      resolve(false);
      return;
    }
    const [salt, keyHex] = parts;
    const expected = Buffer.from(keyHex, 'hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      if (expected.length !== derivedKey.length) {
        resolve(false);
        return;
      }
      resolve(crypto.timingSafeEqual(expected, derivedKey));
    });
  });
}

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const forwarded = req.headers['x-forwarded-proto'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0].trim().toLowerCase() === 'https';
  }
  return req.secure;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function createSession(userId: string): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

  // Prune expired sessions opportunistically
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now.toISOString());

  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, now.toISOString(), expiresAt.toISOString());

  return { token, tokenHash };
}

function isOriginAllowedForCookieMutation(req: Request): boolean {
  const xrw = req.headers['x-requested-with'];
  if (xrw !== 'FolioVault') {
    return false;
  }
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(
      req.headers['x-forwarded-host'] || req.headers.host || ''
    )
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(expectedHost) && originHost === expectedHost;
  } catch {
    return false;
  }
}

// Strict triple-layer validation: extension + MIME + magic bytes
type VerifiedFileFormat = {
  extension: 'jpg' | 'jpeg' | 'png' | 'webp' | 'pdf';
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  fileType: 'photo' | 'pdf';
};

function detectAndVerifyFileFormat(
  buffer: Buffer,
  originalName: string,
  claimedMime: string
): VerifiedFileFormat | null {
  if (!buffer || buffer.length < 8) return null;

  const ext = path.extname(originalName).toLowerCase().replace(/^\./, '');
  const mime = (claimedMime || '').toLowerCase().trim();

  // Check JPEG / JPG magic bytes: FF D8 FF
  const isJpegBytes =
    buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (
    isJpegBytes &&
    (ext === 'jpg' || ext === 'jpeg') &&
    (mime === 'image/jpeg' || mime === 'image/jpg' || mime === '')
  ) {
    return {
      extension: ext === 'jpeg' ? 'jpeg' : 'jpg',
      mimeType: 'image/jpeg',
      fileType: 'photo',
    };
  }

  // Check PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  const isPngBytes =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  if (isPngBytes && ext === 'png' && (mime === 'image/png' || mime === '')) {
    return {
      extension: 'png',
      mimeType: 'image/png',
      fileType: 'photo',
    };
  }

  // Check WEBP magic bytes: RIFF....WEBP
  const isWebpBytes =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  if (isWebpBytes && ext === 'webp' && (mime === 'image/webp' || mime === '')) {
    return {
      extension: 'webp',
      mimeType: 'image/webp',
      fileType: 'photo',
    };
  }

  // Check PDF magic bytes: %PDF- (allow optional leading whitespace/BOM within first 16 bytes)
  const headerSlice = buffer.subarray(0, Math.min(buffer.length, 32)).toString('ascii');
  const isPdfBytes = headerSlice.includes('%PDF-');
  if (
    isPdfBytes &&
    ext === 'pdf' &&
    (mime === 'application/pdf' || mime === 'application/x-pdf' || mime === '')
  ) {
    return {
      extension: 'pdf',
      mimeType: 'application/pdf',
      fileType: 'pdf',
    };
  }

  return null;
}

function resolveConfinedUploadPath(storedName: string): string | null {
  // Stored name must strictly be UUID + allowed extension
  if (!/^[a-f0-9-]{36}\.(jpg|jpeg|png|webp|pdf)$/i.test(storedName)) {
    return null;
  }
  const resolved = path.resolve(UPLOADS_DIR, storedName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

function sanitizeCustomName(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const cleaned = input.replace(/[\r\n\t\0]/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned.length < 1 || cleaned.length > MAX_CUSTOM_NAME_LENGTH) {
    return null;
  }
  return cleaned;
}

function buildDownloadFilename(customName: string, extension: string): {
  ascii: string;
  utf8: string;
} {
  const safeBase =
    customName
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120) || 'file';
  const extSuffix = `.${extension}`;
  const fullUtf8 = safeBase.toLowerCase().endsWith(extSuffix)
    ? safeBase
    : `${safeBase}${extSuffix}`;
  const ascii = fullUtf8.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
  return { ascii, utf8: encodeURIComponent(fullUtf8) };
}

function serializeFile(row: FileRow) {
  return {
    id: row.id,
    customName: row.custom_name,
    originalName: row.original_name,
    mimeType: row.mime_type,
    extension: row.extension,
    fileType: row.file_type,
    sizeBytes: row.size_bytes,
    isFavorite: Boolean(row.is_favorite),
    isTrashed: Boolean(row.is_trashed),
    trashedAt: row.trashed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Express App Setup
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// Security headers (allow iframe embedding for preview environment; block MIME sniffing)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Authentication middleware
function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;
  let rawToken: string | undefined;
  let method: 'bearer' | 'cookie' | undefined;

  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const candidate = authHeader.slice(7).trim();
    if (candidate.length >= 32) {
      rawToken = candidate;
      method = 'bearer';
    }
  }

  if (!rawToken) {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      rawToken = cookies[SESSION_COOKIE_NAME];
      method = 'cookie';
    }
  }

  if (!rawToken || !method) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  if (
    method === 'cookie' &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
    !isOriginAllowedForCookieMutation(req)
  ) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }

  const tokenHash = hashSessionToken(rawToken);
  const nowIso = new Date().toISOString();

  const row = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.created_at, s.expires_at
       FROM sessions s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`
    )
    .get(tokenHash, nowIso) as
    | { id: string; name: string; email: string; created_at: string; expires_at: string }
    | undefined;

  if (!row) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  req.user = {
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: row.created_at,
  };
  req.authMethod = method;
  req.sessionTokenHash = tokenHash;
  next();
}

// Multer in-memory upload so we can verify magic bytes BEFORE writing anything to disk
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 1,
  },
});

// ========================
// AUTH ROUTES
// ========================

app.post('/api/auth/register', async (req: Request, res: Response) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email =
      typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Please enter your full name (2–80 characters).' });
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(email) as { id: string } | undefined;

    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const userId = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    const createdAt = new Date().toISOString();

    db.prepare(
      'INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(userId, name, email, passwordHash, createdAt);

    const { token } = createSession(userId);
    setSessionCookie(req, res, token);

    res.status(201).json({
      token,
      user: {
        id: userId,
        name,
        email,
        createdAt,
      },
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Could not create account. Please try again.' });
  }
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const email =
      typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = db
      .prepare('SELECT id, name, email, password_hash, created_at FROM users WHERE email = ?')
      .get(email) as UserRow | undefined;

    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const { token } = createSession(user.id);
    setSessionCookie(req, res, token);

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        createdAt: user.created_at,
      },
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Sign in failed. Please try again.' });
  }
});

app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.sessionTokenHash) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.sessionTokenHash);
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: req.user });
});

// ========================
// FILE MANAGEMENT ROUTES
// ========================

app.get('/api/files', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const view = typeof req.query.view === 'string' ? req.query.view : 'all';
  const typeFilter = typeof req.query.type === 'string' ? req.query.type : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const sortBy = req.query.sortBy === 'name' ? 'name' : 'date';
  const sortOrder = req.query.sortOrder === 'asc' ? 'ASC' : 'DESC';

  const conditions: string[] = ['user_id = ?'];
  const params: Array<string | number> = [userId];

  if (view === 'trash') {
    conditions.push('is_trashed = 1');
  } else {
    conditions.push('is_trashed = 0');
    if (view === 'photos') {
      conditions.push("file_type = 'photo'");
    } else if (view === 'pdfs') {
      conditions.push("file_type = 'pdf'");
    } else if (view === 'favorites') {
      conditions.push('is_favorite = 1');
    }
  }

  if (typeFilter === 'photo') {
    conditions.push("file_type = 'photo'");
  } else if (typeFilter === 'pdf') {
    conditions.push("file_type = 'pdf'");
  }

  if (search) {
    conditions.push('LOWER(custom_name) LIKE LOWER(?)');
    params.push(`%${search}%`);
  }

  const orderClause =
    sortBy === 'name'
      ? `LOWER(custom_name) ${sortOrder}, created_at DESC`
      : `created_at ${sortOrder}, LOWER(custom_name) ASC`;

  const sql = `SELECT * FROM files WHERE ${conditions.join(' AND ')} ORDER BY ${orderClause}`;
  const rows = db.prepare(sql).all(...params) as FileRow[];

  // Aggregate accurate sidebar counts & storage stats in one query
  const stats = db
    .prepare(
      `SELECT
         COUNT(CASE WHEN is_trashed = 0 THEN 1 END) AS totalActive,
         COUNT(CASE WHEN is_trashed = 0 AND file_type = 'photo' THEN 1 END) AS photoCount,
         COUNT(CASE WHEN is_trashed = 0 AND file_type = 'pdf' THEN 1 END) AS pdfCount,
         COUNT(CASE WHEN is_trashed = 0 AND is_favorite = 1 THEN 1 END) AS favoriteCount,
         COUNT(CASE WHEN is_trashed = 1 THEN 1 END) AS trashCount,
         COALESCE(SUM(size_bytes), 0) AS totalBytes,
         COALESCE(SUM(CASE WHEN is_trashed = 0 AND file_type = 'photo' THEN size_bytes ELSE 0 END), 0) AS photoBytes,
         COALESCE(SUM(CASE WHEN is_trashed = 0 AND file_type = 'pdf' THEN size_bytes ELSE 0 END), 0) AS pdfBytes
       FROM files
       WHERE user_id = ?`
    )
    .get(userId) as {
      totalActive: number;
      photoCount: number;
      pdfCount: number;
      favoriteCount: number;
      trashCount: number;
      totalBytes: number;
      photoBytes: number;
      pdfBytes: number;
    };

  res.json({
    files: rows.map(serializeFile),
    stats,
  });
});

app.post(
  '/api/files/upload',
  requireAuth,
  (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: 'File exceeds the 25 MB maximum size limit.' });
          return;
        }
        res.status(400).json({ error: 'File upload failed. Please try again.' });
        return;
      }
      next();
    });
  },
  (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.user!.id;
      const uploaded = req.file;

      if (!uploaded) {
        res.status(400).json({ error: 'No file provided.' });
        return;
      }

      const customName = sanitizeCustomName(req.body?.customName);
      if (!customName) {
        res.status(400).json({
          error: 'Every uploaded photo or PDF requires a custom name (1–160 characters).',
        });
        return;
      }

      const verified = detectAndVerifyFileFormat(
        uploaded.buffer,
        uploaded.originalname,
        uploaded.mimetype
      );

      if (!verified) {
        res.status(415).json({
          error:
            'Unsupported file format. Only JPG, JPEG, PNG, WEBP photos and PDF documents are allowed.',
        });
        return;
      }

      const fileId = crypto.randomUUID();
      const storedName = `${fileId}.${verified.extension}`;
      const targetPath = resolveConfinedUploadPath(storedName);
      if (!targetPath) {
        res.status(500).json({ error: 'Invalid storage path.' });
        return;
      }

      fs.writeFileSync(targetPath, uploaded.buffer);

      const now = new Date().toISOString();
      const originalNameSafe = path.basename(uploaded.originalname).slice(0, 255);

      db.prepare(
        `INSERT INTO files (
          id, user_id, custom_name, original_name, stored_name,
          mime_type, extension, file_type, size_bytes,
          is_favorite, is_trashed, trashed_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, ?, ?)`
      ).run(
        fileId,
        userId,
        customName,
        originalNameSafe,
        storedName,
        verified.mimeType,
        verified.extension,
        verified.fileType,
        uploaded.size,
        now,
        now
      );

      const created = db
        .prepare('SELECT * FROM files WHERE id = ? AND user_id = ?')
        .get(fileId, userId) as FileRow;

      res.status(201).json({ file: serializeFile(created) });
    } catch (err) {
      console.error('Upload error:', err);
      res.status(500).json({ error: 'Failed to save uploaded file.' });
    }
  }
);

app.patch('/api/files/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const fileId = req.params.id;

  const existing = db
    .prepare('SELECT * FROM files WHERE id = ? AND user_id = ?')
    .get(fileId, userId) as FileRow | undefined;

  if (!existing) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }

  let nextCustomName = existing.custom_name;
  let nextFavorite = existing.is_favorite;
  let nextTrashed = existing.is_trashed;
  let nextTrashedAt = existing.trashed_at;

  if (req.body?.customName !== undefined) {
    const sanitized = sanitizeCustomName(req.body.customName);
    if (!sanitized) {
      res.status(400).json({
        error: 'Custom file name must be between 1 and 160 characters.',
      });
      return;
    }
    nextCustomName = sanitized;
  }

  if (typeof req.body?.isFavorite === 'boolean') {
    nextFavorite = req.body.isFavorite ? 1 : 0;
  }

  if (typeof req.body?.isTrashed === 'boolean') {
    nextTrashed = req.body.isTrashed ? 1 : 0;
    nextTrashedAt = req.body.isTrashed ? new Date().toISOString() : null;
  }

  const now = new Date().toISOString();

  db.prepare(
    `UPDATE files
     SET custom_name = ?, is_favorite = ?, is_trashed = ?, trashed_at = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(nextCustomName, nextFavorite, nextTrashed, nextTrashedAt, now, fileId, userId);

  const updated = db
    .prepare('SELECT * FROM files WHERE id = ? AND user_id = ?')
    .get(fileId, userId) as FileRow;

  res.json({ file: serializeFile(updated) });
});

app.delete(
  '/api/files/trash/empty',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const trashedRows = db
      .prepare('SELECT id, stored_name FROM files WHERE user_id = ? AND is_trashed = 1')
      .all(userId) as Array<{ id: string; stored_name: string }>;

    for (const row of trashedRows) {
      const targetPath = resolveConfinedUploadPath(row.stored_name);
      if (targetPath && fs.existsSync(targetPath)) {
        try {
          fs.unlinkSync(targetPath);
        } catch (err) {
          console.error('Failed to unlink file during empty trash:', err);
        }
      }
    }

    db.prepare('DELETE FROM files WHERE user_id = ? AND is_trashed = 1').run(userId);
    res.json({ deletedCount: trashedRows.length });
  }
);

app.delete('/api/files/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const fileId = req.params.id;

  const existing = db
    .prepare('SELECT * FROM files WHERE id = ? AND user_id = ?')
    .get(fileId, userId) as FileRow | undefined;

  if (!existing) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }

  const targetPath = resolveConfinedUploadPath(existing.stored_name);
  if (targetPath && fs.existsSync(targetPath)) {
    try {
      fs.unlinkSync(targetPath);
    } catch (err) {
      console.error('Failed to unlink file:', err);
    }
  }

  db.prepare('DELETE FROM files WHERE id = ? AND user_id = ?').run(fileId, userId);
  res.json({ ok: true });
});

app.get(
  '/api/files/:id/content',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const fileId = req.params.id;

    const existing = db
      .prepare('SELECT * FROM files WHERE id = ? AND user_id = ?')
      .get(fileId, userId) as FileRow | undefined;

    if (!existing) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    const targetPath = resolveConfinedUploadPath(existing.stored_name);
    if (!targetPath || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'Stored file content is missing.' });
      return;
    }

    const isDownload = req.query.download === '1';
    const { ascii, utf8 } = buildDownloadFilename(existing.custom_name, existing.extension);

    res.setHeader('Content-Type', existing.mime_type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader(
      'Content-Disposition',
      `${isDownload ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${utf8}`
    );

    const stream = fs.createReadStream(targetPath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ error: 'Error reading file.' });
      }
    });
    stream.pipe(res);
  }
);

// Catch-all for unknown /api routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Mount Vite dev server in development or static dist in production
async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FolioVault server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start FolioVault server:', err);
  process.exit(1);
});
