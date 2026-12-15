// Customer file storage abstraction (Wave 3: R2 + SHA-256).
//
// Backends:
//   * R2 — used when the env.FILES_R2 bucket binding is present. File bytes
//     live in R2 under orders/<order_id>/<file_kind>; D1 keeps the metadata
//     row (file_name, sha256, byte_size, r2_key) with empty content_base64.
//   * D1 — fallback (current production behavior): bytes are Base64 in
//     order_files.content_base64.
//
// A SHA-256 hash of the exact bytes is computed and stored on EVERY put,
// regardless of backend, and verified on every get when present. The hash
// columns arrive via migration 0010 / runtime DDL (ensureOrderSchema);
// until a database has them, put/get fall back to the legacy column set so
// pre-migration production keeps working (hash is still returned to the
// caller, just not persisted — see STATUS.md manual steps).
//
// Uniqueness: UNIQUE(order_id, file_kind) in D1 is the authority in both
// backends. An R2 put whose D1 metadata insert fails deletes the R2 object
// best-effort and rethrows — never a silent overwrite, never an orphan
// presented as stored.

export async function sha256Hex(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const digest = await crypto.subtle.digest('SHA-256', view);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function r2KeyFor(orderId, fileKind) {
  return 'orders/' + String(orderId) + '/' + String(fileKind);
}

function isMissingColumnError(error) {
  return /no such column|has no column named/i.test(String(error?.message || error));
}

export function getFileStorage(env = {}) {
  const bucket = env?.FILES_R2 || null;
  const kind = bucket ? 'R2' : 'D1';
  return {
    kind,
    async put(db, orderId, fileKind, fileName, bytes) {
      const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
      const sha256 = await sha256Hex(view);
      if (bucket) {
        // Fail closed on duplicates before touching R2: the D1 row is the
        // uniqueness authority, and an existing row means this file kind
        // was already stored for the order.
        const existing = await db.prepare('SELECT order_id FROM order_files WHERE order_id = ? AND file_kind = ?')
          .bind(orderId, fileKind)
          .first();
        if (existing) {
          throw new Error('UNIQUE constraint failed: order_files.order_id, order_files.file_kind');
        }
        const key = r2KeyFor(orderId, fileKind);
        await bucket.put(key, view, {
          httpMetadata: { contentType: 'application/octet-stream' },
          customMetadata: { sha256, file_name: String(fileName), order_id: String(orderId), file_kind: String(fileKind) },
        });
        try {
          await db.prepare(
              'INSERT INTO order_files (order_id, file_kind, file_name, content_base64, sha256, byte_size, storage_backend, r2_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            )
            .bind(orderId, fileKind, fileName, '', sha256, view.length, 'R2', key)
            .run();
        } catch (error) {
          // Metadata insert failed (duplicate race or pre-0010 schema):
          // remove the object so R2 never holds an unrecorded customer file.
          try { await bucket.delete(key); } catch { /* best effort */ }
          throw error;
        }
        return { stored: true, file_kind: fileKind, file_name: fileName, bytes: view.length, sha256, storage_backend: 'R2', r2_key: key };
      }
      const b64 = base64FromBytes(view);
      try {
        await db.prepare(
            'INSERT INTO order_files (order_id, file_kind, file_name, content_base64, sha256, byte_size, storage_backend, r2_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(orderId, fileKind, fileName, b64, sha256, view.length, 'D1', null)
          .run();
      } catch (error) {
        if (!isMissingColumnError(error)) throw error;
        // Pre-migration-0010 database: legacy insert. The hash is computed
        // and returned, but cannot be persisted until the columns exist.
        await db.prepare('INSERT INTO order_files (order_id, file_kind, file_name, content_base64) VALUES (?, ?, ?, ?)')
          .bind(orderId, fileKind, fileName, b64)
          .run();
        return { stored: true, file_kind: fileKind, file_name: fileName, bytes: view.length, sha256, storage_backend: 'D1', hash_persisted: false };
      }
      return { stored: true, file_kind: fileKind, file_name: fileName, bytes: view.length, sha256, storage_backend: 'D1', hash_persisted: true };
    },
    async get(db, orderId, fileKind) {
      let row = null;
      try {
        row = await db.prepare(
            'SELECT file_name, content_base64, sha256, byte_size, storage_backend, r2_key FROM order_files WHERE order_id = ? AND file_kind = ?',
          )
          .bind(orderId, fileKind)
          .first();
      } catch (error) {
        if (!isMissingColumnError(error)) throw error;
        row = await db.prepare('SELECT file_name, content_base64 FROM order_files WHERE order_id = ? AND file_kind = ?')
          .bind(orderId, fileKind)
          .first();
      }
      if (!row) return null;
      let bytes;
      if (String(row.storage_backend || 'D1') === 'R2') {
        if (!bucket) throw new Error('STORAGE_R2_BINDING_MISSING: file is in R2 but env.FILES_R2 is not bound');
        const object = await bucket.get(row.r2_key || r2KeyFor(orderId, fileKind));
        if (!object) return null;
        bytes = new Uint8Array(await object.arrayBuffer());
      } else {
        bytes = bytesFromBase64(row.content_base64 || '');
      }
      if (row.sha256) {
        const actual = await sha256Hex(bytes);
        if (actual !== String(row.sha256)) {
          throw new Error('FILE_HASH_MISMATCH: stored bytes do not match recorded SHA-256 for ' + orderId + '/' + fileKind);
        }
      }
      return { file_name: row.file_name, bytes, sha256: row.sha256 || null, storage_backend: row.storage_backend || 'D1' };
    },
    // Delete every stored file for an order (retention path). R2 objects are
    // deleted first, then the D1 metadata rows. Returns counts; a missing
    // R2 binding with R2 rows present throws so retention never reports a
    // deletion that did not happen.
    async deleteOrderFiles(db, orderId) {
      let rows = [];
      try {
        const q = await db.prepare('SELECT file_kind, storage_backend, r2_key FROM order_files WHERE order_id = ?')
          .bind(orderId)
          .all();
        rows = q?.results || [];
      } catch (error) {
        if (!isMissingColumnError(error)) throw error;
        const q = await db.prepare('SELECT file_kind FROM order_files WHERE order_id = ?').bind(orderId).all();
        rows = q?.results || [];
      }
      let r2Deleted = 0;
      for (const row of rows) {
        if (String(row.storage_backend || 'D1') !== 'R2') continue;
        if (!bucket) throw new Error('STORAGE_R2_BINDING_MISSING: cannot delete R2 files without env.FILES_R2');
        await bucket.delete(row.r2_key || r2KeyFor(orderId, row.file_kind));
        r2Deleted++;
      }
      const res = await db.prepare('DELETE FROM order_files WHERE order_id = ?').bind(orderId).run();
      return { rows_deleted: Number(res?.meta?.changes || 0), r2_objects_deleted: r2Deleted };
    },
  };
}

export function base64FromBytes(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function bytesFromBase64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
