// Agam Gourmet Admin Portal Controller (admin.html)

import {
  DEFAULT_ADMIN_PASSWORD_HASH,
  STORAGE_KEYS,
  sha256Hex,
  validateSiteData,
} from './config.js';
import {
  clearLocalDraftData,
  createId,
  downloadJsonFile,
  escapeHtml,
  fetchRepositoryData,
  getLocalDraftData,
  hasLocalDraft,
  loadEffectiveSiteData,
  processImageUpload,
  renderFormattedHtml,
  sanitizeRichHtml,
  sanitizeUrl,
  stripHtmlToText,
} from './storage.js';
import { saveLocalDraftData } from './storage.js';

const SECTION_TITLES = {
  dashboard: 'Dashboard',
  home: 'Manage Home',
  products: 'Manage Products',
  customers: 'Manage Customers',
  about: 'Manage About Us',
  contact: 'Manage Contact Us',
  'form-settings': 'Contact Form Settings',
  settings: 'Admin Settings',
  'json-data': 'JSON Data Management',
};

let siteData = null;
let dataSource = 'repository'; // 'local' | 'repository'
let activeSection = 'dashboard';

// Sub-editor states
let productSearch = '';
let productCategoryFilter = 'All';
let productStatusFilter = 'all';
let editingProduct = null; // null = list view, object = create/edit form
let editingCustomer = null; // null = list view, object = create/edit form

// Confirmation modal callback
let pendingConfirmAction = null;
let toastTimer = null;

/* -------------------------------------------------------------------------- */
/* Utilities: Toast, Confirm Modal, Sync Banner, Rich Text Editor             */
/* -------------------------------------------------------------------------- */

function renderRichTextField({ id, label, value = '', placeholder = '', size = 'normal', help = '' }) {
  const sizeClass = size === 'compact' ? 'rte-compact' : size === 'tall' ? 'rte-tall' : '';
  return `
    <div class="form-field">
      <label for="${id}-editor" class="field-label">${label}</label>
      <div class="rte-wrap" data-rte-id="${id}">
        <div class="rte-toolbar" role="toolbar" aria-label="Text formatting">
          <button type="button" class="rte-btn" data-cmd="bold" title="Bold (Ctrl+B)"><strong>B</strong></button>
          <button type="button" class="rte-btn" data-cmd="italic" title="Italic (Ctrl+I)"><em>I</em></button>
          <button type="button" class="rte-btn" data-cmd="underline" title="Underline (Ctrl+U)"><u>U</u></button>
          <span class="rte-sep" aria-hidden="true"></span>
          <button type="button" class="rte-btn" data-cmd="insertUnorderedList" title="Bullet List">&bull; List</button>
          <button type="button" class="rte-btn" data-cmd="removeFormat" title="Clear Formatting">Clear</button>
        </div>
        <div
          id="${id}-editor"
          class="rte-editor ${sizeClass}"
          contenteditable="true"
          role="textbox"
          aria-multiline="true"
          data-placeholder="${escapeHtml(placeholder)}"
        >${renderFormattedHtml(value)}</div>
      </div>
      ${help ? `<p class="field-help">${help}</p>` : ''}
    </div>
  `;
}

function readRichTextValue(rootEl, id) {
  const editor = rootEl.querySelector(`#${id}-editor`);
  if (!editor) return '';
  const cleaned = sanitizeRichHtml(editor.innerHTML);
  if (!cleaned || cleaned === '<p><br></p>' || cleaned === '<br>') return '';
  return cleaned;
}

function wireRichTextEditors(rootEl) {
  rootEl.querySelectorAll('.rte-wrap').forEach((wrap) => {
    const editor = wrap.querySelector('.rte-editor');
    const toolbar = wrap.querySelector('.rte-toolbar');
    if (!editor || !toolbar) return;

    const updateButtonStates = () => {
      toolbar.querySelectorAll('.rte-btn[data-cmd]').forEach((btn) => {
        const cmd = btn.getAttribute('data-cmd');
        if (cmd && ['bold', 'italic', 'underline', 'insertUnorderedList'].includes(cmd)) {
          try {
            btn.classList.toggle('is-active', document.queryCommandState(cmd));
          } catch {
            btn.classList.remove('is-active');
          }
        }
      });
    };

    toolbar.querySelectorAll('.rte-btn[data-cmd]').forEach((btn) => {
      btn.addEventListener('mousedown', (e) => {
        // Prevent focus loss so selection remains intact
        e.preventDefault();
        const cmd = btn.getAttribute('data-cmd');
        if (!cmd) return;
        editor.focus();
        document.execCommand(cmd, false, null);
        updateButtonStates();
        editor.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });

    editor.addEventListener('paste', (e) => {
      e.preventDefault();
      const htmlData = e.clipboardData?.getData('text/html');
      const textData = e.clipboardData?.getData('text/plain') || '';
      const safePaste = htmlData ? sanitizeRichHtml(htmlData) : renderFormattedHtml(textData);
      document.execCommand('insertHTML', false, safePaste);
    });

    editor.addEventListener('keyup', updateButtonStates);
    editor.addEventListener('mouseup', updateButtonStates);
  });
}

function showToast(message, type = 'success') {
  const toast = document.getElementById('admin-toast');
  if (!toast) return;
  toast.textContent = message;
  toast.className = `admin-toast is-${type}`;
  toast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 4200);
}

function openConfirmModal({ title, message, confirmLabel = 'Confirm', onConfirm }) {
  const modal = document.getElementById('confirm-modal');
  const titleEl = document.getElementById('confirm-title');
  const msgEl = document.getElementById('confirm-message');
  const okBtn = document.getElementById('confirm-ok-btn');
  if (!modal || !titleEl || !msgEl || !okBtn) return;

  titleEl.textContent = title;
  msgEl.textContent = message;
  okBtn.textContent = confirmLabel;
  pendingConfirmAction = onConfirm;
  modal.hidden = false;
  okBtn.focus();
}

function closeConfirmModal() {
  const modal = document.getElementById('confirm-modal');
  if (modal) modal.hidden = true;
  pendingConfirmAction = null;
}

function updateSyncBanner() {
  const banner = document.getElementById('sync-status-banner');
  const msgEl = document.getElementById('sync-banner-message');
  const restoreBtn = document.getElementById('banner-restore-btn');
  if (!banner || !msgEl || !restoreBtn) return;

  const isLocal = hasLocalDraft();
  dataSource = isLocal ? 'local' : 'repository';

  if (isLocal) {
    banner.className = 'sync-banner is-local';
    msgEl.innerHTML =
      '<strong>Local Browser Draft Active:</strong> Changes are saved in this browser\'s <code>localStorage</code> only. Export <code>data.json</code> and replace <code>data/data.json</code> in your GitHub repository to publish to all visitors.';
    restoreBtn.hidden = false;
  } else {
    banner.className = 'sync-banner is-repo';
    msgEl.innerHTML =
      'Synced with repository <code>data/data.json</code>. Any edits will be saved to browser <code>localStorage</code> until you export and publish.';
    restoreBtn.hidden = true;
  }
}

function applyAdminBranding(data) {
  const settings = data?.settings || {};
  const brandName = settings.brandName || 'Agam Gourmet';
  const logoSrc = sanitizeUrl(settings.brandLogo, { allowDataImage: true });

  document.querySelectorAll('.js-brand-name').forEach((el) => {
    el.textContent = brandName;
  });

  document.querySelectorAll('.js-brand-logo').forEach((img) => {
    if (logoSrc) {
      img.src = logoSrc;
      img.alt = brandName;
      img.hidden = false;
    } else {
      img.removeAttribute('src');
      img.hidden = true;
    }
  });

  if (logoSrc) {
    const iconLink = document.querySelector('link[rel="icon"]');
    if (iconLink) iconLink.setAttribute('href', logoSrc);
  }
}

/**
 * Commits mutated siteData to LocalStorage and updates UI state.
 * @param {any} nextData
 * @param {string} toastMsg
 * @returns {boolean}
 */
function commitSiteData(nextData, toastMsg) {
  const res = saveLocalDraftData(nextData);
  if (!res.ok) {
    showToast(res.error || 'Failed to save changes.', 'error');
    return false;
  }
  siteData = nextData;
  applyAdminBranding(siteData);
  updateSyncBanner();
  if (toastMsg) showToast(toastMsg, 'success');
  return true;
}

/* -------------------------------------------------------------------------- */
/* Authentication Gate                                                        */
/* -------------------------------------------------------------------------- */

function isAuthenticated() {
  return sessionStorage.getItem(STORAGE_KEYS.ADMIN_SESSION) === 'unlocked';
}

function lockPortal() {
  sessionStorage.removeItem(STORAGE_KEYS.ADMIN_SESSION);
  const shell = document.getElementById('admin-shell');
  const loginScreen = document.getElementById('admin-login-screen');
  const pwdInput = document.getElementById('login-password');
  const errEl = document.getElementById('login-error');

  if (shell) shell.hidden = true;
  if (loginScreen) loginScreen.hidden = false;
  if (pwdInput) {
    pwdInput.value = '';
    pwdInput.type = 'password';
  }
  const toggleBtn = document.getElementById('toggle-login-password');
  if (toggleBtn) toggleBtn.textContent = 'Show';
  if (errEl) errEl.hidden = true;
}

function unlockPortal() {
  sessionStorage.setItem(STORAGE_KEYS.ADMIN_SESSION, 'unlocked');
  const shell = document.getElementById('admin-shell');
  const loginScreen = document.getElementById('admin-login-screen');
  if (loginScreen) loginScreen.hidden = true;
  if (shell) shell.hidden = false;
  updateSyncBanner();
  renderSection(activeSection);
}

function wireLoginGate() {
  const form = document.getElementById('admin-login-form');
  const pwdInput = document.getElementById('login-password');
  const toggleBtn = document.getElementById('toggle-login-password');
  const errEl = document.getElementById('login-error');

  toggleBtn?.addEventListener('click', () => {
    if (!pwdInput) return;
    const isHidden = pwdInput.type === 'password';
    pwdInput.type = isHidden ? 'text' : 'password';
    toggleBtn.textContent = isHidden ? 'Hide' : 'Show';
    toggleBtn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
  });

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!pwdInput || !siteData) return;

    const entered = pwdInput.value;
    if (!entered) {
      if (errEl) {
        errEl.textContent = 'Please enter the admin password.';
        errEl.hidden = false;
      }
      return;
    }

    const expectedHash = siteData.settings?.adminPasswordHash || DEFAULT_ADMIN_PASSWORD_HASH;
    const enteredHash = sha256Hex(entered);

    if (enteredHash === expectedHash) {
      if (errEl) errEl.hidden = true;
      unlockPortal();
    } else {
      if (errEl) {
        errEl.textContent = 'Incorrect password. Please try again.';
        errEl.hidden = false;
      }
      pwdInput.focus();
    }
  });
}

/* -------------------------------------------------------------------------- */
/* Navigation & Section Switching                                             */
/* -------------------------------------------------------------------------- */

