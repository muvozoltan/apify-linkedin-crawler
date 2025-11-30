// write_guard.js
// Blokkolja az összes nem-GET hálózati kérést (POST/PUT/PATCH/DELETE/WebSocket)

import http from 'http';
import https from 'https';

export function installWriteGuards() {
  const METHODS_BLOCK = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
  const origHttpReq = http.request;
  const origHttpsReq = https.request;

  http.request = function (...args) {
    const opts = typeof args[0] === 'object' ? args[0] : (args[1] || {});
    const method = String((opts.method || 'GET')).toUpperCase();
    if (METHODS_BLOCK.has(method)) {
      throw new Error(`[WRITE-GUARD] Blocked outgoing ${method} request`);
    }
    return origHttpReq.apply(this, args);
  };

  https.request = function (...args) {
    const opts = typeof args[0] === 'object' ? args[0] : (args[1] || {});
    const method = String((opts.method || 'GET')).toUpperCase();
    if (METHODS_BLOCK.has(method)) {
      throw new Error(`[WRITE-GUARD] Blocked outgoing ${method} request`);
    }
    return origHttpsReq.apply(this, args);
  };

  // fetch blokkolás
  if (global.fetch) {
    const origFetch = global.fetch;
    global.fetch = async (input, init = {}) => {
      const method = String((init.method || 'GET')).toUpperCase();
      if (METHODS_BLOCK.has(method)) {
        throw new Error(`[WRITE-GUARD] Blocked outgoing ${method} fetch`);
      }
      return origFetch(input, init);
    };
  }

  // WebSocket tiltás
  const OrigWebSocket = global.WebSocket;
  if (OrigWebSocket) {
    global.WebSocket = function (...args) {
      throw new Error('[WRITE-GUARD] Blocked WebSocket connection');
    };
  }

  console.log('✅ WRITE-GUARD active: non-GET HTTP(S) & WebSocket are blocked.');
}
