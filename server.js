const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const app = express();
const PORT = process.env.PORT || 8000;

// Security Headers Middleware
app.use((req, res, next) => {
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Ensure database exists
const dbPath = path.join(__dirname, 'phenoix.db');
const db = new DatabaseSync(dbPath);

// Initialize Database Tables
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS admin_sessions (
    token TEXT PRIMARY KEY,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS user_sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS enquiries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER DEFAULT NULL,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    project_type TEXT NOT NULL,
    budget TEXT DEFAULT '',
    message TEXT DEFAULT '',
    attachment TEXT DEFAULT '',
    status TEXT DEFAULT 'New',
    source TEXT DEFAULT 'Contact Form',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    badge TEXT DEFAULT 'Featured',
    gradient TEXT DEFAULT 'p-a',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// Auto-migrate columns if not present in enquiries
try { db.exec('ALTER TABLE enquiries ADD COLUMN user_id INTEGER DEFAULT NULL'); } catch (e) {}
try { db.exec('ALTER TABLE enquiries ADD COLUMN attachment TEXT DEFAULT ""'); } catch (e) {}

// Helpers: Crypto Hash and Token Generation
function hashPassword(password, salt) {
  return crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
}

function verifyPassword(inputPassword, storedHash, storedSalt) {
  if (!inputPassword || !storedHash || !storedSalt) return false;
  const inputHash = hashPassword(inputPassword, storedSalt);
  try {
    return crypto.timingSafeEqual(Buffer.from(inputHash, 'hex'), Buffer.from(storedHash, 'hex'));
  } catch (err) {
    return false;
  }
}

// Seed or Migrate Admin Credentials Safely
const getSetting = db.prepare('SELECT value FROM settings WHERE key = ?');
const setSetting = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');

if (!getSetting.get('company_name')) {
  setSetting.run('company_name', 'Phenoix Design');
  setSetting.run('contact_email', 'phenoixdesign54@gmail.com');
  setSetting.run('tagline', 'Designing spaces for a brighter tomorrow.');
}

const existingHash = getSetting.get('admin_pwd_hash')?.value;
const existingSalt = getSetting.get('admin_pwd_salt')?.value;

if (!existingHash || !existingSalt) {
  const legacyPin = getSetting.get('admin_pin')?.value || 'admin123';
  const newSalt = crypto.randomBytes(16).toString('hex');
  const newHash = hashPassword(legacyPin, newSalt);
  setSetting.run('admin_pwd_salt', newSalt);
  setSetting.run('admin_pwd_hash', newHash);
  db.prepare("DELETE FROM settings WHERE key = 'admin_pin'").run();
}

// Seed default projects if empty
const countProjects = db.prepare('SELECT count(*) as count FROM projects').get();
if (countProjects.count === 0) {
  const insertProject = db.prepare('INSERT INTO projects (title, category, description, badge, gradient) VALUES (?, ?, ?, ?, ?)');
  insertProject.run('Sunrise Residence', 'Solar Panel Design', 'Home + 5kW rooftop solar concept with net-metering integration', 'Residential', 'p-a');
  insertProject.run('Green Office Complex', 'Building Design', 'Commercial sustainable building architecture with natural daylighting', 'Commercial', 'p-b');
  insertProject.run('Terrace Solar Grid', 'Solar Panel Design', 'Efficient modular terrace solar layout with high-durability mounting', 'Rooftop', 'p-c');
  insertProject.run('Eco Villa 3D Elevation', '3D & Planning', 'Modern 3D architectural renders with integrated aesthetic solar panels', '3D Design', 'p-a');
}

// Helper: Get Authenticated User from Request Token
function getAuthUser(req) {
  const token = req.headers['x-user-token'] || (req.headers['authorization']?.startsWith('Bearer ') ? req.headers['authorization'].slice(7) : null);
  if (!token) return null;
  const now = Date.now();
  const session = db.prepare('SELECT user_id FROM user_sessions WHERE token = ? AND expires_at > ?').get(token, now);
  if (!session) return null;
  return db.prepare('SELECT id, name, email, created_at FROM users WHERE id = ?').get(session.user_id);
}

// Admin Authentication Middleware
function authAdmin(req, res, next) {
  const token = req.headers['x-admin-token'] || req.query.token;
  if (!token || typeof token !== 'string' || token.length !== 64) {
    return res.status(401).json({ success: false, message: 'Authentication required. Please login.' });
  }

  const now = Date.now();
  db.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').run(now);

  const session = db.prepare('SELECT * FROM admin_sessions WHERE token = ? AND expires_at > ?').get(token, now);
  if (!session) {
    return res.status(401).json({ success: false, message: 'Session expired or invalid. Please login again.' });
  }

  next();
}

// --- CLIENT / USER AUTHENTICATION ROUTES ---

// 1. User Register (Sign Up)
app.post('/api/auth/register', (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: 'Name, email, and password are required.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanName = String(name).trim();

    if (password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existing) {
      return res.status(400).json({ success: false, message: 'An account with this email already exists. Please sign in.' });
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const pwdHash = hashPassword(password, salt);

    const stmt = db.prepare('INSERT INTO users (name, email, password_hash, password_salt) VALUES (?, ?, ?, ?)');
    const info = stmt.run(cleanName, cleanEmail, pwdHash, salt);
    const userId = Number(info.lastInsertRowid);

    // Create session token (valid 30 days)
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = Date.now() + (30 * 24 * 60 * 60 * 1000);
    db.prepare('INSERT INTO user_sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expiresAt);

    res.json({
      success: true,
      message: 'Account created successfully!',
      user: { id: userId, name: cleanName, email: cleanEmail },
      token
    });
  } catch (err) {
    console.error('Registration error:', err);
    res.status(500).json({ success: false, message: 'Server error during registration.' });
  }
});

// 2. User Login (Sign In)
app.post('/api/auth/login', (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);

    if (!user || !verifyPassword(password, user.password_hash, user.password_salt)) {
      return res.status(401).json({ success: false, message: 'Incorrect email or password.' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = Date.now() + (30 * 24 * 60 * 60 * 1000);
    db.prepare('INSERT INTO user_sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, user.id, expiresAt);

    res.json({
      success: true,
      message: 'Signed in successfully!',
      user: { id: user.id, name: user.name, email: user.email },
      token
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, message: 'Server error during sign in.' });
  }
});

// 3. User Me (Profile check)
app.get('/api/auth/me', (req, res) => {
  const user = getAuthUser(req);
  if (!user) {
    return res.status(401).json({ success: false, message: 'Not authenticated.' });
  }
  res.json({ success: true, user });
});

// 4. User Logout
app.post('/api/auth/logout', (req, res) => {
  const token = req.headers['x-user-token'];
  if (token) {
    db.prepare('DELETE FROM user_sessions WHERE token = ?').run(token);
  }
  res.json({ success: true, message: 'Logged out successfully.' });
});

// 5. User Applications (Tracking live status of their drawings)
app.get('/api/user/applications', (req, res) => {
  const user = getAuthUser(req);
  if (!user) {
    return res.status(401).json({ success: false, message: 'Please sign in to view your applications.' });
  }

  const applications = db.prepare(`
    SELECT * FROM enquiries 
    WHERE user_id = ? OR email = ? 
    ORDER BY id DESC
  `).all(user.id, user.email);

  res.json({ success: true, applications });
});

// --- PUBLIC API ROUTES ---

// Get Company Settings
app.get('/api/settings', (req, res) => {
  const rows = db.prepare("SELECT key, value FROM settings WHERE key NOT LIKE 'admin%'").all();
  const settingsObj = {};
  rows.forEach(r => { settingsObj[r.key] = r.value; });
  res.json({ success: true, settings: settingsObj });
});

// Get All Active Projects
app.get('/api/projects', (req, res) => {
  const projects = db.prepare('SELECT * FROM projects ORDER BY id DESC').all();
  res.json({ success: true, projects });
});

// Submit Customer Enquiry (Attach user_id & uploaded photo attachment)
app.post('/api/enquiries', (req, res) => {
  try {
    const { name, email, project_type, budget, message, source, attachment } = req.body;
    if (!name || !email) {
      return res.status(400).json({ success: false, message: 'Name and Email are required.' });
    }

    const authUser = getAuthUser(req);
    const userId = authUser ? authUser.id : null;

    const stmt = db.prepare(`
      INSERT INTO enquiries (user_id, name, email, project_type, budget, message, source, attachment)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      userId,
      String(name).trim().slice(0, 150),
      String(email).trim().slice(0, 150),
      String(project_type || 'Solar Panel Design').slice(0, 100),
      String(budget || 'Flexible').slice(0, 100),
      String(message || '').slice(0, 2000),
      String(source || 'Website Form').slice(0, 100),
      attachment || ''
    );

    res.json({
      success: true,
      message: 'Application received and securely saved. We will contact you soon.',
      id: Number(info.lastInsertRowid)
    });
  } catch (err) {
    console.error('Error saving enquiry:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// --- ADMIN API ROUTES ---

// Admin Login
app.post('/api/admin/login', (req, res) => {
  const { pin } = req.body;
  if (!pin || typeof pin !== 'string') {
    return res.status(400).json({ success: false, message: 'Password/PIN is required.' });
  }

  const storedHash = getSetting.get('admin_pwd_hash')?.value;
  const storedSalt = getSetting.get('admin_pwd_salt')?.value;

  const isValid = verifyPassword(pin.trim(), storedHash, storedSalt);
  if (!isValid) {
    return res.status(401).json({ success: false, message: 'Invalid Admin Password / PIN.' });
  }

  const sessionToken = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + (24 * 60 * 60 * 1000);
  db.prepare('INSERT INTO admin_sessions (token, expires_at) VALUES (?, ?)').run(sessionToken, expiresAt);

  res.json({ success: true, token: sessionToken, message: 'Authentication successful.' });
});

// Admin Stats
app.get('/api/admin/stats', authAdmin, (req, res) => {
  const totalEnquiries = db.prepare('SELECT count(*) as count FROM enquiries').get().count;
  const newEnquiries = db.prepare("SELECT count(*) as count FROM enquiries WHERE status = 'New'").get().count;
  const inProgress = db.prepare("SELECT count(*) as count FROM enquiries WHERE status = 'In Progress'").get().count;
  const closed = db.prepare("SELECT count(*) as count FROM enquiries WHERE status = 'Closed'").get().count;
  const totalProjects = db.prepare('SELECT count(*) as count FROM projects').get().count;
  const recentEnquiries = db.prepare('SELECT * FROM enquiries ORDER BY id DESC LIMIT 5').all();

  res.json({
    success: true,
    stats: { totalEnquiries, newEnquiries, inProgress, closed, totalProjects },
    recentEnquiries
  });
});

// Admin Get All Enquiries
app.get('/api/admin/enquiries', authAdmin, (req, res) => {
  const { status } = req.query;
  let query = 'SELECT * FROM enquiries ORDER BY id DESC';
  let enquiries;
  if (status && status !== 'All') {
    enquiries = db.prepare('SELECT * FROM enquiries WHERE status = ? ORDER BY id DESC').all(status);
  } else {
    enquiries = db.prepare(query).all();
  }
  res.json({ success: true, enquiries });
});

// Admin Update Enquiry Status
app.patch('/api/admin/enquiries/:id', authAdmin, (req, res) => {
  const { status } = req.body;
  const { id } = req.params;
  db.prepare('UPDATE enquiries SET status = ? WHERE id = ?').run(status, id);
  res.json({ success: true, message: 'Status updated successfully.' });
});

// Admin Delete Enquiry
app.delete('/api/admin/enquiries/:id', authAdmin, (req, res) => {
  const { id } = req.params;
  db.prepare('DELETE FROM enquiries WHERE id = ?').run(id);
  res.json({ success: true, message: 'Enquiry deleted successfully.' });
});

// Admin Add Project
app.post('/api/admin/projects', authAdmin, (req, res) => {
  const { title, category, description, badge, gradient } = req.body;
  const stmt = db.prepare('INSERT INTO projects (title, category, description, badge, gradient) VALUES (?, ?, ?, ?, ?)');
  const info = stmt.run(title, category || 'Solar Panel Design', description, badge || 'New', gradient || 'p-a');
  res.json({ success: true, message: 'Project added successfully!', id: Number(info.lastInsertRowid) });
});

// Admin Delete Project
app.delete('/api/admin/projects/:id', authAdmin, (req, res) => {
  const { id } = req.params;
  db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  res.json({ success: true, message: 'Project deleted successfully.' });
});

// Admin Settings
app.post('/api/admin/settings', authAdmin, (req, res) => {
  const { contact_email, tagline, current_pin, new_pin } = req.body;

  if (contact_email) setSetting.run('contact_email', String(contact_email).trim());
  if (tagline) setSetting.run('tagline', String(tagline).trim());

  if (new_pin && new_pin.trim().length > 0) {
    if (new_pin.trim().length < 6) {
      return res.status(400).json({ success: false, message: 'New password must be at least 6 characters.' });
    }

    const storedHash = getSetting.get('admin_pwd_hash')?.value;
    const storedSalt = getSetting.get('admin_pwd_salt')?.value;

    if (!verifyPassword(current_pin, storedHash, storedSalt)) {
      return res.status(403).json({ success: false, message: 'Current password verification failed.' });
    }

    const newSalt = crypto.randomBytes(16).toString('hex');
    const newHash = hashPassword(new_pin.trim(), newSalt);
    setSetting.run('admin_pwd_salt', newSalt);
    setSetting.run('admin_pwd_hash', newHash);
    db.prepare('DELETE FROM admin_sessions').run();

    return res.json({ success: true, message: 'Password changed successfully! Please login again.', requiresRelogin: true });
  }

  res.json({ success: true, message: 'Settings updated successfully!' });
});

// Serve Admin Dashboard
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

// Serve Frontend Static Assets
app.use(express.static(__dirname));

// Fallback to index.html
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Phenoix Full-Stack Server running at http://localhost:${PORT}`);
  console.log(`Admin Portal: http://localhost:${PORT}/admin`);
});