function setActiveSection(sectionKey) {
  activeSection = sectionKey;
  editingProduct = null;
  editingCustomer = null;

  document.querySelectorAll('#sidebar-nav .nav-item').forEach((btn) => {
    btn.classList.toggle('is-active', btn.getAttribute('data-section') === sectionKey);
  });

  const titleEl = document.getElementById('topbar-section-title');
  if (titleEl) {
    titleEl.textContent = SECTION_TITLES[sectionKey] || 'Dashboard';
  }

  // Close mobile sidebar if open
  document.getElementById('admin-sidebar')?.classList.remove('is-open');

  renderSection(sectionKey);
}

function renderSection(sectionKey) {
  const container = document.getElementById('admin-content');
  if (!container || !siteData) return;

  switch (sectionKey) {
    case 'dashboard':
      renderDashboard(container);
      break;
    case 'home':
      renderManageHome(container);
      break;
    case 'products':
      renderManageProducts(container);
      break;
    case 'customers':
      renderManageCustomers(container);
      break;
    case 'about':
      renderManageAbout(container);
      break;
    case 'contact':
      renderManageContact(container);
      break;
    case 'form-settings':
      renderFormSettings(container);
      break;
    case 'settings':
      renderAdminSettings(container);
      break;
    case 'json-data':
      renderJsonDataManagement(container);
      break;
    default:
      renderDashboard(container);
  }
}

/* -------------------------------------------------------------------------- */
/* 1. DASHBOARD                                                               */
/* -------------------------------------------------------------------------- */

function renderDashboard(container) {
  const totalProducts = siteData.products.length;
  const activeProducts = siteData.products.filter((p) => p.active !== false).length;
  const totalCustomers = siteData.customers.length;
  const activeCustomers = siteData.customers.filter((c) => c.active !== false).length;
  const c = siteData.contact || {};
  const contactReady = Boolean(c.whatsappNumber && c.contactNumber && c.email && c.address);
  const web3Ready =
    siteData.formSettings?.web3formsAccessKey &&
    siteData.formSettings.web3formsAccessKey !== 'YOUR_WEB3FORMS_ACCESS_KEY';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Dashboard</h1>
        <p class="page-subtitle">Overview of your Agam Gourmet catalog, partner brands, and static publishing state.</p>
      </div>
      <div class="topbar-actions">
        <button type="button" class="btn btn-outline js-goto-section" data-section="products">+ Add Product</button>
        <button type="button" class="btn btn-primary js-export-now">Export data.json</button>
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-card">
        <span class="stat-label">Total Products</span>
        <div class="stat-value tabular-nums">${totalProducts}</div>
      </div>
      <div class="stat-card">
        <span class="stat-label">Active Products</span>
        <div class="stat-value tabular-nums">${activeProducts}</div>
      </div>
      <div class="stat-card">
        <span class="stat-label">Total Customers</span>
        <div class="stat-value tabular-nums">${activeCustomers} / ${totalCustomers}</div>
      </div>
      <div class="stat-card">
        <span class="stat-label">Website Sections</span>
        <div class="stat-value tabular-nums">5</div>
      </div>
      <div class="stat-card">
        <span class="stat-label">Contact Info Status</span>
        <div class="stat-value is-sm">${contactReady ? 'Complete' : 'Needs Review'}</div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <h2 class="panel-title">GitHub Pages Publishing Workflow</h2>
        <span class="status-text ${dataSource === 'local' ? 'is-inactive' : 'is-active'}">
          ${dataSource === 'local' ? 'Unexported Local Edits' : 'Synced with Repository'}
        </span>
      </div>
      <p style="margin-top:0; color:var(--ink-secondary);">
        Because GitHub Pages is static hosting, edits saved in this Admin Portal are stored in your browser's <code>localStorage</code> so you can preview them immediately. To publish changes to all website visitors:
      </p>
      <ol style="margin:0 0 18px; padding-left:20px; color:var(--ink-secondary); line-height:1.7;">
        <li>Edit products, images, customers, or copy in the sidebar sections.</li>
        <li>Click <strong>Preview Site</strong> in the top bar to verify how visitors will see the page.</li>
        <li>Click <strong>Export data.json</strong> to download the complete updated JSON file (including compressed product galleries and brand logos).</li>
        <li>Replace <code>data/data.json</code> in your GitHub repository with the downloaded file and commit/push.</li>
      </ol>
      <div class="alert-banner ${web3Ready ? 'is-success' : 'is-warn'}" style="margin-bottom:0;">
        ${
          web3Ready
            ? 'Web3Forms contact form key is configured.'
            : 'Web3Forms Access Key is still set to the placeholder value. Configure it in <strong>7. Contact Form Settings</strong> to enable live inquiry emails.'
        }
      </div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <h2 class="panel-title">Quick Section Links</h2>
      </div>
      <div class="topbar-actions" style="flex-wrap:wrap;">
        <button type="button" class="btn btn-outline js-goto-section" data-section="home">Edit Home Hero</button>
        <button type="button" class="btn btn-outline js-goto-section" data-section="products">Manage Product Galleries</button>
        <button type="button" class="btn btn-outline js-goto-section" data-section="customers">Manage Customer Logos</button>
        <button type="button" class="btn btn-outline js-goto-section" data-section="about">Edit About Us</button>
        <button type="button" class="btn btn-outline js-goto-section" data-section="contact">Update Contact Channels</button>
        <button type="button" class="btn btn-outline js-goto-section" data-section="json-data">Import / Export JSON</button>
      </div>
    </div>
  `;

  container.querySelectorAll('.js-goto-section').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-section');
      if (target) setActiveSection(target);
    });
  });

  container.querySelector('.js-export-now')?.addEventListener('click', () => {
    downloadJsonFile(siteData, 'data.json');
    showToast('Exported complete data.json.', 'success');
  });
}

/* -------------------------------------------------------------------------- */
/* 2. MANAGE HOME                                                             */
/* -------------------------------------------------------------------------- */

function renderManageHome(container) {
  const home = structuredClone(siteData.home || {});
  if (!Array.isArray(home.whyChooseUs)) home.whyChooseUs = [];

  const draw = () => {
    const heroPreview = sanitizeUrl(home.heroImage, { allowDataImage: true });
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Manage Home</h1>
          <p class="page-subtitle">Update hero banner, homepage announcement, call-to-action buttons, and value pillars.</p>
        </div>
      </div>

      <form id="manage-home-form">
        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Hero Banner &amp; Announcement</h2>
          </div>

          <div class="form-field">
            <label for="home-announcement-text" class="field-label">Homepage Announcement Banner (Optional)</label>
            <input id="home-announcement-text" type="text" class="field-input" value="${escapeHtml(home.announcementText || '')}" placeholder="Leave blank to hide top banner" />
          </div>

          <div class="form-grid-2">
            <div class="form-field">
              <label for="home-announcement-link" class="field-label">Banner Link Target</label>
              <input id="home-announcement-link" type="text" class="field-input" value="${escapeHtml(home.announcementLink || './contact.html')}" />
            </div>
            <div class="form-field">
              <label for="home-hero-subheading" class="field-label">Hero Subheading / Kicker</label>
              <input id="home-hero-subheading" type="text" class="field-input" value="${escapeHtml(home.heroSubheading || '')}" required />
            </div>
          </div>

          <div class="form-field">
            <label for="home-hero-heading" class="field-label">Hero Main Heading *</label>
            <input id="home-hero-heading" type="text" class="field-input" value="${escapeHtml(home.heroHeading || '')}" required />
          </div>

          ${renderRichTextField({
            id: 'home-hero-intro',
            label: 'Brand Introduction *',
            value: home.heroIntro || '',
            placeholder: 'Write your brand introduction... Press Enter for new lines or use Bold/Italic.',
          })}

          <div class="form-field">
            <label class="field-label">Hero Background / Feature Image</label>
            <div class="image-upload-box">
              <div class="image-preview-row">
                <img id="home-hero-preview" src="${escapeHtml(heroPreview)}" alt="Hero preview" class="image-preview-thumb" />
                <div class="image-upload-controls">
                  <div class="upload-btn-row">
                    <label class="btn btn-outline btn-sm">
                      Upload New Hero Image
                      <input id="home-hero-file" type="file" accept="image/jpeg,image/png,image/webp" hidden />
                    </label>
                  </div>
                  <input id="home-hero-url" type="text" class="field-input" value="${escapeHtml(home.heroImage || '')}" placeholder="./assets/images/hero-agam.jpg or https://..." />
                  <p class="field-help">Supports JPG, JPEG, PNG, WEBP (compressed automatically) or external/relative URL.</p>
                </div>
              </div>
            </div>
          </div>

          <div class="form-grid-2">
            <div class="form-field">
              <label for="home-cta1-text" class="field-label">Primary CTA Text</label>
              <input id="home-cta1-text" type="text" class="field-input" value="${escapeHtml(home.primaryCtaText || '')}" />
            </div>
            <div class="form-field">
              <label for="home-cta1-link" class="field-label">Primary CTA Link</label>
              <input id="home-cta1-link" type="text" class="field-input" value="${escapeHtml(home.primaryCtaLink || './products.html')}" />
            </div>
            <div class="form-field">
              <label for="home-cta2-text" class="field-label">Secondary CTA Text</label>
              <input id="home-cta2-text" type="text" class="field-input" value="${escapeHtml(home.secondaryCtaText || '')}" />
            </div>
            <div class="form-field">
              <label for="home-cta2-link" class="field-label">Secondary CTA Link</label>
              <input id="home-cta2-link" type="text" class="field-input" value="${escapeHtml(home.secondaryCtaLink || './contact.html')}" />
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Why Choose Us Pillars</h2>
            <button type="button" id="add-pillar-btn" class="btn btn-outline btn-sm">+ Add Pillar</button>
          </div>
          <div id="pillars-editor-list">
            ${home.whyChooseUs
              .map(
                (p, i) => `
              <div class="repeater-row" data-pillar-index="${i}">
                <input type="text" class="field-input js-pillar-title" value="${escapeHtml(p.title)}" placeholder="Pillar Title" />
                <textarea class="field-input js-pillar-desc" rows="2" placeholder="Explanation (supports new lines, **bold**, *italic*)">${escapeHtml(p.description)}</textarea>
                <button type="button" class="btn btn-outline btn-sm js-remove-pillar" data-index="${i}">Remove</button>
              </div>
            `
              )
              .join('')}
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Contact Call-to-Action</h2>
          </div>
          <div class="form-field">
            <label for="home-contact-cta-heading" class="field-label">Contact CTA Heading</label>
            <input id="home-contact-cta-heading" type="text" class="field-input" value="${escapeHtml(home.contactCtaHeading || '')}" />
          </div>
          ${renderRichTextField({
            id: 'home-contact-cta-sub',
            label: 'Contact CTA Description',
            value: home.contactCtaSubtext || '',
            placeholder: 'Invite visitors or wholesale buyers to reach out...',
            size: 'compact',
          })}
          <button type="submit" class="btn btn-primary">Save Home Changes</button>
        </div>
      </form>
    `;

    const syncPillarsFromDom = () => {
      home.heroIntro = readRichTextValue(container, 'home-hero-intro');
      home.contactCtaSubtext = readRichTextValue(container, 'home-contact-cta-sub');
      const rows = container.querySelectorAll('#pillars-editor-list .repeater-row');
      home.whyChooseUs = Array.from(rows).map((row) => ({
        title: row.querySelector('.js-pillar-title')?.value.trim() || '',
        description: row.querySelector('.js-pillar-desc')?.value.trim() || '',
      }));
    };

    wireRichTextEditors(container);

    container.querySelector('#home-hero-file')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await processImageUpload(file);
        home.heroImage = dataUrl;
        const urlInput = container.querySelector('#home-hero-url');
        const preview = container.querySelector('#home-hero-preview');
        if (urlInput) urlInput.value = dataUrl;
        if (preview) preview.src = dataUrl;
        showToast('Hero image compressed and loaded for preview.', 'success');
      } catch (err) {
        showToast(err?.message || 'Image upload failed.', 'error');
      }
    });

    container.querySelector('#home-hero-url')?.addEventListener('input', (e) => {
      home.heroImage = e.target.value.trim();
      const preview = container.querySelector('#home-hero-preview');
      if (preview) preview.src = sanitizeUrl(home.heroImage, { allowDataImage: true });
    });

    container.querySelector('#add-pillar-btn')?.addEventListener('click', () => {
      syncPillarsFromDom();
      home.whyChooseUs.push({ title: '', description: '' });
      draw();
    });

    container.querySelectorAll('.js-remove-pillar').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncPillarsFromDom();
        const idx = Number(btn.getAttribute('data-index'));
        home.whyChooseUs.splice(idx, 1);
        draw();
      });
    });

    container.querySelector('#manage-home-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      syncPillarsFromDom();
      home.announcementText = container.querySelector('#home-announcement-text')?.value.trim() || '';
      home.announcementLink = container.querySelector('#home-announcement-link')?.value.trim() || './contact.html';
      home.heroSubheading = container.querySelector('#home-hero-subheading')?.value.trim() || '';
      home.heroHeading = container.querySelector('#home-hero-heading')?.value.trim() || '';
      home.heroIntro = readRichTextValue(container, 'home-hero-intro');
      home.heroImage = container.querySelector('#home-hero-url')?.value.trim() || '';
      home.primaryCtaText = container.querySelector('#home-cta1-text')?.value.trim() || 'Explore Products';
      home.primaryCtaLink = container.querySelector('#home-cta1-link')?.value.trim() || './products.html';
      home.secondaryCtaText = container.querySelector('#home-cta2-text')?.value.trim() || 'Partner With Us';
      home.secondaryCtaLink = container.querySelector('#home-cta2-link')?.value.trim() || './contact.html';
      home.contactCtaHeading = container.querySelector('#home-contact-cta-heading')?.value.trim() || '';
      home.contactCtaSubtext = readRichTextValue(container, 'home-contact-cta-sub');
      home.whyChooseUs = home.whyChooseUs.filter((p) => p.title || p.description);

      if (!stripHtmlToText(home.heroIntro)) {
        showToast('Brand Introduction is required.', 'error');
        container.querySelector('#home-hero-intro-editor')?.focus();
        return;
      }

      const nextData = { ...siteData, home };
      commitSiteData(nextData, 'Homepage changes saved to browser LocalStorage.');
    });
  };

  draw();
}

