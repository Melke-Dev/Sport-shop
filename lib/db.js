'use strict';
/**
 * የዳታቤዝ ማገናኛ — አንድ ወጥ በይነገጽ:
 *   db.execute(sql, args)  -> { rows: [ {col: value} ], rowsAffected, lastInsertRowid }
 *   db.batch([{sql,args}]) -> በአንድ ግብይት ብዙ ትዕዛዝ
 *   db.transaction(async (tx) => {...})  -> tx.execute(...) ; ስህተት ከተፈጠረ ሁሉም ይሰረዛል
 *
 * ምርት (Vercel):  TURSO_DATABASE_URL + TURSO_AUTH_TOKEN  → Turso (libSQL)
 * ሙከራ/ኮምፒውተር:  LOCAL_DB=/path/file.db (ወይም :memory:) → Node's built-in SQLite
 */

let instance = null;

function tursoAdapter() {
  const { createClient } = require('@libsql/client/web');
  const client = createClient({ url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN });
  const shape = (res) => ({
    rows: res.rows.map((r) => {
      const o = {};
      for (const c of res.columns) o[c] = r[c];
      return o;
    }),
    rowsAffected: res.rowsAffected,
    lastInsertRowid: res.lastInsertRowid === undefined || res.lastInsertRowid === null ? null : Number(res.lastInsertRowid),
  });
  const exec = (target) => async (sql, args = []) => shape(await target.execute({ sql, args }));
  return {
    execute: exec(client),
    async batch(stmts) {
      await client.batch(stmts.map((s) => ({ sql: s.sql, args: s.args || [] })), 'write');
    },
    async transaction(fn) {
      const tx = await client.transaction('write');
      try {
        const out = await fn({ execute: exec(tx) });
        await tx.commit();
        return out;
      } catch (e) {
        try { await tx.rollback(); } catch { /* ችላ */ }
        throw e;
      } finally {
        tx.close();
      }
    },
  };
}

function sqliteAdapter(file) {
  const { DatabaseSync } = require('node:sqlite');
  const sdb = new DatabaseSync(file);
  sdb.exec('PRAGMA foreign_keys = ON');
  const run = (sql, args = []) => {
    const st = sdb.prepare(sql);
    if (/^\s*(select|with|pragma)/i.test(sql)) return { rows: st.all(...args).map((r) => ({ ...r })), rowsAffected: 0, lastInsertRowid: null };
    const r = st.run(...args);
    return { rows: [], rowsAffected: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  };
  let chain = Promise.resolve(); // ግብይቶች አንድ በአንድ እንዲሄዱ
  const serial = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
  return {
    execute: (sql, args) => serial(async () => run(sql, args)),
    batch: (stmts) => serial(async () => {
      sdb.exec('BEGIN IMMEDIATE');
      try { for (const s of stmts) run(s.sql, s.args || []); sdb.exec('COMMIT'); } catch (e) { sdb.exec('ROLLBACK'); throw e; }
    }),
    transaction: (fn) => serial(async () => {
      sdb.exec('BEGIN IMMEDIATE');
      try {
        const out = await fn({ execute: async (sql, args) => run(sql, args) });
        sdb.exec('COMMIT');
        return out;
      } catch (e) { sdb.exec('ROLLBACK'); throw e; }
    }),
  };
}

function getDb() {
  if (instance) return instance;
  if (process.env.LOCAL_DB) instance = sqliteAdapter(process.env.LOCAL_DB);
  else if (process.env.TURSO_DATABASE_URL) instance = tursoAdapter();
  else throw Object.assign(new Error('ዳታቤዝ አልተገናኘም — TURSO_DATABASE_URL እና TURSO_AUTH_TOKEN በ Vercel Environment Variables ውስጥ ያስገቡ'), { status: 500 });
  return instance;
}

module.exports = { getDb };
