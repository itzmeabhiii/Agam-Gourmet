// Shared storefront controller across index.html, products.html, customers.html, about.html, and contact.html

import { STORAGE_KEYS, WEB3FORMS_ENDPOINT } from './config.js';
import { initCustomersShowcase } from './customers.js';
import { initProductsSection } from './products.js';
import {
  escapeHtml,
  getLocalDraftData,
  loadEffectiveSiteData,
  renderFormattedHtml,
  sanitizeUrl,
} from './storage.js';

let currentFormSettings = null;
let isSubmittingForm = false;

/**
 * Converts legacy hash section links (#products, #about, etc.) into dedicated page URLs
 * so clicking CTAs opens the section in its own page in the same tab.
 * @param {string} rawLink
 * @param {string} fallback
 * @returns {string}
 */
function resolvePageHref(rawLink, fallback = './products.html') {
  const trimmed = (rawLink || '').trim();
  const hashToPage = {
    '#home': './index.html',
    '#products': './products.html',
    '#customers': './customers.html',
    '#about': './about.html',
    '#contact': './contact.html',
  };
  if (hashToPage[trimmed]) {
    return hashToPage[trimmed];
  }
  return sanitizeUrl(trimmed, { allowHash: true }) || fallback;
}

/**
 * Highlights the active navigation tab matching the current page filename.
 */
function markCurrentNavTab() {
  const path = window.location.pathname.toLowerCase();
  let currentKey = 'home';
  if (path.endsWith('products.html')) currentKey = 'products';
  else if (path.endsWith('customers.html')) currentKey = 'customers';
  else if (path.endsWith('about.html')) currentKey = 'about';
  else if (path.endsWith('contact.html')) currentKey = 'contact';

  document.querySelectorAll('[data-nav-key]').forEach((el) => {
    const isMatch = el.getAttribute('data-nav-key') === currentKey;
    el.classList.toggle('is-current', isMatch);
    if (isMatch) {
      el.setAttribute('aria-current', 'page');
    } else {
      el.removeAttribute('aria-current');
    }
  });
}

/**
 * Updates document title and meta tags dynamically from settings JSON.
 * @param {any} settings
 */
function applySeoMetadata(settings) {
  if (!settings) return;
  const pageTitleSuffix = document.body?.getAttribute('data-page-title');
  if (settings.seoTitle) {
    const fullTitle = pageTitleSuffix ? `${pageTitleSuffix} — ${settings.brandName || 'Agam Gourmet'}` : settings.seoTitle;
    document.title = fullTitle;
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute('content', fullTitle);
  }
  if (settings.seoDescription) {
    const descMeta = document.querySelector('meta[name="description"]');
    if (descMeta) descMeta.setAttribute('content', settings.seoDescription);
    const ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) ogDesc.setAttribute('content', settings.seoDescription);
  }
  const logoSrc = sanitizeUrl(settings.brandLogo, { allowDataImage: true });
  if (logoSrc) {
    const iconLink = document.querySelector('link[rel="icon"]');
    if (iconLink) iconLink.setAttribute('href', logoSrc);
  }
}

/**
 * Hydrates header branding, optional slim announcement banner, and footer.
 * @param {any} data
 */
function renderBrandingAndChrome(data) {
  const settings = data.settings || {};
  const home = data.home || {};
  const brandName = settings.brandName || 'Agam Gourmet';
  const logoSrc = sanitizeUrl(settings.brandLogo, { allowDataImage: true });

  document.querySelectorAll('.js-brand-name').forEach((el) => {
    el.textContent = brandName;
  });

  document.querySelectorAll('.js-brand-logo').forEach((img) => {
    if (logoSrc) {
      img.src = logoSrc;
      img.alt = `${brandName} mark`;
      img.hidden = false;
      img.style.display = 'block';
    } else {
      img.removeAttribute('src');
      img.hidden = true;
      img.style.display = 'none';
    }
  });

  // Optional slim homepage announcement bar (<= 40px)
  const annBar = document.getElementById('announcement-bar');
  const annLink = document.getElementById('announcement-link');
  const annText = (home.announcementText || '').trim();
  if (annBar && annLink) {
    if (annText) {
      annLink.textContent = annText;
      annLink.setAttribute('href', resolvePageHref(home.announcementLink, './products.html'));
      annBar.hidden = false;
    } else {
      annBar.hidden = true;
    }
  }

  const footerTextEl = document.getElementById('footer-description');
  if (footerTextEl) {
    footerTextEl.classList.add('rich-text');
    footerTextEl.innerHTML = renderFormattedHtml(settings.footerText || '');
  }
  const copyrightEl = document.getElementById('footer-copyright');
  if (copyrightEl) {
    copyrightEl.textContent = settings.copyrightText || `© ${new Date().getFullYear()} ${brandName}`;
  }
}