/* -------------------------------------------------------------------------- */
/* 3. MANAGE PRODUCTS (with Strict Mandatory Main Image + Linked Gallery)     */
/* -------------------------------------------------------------------------- */

function renderManageProducts(container) {
  if (editingProduct) {
    renderProductEditor(container, editingProduct);
    return;
  }

  const products = [...(siteData.products || [])].sort(
    (a, b) => (Number(a.order) || 999) - (Number(b.order) || 999)
  );
  const categories = ['All', ...new Set(products.map((p) => p.category).filter(Boolean))];

  const filtered = products.filter((p) => {
    const matchCat = productCategoryFilter === 'All' || p.category === productCategoryFilter;
    const matchStatus =
      productStatusFilter === 'all' ||
      (productStatusFilter === 'active' && p.active !== false) ||
      (productStatusFilter === 'inactive' && p.active === false);
    const q = productSearch.trim().toLowerCase();
    const matchSearch =
      !q ||
      `${p.name} ${p.category} ${stripHtmlToText(p.shortDescription)}`.toLowerCase().includes(q);
    return matchCat && matchStatus && matchSearch;
  });

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Manage Products</h1>
        <p class="page-subtitle">Add, edit, activate, or reorder products and manage their isolated image galleries.</p>
      </div>
      <button type="button" id="add-new-product-btn" class="btn btn-primary">+ Add Product</button>
    </div>

    <div class="panel">
      <div class="toolbar-row">
        <div class="toolbar-filters">
          <input
            id="admin-prod-search"
            type="search"
            class="field-input"
            style="max-width:260px;"
            placeholder="Search products..."
            value="${escapeHtml(productSearch)}"
          />
          <select id="admin-prod-cat" class="field-select" style="max-width:200px;">
            ${categories
              .map(
                (c) =>
                  `<option value="${escapeHtml(c)}" ${c === productCategoryFilter ? 'selected' : ''}>${escapeHtml(c)}</option>`
              )
              .join('')}
          </select>
          <select id="admin-prod-status" class="field-select" style="max-width:160px;">
            <option value="all" ${productStatusFilter === 'all' ? 'selected' : ''}>All Statuses</option>
            <option value="active" ${productStatusFilter === 'active' ? 'selected' : ''}>Active Only</option>
            <option value="inactive" ${productStatusFilter === 'inactive' ? 'selected' : ''}>Inactive Only</option>
          </select>
        </div>
        <span class="tabular-nums" style="color:var(--ink-muted);">${filtered.length} shown</span>
      </div>

      <div class="table-wrap">
        <table class="admin-table">
          <thead>
            <tr>
              <th>Main Image</th>
              <th>Product Name</th>
              <th>Category</th>
              <th>Gallery</th>
              <th>Featured</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              filtered.length === 0
                ? `<tr><td colspan="7" style="text-align:center; padding:32px; color:var(--ink-muted);">No products match your filter. Click "+ Add Product" to create one.</td></tr>`
                : filtered
                    .map((p) => {
                      const imgCount = 1 + (Array.isArray(p.galleryImages) ? p.galleryImages.length : 0);
                      return `
                        <tr>
                          <td>
                            <img src="${escapeHtml(sanitizeUrl(p.mainImage, { allowDataImage: true }))}" alt="${escapeHtml(p.name)}" class="table-thumb" />
                          </td>
                          <td>
                            <strong>${escapeHtml(p.name)}</strong>
                          </td>
                          <td>${escapeHtml(p.category || 'Uncategorized')}</td>
                          <td class="tabular-nums">${imgCount} ${imgCount === 1 ? 'image' : 'images'}</td>
                          <td>${p.featured ? 'Yes' : 'No'}</td>
                          <td>
                            <span class="status-text ${p.active !== false ? 'is-active' : 'is-inactive'}">
                              ${p.active !== false ? 'Active' : 'Inactive'}
                            </span>
                          </td>
                          <td>
                            <div class="table-actions">
                              <button type="button" class="btn btn-outline btn-xs js-edit-product" data-id="${escapeHtml(p.id)}">Edit</button>
                              <button type="button" class="btn btn-outline btn-xs js-toggle-product" data-id="${escapeHtml(p.id)}">
                                ${p.active !== false ? 'Deactivate' : 'Activate'}
                              </button>
                              <button type="button" class="btn btn-danger btn-xs js-delete-product" data-id="${escapeHtml(p.id)}">Delete</button>
                            </div>
                          </td>
                        </tr>
                      `;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.querySelector('#add-new-product-btn')?.addEventListener('click', () => {
    editingProduct = {
      isNew: true,
      id: createId('prod'),
      name: '',
      category: 'Oils & Vinegars',
      mainImage: '',
      galleryImages: [],
      shortDescription: '',
      description: '',
      specifications: [{ label: 'Origin', value: '' }],
      featured: false,
      active: true,
      order: (siteData.products?.length || 0) + 1,
    };
    renderManageProducts(container);
  });

  container.querySelector('#admin-prod-search')?.addEventListener('input', (e) => {
    productSearch = e.target.value || '';
    renderManageProducts(container);
  });

  container.querySelector('#admin-prod-cat')?.addEventListener('change', (e) => {
    productCategoryFilter = e.target.value;
    renderManageProducts(container);
  });

  container.querySelector('#admin-prod-status')?.addEventListener('change', (e) => {
    productStatusFilter = e.target.value;
    renderManageProducts(container);
  });

  container.querySelectorAll('.js-edit-product').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const found = siteData.products.find((p) => p.id === id);
      if (found) {
        editingProduct = structuredClone(found);
        editingProduct.isNew = false;
        if (!Array.isArray(editingProduct.galleryImages)) editingProduct.galleryImages = [];
        if (!Array.isArray(editingProduct.specifications)) editingProduct.specifications = [];
        renderManageProducts(container);
      }
    });
  });

  container.querySelectorAll('.js-toggle-product').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const nextProducts = siteData.products.map((p) =>
        p.id === id ? { ...p, active: p.active === false } : p
      );
      commitSiteData({ ...siteData, products: nextProducts }, 'Product visibility updated.');
      renderManageProducts(container);
    });
  });

  container.querySelectorAll('.js-delete-product').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const target = siteData.products.find((p) => p.id === id);
      if (!target) return;
      openConfirmModal({
        title: 'Delete Product',
        message: `Remove "${target.name}" and all of its linked gallery images? This cannot be undone unless you restore repository data.`,
        confirmLabel: 'Delete Product',
        onConfirm: () => {
          const nextProducts = siteData.products.filter((p) => p.id !== id);
          commitSiteData({ ...siteData, products: nextProducts }, `Deleted "${target.name}".`);
          renderManageProducts(container);
        },
      });
    });
  });
}

