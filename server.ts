import express from 'express';
import { createServer as createViteServer } from 'vite';
import multer from 'multer';
import Database from 'better-sqlite3';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { PDFDocument } from 'pdf-lib';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const app = express();
const PORT = 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'supersecretkey_for_demo_only';

if (!fs.existsSync('uploads')) {
  fs.mkdirSync('uploads');
}

// Setup database
const db = new Database('database.sqlite');
db.pragma('journal_mode = WAL');

// Initialize schema
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE,
    password_hash TEXT,
    public_key TEXT,
    role TEXT DEFAULT 'employee'
  );

  CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uploader_id INTEGER,
    filename TEXT,
    original_hash TEXT,
    final_hash TEXT,
    status TEXT DEFAULT 'pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    filepath TEXT,
    document_type TEXT,
    department TEXT,
    expiration_date TEXT
  );

  CREATE TABLE IF NOT EXISTS signing_sessions (
    id TEXT PRIMARY KEY,
    document_id INTEGER,
    user_id INTEGER,
    nonce TEXT,
    status TEXT DEFAULT 'active',
    expires_at DATETIME,
    temp_filepath TEXT,
    final_hash TEXT
  );

  CREATE TABLE IF NOT EXISTS signatures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id INTEGER,
    user_id INTEGER,
    session_id TEXT,
    signature_hash TEXT,
    signed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    visual_signature_path TEXT
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT,
    user_id INTEGER,
    document_id INTEGER,
    details TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

try { db.prepare('ALTER TABLE documents ADD COLUMN document_type TEXT').run(); } catch (e) {}
try { db.prepare('ALTER TABLE documents ADD COLUMN department TEXT').run(); } catch (e) {}
try { db.prepare('ALTER TABLE documents ADD COLUMN expiration_date TEXT').run(); } catch (e) {}

app.use(express.json());

// Setup file uploads
const upload = multer({ dest: 'uploads/' });

// Middleware for auth
const authenticate = (req: any, res: any, next: any) => {
  const token = req.headers.authorization?.split(' ')[1] || req.query.token;
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    res.status(401).json({ error: 'Invalid token' });
  }
};

// API Routes
app.post('/api/auth/register', async (req, res) => {
  const { username, password, publicKey } = req.body;
  try {
    const hash = await bcrypt.hash(password, 10);
    const stmt = db.prepare('INSERT INTO users (username, password_hash, public_key) VALUES (?, ?, ?)');
    const info = stmt.run(username, hash, publicKey);
    
    db.prepare('INSERT INTO audit_logs (event_type, user_id, details) VALUES (?, ?, ?)').run(
      'USER_REGISTERED', info.lastInsertRowid, JSON.stringify({ username })
    );

    res.json({ success: true, userId: info.lastInsertRowid });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as any;
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '24h' });
  
  db.prepare('INSERT INTO audit_logs (event_type, user_id, details) VALUES (?, ?, ?)').run(
    'USER_LOGIN', user.id, JSON.stringify({ username })
  );

  res.json({ token, user: { id: user.id, username: user.username, role: user.role } });
});

app.get('/api/documents', authenticate, (req: any, res) => {
  const docs = db.prepare('SELECT * FROM documents ORDER BY created_at DESC').all();
  res.json(docs);
});

app.post('/api/documents/create', authenticate, async (req: any, res) => {
  const { title, content } = req.body;
  if (!title || !content) return res.status(400).json({ error: 'Title and content are required' });

  try {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage();
    const { width, height } = page.getSize();
    
    page.drawText(title, { x: 50, y: height - 50, size: 24 });
    page.drawText(content, { x: 50, y: height - 100, size: 12, maxWidth: width - 100, lineHeight: 16 });
    
    const pdfBytes = await pdfDoc.save();
    const hash = crypto.createHash('sha256').update(pdfBytes).digest('hex');
    
    const filename = `${title.replace(/[^a-z0-9]/gi, '_').toLowerCase() || 'document'}.pdf`;
    const filepath = `uploads/${filename}_${Date.now()}.pdf`;
    fs.writeFileSync(filepath, pdfBytes);
    
    const stmt = db.prepare('INSERT INTO documents (uploader_id, filename, original_hash, filepath) VALUES (?, ?, ?, ?)');
    const info = stmt.run(req.user.id, filename, hash, filepath);
    
    db.prepare('INSERT INTO audit_logs (event_type, user_id, document_id, details) VALUES (?, ?, ?, ?)').run(
      'DOCUMENT_CREATED', req.user.id, info.lastInsertRowid, JSON.stringify({ filename, hash })
    );
    
    res.json({ success: true, documentId: info.lastInsertRowid });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to create document: ' + err.message });
  }
});