/**
 * Hydrates Hero, Why Choose Us, About preview, and Contact CTA when present on page.
 * @param {any} data
 */
function renderHomeSection(data) {
  const home = data.home || {};
  const about = data.about || {};

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val || '';
  };

  const setRich = (id, val) => {
    const el = document.getElementById(id);
    if (el) {
      el.classList.add('rich-text');
      el.innerHTML = renderFormattedHtml(val || '');
    }
  };

  setRich('hero-subheading', home.heroSubheading);
  setRich('hero-heading', home.heroHeading);
  setRich('hero-intro', home.heroIntro);

  const heroImg = document.getElementById('hero-image');
  const heroSrc = sanitizeUrl(home.heroImage, { allowDataImage: true });
  if (heroImg) {
    if (heroSrc) {
      heroImg.src = heroSrc;
      heroImg.alt = home.heroHeading || 'Agam Gourmet artisanal pantry collection';
      heroImg.hidden = false;
    } else {
      heroImg.removeAttribute('src');
      heroImg.hidden = true;
    }
  }

  const primaryBtn = document.getElementById('hero-primary-cta');
  if (primaryBtn) {
    primaryBtn.textContent = home.primaryCtaText || 'Explore Products';
    primaryBtn.setAttribute('href', resolvePageHref(home.primaryCtaLink, './products.html'));
  }

  const secondaryBtn = document.getElementById('hero-secondary-cta');
  if (secondaryBtn) {
    secondaryBtn.textContent = home.secondaryCtaText || 'Partner With Us';
    secondaryBtn.setAttribute('href', resolvePageHref(home.secondaryCtaLink, './contact.html'));
  }

  // Why Choose Us pillars
  const whyGrid = document.getElementById('why-choose-grid');
  if (whyGrid) {
    const pillars = Array.isArray(home.whyChooseUs) ? home.whyChooseUs : [];
    if (pillars.length === 0) {
      whyGrid.innerHTML = '<div class="empty-state"><p>Value propositions can be added in Manage Home.</p></div>';
    } else {
      whyGrid.innerHTML = pillars
        .map(
          (item, index) => `
            <article class="pillar-card">
              <span class="pillar-index tabular-nums">${String(index + 1).padStart(2, '0')}</span>
              <h3 class="pillar-title">${renderFormattedHtml(item.title)}</h3>
              <div class="pillar-desc rich-text">${renderFormattedHtml(item.description)}</div>
            </article>
          `
        )
        .join('');
    }
  }

  // About preview on Home
  setRich('home-about-heading', about.heading);
  setRich('home-about-intro', about.introduction);
  const homeAboutImg = document.getElementById('home-about-image');
  const aboutMainSrc = sanitizeUrl(about.mainImage, { allowDataImage: true });
  if (homeAboutImg) {
    if (aboutMainSrc) {
      homeAboutImg.src = aboutMainSrc;
      homeAboutImg.alt = about.heading || 'Agam Gourmet culinary craft';
      homeAboutImg.hidden = false;
    } else {
      homeAboutImg.removeAttribute('src');
      homeAboutImg.hidden = true;
    }
  }

  // Contact CTA band
  setRich('contact-cta-heading', home.contactCtaHeading);
  setRich('contact-cta-subtext', home.contactCtaSubtext);
}

