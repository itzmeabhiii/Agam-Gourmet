// Data persistence, JSON fetch/export/import, and browser image compression utilities

import { DATA_JSON_PATH, IMAGE_LIMITS, STORAGE_KEYS, validateSiteData } from './config.js';

/**
 * Escapes HTML special characters to prevent injection when rendering dynamic strings.
 * @param {unknown} str
 * @returns {string}
 */
export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Validates and sanitizes URLs for links and images.
 * Permits relative paths (./, assets/, #), http:, https:, mailto:, tel:, and safe data:image/* URIs.
 * @param {string} url
 * @param {{ allowDataImage?: boolean, allowHash?: boolean }} [options]
 * @returns {string}
 */
export function sanitizeUrl(url, options = {}) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';

  if (options.allowHash && trimmed.startsWith('#')) {
    return trimmed;
  }
  if (trimmed.startsWith('./') || trimmed.startsWith('../') || trimmed.startsWith('assets/')) {
    return trimmed;
  }
  if (options.allowDataImage && /^data:image\/(jpeg|jpg|png|webp|svg\+xml);/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed, window.location.href);
    if (['http:', 'https:', 'mailto:', 'tel:'].includes(parsed.protocol)) {
      return trimmed;
    }
  } catch {
    return '';
  }
  return '';
}

/**
 * Fetches the authoritative repository JSON file.
 * @returns {Promise<any>}
 */
export async function fetchRepositoryData() {
  const response = await fetch(`${DATA_JSON_PATH}?t=${Date.now()}`, {
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error(`Failed to load ${DATA_JSON_PATH} (HTTP ${response.status}).`);
  }
  const json = await response.json();
  const check = validateSiteData(json);
  if (!check.valid) {
    throw new Error(`Repository data.json is invalid: ${check.error}`);
  }
  return json;
}

/**
 * Reads local draft data from LocalStorage if present and valid.
 * @returns {any | null}
 */
export function getLocalDraftData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SITE_DATA);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const check = validateSiteData(parsed);
    return check.valid ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Checks whether unpublished edits exist in LocalStorage.
 * @returns {boolean}
 */
export function hasLocalDraft() {
  return getLocalDraftData() !== null;
}

/**
 * Saves updated website data into LocalStorage.
 * @param {any} data
 * @returns {{ ok: boolean, error?: string }}
 */
export function saveLocalDraftData(data) {
  const check = validateSiteData(data);
  if (!check.valid) {
    return { ok: false, error: check.error };
  }
  try {
    localStorage.setItem(STORAGE_KEYS.SITE_DATA, JSON.stringify(data));
    return { ok: true };
  } catch (err) {
    if (err && err.name === 'QuotaExceededError') {
      return {
        ok: false,
        error:
          'Browser LocalStorage quota exceeded. Please remove oversized embedded images or use external image URLs, then export JSON.',
      };
    }
    return { ok: false, error: err?.message || 'Unable to save to LocalStorage.' };
  }
}

/**
 * Clears LocalStorage draft so the site falls back to repository data.json.
 */
export function clearLocalDraftData() {
  localStorage.removeItem(STORAGE_KEYS.SITE_DATA);
}

/**
 * Loads effective website data: prefers LocalStorage draft if present,
 * otherwise fetches repository data/data.json.
 * @returns {Promise<{ data: any, source: 'local' | 'repository', repoData: any | null }>}
 */
export async function loadEffectiveSiteData() {
  const localDraft = getLocalDraftData();
  let repoData = null;
  try {
    repoData = await fetchRepositoryData();
  } catch (err) {
    if (!localDraft) {
      throw err;
    }
  }
  if (localDraft) {
    return { data: localDraft, source: 'local', repoData };
  }
  return { data: repoData, source: 'repository', repoData };
}

/**
 * Downloads the current data object as a formatted JSON file.
 * @param {any} data
 * @param {string} [filename]
 */
