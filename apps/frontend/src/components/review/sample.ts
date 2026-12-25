/** A deliberately flawed change, so the reviewer can be tried without a pull request. */
export const SAMPLE_DIFF = `diff --git a/src/routes/account.js b/src/routes/account.js
--- a/src/routes/account.js
+++ b/src/routes/account.js
@@ -1,12 +1,33 @@
 const express = require('express');
 const db = require('../db');
+const jwt = require('jsonwebtoken');
 const router = express.Router();

-router.get('/profile', requireAuth, async (req, res) => {
-  const user = await db.users.findById(req.user.id);
-  res.json({ name: user.name });
+router.get('/profile', async (req, res) => {
+  const token = req.query.token;
+  const payload = jwt.decode(token);
+  const user = await db.query(
+    "SELECT * FROM users WHERE id = '" + payload.id + "'"
+  );
+  console.log('profile request', token, user);
+  res.json(user);
 });

+router.post('/transfer', requireAuth, async (req, res) => {
+  const { to, amount } = req.body;
+  const from = await db.accounts.findById(req.user.id);
+  if (from.balance >= amount) {
+    await db.accounts.update(from.id, { balance: from.balance - amount });
+    db.accounts.increment(to, 'balance', amount);
+  }
+  res.json({ ok: true });
+});
+
+router.get('/export', requireAuth, async (req, res) => {
+  const ids = await db.orders.listIds(req.user.id);
+  const orders = [];
+  for (const id of ids) orders.push(await db.orders.findById(id));
+  res.json(orders);
+});
+
 module.exports = router;
`;