/**
 * Hydrates the About Us section when present on page.
 * @param {any} about
 */
function renderAboutSection(about) {
  if (!about) return;
  const setRich = (id, val) => {
    const el = document.getElementById(id);
    if (el) {
      el.classList.add('rich-text');
      el.innerHTML = renderFormattedHtml(val || '');
    }
  };

  setRich('about-heading', about.heading);
  setRich('about-intro', about.introduction);
  setRich('about-story', about.story);
  setRich('about-mission', about.mission);
  setRich('about-vision', about.vision);

  const mainImg = document.getElementById('about-main-image');
  const mainSrc = sanitizeUrl(about.mainImage, { allowDataImage: true });
  if (mainImg) {
    if (mainSrc) {
      mainImg.src = mainSrc;
      mainImg.alt = about.heading || 'Agam Gourmet atelier';
      mainImg.hidden = false;
    } else {
      mainImg.removeAttribute('src');
      mainImg.hidden = true;
    }
  }

  const extrasWrap = document.getElementById('about-additional-images');
  if (extrasWrap) {
    const extras = Array.isArray(about.additionalImages)
      ? about.additionalImages.map((u) => sanitizeUrl(u, { allowDataImage: true })).filter(Boolean)
      : [];
    if (extras.length > 0) {
      extrasWrap.innerHTML = extras
        .map(
          (src, idx) => `
            <figure class="about-secondary-frame">
              <img src="${escapeHtml(src)}" alt="Agam Gourmet craft view ${idx + 1}" loading="lazy" referrerpolicy="no-referrer" />
            </figure>
          `
        )
        .join('');
      extrasWrap.hidden = false;
    } else {
      extrasWrap.innerHTML = '';
      extrasWrap.hidden = true;
    }
  }

  const valuesGrid = document.getElementById('about-values-grid');
  if (valuesGrid) {
    const values = Array.isArray(about.coreValues) ? about.coreValues : [];
    valuesGrid.innerHTML = values
      .map(
        (v, idx) => `
          <div class="value-item">
            <span class="value-index tabular-nums">0${idx + 1}</span>
            <h4 class="value-title">${renderFormattedHtml(v.title)}</h4>
            <div class="value-desc rich-text">${renderFormattedHtml(v.description)}</div>
          </div>
        `
      )
      .join('');
  }
}

/**
 * Hydrates Contact Us details & clickable channels (WhatsApp, tel, mailto, Instagram, Maps).
 * @param {any} contact
 */
function renderContactSection(contact) {
  if (!contact) return;

  const cleanDigits = (str) => String(str || '').replace(/[^\d+]/g, '').replace(/^\+/, '');

  const whatsappBtn = document.getElementById('contact-whatsapp-link');
  const whatsappText = document.getElementById('contact-whatsapp-text');
  if (whatsappBtn && whatsappText) {
    const num = (contact.whatsappNumber || '').trim();
    whatsappText.textContent = num || 'Not configured';
    const waDigits = cleanDigits(num);
    if (waDigits) {
      whatsappBtn.setAttribute('href', `https://wa.me/${waDigits}`);
      whatsappBtn.classList.remove('is-disabled');
    } else {
      whatsappBtn.setAttribute('href', './contact.html');
      whatsappBtn.classList.add('is-disabled');
    }
  }

  const phoneBtn = document.getElementById('contact-phone-link');
  const phoneText = document.getElementById('contact-phone-text');
  if (phoneBtn && phoneText) {
    const phone = (contact.contactNumber || '').trim();
    phoneText.textContent = phone || 'Not configured';
    const telClean = String(phone).replace(/[^\d+]/g, '');
    phoneBtn.setAttribute('href', telClean ? `tel:${telClean}` : './contact.html');
  }

  const emailBtn = document.getElementById('contact-email-link');
  const emailText = document.getElementById('contact-email-text');
  if (emailBtn && emailText) {
    const email = (contact.email || '').trim();
    emailText.textContent = email || 'Not configured';
    emailBtn.setAttribute('href', email ? `mailto:${email}` : './contact.html');
  }

  const igBtn = document.getElementById('contact-instagram-link');
  const igText = document.getElementById('contact-instagram-text');
  if (igBtn && igText) {
    const igUrl = sanitizeUrl(contact.instagramUrl);
    igText.textContent = igUrl ? igUrl.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '') : 'Not configured';
    if (igUrl) {
      igBtn.setAttribute('href', igUrl);
      igBtn.style.display = 'inline-flex';
    } else {
      igBtn.style.display = 'none';
    }
  }

  const addrEl = document.getElementById('contact-address-text');
  if (addrEl) {
    addrEl.classList.add('rich-text');
    addrEl.innerHTML = renderFormattedHtml(contact.address || 'Address not configured');
  }

  const mapBtn = document.getElementById('contact-map-link');
  if (mapBtn) {
    const mapUrl = sanitizeUrl(contact.googleMapsUrl);
    if (mapUrl) {
      mapBtn.setAttribute('href', mapUrl);
      mapBtn.hidden = false;
    } else {
      mapBtn.hidden = true;
    }
  }
}