function renderProductEditor(container, draft) {
  const syncFormFieldsToDraft = () => {
    draft.name = container.querySelector('#prod-name')?.value.trim() ?? draft.name;
    draft.category = container.querySelector('#prod-category')?.value.trim() ?? draft.category;
    if (container.querySelector('#prod-short-desc-editor')) {
      draft.shortDescription = readRichTextValue(container, 'prod-short-desc');
    }
    if (container.querySelector('#prod-desc-editor')) {
      draft.description = readRichTextValue(container, 'prod-desc');
    }
    draft.order = Number(container.querySelector('#prod-order')?.value) || 1;
    draft.featured = Boolean(container.querySelector('#prod-featured')?.checked);
    draft.active = Boolean(container.querySelector('#prod-active')?.checked);

    const specRows = container.querySelectorAll('#prod-specs-list .repeater-row');
    if (specRows.length > 0) {
      draft.specifications = Array.from(specRows).map((row) => ({
        label: row.querySelector('.js-spec-label')?.value.trim() || '',
        value: row.querySelector('.js-spec-value')?.value.trim() || '',
      }));
    }
  };

  const drawEditor = () => {
    const mainPreview = sanitizeUrl(draft.mainImage, { allowDataImage: true });
    const hasMain = Boolean(mainPreview);

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">${draft.isNew ? 'Add New Product' : `Edit: ${escapeHtml(draft.name)}`}</h1>
          <p class="page-subtitle">Step 1: Set product details &amp; mandatory Main Image. Step 2: Upload &amp; arrange linked Additional Gallery Images.</p>
        </div>
        <button type="button" id="prod-back-btn" class="btn btn-outline">&larr; Back to Products</button>
      </div>

      <form id="product-editor-form" novalidate>
        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">1. Product Information</h2>
          </div>

          <div class="form-grid-2">
            <div class="form-field">
              <label for="prod-name" class="field-label">Product Name *</label>
              <input id="prod-name" type="text" class="field-input" value="${escapeHtml(draft.name)}" required placeholder="e.g. Black Truffle Reserve Extra Virgin Olive Oil" />
            </div>
            <div class="form-field">
              <label for="prod-category" class="field-label">Product Category *</label>
              <input id="prod-category" type="text" class="field-input" value="${escapeHtml(draft.category)}" required placeholder="e.g. Oils & Vinegars" />
            </div>
          </div>

          ${renderRichTextField({
            id: 'prod-short-desc',
            label: 'Short Card Description *',
            value: draft.shortDescription || '',
            placeholder: 'Concise 1-2 line summary shown on product cards (supports lines, Bold, Italic)',
            size: 'compact',
          })}

          ${renderRichTextField({
            id: 'prod-desc',
            label: 'Full Product Description',
            value: draft.description || '',
            placeholder: 'Detailed provenance, tasting notes, and culinary usage...',
            size: 'tall',
          })}

          <div class="form-grid-2">
            <div class="form-field">
              <label for="prod-order" class="field-label">Display Order</label>
              <input id="prod-order" type="number" min="1" class="field-input" value="${escapeHtml(draft.order)}" />
            </div>
            <div class="form-field">
              <label class="field-label">Visibility Options</label>
              <div class="field-checkbox-row">
                <input id="prod-active" type="checkbox" ${draft.active !== false ? 'checked' : ''} />
                <label for="prod-active">Active (visible on website)</label>
              </div>
              <div class="field-checkbox-row">
                <input id="prod-featured" type="checkbox" ${draft.featured ? 'checked' : ''} />
                <label for="prod-featured">Featured Product (shown on Home)</label>
              </div>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">2. Mandatory Main Product Image *</h2>
          </div>

          <div class="image-upload-box">
            <div class="image-preview-row">
              ${
                hasMain
                  ? `<img id="prod-main-preview" src="${escapeHtml(mainPreview)}" alt="Main product preview" class="image-preview-thumb" />`
                  : `<div class="image-preview-thumb" style="display:flex; align-items:center; justify-content:center; color:var(--ink-muted); font-size:0.75rem; text-align:center; padding:8px;">Main Image Required</div>`
              }
              <div class="image-upload-controls">
                <div class="upload-btn-row">
                  <label class="btn btn-primary btn-sm">
                    ${hasMain ? 'Replace Main Image' : 'Upload Main Image *'}
                    <input id="prod-main-file" type="file" accept="image/jpeg,image/png,image/webp" hidden />
                  </label>
                </div>
                <input id="prod-main-url" type="text" class="field-input" value="${escapeHtml(draft.mainImage)}" placeholder="Or paste image path / URL (./assets/images/... or https://...)" />
                <p class="field-help">Mandatory. Used as the primary card thumbnail and first image in this product's gallery. Supports JPG, JPEG, PNG, WEBP.</p>
              </div>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">3. Additional Product Gallery Images (Linked to This Product)</h2>
            <span class="tabular-nums" style="color:var(--ink-muted);">${draft.galleryImages.length} additional</span>
          </div>

          ${
            !hasMain
              ? `<div class="alert-banner is-warn" style="margin-bottom:0;">
                  Please upload or specify the mandatory <strong>Main Product Image</strong> above first before adding additional gallery images to this product.
                </div>`
              : `
                <div class="upload-btn-row" style="margin-bottom:14px;">
                  <label class="btn btn-outline btn-sm">
                    + Upload Additional Images (Multiple)
                    <input id="prod-gallery-files" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden />
                  </label>
                  <div style="display:flex; gap:8px; flex:1; min-width:240px;">
                    <input id="prod-gallery-url-input" type="text" class="field-input" placeholder="Or paste external image URL / path..." />
                    <button type="button" id="prod-gallery-add-url-btn" class="btn btn-outline btn-sm">Add URL</button>
                  </div>
                </div>
                <p class="field-help">Preview, replace, reorder, or remove images below before saving. All images here remain strictly linked to this product.</p>

                ${
                  draft.galleryImages.length === 0
                    ? `<div style="padding:20px; text-align:center; border:1px dashed var(--border-strong); border-radius:4px; margin-top:12px; color:var(--ink-muted);">
                        No additional gallery images added yet. Upload one or more images above.
                      </div>`
                    : `<div class="gallery-manager-grid">
                        ${draft.galleryImages
                          .map(
                            (img, idx) => `
                          <div class="gallery-item-card">
                            <img src="${escapeHtml(sanitizeUrl(img, { allowDataImage: true }))}" alt="Gallery slide ${idx + 1}" class="gallery-item-img" />
                            <div class="gallery-item-bar">
                              <button type="button" class="btn btn-outline btn-xs js-gal-left" data-index="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move earlier">&larr;</button>
                              <button type="button" class="btn btn-outline btn-xs js-gal-right" data-index="${idx}" ${idx === draft.galleryImages.length - 1 ? 'disabled' : ''} title="Move later">&rarr;</button>
                              <label class="btn btn-outline btn-xs" title="Replace this image">
                                Replace
                                <input type="file" accept="image/jpeg,image/png,image/webp" class="js-gal-replace" data-index="${idx}" hidden />
                              </label>
                              <button type="button" class="btn btn-outline btn-xs js-gal-make-main" data-index="${idx}" title="Set as Main Image">Make Main</button>
                              <button type="button" class="btn btn-danger btn-xs js-gal-remove" data-index="${idx}">Remove</button>
                            </div>
                          </div>
                        `
                          )
                          .join('')}
                      </div>`
                }
              `
          }
        </div>

        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">4. Optional Specifications</h2>
            <button type="button" id="add-spec-btn" class="btn btn-outline btn-sm">+ Add Specification</button>
          </div>
          <div id="prod-specs-list">
            ${draft.specifications
              .map(
                (s, i) => `
              <div class="repeater-row">
                <input type="text" class="field-input js-spec-label" value="${escapeHtml(s.label)}" placeholder="Label (e.g. Origin)" />
                <input type="text" class="field-input js-spec-value" value="${escapeHtml(s.value)}" placeholder="Value (e.g. Umbria, Italy)" />
                <button type="button" class="btn btn-outline btn-sm js-remove-spec" data-index="${i}">Remove</button>
              </div>
            `
              )
              .join('')}
          </div>
        </div>

        <div id="prod-editor-error" class="alert-banner is-error" hidden></div>

        <div class="topbar-actions">
          <button type="submit" class="btn btn-primary">${draft.isNew ? 'Create Product' : 'Save Product Changes'}</button>
          <button type="button" id="prod-cancel-btn" class="btn btn-outline">Cancel</button>
        </div>
      </form>
    `;

    container.querySelector('#prod-back-btn')?.addEventListener('click', () => {
      editingProduct = null;
      renderManageProducts(container);
    });

    container.querySelector('#prod-cancel-btn')?.addEventListener('click', () => {
      editingProduct = null;
      renderManageProducts(container);
    });

    // Main Image upload
    container.querySelector('#prod-main-file')?.addEventListener('change', async (e) => {
      syncFormFieldsToDraft();
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        draft.mainImage = await processImageUpload(file);
        showToast('Main product image ready.', 'success');
        drawEditor();
      } catch (err) {
        showToast(err?.message || 'Image upload failed.', 'error');
      }
    });

    container.querySelector('#prod-main-url')?.addEventListener('change', (e) => {
      syncFormFieldsToDraft();
      draft.mainImage = e.target.value.trim();
      drawEditor();
    });

    // Additional gallery multi-upload
    container.querySelector('#prod-gallery-files')?.addEventListener('change', async (e) => {
      syncFormFieldsToDraft();
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      let added = 0;
      for (const file of files) {
        try {
          const dataUrl = await processImageUpload(file);
          draft.galleryImages.push(dataUrl);
          added++;
        } catch (err) {
          showToast(`${file.name}: ${err?.message || 'Skipped'}`, 'error');
        }
      }
      if (added > 0) {
        showToast(`Added ${added} gallery ${added === 1 ? 'image' : 'images'} to this product.`, 'success');
        drawEditor();
      }
    });

    // Add gallery image by URL
    container.querySelector('#prod-gallery-add-url-btn')?.addEventListener('click', () => {
      syncFormFieldsToDraft();
      const urlInput = container.querySelector('#prod-gallery-url-input');
      const val = urlInput?.value.trim() || '';
      if (!sanitizeUrl(val, { allowDataImage: true })) {
        showToast('Please enter a valid image path or http(s) URL.', 'error');
        return;
      }
      draft.galleryImages.push(val);
      drawEditor();
    });

    // Reorder, replace, promote, remove gallery images
    container.querySelectorAll('.js-gal-left').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncFormFieldsToDraft();
        const i = Number(btn.getAttribute('data-index'));
        if (i > 0) {
          [draft.galleryImages[i - 1], draft.galleryImages[i]] = [
            draft.galleryImages[i],
            draft.galleryImages[i - 1],
          ];
          drawEditor();
        }
      });
    });

    container.querySelectorAll('.js-gal-right').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncFormFieldsToDraft();
        const i = Number(btn.getAttribute('data-index'));
        if (i < draft.galleryImages.length - 1) {
          [draft.galleryImages[i + 1], draft.galleryImages[i]] = [
            draft.galleryImages[i],
            draft.galleryImages[i + 1],
          ];
          drawEditor();
        }
      });
    });

    container.querySelectorAll('.js-gal-replace').forEach((input) => {
      input.addEventListener('change', async (e) => {
        syncFormFieldsToDraft();
        const i = Number(input.getAttribute('data-index'));
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          draft.galleryImages[i] = await processImageUpload(file);
          showToast('Gallery image replaced.', 'success');
          drawEditor();
        } catch (err) {
          showToast(err?.message || 'Replace failed.', 'error');
        }
      });
    });

    container.querySelectorAll('.js-gal-make-main').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncFormFieldsToDraft();
        const i = Number(btn.getAttribute('data-index'));
        const chosen = draft.galleryImages[i];
        if (chosen) {
          const prevMain = draft.mainImage;
          draft.mainImage = chosen;
          draft.galleryImages[i] = prevMain;
          showToast('Promoted image to Main Product Image.', 'success');
          drawEditor();
        }
      });
    });

    container.querySelectorAll('.js-gal-remove').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncFormFieldsToDraft();
        const i = Number(btn.getAttribute('data-index'));
        draft.galleryImages.splice(i, 1);
        drawEditor();
      });
    });

    wireRichTextEditors(container);

    // Specifications repeater
    container.querySelector('#add-spec-btn')?.addEventListener('click', () => {
      syncFormFieldsToDraft();
      draft.specifications.push({ label: '', value: '' });
      drawEditor();
    });

    container.querySelectorAll('.js-remove-spec').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncFormFieldsToDraft();
        const i = Number(btn.getAttribute('data-index'));
        draft.specifications.splice(i, 1);
        drawEditor();
      });
    });

    // Save product
    container.querySelector('#product-editor-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      syncFormFieldsToDraft();
      const errBox = container.querySelector('#prod-editor-error');

      const showErr = (msg) => {
        if (errBox) {
          errBox.textContent = msg;
          errBox.hidden = false;
        }
      };

      if (!draft.name) {
        showErr('Product Name is mandatory.');
        return;
      }
      if (!stripHtmlToText(draft.shortDescription)) {
        showErr('Short Card Description is mandatory.');
        return;
      }
      if (!sanitizeUrl(draft.mainImage, { allowDataImage: true })) {
        showErr('Main Product Image is mandatory. Please upload an image or enter a valid image URL.');
        return;
      }

      const cleanProduct = {
        id: draft.id,
        name: draft.name,
        category: draft.category || 'Artisanal Reserve',
        mainImage: draft.mainImage,
        galleryImages: draft.galleryImages.filter((u) => sanitizeUrl(u, { allowDataImage: true })),
        shortDescription: draft.shortDescription,
        description: draft.description,
        specifications: draft.specifications.filter((s) => s.label && s.value),
        featured: Boolean(draft.featured),
        active: Boolean(draft.active),
        order: Number(draft.order) || 1,
      };

      const nextProducts = [...(siteData.products || [])];
      if (draft.isNew) {
        nextProducts.push(cleanProduct);
      } else {
        const idx = nextProducts.findIndex((p) => p.id === cleanProduct.id);
        if (idx >= 0) nextProducts[idx] = cleanProduct;
        else nextProducts.push(cleanProduct);
      }

      if (commitSiteData({ ...siteData, products: nextProducts }, `Saved "${cleanProduct.name}".`)) {
        editingProduct = null;
        renderManageProducts(container);
      }
    });
  };

  drawEditor();
}

/* -------------------------------------------------------------------------- */
/* 4. MANAGE CUSTOMERS                                                        */
/* -------------------------------------------------------------------------- */

function renderManageCustomers(container) {
  if (editingCustomer) {
    renderCustomerEditor(container, editingCustomer);
    return;
  }

  const customers = [...(siteData.customers || [])].sort(
    (a, b) => (Number(a.order) || 999) - (Number(b.order) || 999)
  );

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Manage Customers</h1>
        <p class="page-subtitle">Manage partner logos, external links, display order, and active marquee status.</p>
      </div>
      <button type="button" id="add-customer-btn" class="btn btn-primary">+ Add Customer Brand</button>
    </div>

    <div class="panel">
      <div class="table-wrap">
        <table class="admin-table">
          <thead>
            <tr>
              <th>Order</th>
              <th>Brand Logo</th>
              <th>Brand Name</th>
              <th>Website URL</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              customers.length === 0
                ? `<tr><td colspan="6" style="text-align:center; padding:32px; color:var(--ink-muted);">No customer brands added yet.</td></tr>`
                : customers
                    .map(
                      (c, idx) => `
                  <tr>
                    <td class="tabular-nums">
                      <div class="table-actions">
                        <span>${idx + 1}</span>
                        <button type="button" class="btn btn-outline btn-xs js-cust-up" data-id="${escapeHtml(c.id)}" ${idx === 0 ? 'disabled' : ''}>&#8593;</button>
                        <button type="button" class="btn btn-outline btn-xs js-cust-down" data-id="${escapeHtml(c.id)}" ${idx === customers.length - 1 ? 'disabled' : ''}>&#8595;</button>
                      </div>
                    </td>
                    <td>
                      <img src="${escapeHtml(sanitizeUrl(c.logo, { allowDataImage: true }))}" alt="${escapeHtml(c.brandName)}" class="table-logo-thumb" />
                    </td>
                    <td><strong>${escapeHtml(c.brandName)}</strong></td>
                    <td>
                      ${
                        c.websiteUrl
                          ? `<a href="${escapeHtml(sanitizeUrl(c.websiteUrl))}" target="_blank" rel="noopener noreferrer" style="color:var(--accent-primary);">${escapeHtml(c.websiteUrl)}</a>`
                          : '<span style="color:var(--ink-muted);">No link</span>'
                      }
                    </td>
                    <td>
                      <span class="status-text ${c.active !== false ? 'is-active' : 'is-inactive'}">
                        ${c.active !== false ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td>
                      <div class="table-actions">
                        <button type="button" class="btn btn-outline btn-xs js-edit-cust" data-id="${escapeHtml(c.id)}">Edit</button>
                        <button type="button" class="btn btn-outline btn-xs js-toggle-cust" data-id="${escapeHtml(c.id)}">
                          ${c.active !== false ? 'Deactivate' : 'Activate'}
                        </button>
                        <button type="button" class="btn btn-danger btn-xs js-delete-cust" data-id="${escapeHtml(c.id)}">Delete</button>
                      </div>
                    </td>
                  </tr>
                `
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.querySelector('#add-customer-btn')?.addEventListener('click', () => {
    editingCustomer = {
      isNew: true,
      id: createId('cust'),
      brandName: '',
      logo: '',
      showcaseImage: '',
      websiteUrl: '',
      order: customers.length + 1,
      active: true,
    };
    renderManageCustomers(container);
  });

  const reorderCustomer = (id, dir) => {
    const ordered = [...customers];
    const idx = ordered.findIndex((c) => c.id === id);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= ordered.length) return;
    [ordered[idx], ordered[swapIdx]] = [ordered[swapIdx], ordered[idx]];
    const normalized = ordered.map((item, i) => ({ ...item, order: i + 1 }));
    commitSiteData({ ...siteData, customers: normalized }, 'Customer order updated.');
    renderManageCustomers(container);
  };

  container.querySelectorAll('.js-cust-up').forEach((btn) =>
    btn.addEventListener('click', () => reorderCustomer(btn.getAttribute('data-id'), -1))
  );
  container.querySelectorAll('.js-cust-down').forEach((btn) =>
    btn.addEventListener('click', () => reorderCustomer(btn.getAttribute('data-id'), 1))
  );

  container.querySelectorAll('.js-edit-cust').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const found = siteData.customers.find((c) => c.id === id);
      if (found) {
        editingCustomer = { ...found, isNew: false };
        renderManageCustomers(container);
      }
    });
  });

  container.querySelectorAll('.js-toggle-cust').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const next = siteData.customers.map((c) =>
        c.id === id ? { ...c, active: c.active === false } : c
      );
      commitSiteData({ ...siteData, customers: next }, 'Customer status updated.');
      renderManageCustomers(container);
    });
  });

  container.querySelectorAll('.js-delete-cust').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const target = siteData.customers.find((c) => c.id === id);
      if (!target) return;
      openConfirmModal({
        title: 'Delete Customer Brand',
        message: `Remove "${target.brandName}" from the customer marquee showcase?`,
        confirmLabel: 'Delete Customer',
        onConfirm: () => {
          const next = siteData.customers.filter((c) => c.id !== id);
          commitSiteData({ ...siteData, customers: next }, `Deleted "${target.brandName}".`);
          renderManageCustomers(container);
        },
      });
    });
  });
}

function renderCustomerEditor(container, draft) {
  const syncCustFields = () => {
    draft.brandName = container.querySelector('#cust-name')?.value.trim() ?? draft.brandName;
    draft.websiteUrl = container.querySelector('#cust-url')?.value.trim() ?? draft.websiteUrl;
    draft.order = Number(container.querySelector('#cust-order')?.value) || 1;
    draft.active = Boolean(container.querySelector('#cust-active')?.checked);
  };

  const draw = () => {
    const logoPreview = sanitizeUrl(draft.logo, { allowDataImage: true });
    const showcasePreview = sanitizeUrl(draft.showcaseImage, { allowDataImage: true });

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">${draft.isNew ? 'Add Customer Brand' : `Edit: ${escapeHtml(draft.brandName)}`}</h1>
          <p class="page-subtitle">Upload a brand logo (mandatory), optional showcase photo, and optional website URL.</p>
        </div>
        <button type="button" id="cust-back-btn" class="btn btn-outline">&larr; Back to Customers</button>
      </div>

      <form id="customer-editor-form" novalidate>
        <div class="panel">
          <div class="form-grid-2">
            <div class="form-field">
              <label for="cust-name" class="field-label">Brand Name *</label>
              <input id="cust-name" type="text" class="field-input" value="${escapeHtml(draft.brandName)}" required placeholder="e.g. Verve Bistro &amp; Cellar" />
            </div>
            <div class="form-field">
              <label for="cust-url" class="field-label">Website URL (Optional)</label>
              <input id="cust-url" type="url" class="field-input" value="${escapeHtml(draft.websiteUrl || '')}" placeholder="https://partner-website.com" />
              <p class="field-help">Leave empty to display the logo without an external clickable link.</p>
            </div>
          </div>

          <div class="form-grid-2">
            <div class="form-field">
              <label for="cust-order" class="field-label">Display Order</label>
              <input id="cust-order" type="number" min="1" class="field-input" value="${escapeHtml(draft.order)}" />
            </div>
            <div class="form-field">
              <label class="field-label">Marquee Visibility</label>
              <div class="field-checkbox-row">
                <input id="cust-active" type="checkbox" ${draft.active !== false ? 'checked' : ''} />
                <label for="cust-active">Active in customer marquee</label>
              </div>
            </div>
          </div>

          <div class="form-field">
            <label class="field-label">Brand Logo * (JPG, PNG, WEBP, or SVG)</label>
            <div class="image-upload-box">
              <div class="image-preview-row">
                ${
                  logoPreview
                    ? `<img src="${escapeHtml(logoPreview)}" alt="Logo preview" class="image-preview-logo" />`
                    : `<div class="image-preview-logo" style="display:flex; align-items:center; justify-content:center; color:var(--ink-muted); font-size:0.75rem;">Logo Required</div>`
                }
                <div class="image-upload-controls">
                  <div class="upload-btn-row">
                    <label class="btn btn-primary btn-sm">
                      ${logoPreview ? 'Replace Logo' : 'Upload Brand Logo *'}
                      <input id="cust-logo-file" type="file" accept="image/jpeg,image/png,image/webp,image/svg+xml" hidden />
                    </label>
                  </div>
                  <input id="cust-logo-url" type="text" class="field-input" value="${escapeHtml(draft.logo)}" placeholder="./assets/images/logos/... or https://..." />
                </div>
              </div>
            </div>
          </div>

          <div class="form-field">
            <label class="field-label">Additional Brand / Showcase Image (Optional)</label>
            <div class="image-upload-box">
              <div class="image-preview-row">
                ${
                  showcasePreview
                    ? `<img src="${escapeHtml(showcasePreview)}" alt="Showcase preview" class="image-preview-thumb" />`
                    : `<div class="image-preview-thumb" style="display:flex; align-items:center; justify-content:center; color:var(--ink-muted); font-size:0.75rem;">Optional</div>`
                }
                <div class="image-upload-controls">
                  <div class="upload-btn-row">
                    <label class="btn btn-outline btn-sm">
                      Upload Showcase Image
                      <input id="cust-showcase-file" type="file" accept="image/jpeg,image/png,image/webp" hidden />
                    </label>
                    ${
                      showcasePreview
                        ? `<button type="button" id="cust-clear-showcase" class="btn btn-outline btn-sm">Remove Image</button>`
                        : ''
                    }
                  </div>
                  <input id="cust-showcase-url" type="text" class="field-input" value="${escapeHtml(draft.showcaseImage || '')}" placeholder="Optional image URL..." />
                </div>
              </div>
            </div>
          </div>

          <div id="cust-editor-error" class="alert-banner is-error" hidden></div>

          <div class="topbar-actions">
            <button type="submit" class="btn btn-primary">${draft.isNew ? 'Add Customer' : 'Save Customer'}</button>
            <button type="button" id="cust-cancel-btn" class="btn btn-outline">Cancel</button>
          </div>
        </div>
      </form>
    `;

    container.querySelector('#cust-back-btn')?.addEventListener('click', () => {
      editingCustomer = null;
      renderManageCustomers(container);
    });
    container.querySelector('#cust-cancel-btn')?.addEventListener('click', () => {
      editingCustomer = null;
      renderManageCustomers(container);
    });

    container.querySelector('#cust-logo-file')?.addEventListener('change', async (e) => {
      syncCustFields();
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        draft.logo = await processImageUpload(file, { allowSvg: true });
        showToast('Brand logo loaded.', 'success');
        draw();
      } catch (err) {
        showToast(err?.message || 'Logo upload failed.', 'error');
      }
    });

    container.querySelector('#cust-logo-url')?.addEventListener('change', (e) => {
      syncCustFields();
      draft.logo = e.target.value.trim();
      draw();
    });

    container.querySelector('#cust-showcase-file')?.addEventListener('change', async (e) => {
      syncCustFields();
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        draft.showcaseImage = await processImageUpload(file);
        showToast('Showcase image loaded.', 'success');
        draw();
      } catch (err) {
        showToast(err?.message || 'Image upload failed.', 'error');
      }
    });

    container.querySelector('#cust-showcase-url')?.addEventListener('change', (e) => {
      syncCustFields();
      draft.showcaseImage = e.target.value.trim();
      draw();
    });

    container.querySelector('#cust-clear-showcase')?.addEventListener('click', () => {
      syncCustFields();
      draft.showcaseImage = '';
      draw();
    });

    container.querySelector('#customer-editor-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      syncCustFields();
      const errBox = container.querySelector('#cust-editor-error');
      const showErr = (m) => {
        if (errBox) {
          errBox.textContent = m;
          errBox.hidden = false;
        }
      };

      if (!draft.brandName) {
        showErr('Brand Name is mandatory.');
        return;
      }
      if (!sanitizeUrl(draft.logo, { allowDataImage: true })) {
        showErr('Brand Logo is mandatory.');
        return;
      }
      if (draft.websiteUrl && !/^https?:\/\//i.test(draft.websiteUrl)) {
        showErr('Website URL must start with http:// or https:// (or leave blank).');
        return;
      }

      const cleanCustomer = {
        id: draft.id,
        brandName: draft.brandName,
        logo: draft.logo,
        showcaseImage: draft.showcaseImage || '',
        websiteUrl: draft.websiteUrl || '',
        order: Number(draft.order) || 1,
        active: Boolean(draft.active),
      };

      const nextCustomers = [...(siteData.customers || [])];
      if (draft.isNew) {
        nextCustomers.push(cleanCustomer);
      } else {
        const idx = nextCustomers.findIndex((c) => c.id === cleanCustomer.id);
        if (idx >= 0) nextCustomers[idx] = cleanCustomer;
        else nextCustomers.push(cleanCustomer);
      }

      if (
        commitSiteData(
          { ...siteData, customers: nextCustomers },
          `Saved "${cleanCustomer.brandName}".`
        )
      ) {
        editingCustomer = null;
        renderManageCustomers(container);
      }
    });
  };

  draw();
}