app.post('/api/documents/upload', authenticate, upload.single('file'), async (req: any, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  
  const { documentType, department, expirationDate } = req.body;
  
  const fileBuffer = fs.readFileSync(req.file.path);
  const hash = crypto.createHash('sha256').update(fileBuffer).digest('hex');

  const stmt = db.prepare('INSERT INTO documents (uploader_id, filename, original_hash, filepath, document_type, department, expiration_date) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const info = stmt.run(req.user.id, req.file.originalname, hash, req.file.path, documentType || null, department || null, expirationDate || null);

  db.prepare('INSERT INTO audit_logs (event_type, user_id, document_id, details) VALUES (?, ?, ?, ?)').run(
    'DOCUMENT_UPLOADED', req.user.id, info.lastInsertRowid, JSON.stringify({ filename: req.file.originalname, hash, documentType, department, expirationDate })
  );

  res.json({ success: true, documentId: info.lastInsertRowid });
});

app.get('/api/documents/:id', authenticate, (req: any, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id) as any;
  if (!doc) return res.status(404).json({ error: 'Not found' });
  res.json(doc);
});

app.get('/api/documents/:id/download', authenticate, (req: any, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id) as any;
  if (!doc) return res.status(404).json({ error: 'Not found' });
  res.download(doc.filepath, doc.filename);
});

app.get('/api/documents/:id/view', authenticate, (req: any, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id) as any;
  if (!doc) return res.status(404).json({ error: 'Not found' });
  res.setHeader('Content-Type', 'application/pdf');
  res.sendFile(path.resolve(doc.filepath));
});

app.post('/api/documents/:id/prepare-sign', authenticate, async (req: any, res) => {
  const { visualSignature } = req.body;
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id) as any;
  if (!doc) return res.status(404).json({ error: 'Not found' });
  if (doc.status === 'signed') return res.status(400).json({ error: 'Already signed' });

  try {
    const pdfBytes = fs.readFileSync(doc.filepath);
    const pdfDoc = await PDFDocument.load(pdfBytes);
    const pages = pdfDoc.getPages();
    const lastPage = pages[pages.length - 1];
    
    const visualImageBytes = Buffer.from(visualSignature.split(',')[1], 'base64');
    const image = await pdfDoc.embedPng(visualImageBytes);
    
    lastPage.drawImage(image, {
      x: 50,
      y: 50,
      width: 150,
      height: 50,
    });

    const visuallySignedPdfBytes = await pdfDoc.save();
    const newHash = crypto.createHash('sha256').update(visuallySignedPdfBytes).digest('hex');
    
    const tempFilepath = `uploads/temp_${doc.id}_${Date.now()}.pdf`;
    fs.writeFileSync(tempFilepath, visuallySignedPdfBytes);

    const sessionId = crypto.randomUUID();
    const nonce = crypto.randomBytes(16).toString('hex');
    const expiresAt = new Date(Date.now() + 15 * 60000).toISOString();

    db.prepare('INSERT INTO signing_sessions (id, document_id, user_id, nonce, expires_at, temp_filepath, final_hash) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      sessionId, doc.id, req.user.id, nonce, expiresAt, tempFilepath, newHash
    );

    db.prepare('INSERT INTO audit_logs (event_type, user_id, document_id, details) VALUES (?, ?, ?, ?)').run(
      'SIGNING_PREPARED', req.user.id, doc.id, JSON.stringify({ sessionId, newHash })
    );

    res.json({ sessionId, nonce, documentHash: newHash });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to prepare signature: ' + err.message });
  }
});