export function downloadJsonFile(data, filename = 'data.json') {
  const formatted = JSON.stringify(data, null, 2);
  const blob = new Blob([formatted], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Processes and compresses an uploaded image file (JPG, JPEG, PNG, WEBP, or SVG for logos)
 * into a clean Data URL suitable for LocalStorage and portable JSON exports.
 * @param {File} file
 * @param {{ allowSvg?: boolean, maxDimension?: number, quality?: number }} [options]
 * @returns {Promise<string>}
 */
export function processImageUpload(file, options = {}) {
  const allowSvg = Boolean(options.allowSvg);
  const maxDimension = options.maxDimension || IMAGE_LIMITS.MAX_DIMENSION;
  const quality = options.quality || IMAGE_LIMITS.JPEG_QUALITY;
  const allowedTypes = allowSvg
    ? IMAGE_LIMITS.ALLOWED_LOGO_TYPES
    : IMAGE_LIMITS.ALLOWED_RASTER_TYPES;

  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No file selected.'));
      return;
    }
    if (!allowedTypes.includes(file.type)) {
      reject(
        new Error(
          allowSvg
            ? 'Unsupported file type. Please select JPG, JPEG, PNG, WEBP, or SVG.'
            : 'Unsupported file type. Please select JPG, JPEG, PNG, or WEBP.'
        )
      );
      return;
    }
    if (file.size > IMAGE_LIMITS.MAX_FILE_BYTES) {
      reject(new Error('Image exceeds the 10 MB upload limit. Please select a smaller file.'));
      return;
    }

    if (file.type === 'image/svg+xml') {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Failed to read SVG file.'));
      reader.readAsDataURL(file);
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid or corrupted image file.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          const ratio = Math.min(maxDimension / width, maxDimension / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable for image compression.'));
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);

        const preserveAlpha = file.type === 'image/png' || file.type === 'image/webp';
        let outputUrl = preserveAlpha
          ? canvas.toDataURL('image/webp', quality)
          : canvas.toDataURL('image/jpeg', quality);

        // Fallback if WebP encoding isn't supported or exceeds threshold
        if (outputUrl.length > IMAGE_LIMITS.MAX_DATA_URL_LENGTH) {
          outputUrl = canvas.toDataURL('image/jpeg', 0.72);
        }
        if (outputUrl.length > IMAGE_LIMITS.MAX_DATA_URL_LENGTH * 1.35) {
          // One more scale-down pass for huge images
          const smaller = document.createElement('canvas');
          smaller.width = Math.round(width * 0.75);
          smaller.height = Math.round(height * 0.75);
          const sctx = smaller.getContext('2d');
          if (sctx) {
            sctx.drawImage(img, 0, 0, smaller.width, smaller.height);
            outputUrl = smaller.toDataURL('image/jpeg', 0.72);
          }
        }

        resolve(outputUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Generates a unique URL-safe identifier with prefix.
 * @param {string} prefix
 * @returns {string}
 */
export function createId(prefix = 'item') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

const BLOCKED_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT', 'TEMPLATE']);

/**
 * Recursively sanitizes a DOM node into clean, attribute-free HTML allowing only
 * bold, italic, underline, line breaks, paragraphs, and lists.
 * @param {Node} node
 * @returns {string}
 */
function sanitizeDomNode(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    return escapeHtml(node.textContent || '');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }

  const el = /** @type {HTMLElement} */ (node);
  const tag = el.tagName.toUpperCase();
  if (BLOCKED_TAGS.has(tag)) {
    return '';
  }

  const inner = Array.from(el.childNodes).map(sanitizeDomNode).join('');

  if (tag === 'BR') return '<br>';
  if (tag === 'B' || tag === 'STRONG') return inner ? `<strong>${inner}</strong>` : '';
  if (tag === 'I' || tag === 'EM') return inner ? `<em>${inner}</em>` : '';
  if (tag === 'U') return inner ? `<u>${inner}</u>` : '';
  if (tag === 'UL') return inner ? `<ul>${inner}</ul>` : '';
  if (tag === 'OL') return inner ? `<ol>${inner}</ol>` : '';
  if (tag === 'LI') return `<li>${inner || '<br>'}</li>`;
  if (tag === 'P' || tag === 'DIV') {
    return `<p>${inner || '<br>'}</p>`;
  }

  // Handle pasted inline spans that carry bold/italic styles
  if (tag === 'SPAN' && el.getAttribute('style')) {
    const st = el.getAttribute('style') || '';
    let wrapped = inner;
    if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(st)) {
      wrapped = `<strong>${wrapped}</strong>`;
    }
    if (/font-style\s*:\s*italic/i.test(st)) {
      wrapped = `<em>${wrapped}</em>`;
    }
    return wrapped;
  }

  return inner;
}

/**
 * Sanitizes rich HTML input from the Admin Portal editor (or pasted text).
 * Preserves paragraphs, line breaks, bold, italic, underline, and lists while
 * stripping all scripts, attributes, and unsafe elements.
 * @param {string} rawHtml
 * @returns {string}
 */
export function sanitizeRichHtml(rawHtml) {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');
  const cleaned = Array.from(doc.body.childNodes).map(sanitizeDomNode).join('');
  return cleaned.trim();
}

/**
 * Renders saved admin text safely as formatted HTML for the public storefront.
 * Supports both rich HTML (from the Admin rich-text editor) and plain text with
 * newline line breaks (\n) or lightweight **bold** / *italic* markers.
 * @param {unknown} rawValue
 * @returns {string}
 */
export function renderFormattedHtml(rawValue) {
  if (rawValue === null || rawValue === undefined) return '';
  const str = String(rawValue);
  if (!str.trim()) return '';

  const hasRichTags = /<\/?(strong|b|em|i|u|br|p|div|ul|ol|li)\b[^>]*>/i.test(str);
  if (hasRichTags) {
    return sanitizeRichHtml(str);
  }

  // Plain text path: escape first, preserve line breaks, and support **bold** / *italic*
  let safe = escapeHtml(str);
  safe = safe.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  safe = safe.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  safe = safe.replace(/\r\n|\r|\n/g, '<br>');
  return safe;
}

/**
 * Extracts plain text from rich HTML for search filtering and summaries.
 * @param {unknown} rawValue
 * @returns {string}
 */
export function stripHtmlToText(rawValue) {
  if (rawValue === null || rawValue === undefined) return '';
  const str = String(rawValue);
  if (!/[<>]/.test(str)) return str;
  const doc = new DOMParser().parseFromString(str, 'text/html');
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}