/* -------------------------------------------------------------------------- */
/* 5. MANAGE ABOUT US                                                         */
/* -------------------------------------------------------------------------- */

function renderManageAbout(container) {
  const about = structuredClone(siteData.about || {});
  if (!Array.isArray(about.coreValues)) about.coreValues = [];
  if (!Array.isArray(about.additionalImages)) about.additionalImages = [];

  const syncDom = () => {
    about.heading = container.querySelector('#ab-heading')?.value.trim() ?? about.heading;
    if (container.querySelector('#ab-intro-editor')) {
      about.introduction = readRichTextValue(container, 'ab-intro');
    }
    if (container.querySelector('#ab-story-editor')) {
      about.story = readRichTextValue(container, 'ab-story');
    }
    if (container.querySelector('#ab-mission-editor')) {
      about.mission = readRichTextValue(container, 'ab-mission');
    }
    if (container.querySelector('#ab-vision-editor')) {
      about.vision = readRichTextValue(container, 'ab-vision');
    }
    about.mainImage = container.querySelector('#ab-main-url')?.value.trim() ?? about.mainImage;

    const valRows = container.querySelectorAll('#ab-values-list .repeater-row');
    if (valRows.length > 0) {
      about.coreValues = Array.from(valRows).map((r) => ({
        title: r.querySelector('.js-val-title')?.value.trim() || '',
        description: r.querySelector('.js-val-desc')?.value.trim() || '',
      }));
    }
  };

  const draw = () => {
    const mainPreview = sanitizeUrl(about.mainImage, { allowDataImage: true });
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Manage About Us</h1>
          <p class="page-subtitle">Edit company introduction, story, mission, vision, core values, and studio imagery.</p>
        </div>
      </div>

      <form id="manage-about-form">
        <div class="panel">
          <div class="form-field">
            <label for="ab-heading" class="field-label">About Agam Gourmet Heading *</label>
            <input id="ab-heading" type="text" class="field-input" value="${escapeHtml(about.heading || '')}" required />
          </div>
          ${renderRichTextField({
            id: 'ab-intro',
            label: 'Company Introduction *',
            value: about.introduction || '',
            placeholder: 'Write company introduction...',
          })}
          ${renderRichTextField({
            id: 'ab-story',
            label: 'Company Story',
            value: about.story || '',
            placeholder: 'Share the Agam Gourmet founding story...',
            size: 'tall',
          })}
          <div class="form-grid-2">
            ${renderRichTextField({
              id: 'ab-mission',
              label: 'Mission',
              value: about.mission || '',
              placeholder: 'Our mission...',
            })}
            ${renderRichTextField({
              id: 'ab-vision',
              label: 'Vision',
              value: about.vision || '',
              placeholder: 'Our vision...',
            })}
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">About Us Imagery</h2>
          </div>

          <div class="form-field">
            <label class="field-label">Main About Us Image</label>
            <div class="image-upload-box">
              <div class="image-preview-row">
                <img src="${escapeHtml(mainPreview)}" alt="Main about preview" class="image-preview-thumb" />
                <div class="image-upload-controls">
                  <div class="upload-btn-row">
                    <label class="btn btn-outline btn-sm">
                      Upload Main About Image
                      <input id="ab-main-file" type="file" accept="image/jpeg,image/png,image/webp" hidden />
                    </label>
                  </div>
                  <input id="ab-main-url" type="text" class="field-input" value="${escapeHtml(about.mainImage || '')}" />
                </div>
              </div>
            </div>
          </div>

          <div class="form-field" style="margin-bottom:0;">
            <label class="field-label">Additional About Images (Optional)</label>
            <div class="upload-btn-row" style="margin-bottom:10px;">
              <label class="btn btn-outline btn-sm">
                + Upload Additional Images
                <input id="ab-extra-files" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden />
              </label>
            </div>
            <div class="gallery-manager-grid">
              ${about.additionalImages
                .map(
                  (img, i) => `
                <div class="gallery-item-card">
                  <img src="${escapeHtml(sanitizeUrl(img, { allowDataImage: true }))}" alt="About extra ${i + 1}" class="gallery-item-img" />
                  <div class="gallery-item-bar">
                    <button type="button" class="btn btn-danger btn-xs js-ab-remove-img" data-index="${i}">Remove</button>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Core Values</h2>
            <button type="button" id="ab-add-value" class="btn btn-outline btn-sm">+ Add Core Value</button>
          </div>
          <div id="ab-values-list">
            ${about.coreValues
              .map(
                (v, i) => `
              <div class="repeater-row">
                <input type="text" class="field-input js-val-title" value="${escapeHtml(v.title)}" placeholder="Value Title" />
                <textarea class="field-input js-val-desc" rows="2" placeholder="Value Description (supports new lines, **bold**, *italic*)">${escapeHtml(v.description)}</textarea>
                <button type="button" class="btn btn-outline btn-sm js-ab-remove-val" data-index="${i}">Remove</button>
              </div>
            `
              )
              .join('')}
          </div>
          <button type="submit" class="btn btn-primary" style="margin-top:12px;">Save About Us Changes</button>
        </div>
      </form>
    `;

    wireRichTextEditors(container);

    container.querySelector('#ab-main-file')?.addEventListener('change', async (e) => {
      syncDom();
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        about.mainImage = await processImageUpload(file);
        draw();
      } catch (err) {
        showToast(err?.message || 'Upload failed.', 'error');
      }
    });

    container.querySelector('#ab-extra-files')?.addEventListener('change', async (e) => {
      syncDom();
      const files = Array.from(e.target.files || []);
      for (const file of files) {
        try {
          about.additionalImages.push(await processImageUpload(file));
        } catch (err) {
          showToast(err?.message || 'Skipped file.', 'error');
        }
      }
      draw();
    });

    container.querySelectorAll('.js-ab-remove-img').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncDom();
        about.additionalImages.splice(Number(btn.getAttribute('data-index')), 1);
        draw();
      });
    });

    container.querySelector('#ab-add-value')?.addEventListener('click', () => {
      syncDom();
      about.coreValues.push({ title: '', description: '' });
      draw();
    });

    container.querySelectorAll('.js-ab-remove-val').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncDom();
        about.coreValues.splice(Number(btn.getAttribute('data-index')), 1);
        draw();
      });
    });

    container.querySelector('#manage-about-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      syncDom();
      if (!stripHtmlToText(about.introduction)) {
        showToast('Company Introduction is mandatory.', 'error');
        container.querySelector('#ab-intro-editor')?.focus();
        return;
      }
      about.coreValues = about.coreValues.filter((v) => v.title || v.description);
      commitSiteData({ ...siteData, about }, 'About Us section updated.');
    });
  };

  draw();
}

