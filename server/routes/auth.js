const express = require('express');
const { getDb } = require('../db');
const { verifyPassword, signToken, requireAuth } = require('../auth');

const router = express.Router();

router.get('/demo-users', (req, res) => {
  const db = getDb();
  const users = db.prepare(`
    SELECT id, username, name, role, phone
    FROM users
    WHERE is_active = 1
    ORDER BY id ASC
  `).all();
  res.json({ users });
});

router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }
  const db = getDb();
  const user = db.prepare('SELECT * FROM users WHERE username = ? AND is_active = 1').get(username);
  if (!user || !verifyPassword(password, user.salt, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid username or password' });
  }
  const payload = { id: user.id, username: user.username, name: user.name, role: user.role };
  const token = signToken(payload);
  res.json({ token, user: payload });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