/**
 * Wires responsive mobile drawer navigation and Products dropdown keyboard support.
 */
function wireNavigation() {
  const toggleBtn = document.getElementById('mobile-menu-toggle');
  const drawer = document.getElementById('mobile-nav-drawer');
  const closeDrawerBtn = document.getElementById('mobile-nav-close');
  const annClose = document.getElementById('announcement-dismiss');
  const annBar = document.getElementById('announcement-bar');

  const closeDrawer = () => {
    if (!drawer || !toggleBtn) return;
    drawer.classList.remove('is-open');
    drawer.hidden = true;
    toggleBtn.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('modal-open');
  };

  const openDrawer = () => {
    if (!drawer || !toggleBtn) return;
    drawer.hidden = false;
    requestAnimationFrame(() => drawer.classList.add('is-open'));
    toggleBtn.setAttribute('aria-expanded', 'true');
    document.body.classList.add('modal-open');
  };

  toggleBtn?.addEventListener('click', () => {
    if (drawer?.hidden) openDrawer();
    else closeDrawer();
  });

  closeDrawerBtn?.addEventListener('click', closeDrawer);

  drawer?.addEventListener('click', (e) => {
    if (e.target === drawer || e.target.closest('a')) {
      closeDrawer();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawer && !drawer.hidden) {
      closeDrawer();
    }
  });

  annClose?.addEventListener('click', () => {
    if (annBar) annBar.hidden = true;
  });
}

/**
 * Wires the Web3Forms contact form when present on page.
 */