/* -------------------------------------------------------------------------- */
/* 6. MANAGE CONTACT US                                                       */
/* -------------------------------------------------------------------------- */

function renderManageContact(container) {
  const c = structuredClone(siteData.contact || {});

  const buildPreviewHtml = (vals) => {
    const waDigits = String(vals.whatsappNumber || '').replace(/[^\d+]/g, '').replace(/^\+/, '');
    const telDigits = String(vals.contactNumber || '').replace(/[^\d+]/g, '');
    return `
      <div class="topbar-actions" style="flex-wrap:wrap; margin-top:12px;">
        <a href="${waDigits ? `https://wa.me/${waDigits}` : '#'}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">Test WhatsApp Link &#8599;</a>
        <a href="${telDigits ? `tel:${telDigits}` : '#'}" class="btn btn-outline btn-sm">Test Call (${escapeHtml(vals.contactNumber || 'None')})</a>
        <a href="${vals.email ? `mailto:${escapeHtml(vals.email)}` : '#'}" class="btn btn-outline btn-sm">Test Email</a>
        <a href="${escapeHtml(sanitizeUrl(vals.instagramUrl) || '#')}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">Test Instagram &#8599;</a>
        <a href="${escapeHtml(sanitizeUrl(vals.googleMapsUrl) || '#')}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">Test Google Maps &#8599;</a>
      </div>
    `;
  };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Manage Contact Us</h1>
        <p class="page-subtitle">Configure direct contact channels, Instagram link, business address, and Google Maps destination.</p>
      </div>
    </div>

    <form id="manage-contact-form">
      <div class="panel">
        <div class="form-grid-2">
          <div class="form-field">
            <label for="ct-whatsapp" class="field-label">WhatsApp Number</label>
            <input id="ct-whatsapp" type="text" class="field-input" value="${escapeHtml(c.whatsappNumber || '')}" placeholder="+91 98765 43210" />
            <p class="field-help">Include country code so the WhatsApp button opens wa.me chat directly.</p>
          </div>
          <div class="form-field">
            <label for="ct-phone" class="field-label">Contact Number (Click-to-Call)</label>
            <input id="ct-phone" type="text" class="field-input" value="${escapeHtml(c.contactNumber || '')}" placeholder="+91 98765 43210" />
          </div>
          <div class="form-field">
            <label for="ct-email" class="field-label">Email Address</label>
            <input id="ct-email" type="email" class="field-input" value="${escapeHtml(c.email || '')}" placeholder="hello@agamgourmet.com" />
          </div>
          <div class="form-field">
            <label for="ct-instagram" class="field-label">Instagram Profile URL</label>
            <input id="ct-instagram" type="url" class="field-input" value="${escapeHtml(c.instagramUrl || '')}" placeholder="https://www.instagram.com/agamgourmet/" />
          </div>
        </div>

        ${renderRichTextField({
          id: 'ct-address',
          label: 'Complete Business Address',
          value: c.address || '',
          placeholder: 'Enter address lines (press Enter for separate lines)...',
          size: 'compact',
        })}

        <div class="form-field">
          <label for="ct-maps" class="field-label">Google Maps Link</label>
          <input id="ct-maps" type="url" class="field-input" value="${escapeHtml(c.googleMapsUrl || '')}" placeholder="https://maps.google.com/?q=..." />
        </div>

        <button type="submit" class="btn btn-primary">Save Contact Details</button>
      </div>
    </form>

    <div class="panel">
      <div class="panel-header">
        <h2 class="panel-title">Live Channel Preview</h2>
      </div>
      <div id="contact-live-preview">${buildPreviewHtml(c)}</div>
    </div>
  `;

  wireRichTextEditors(container);

  const readValues = () => ({
    whatsappNumber: container.querySelector('#ct-whatsapp')?.value.trim() || '',
    contactNumber: container.querySelector('#ct-phone')?.value.trim() || '',
    email: container.querySelector('#ct-email')?.value.trim() || '',
    instagramUrl: container.querySelector('#ct-instagram')?.value.trim() || '',
    address: readRichTextValue(container, 'ct-address'),
    googleMapsUrl: container.querySelector('#ct-maps')?.value.trim() || '',
  });

  container.querySelectorAll('#manage-contact-form input, #manage-contact-form .rte-editor').forEach((el) => {
    el.addEventListener('input', () => {
      const previewBox = container.querySelector('#contact-live-preview');
      if (previewBox) previewBox.innerHTML = buildPreviewHtml(readValues());
    });
  });

  container.querySelector('#manage-contact-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const nextContact = readValues();
    commitSiteData({ ...siteData, contact: nextContact }, 'Contact details saved.');
  });
}

