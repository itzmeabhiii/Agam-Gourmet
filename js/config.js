// Configuration constants and pure-JS SHA-256 helper for static GitHub Pages compatibility

export const STORAGE_KEYS = {
  SITE_DATA: 'agam_gourmet_site_data_v1',
  ADMIN_SESSION: 'agam_gourmet_admin_session_v1',
};

export const DATA_JSON_PATH = './data/data.json';
export const WEB3FORMS_ENDPOINT = 'https://api.web3forms.com/submit';

export const IMAGE_LIMITS = {
  MAX_FILE_BYTES: 10 * 1024 * 1024, // 10 MB pre-compression limit
  MAX_DIMENSION: 1200,
  JPEG_QUALITY: 0.82,
  MAX_DATA_URL_LENGTH: 450000, // Keep individual compressed images sensible for LocalStorage & JSON
  ALLOWED_RASTER_TYPES: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'],
  ALLOWED_LOGO_TYPES: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/svg+xml'],
};

export const DEFAULT_ADMIN_PASSWORD_HASH =
  '082d4f6013173302d0b965ddd2aeed1612e8a4254bd08c4944f57420dde0bbc0'; // sha256("agam2026")

/**
 * Pure JavaScript SHA-256 implementation so password hashing works
 * identically across HTTPS, HTTP localhost, and local file previews.
 * @param {string} message
 * @returns {string}
 */
export function sha256Hex(message) {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(message);

  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (n, x) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(7, W[i - 15]) ^ rotr(18, W[i - 15]) ^ (W[i - 15] >>> 3);
      const s1 = rotr(17, W[i - 2]) ^ rotr(19, W[i - 2]) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H)
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Validates that a parsed JSON object matches the required Agam Gourmet schema.
 * @param {unknown} data
 * @returns {{ valid: boolean, error?: string }}
 */
export function validateSiteData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { valid: false, error: 'Root JSON value must be an object.' };
  }
  const requiredSections = [
    'settings',
    'home',
    'products',
    'customers',
    'about',
    'contact',
    'formSettings',
  ];
  for (const key of requiredSections) {
    if (!(key in data)) {
      return { valid: false, error: `Missing required top-level section: "${key}".` };
    }
  }
  if (!Array.isArray(data.products)) {
    return { valid: false, error: '"products" must be an array.' };
  }
  for (let i = 0; i < data.products.length; i++) {
    const p = data.products[i];
    if (!p || typeof p.name !== 'string' || !p.name.trim()) {
      return { valid: false, error: `Product at index ${i} is missing a valid "name".` };
    }
    if (!p.mainImage || typeof p.mainImage !== 'string') {
      return { valid: false, error: `Product "${p.name}" is missing a mandatory "mainImage".` };
    }
    if (p.galleryImages && !Array.isArray(p.galleryImages)) {
      return { valid: false, error: `Product "${p.name}" has invalid "galleryImages" (must be array).` };
    }
  }
  if (!Array.isArray(data.customers)) {
    return { valid: false, error: '"customers" must be an array.' };
  }
  for (let i = 0; i < data.customers.length; i++) {
    const c = data.customers[i];
    if (!c || typeof c.brandName !== 'string' || !c.brandName.trim()) {
      return { valid: false, error: `Customer at index ${i} is missing a valid "brandName".` };
    }
    if (!c.logo || typeof c.logo !== 'string') {
      return { valid: false, error: `Customer "${c.brandName}" is missing a mandatory "logo".` };
    }
  }
  if (typeof data.settings !== 'object' || !data.settings.brandName) {
    return { valid: false, error: '"settings.brandName" is required.' };
  }
  if (typeof data.home !== 'object' || typeof data.about !== 'object' || typeof data.contact !== 'object' || typeof data.formSettings !== 'object') {
    return { valid: false, error: '"home", "about", "contact", and "formSettings" must be objects.' };
  }
  return { valid: true };
}