app.get('/api/documents/:id/preview-sign/:sessionId', authenticate, (req: any, res) => {
  const session = db.prepare('SELECT * FROM signing_sessions WHERE id = ? AND document_id = ? AND user_id = ? AND status = \'active\'').get(req.params.sessionId, req.params.id, req.user.id) as any;
  if (!session) return res.status(404).json({ error: 'Session not found' });
  res.setHeader('Content-Type', 'application/pdf');
  res.sendFile(path.resolve(session.temp_filepath));
});

app.post('/api/documents/:id/sign', authenticate, async (req: any, res) => {
  const { sessionId, signature } = req.body;
  
  const session = db.prepare('SELECT * FROM signing_sessions WHERE id = ? AND document_id = ? AND user_id = ? AND status = \'active\'').get(sessionId, req.params.id, req.user.id) as any;
  if (!session) return res.status(400).json({ error: 'Invalid or expired session' });
  if (new Date(session.expires_at) < new Date()) {
    db.prepare('UPDATE signing_sessions SET status = \'expired\' WHERE id = ?').run(sessionId);
    return res.status(400).json({ error: 'Session expired' });
  }

  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id) as any;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id) as any;

  // Verify signature
  const verify = crypto.createVerify('SHA256');
  verify.update(session.final_hash + session.nonce);
  verify.end();
  
  let isVerified = false;
  try {
    isVerified = verify.verify(user.public_key, Buffer.from(signature, 'base64'));
  } catch (e) {
    console.error("Signature verification failed", e);
  }

  if (!isVerified) {
    db.prepare('INSERT INTO audit_logs (event_type, user_id, document_id, details) VALUES (?, ?, ?, ?)').run(
      'SIGNATURE_VERIFICATION_FAILED', req.user.id, doc.id, JSON.stringify({ sessionId })
    );
    return res.status(400).json({ error: 'Invalid cryptographic signature' });
  }

  try {
    const finalFilepath = `uploads/signed_${doc.id}_${Date.now()}.pdf`;
    fs.renameSync(session.temp_filepath, finalFilepath);

    // Update document
    db.prepare('UPDATE documents SET status = \'signed\', filepath = ?, final_hash = ? WHERE id = ?').run(finalFilepath, session.final_hash, doc.id);
    
    // Save signature
    db.prepare('INSERT INTO signatures (document_id, user_id, session_id, signature_hash) VALUES (?, ?, ?, ?)').run(
      doc.id, req.user.id, sessionId, signature
    );

    // Close session
    db.prepare('UPDATE signing_sessions SET status = \'completed\' WHERE id = ?').run(sessionId);

    db.prepare('INSERT INTO audit_logs (event_type, user_id, document_id, details) VALUES (?, ?, ?, ?)').run(
      'DOCUMENT_SIGNED', req.user.id, doc.id, JSON.stringify({ sessionId, finalHash: session.final_hash })
    );

    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to finalize signature: ' + err.message });
  }
});

app.post('/api/verify', upload.single('file'), async (req: any, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  
  const fileBuffer = fs.readFileSync(req.file.path);
  const hash = crypto.createHash('sha256').update(fileBuffer).digest('hex');

  const doc = db.prepare('SELECT * FROM documents WHERE final_hash = ? AND status = \'signed\'').get(hash) as any;
  if (!doc) {
    return res.json({ valid: false, reason: 'Document hash not found or document not signed. The document may have been modified or the signature was copied to another file.' });
  }

  const sig = db.prepare('SELECT * FROM signatures WHERE document_id = ?').get(doc.id) as any;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(sig.user_id) as any;

  res.json({
    valid: true,
    documentId: doc.id,
    filename: doc.filename,
    signedBy: user.username,
    signedAt: sig.signed_at,
    signatureHash: sig.signature_hash
  });
});

app.get('/api/audit-logs', authenticate, (req: any, res) => {
  const logs = db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC').all();
  res.json(logs);
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static('dist'));
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