/* -------------------------------------------------------------------------- */
/* 7. CONTACT FORM SETTINGS (WEB3FORMS)                                       */
/* -------------------------------------------------------------------------- */

function renderFormSettings(container) {
  const fs = structuredClone(siteData.formSettings || {});
  const isPlaceholder =
    !fs.web3formsAccessKey || fs.web3formsAccessKey === 'YOUR_WEB3FORMS_ACCESS_KEY';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Contact Form Settings (Web3Forms)</h1>
        <p class="page-subtitle">Configure direct frontend contact form delivery using Web3Forms without a backend server.</p>
      </div>
    </div>

    <div class="panel">
      <div class="alert-banner ${isPlaceholder ? 'is-warn' : 'is-success'}">
        ${
          isPlaceholder
            ? '<strong>Action Needed:</strong> Replace <code>YOUR_WEB3FORMS_ACCESS_KEY</code> with your real Access Key from web3forms.com before publishing.'
            : '<strong>Web3Forms Configured:</strong> Visitor contact form submissions will route directly to Web3Forms.'
        }
      </div>

      <p style="color:var(--ink-secondary); margin-top:0;">
        Note: The Web3Forms Access Key is used in public frontend browser requests and is visible to website visitors (it is a public routing key, not a private API secret).
      </p>

      <form id="form-settings-form">
        <div class="form-field">
          <label for="w3f-key" class="field-label">Web3Forms Access Key *</label>
          <input id="w3f-key" type="text" class="field-input" style="font-family:var(--font-mono);" value="${escapeHtml(fs.web3formsAccessKey || '')}" placeholder="YOUR_WEB3FORMS_ACCESS_KEY" required />
        </div>

        <div class="form-field">
          <label for="w3f-prefix" class="field-label">Default Email Subject Prefix</label>
          <input id="w3f-prefix" type="text" class="field-input" value="${escapeHtml(fs.defaultSubjectPrefix || '[Agam Gourmet Inquiry] ')}" />
        </div>

        <div class="form-field">
          <label for="w3f-note" class="field-label">Internal Routing Note</label>
          <input id="w3f-note" type="text" class="field-input" value="${escapeHtml(fs.recipientNote || '')}" />
        </div>

        <div class="form-field">
          <div class="field-checkbox-row">
            <input id="w3f-honeypot" type="checkbox" ${fs.enableHoneypot !== false ? 'checked' : ''} />
            <label for="w3f-honeypot">Enable Web3Forms honeypot spam protection</label>
          </div>
        </div>

        <button type="submit" class="btn btn-primary">Save Web3Forms Settings</button>
      </form>
    </div>
  `;

  container.querySelector('#form-settings-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const nextFormSettings = {
      web3formsAccessKey: container.querySelector('#w3f-key')?.value.trim() || 'YOUR_WEB3FORMS_ACCESS_KEY',
      defaultSubjectPrefix: container.querySelector('#w3f-prefix')?.value || '',
      recipientNote: container.querySelector('#w3f-note')?.value.trim() || '',
      enableHoneypot: Boolean(container.querySelector('#w3f-honeypot')?.checked),
    };
    commitSiteData({ ...siteData, formSettings: nextFormSettings }, 'Web3Forms settings saved.');
    renderFormSettings(container);
  });
}

/* -------------------------------------------------------------------------- */
/* 8. ADMIN SETTINGS (BRANDING + PASSWORD MANAGEMENT)                         */
/* -------------------------------------------------------------------------- */

function renderAdminSettings(container) {
  const s = structuredClone(siteData.settings || {});
  const logoPreview = sanitizeUrl(s.brandLogo, { allowDataImage: true });

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Admin Settings</h1>
        <p class="page-subtitle">Manage website branding, logo, SEO metadata, footer copy, and the admin access password.</p>
      </div>
    </div>

    <form id="branding-settings-form">
      <div class="panel">
        <div class="panel-header">
          <h2 class="panel-title">Website Branding &amp; SEO</h2>
        </div>

        <div class="form-grid-2">
          <div class="form-field">
            <label for="set-brand-name" class="field-label">Brand Name *</label>
            <input id="set-brand-name" type="text" class="field-input" value="${escapeHtml(s.brandName || 'Agam Gourmet')}" required />
          </div>
          <div class="form-field">
            <label for="set-copyright" class="field-label">Footer Copyright Text</label>
            <input id="set-copyright" type="text" class="field-input" value="${escapeHtml(s.copyrightText || '')}" />
          </div>
        </div>

        <div class="form-field">
          <label class="field-label">Website Logo</label>
          <div class="image-upload-box">
            <div class="image-preview-row">
              <img id="set-logo-preview" src="${escapeHtml(logoPreview)}" alt="Site logo" class="image-preview-logo" />
              <div class="image-upload-controls">
                <div class="upload-btn-row">
                  <label class="btn btn-outline btn-sm">
                    Upload Logo
                    <input id="set-logo-file" type="file" accept="image/jpeg,image/png,image/webp,image/svg+xml" hidden />
                  </label>
                </div>
                <input id="set-logo-url" type="text" class="field-input" value="${escapeHtml(s.brandLogo || '')}" />
              </div>
            </div>
          </div>
        </div>

        ${renderRichTextField({
          id: 'set-footer-text',
          label: 'Footer Description',
          value: s.footerText || '',
          placeholder: 'Footer brand summary...',
          size: 'compact',
        })}

        <div class="form-field">
          <label for="set-seo-title" class="field-label">SEO Page Title</label>
          <input id="set-seo-title" type="text" class="field-input" value="${escapeHtml(s.seoTitle || '')}" />
        </div>

        <div class="form-field">
          <label for="set-seo-desc" class="field-label">SEO Meta Description</label>
          <textarea id="set-seo-desc" class="field-textarea">${escapeHtml(s.seoDescription || '')}</textarea>
        </div>

        <button type="submit" class="btn btn-primary">Save Branding &amp; SEO Settings</button>
      </div>
    </form>

    <form id="password-change-form">
      <div class="panel">
        <div class="panel-header">
          <h2 class="panel-title">Change Admin Password</h2>
        </div>

        <div class="alert-banner is-warn">
          <strong>Static Access Gate Notice:</strong> Updating the password updates the SHA-256 hash stored inside your exported <code>data.json</code>. Remember to export and update <code>data/data.json</code> on GitHub so the new password persists across browsers.
        </div>

        <div class="form-grid-2" style="max-width:680px;">
          <div class="form-field" style="grid-column:1 / -1;">
            <label for="pwd-current" class="field-label">Current Password *</label>
            <input id="pwd-current" type="password" class="field-input" required autocomplete="current-password" />
          </div>
          <div class="form-field">
            <label for="pwd-new" class="field-label">New Password * (min 6 characters)</label>
            <input id="pwd-new" type="password" class="field-input" required minlength="6" autocomplete="new-password" />
          </div>
          <div class="form-field">
            <label for="pwd-confirm" class="field-label">Confirm New Password *</label>
            <input id="pwd-confirm" type="password" class="field-input" required minlength="6" autocomplete="new-password" />
          </div>
        </div>

        <div id="pwd-change-error" class="alert-banner is-error" hidden></div>
        <button type="submit" class="btn btn-primary">Change Password</button>
      </div>
    </form>
  `;

  wireRichTextEditors(container);

  container.querySelector('#set-logo-file')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await processImageUpload(file, { allowSvg: true });
      const urlIn = container.querySelector('#set-logo-url');
      const prev = container.querySelector('#set-logo-preview');
      if (urlIn) urlIn.value = dataUrl;
      if (prev) prev.src = dataUrl;
      showToast('Logo ready. Click Save Branding & SEO Settings to apply.', 'success');
    } catch (err) {
      showToast(err?.message || 'Logo upload failed.', 'error');
    }
  });

  container.querySelector('#set-logo-url')?.addEventListener('input', (e) => {
    const prev = container.querySelector('#set-logo-preview');
    if (prev) prev.src = sanitizeUrl(e.target.value, { allowDataImage: true });
  });

  container.querySelector('#branding-settings-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const nextSettings = {
      ...siteData.settings,
      brandName: container.querySelector('#set-brand-name')?.value.trim() || 'Agam Gourmet',
      brandLogo: container.querySelector('#set-logo-url')?.value.trim() || '',
      footerText: readRichTextValue(container, 'set-footer-text'),
      copyrightText: container.querySelector('#set-copyright')?.value.trim() || '',
      seoTitle: container.querySelector('#set-seo-title')?.value.trim() || '',
      seoDescription: container.querySelector('#set-seo-desc')?.value.trim() || '',
    };
    commitSiteData({ ...siteData, settings: nextSettings }, 'Website branding and SEO settings saved.');
  });

  container.querySelector('#password-change-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const errBox = container.querySelector('#pwd-change-error');
    const showErr = (msg) => {
      if (errBox) {
        errBox.textContent = msg;
        errBox.hidden = false;
      }
    };
    if (errBox) errBox.hidden = true;

    const currentPwd = container.querySelector('#pwd-current')?.value || '';
    const newPwd = container.querySelector('#pwd-new')?.value || '';
    const confirmPwd = container.querySelector('#pwd-confirm')?.value || '';

    const activeHash = siteData.settings?.adminPasswordHash || DEFAULT_ADMIN_PASSWORD_HASH;
    if (sha256Hex(currentPwd) !== activeHash) {
      showErr('Current password is incorrect.');
      return;
    }
    if (newPwd.length < 6) {
      showErr('New password must be at least 6 characters.');
      return;
    }
    if (newPwd !== confirmPwd) {
      showErr('New password and confirmation do not match.');
      return;
    }

    const nextSettings = {
      ...siteData.settings,
      adminPasswordHash: sha256Hex(newPwd),
    };
    if (commitSiteData({ ...siteData, settings: nextSettings }, 'Admin password updated. Remember to export data.json.')) {
      container.querySelector('#password-change-form')?.reset();
    }
  });
}

