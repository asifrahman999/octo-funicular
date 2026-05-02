/**
 * Simple in-memory TTL cache.
 * Prevents hammering dsebd.org on every request.
 *
 * Usage:
 *   cache.set('key', value, ttlSeconds)
 *   cache.get('key')  → value or null
 *   cache.del('key')
 *   cache.flush()
 */

const store = new Map();

function set(key, value, ttlSeconds = 120) {
  const expiresAt = Date.now() + ttlSeconds * 1000;
  store.set(key, { value, expiresAt });
}

function get(key) {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry.value;
}

function del(key) {
  store.delete(key);
}

function flush() {
  store.clear();
}

function stats() {
  const now = Date.now();
  let live = 0, expired = 0;
  for (const [, entry] of store) {
    if (now < entry.expiresAt) live++;
    else expired++;
  }
  return { total: store.size, live, expired };
}

// Auto-purge expired entries every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of store) {
    if (now > entry.expiresAt) store.delete(key);
  }
}, 5 * 60 * 1000);

module.exports = { set, get, del, flush, stats };