function wireContactForm() {
  const form = document.getElementById('contact-form');
  if (!form || form.dataset.wired) return;
  form.dataset.wired = 'true';

  // Pre-fill subject if navigated from product lightbox (?subject=...)
  const params = new URLSearchParams(window.location.search);
  const presetSubject = params.get('subject');
  const subjectInput = document.getElementById('contact-subject');
  if (presetSubject && subjectInput) {
    subjectInput.value = presetSubject;
  }

  const submitBtn = document.getElementById('contact-submit-btn');
  const statusEl = document.getElementById('contact-form-status');

  const setStatus = (type, message) => {
    if (!statusEl) return;
    statusEl.className = `form-status-banner is-${type}`;
    statusEl.textContent = message;
    statusEl.hidden = false;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isSubmittingForm) return;

    if (statusEl) statusEl.hidden = true;

    const fullName = form.querySelector('#contact-name')?.value.trim() || '';
    const email = form.querySelector('#contact-email')?.value.trim() || '';
    const phone = form.querySelector('#contact-phone')?.value.trim() || '';
    const subject = form.querySelector('#contact-subject')?.value.trim() || 'General Inquiry';
    const message = form.querySelector('#contact-message')?.value.trim() || '';
    const botcheck = form.querySelector('#contact-botcheck')?.checked || false;

    if (!fullName || fullName.length < 2) {
      setStatus('error', 'Please enter your full name.');
      form.querySelector('#contact-name')?.focus();
      return;
    }

    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(email)) {
      setStatus('error', 'Please enter a valid email address.');
      form.querySelector('#contact-email')?.focus();
      return;
    }

    if (!message || message.length < 10) {
      setStatus('error', 'Please include a message of at least 10 characters.');
      form.querySelector('#contact-message')?.focus();
      return;
    }

    if (botcheck) {
      setStatus('success', 'Thank you for your inquiry. We will respond shortly.');
      form.reset();
      return;
    }

    const accessKey = (currentFormSettings?.web3formsAccessKey || '').trim();
    if (!accessKey || accessKey === 'YOUR_WEB3FORMS_ACCESS_KEY') {
      setStatus(
        'warning',
        'Web3Forms Access Key is currently set to the placeholder value. Open the Admin Portal -> Contact Form Settings to configure your live Web3Forms Access Key before accepting visitor submissions.'
      );
      return;
    }

    isSubmittingForm = true;
    const originalBtnText = submitBtn ? submitBtn.textContent : 'Send Inquiry';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Sending Inquiry...';
    }

    const prefix = currentFormSettings?.defaultSubjectPrefix || '';
    const payload = {
      access_key: accessKey,
      name: fullName,
      email,
      phone,
      subject: `${prefix}${subject}`,
      message,
      from_name: 'Agam Gourmet Website',
      botcheck: false,
    };

    try {
      const response = await fetch(WEB3FORMS_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const result = await response.json();
      if (response.ok && result.success) {
        setStatus(
          'success',
          'Thank you — your message has been delivered. Our culinary concierge will reply shortly.'
        );
        form.reset();
      } else {
        setStatus(
          'error',
          result.message || 'Unable to send your message right now. Please try WhatsApp or email directly.'
        );
      }
    } catch {
      setStatus(
        'error',
        'Network error while sending message. Please check your connection or reach us directly via email.'
      );
    } finally {
      isSubmittingForm = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalBtnText;
      }
    }
  });
}

/**
 * Hydrates whichever page is currently loaded from site data.
 * @param {any} data
 * @param {'local' | 'repository'} source
 */
function hydrateStorefront(data, source) {
  applySeoMetadata(data.settings);
  renderBrandingAndChrome(data);
  renderHomeSection(data);
  initProductsSection(data.products);
  initCustomersShowcase(data.customers);
  renderAboutSection(data.about);
  renderContactSection(data.contact);
  currentFormSettings = data.formSettings || {};

  const draftNotice = document.getElementById('local-preview-bar');
  if (draftNotice) {
    draftNotice.hidden = source !== 'local';
  }
}

async function bootstrapStorefront() {
  const loader = document.getElementById('page-loader');
  const errorBanner = document.getElementById('data-load-error');

  markCurrentNavTab();
  wireNavigation();
  wireContactForm();

  const localDraft = getLocalDraftData();
  if (localDraft) {
    hydrateStorefront(localDraft, 'local');
    if (errorBanner) errorBanner.hidden = true;
    if (loader) loader.hidden = true;
    document.body.classList.remove('is-loading-data');
  } else {
    try {
      const { data, source } = await loadEffectiveSiteData();
      hydrateStorefront(data, source);
      if (errorBanner) errorBanner.hidden = true;
    } catch (err) {
      if (errorBanner) {
        errorBanner.textContent =
          err?.message || 'Unable to load website data. Please verify data/data.json is accessible.';
        errorBanner.hidden = false;
      }
    } finally {
      if (loader) loader.hidden = true;
      document.body.classList.remove('is-loading-data');
    }
  }

  window.addEventListener('storage', async (e) => {
    if (e.key === STORAGE_KEYS.SITE_DATA) {
      try {
        const { data, source } = await loadEffectiveSiteData();
        hydrateStorefront(data, source);
      } catch {
        // Ignore transient sync error
      }
    }
  });
}

document.addEventListener('DOMContentLoaded', bootstrapStorefront);