/* -------------------------------------------------------------------------- */
/* 9. JSON DATA MANAGEMENT (IMPORT / EXPORT / RESTORE)                        */
/* -------------------------------------------------------------------------- */

function renderJsonDataManagement(container) {
  const formattedJson = JSON.stringify(siteData, null, 2);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">JSON Data Management</h1>
        <p class="page-subtitle">Export complete website data for GitHub deployment, import backups, or restore repository defaults.</p>
      </div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <h2 class="panel-title">Export &amp; Publish</h2>
      </div>
      <p style="margin-top:0; color:var(--ink-secondary);">
        Downloads a single <code>data.json</code> file containing all settings, home content, products with image galleries, customer brands with logos, about details, contact info, and Web3Forms config. Replace <code>data/data.json</code> in your GitHub repository to publish updates globally.
      </p>
      <div class="topbar-actions">
        <button type="button" id="json-export-btn" class="btn btn-primary">Download Complete data.json</button>
      </div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <h2 class="panel-title">Import JSON Backup</h2>
      </div>
      <p style="margin-top:0; color:var(--ink-secondary);">
        Select a valid <code>data.json</code> file. Syntax and required fields are verified before asking for confirmation. Existing data is never overwritten silently.
      </p>
      <div class="upload-btn-row">
        <label class="btn btn-outline">
          Choose JSON File to Import
          <input id="json-import-file" type="file" accept=".json,application/json" hidden />
        </label>
      </div>
      <div id="json-import-error" class="alert-banner is-error" style="margin-top:14px;" hidden></div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <h2 class="panel-title">Restore Repository / Demo Data</h2>
      </div>
      <p style="margin-top:0; color:var(--ink-secondary);">
        Discard local browser edits and reload the version currently hosted at <code>data/data.json</code>.
      </p>
      <div class="topbar-actions">
        <button type="button" id="json-restore-repo-btn" class="btn btn-outline">Restore Repository data.json</button>
        <button type="button" id="json-reset-demo-btn" class="btn btn-danger">Reset to Default Demo Data</button>
      </div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <h2 class="panel-title">Current Data Snapshot (${(formattedJson.length / 1024).toFixed(1)} KB)</h2>
      </div>
      <pre class="json-preview-box">${escapeHtml(formattedJson)}</pre>
    </div>
  `;

  container.querySelector('#json-export-btn')?.addEventListener('click', () => {
    downloadJsonFile(siteData, 'data.json');
    showToast('Exported complete data.json.', 'success');
  });

  container.querySelector('#json-import-file')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    const errBox = container.querySelector('#json-import-error');
    if (errBox) errBox.hidden = true;
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const check = validateSiteData(parsed);
        if (!check.valid) {
          if (errBox) {
            errBox.textContent = `Schema validation failed: ${check.error}`;
            errBox.hidden = false;
          }
          return;
        }

        openConfirmModal({
          title: 'Replace Existing Website Data?',
          message: `Valid JSON detected (${parsed.products.length} products, ${parsed.customers.length} customers). Replace your current working data with this imported file?`,
          confirmLabel: 'Import & Replace',
          onConfirm: () => {
            if (commitSiteData(parsed, 'Imported JSON data into browser LocalStorage.')) {
              renderJsonDataManagement(container);
            }
          },
        });
      } catch (err) {
        if (errBox) {
          errBox.textContent = `Invalid JSON syntax: ${err?.message || 'Unable to parse file.'}`;
          errBox.hidden = false;
        }
      } finally {
        e.target.value = '';
      }
    };
    reader.onerror = () => {
      if (errBox) {
        errBox.textContent = 'Failed to read selected file.';
        errBox.hidden = false;
      }
    };
    reader.readAsText(file);
  });

  const handleRestoreRepo = (label) => {
    openConfirmModal({
      title: label,
      message:
        'This will discard all unexported LocalStorage edits in this browser and reload the repository data/data.json file. Continue?',
      confirmLabel: label,
      onConfirm: async () => {
        try {
          const fresh = await fetchRepositoryData();
          clearLocalDraftData();
          siteData = fresh;
          applyAdminBranding(siteData);
          updateSyncBanner();
          showToast('Restored repository data.json.', 'success');
          renderJsonDataManagement(container);
        } catch (err) {
          showToast(err?.message || 'Unable to fetch data/data.json.', 'error');
        }
      },
    });
  };

  container
    .querySelector('#json-restore-repo-btn')
    ?.addEventListener('click', () => handleRestoreRepo('Restore Repository JSON'));
  container
    .querySelector('#json-reset-demo-btn')
    ?.addEventListener('click', () => handleRestoreRepo('Reset to Default Demo Data'));
}

/* -------------------------------------------------------------------------- */
/* Shell Wiring & Bootstrap                                                   */
/* -------------------------------------------------------------------------- */

function wireAdminShell() {
  document.querySelectorAll('#sidebar-nav .nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sec = btn.getAttribute('data-section');
      if (sec) setActiveSection(sec);
    });
  });

  document.getElementById('sidebar-logout-btn')?.addEventListener('click', () => {
    lockPortal();
  });

  document.getElementById('sidebar-open-btn')?.addEventListener('click', () => {
    document.getElementById('admin-sidebar')?.classList.add('is-open');
  });

  document.getElementById('sidebar-close-btn')?.addEventListener('click', () => {
    document.getElementById('admin-sidebar')?.classList.remove('is-open');
  });

  const exportHandler = () => {
    if (!siteData) return;
    downloadJsonFile(siteData, 'data.json');
    showToast('Downloaded updated data.json.', 'success');
  };

  document.getElementById('topbar-export-btn')?.addEventListener('click', exportHandler);
  document.getElementById('banner-export-btn')?.addEventListener('click', exportHandler);

  document.getElementById('banner-restore-btn')?.addEventListener('click', () => {
    openConfirmModal({
      title: 'Discard Local Browser Edits?',
      message:
        'This removes your LocalStorage draft and reloads the published repository data/data.json file.',
      confirmLabel: 'Discard Local Edits',
      onConfirm: async () => {
        try {
          const fresh = await fetchRepositoryData();
          clearLocalDraftData();
          siteData = fresh;
          applyAdminBranding(siteData);
          updateSyncBanner();
          showToast('Local edits discarded; restored repository data.', 'success');
          renderSection(activeSection);
        } catch (err) {
          showToast(err?.message || 'Failed to load data/data.json.', 'error');
        }
      },
    });
  });

  // Confirm modal handlers
  document.getElementById('confirm-cancel-btn')?.addEventListener('click', closeConfirmModal);
  document.getElementById('confirm-ok-btn')?.addEventListener('click', () => {
    const fn = pendingConfirmAction;
    closeConfirmModal();
    if (typeof fn === 'function') fn();
  });
  document.getElementById('confirm-modal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeConfirmModal();
  });
}

async function bootstrapAdmin() {
  wireLoginGate();
  wireAdminShell();

  const localDraft = getLocalDraftData();
  if (localDraft) {
    applyAdminBranding(localDraft);
  }

  try {
    const loaded = await loadEffectiveSiteData();
    siteData = loaded.data;
    dataSource = loaded.source;
    applyAdminBranding(siteData);

    if (isAuthenticated()) {
      unlockPortal();
    } else {
      lockPortal();
    }
  } catch (err) {
    const errEl = document.getElementById('login-error');
    if (errEl) {
      errEl.textContent =
        err?.message || 'Failed to load data/data.json. Verify static file path.';
      errEl.hidden = false;
    }
  }
}

document.addEventListener('DOMContentLoaded', bootstrapAdmin);
