// Customer-facing Products catalog, ribbon hover dropdown, category filters, and isolated per-product Gallery Lightbox

import { escapeHtml, renderFormattedHtml, sanitizeUrl, stripHtmlToText } from './storage.js';

let currentProducts = [];
let activeCategory = 'All';
let searchTerm = '';

// Lightbox state
let lightboxImages = [];
let lightboxIndex = 0;
let lightboxProduct = null;
let touchStartX = 0;
let touchStartY = 0;
let lightboxWired = false;

/**
 * Builds the ordered, deduplicated gallery array for a single product.
 * Guarantees each product only shows its own Main Image + Additional Images.
 * @param {any} product
 * @returns {string[]}
 */
export function getProductGallery(product) {
  if (!product) return [];
  const main = sanitizeUrl(product.mainImage, { allowDataImage: true });
  const extras = Array.isArray(product.galleryImages)
    ? product.galleryImages.map((img) => sanitizeUrl(img, { allowDataImage: true })).filter(Boolean)
    : [];
  const combined = [];
  if (main) combined.push(main);
  for (const img of extras) {
    if (!combined.includes(img)) {
      combined.push(img);
    }
  }
  return combined;
}

/**
 * Populates the Products ribbon hover dropdown and mobile drawer product list.
 * @param {any[]} products
 */
export function renderProductsNavDropdown(products) {
  const dropdown = document.getElementById('nav-products-dropdown');
  const mobileSublist = document.getElementById('mobile-products-sublist');

  const active = (Array.isArray(products) ? products : [])
    .filter((p) => p && p.active !== false)
    .sort((a, b) => (Number(a.order) || 999) - (Number(b.order) || 999));

  if (dropdown) {
    if (active.length === 0) {
      dropdown.innerHTML = `
        <div class="nav-dropdown-empty">No active products available yet.</div>
        <a href="./products.html" class="nav-dropdown-all">View Products Page &rarr;</a>
      `;
    } else {
      dropdown.innerHTML = `
        <div class="nav-dropdown-list">
          ${active
            .map((p) => {
              const thumb = sanitizeUrl(p.mainImage, { allowDataImage: true });
              const name = escapeHtml(p.name);
              const cat = escapeHtml(p.category || 'Artisanal Reserve');
              const href = `./products.html?product=${encodeURIComponent(p.id)}`;
              return `
                <a
                  href="${href}"
                  class="nav-dropdown-item js-dropdown-product-link"
                  data-product-id="${escapeHtml(p.id)}"
                >
                  <span class="nav-dropdown-thumb">
                    ${
                      thumb
                        ? `<img src="${escapeHtml(thumb)}" alt="${name}" loading="lazy" referrerpolicy="no-referrer" />`
                        : ''
                    }
                  </span>
                  <span class="nav-dropdown-meta">
                    <span class="nav-dropdown-name">${name}</span>
                    <span class="nav-dropdown-cat">${cat}</span>
                  </span>
                </a>
              `;
            })
            .join('')}
        </div>
        <a href="./products.html" class="nav-dropdown-all">Browse All Products (${active.length}) &rarr;</a>
      `;
    }
  }

  if (mobileSublist) {
    mobileSublist.innerHTML = active
      .map(
        (p) => `
          <a
            href="./products.html?product=${encodeURIComponent(p.id)}"
            class="mobile-sublink js-dropdown-product-link"
            data-product-id="${escapeHtml(p.id)}"
          >
            ${escapeHtml(p.name)}
          </a>
        `
      )
      .join('');
  }
}

/**
 * Renders a single editorial product card.
 * @param {any} product
 * @returns {string}
 */
function renderProductCard(product) {
  const gallery = getProductGallery(product);
  const mainSrc = gallery[0] || '';
  const photoCount = gallery.length;
  const category = escapeHtml(product.category || 'Artisanal Reserve');
  const name = escapeHtml(product.name);
  const shortDescHtml = renderFormattedHtml(product.shortDescription || product.description || '');
  const specsCount = Array.isArray(product.specifications) ? product.specifications.length : 0;

  return `
    <article class="product-card" data-product-id="${escapeHtml(product.id)}">
      <button
        type="button"
        class="product-card-media js-open-gallery"
        data-product-id="${escapeHtml(product.id)}"
        aria-label="Open photo gallery for ${name} (${photoCount} ${photoCount === 1 ? 'image' : 'images'})"
      >
        ${
          mainSrc
            ? `<img
                src="${escapeHtml(mainSrc)}"
                alt="${name}"
                loading="lazy"
                referrerpolicy="no-referrer"
                class="product-card-img"
                onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"
              />
              <div class="image-fallback" style="display:none;">
                <span class="image-fallback-title">${name}</span>
              </div>`
            : `<div class="image-fallback">
                <span class="image-fallback-title">${name}</span>
              </div>`
        }
        <span class="product-gallery-cue">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="1"/>
            <circle cx="8.5" cy="8.5" r="1.5"/>
            <polyline points="21 15 16 10 5 21"/>
          </svg>
          <span class="tabular-nums">${photoCount} ${photoCount === 1 ? 'Photo' : 'Photos'}</span>
        </span>
      </button>

      <div class="product-card-body">
        <div class="product-card-meta">
          <span>${category}</span>
          ${product.featured ? '<span aria-hidden="true">&middot;</span><span>Signature Reserve</span>' : ''}
        </div>
        <h3 class="product-card-title">${name}</h3>
        <div class="product-card-desc rich-text">${shortDescHtml}</div>

        <div class="product-card-footer">
          <button
            type="button"
            class="product-action-link js-open-gallery"
            data-product-id="${escapeHtml(product.id)}"
          >
            View Gallery${specsCount > 0 ? ' &amp; Specs' : ''}
            <span aria-hidden="true">&rarr;</span>
          </button>
        </div>
      </div>
    </article>
  `;
}

/**
 * Renders category filter tabs and filtered catalog grid.
 */
function renderCatalogContent() {
  const filterWrap = document.getElementById('product-category-filters');
  const grid = document.getElementById('all-products-grid');
  const countEl = document.getElementById('products-result-count');
  if (!grid) return;

  const activeProducts = currentProducts
    .filter((p) => p && p.active !== false)
    .sort((a, b) => (Number(a.order) || 999) - (Number(b.order) || 999));

  const categories = ['All', ...new Set(activeProducts.map((p) => p.category).filter(Boolean))];
  if (!categories.includes(activeCategory)) {
    activeCategory = 'All';
  }

  if (filterWrap) {
    filterWrap.innerHTML = categories
      .map(
        (cat) => `
          <button
            type="button"
            class="filter-tab ${cat === activeCategory ? 'is-active' : ''}"
            data-category="${escapeHtml(cat)}"
          >
            ${escapeHtml(cat)}
          </button>
        `
      )
      .join('');
  }

  const normalizedSearch = searchTerm.trim().toLowerCase();
  const filtered = activeProducts.filter((p) => {
    const matchesCat = activeCategory === 'All' || p.category === activeCategory;
    if (!matchesCat) return false;
    if (!normalizedSearch) return true;
    const hay = `${p.name} ${p.category} ${stripHtmlToText(p.shortDescription)} ${stripHtmlToText(p.description)}`.toLowerCase();
    return hay.includes(normalizedSearch);
  });

  if (countEl) {
    countEl.textContent = `${filtered.length} ${filtered.length === 1 ? 'Reserve' : 'Reserves'}`;
  }

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="empty-state">
        <p>No active products match your current filter. Try selecting another category or clearing your search.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered.map(renderProductCard).join('');
}

/**
 * Initializes the Products section, dropdown, filters, and lightbox listeners.
 * @param {any[]} products
 */
export function initProductsSection(products) {
  currentProducts = Array.isArray(products) ? products : [];
  renderProductsNavDropdown(currentProducts);
  renderCatalogContent();

  const filterWrap = document.getElementById('product-category-filters');
  if (filterWrap && !filterWrap.dataset.wired) {
    filterWrap.dataset.wired = 'true';
    filterWrap.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-category]');
      if (!btn) return;
      activeCategory = btn.getAttribute('data-category') || 'All';
      renderCatalogContent();
    });
  }

  const searchInput = document.getElementById('product-search-input');
  if (searchInput && !searchInput.dataset.wired) {
    searchInput.dataset.wired = 'true';
    searchInput.addEventListener('input', (e) => {
      searchTerm = e.target.value || '';
      renderCatalogContent();
    });
  }

  if (!document.body.dataset.galleryClickWired) {
    document.body.dataset.galleryClickWired = 'true';
    document.body.addEventListener('click', (e) => {
      const trigger = e.target.closest('.js-open-gallery');
      if (trigger) {
        const pid = trigger.getAttribute('data-product-id');
        const product = currentProducts.find((p) => p.id === pid);
        if (product) {
          openProductLightbox(product, 0);
        }
        return;
      }

      // If user clicks a product in the dropdown while already on a page with the catalog & lightbox, open lightbox directly
      const dropLink = e.target.closest('.js-dropdown-product-link');
      if (dropLink && document.getElementById('all-products-grid') && document.getElementById('product-lightbox')) {
        const pid = dropLink.getAttribute('data-product-id');
        const product = currentProducts.find((p) => p.id === pid);
        if (product) {
          e.preventDefault();
          openProductLightbox(product, 0);
        }
      }
    });
  }

  wireLightboxControls();

  // Auto-open specific product gallery when navigated via ?product=<id>
  const params = new URLSearchParams(window.location.search);
  const requestedProductId = params.get('product');
  if (requestedProductId && document.getElementById('product-lightbox')) {
    const match = currentProducts.find((p) => p.id === requestedProductId && p.active !== false);
    if (match) {
      openProductLightbox(match, 0);
    }
  }
}

/**
 * Updates the active slide inside the Lightbox modal.
 * @param {number} index
 */
function renderLightboxSlide(index) {
  if (!lightboxImages.length || !lightboxProduct) return;
  const total = lightboxImages.length;
  lightboxIndex = ((index % total) + total) % total;

  const imgEl = document.getElementById('lightbox-main-img');
  const counterEl = document.getElementById('lightbox-counter');
  const thumbsEl = document.getElementById('lightbox-thumbs');
  const prevBtn = document.getElementById('lightbox-prev');
  const nextBtn = document.getElementById('lightbox-next');

  if (imgEl) {
    imgEl.src = lightboxImages[lightboxIndex];
    imgEl.alt = `${lightboxProduct.name} — Image ${lightboxIndex + 1} of ${total}`;
  }
  if (counterEl) {
    counterEl.textContent = `${lightboxIndex + 1} / ${total}`;
  }
  if (prevBtn) prevBtn.disabled = total <= 1;
  if (nextBtn) nextBtn.disabled = total <= 1;

  if (thumbsEl) {
    thumbsEl.innerHTML = lightboxImages
      .map(
        (src, i) => `
          <button
            type="button"
            class="lightbox-thumb ${i === lightboxIndex ? 'is-active' : ''}"
            data-slide-index="${i}"
            aria-label="View image ${i + 1} of ${total}"
          >
            <img src="${escapeHtml(src)}" alt="${escapeHtml(lightboxProduct.name)} thumbnail ${i + 1}" referrerpolicy="no-referrer" />
          </button>
        `
      )
      .join('');

    const activeThumb = thumbsEl.querySelector('.lightbox-thumb.is-active');
    if (activeThumb) {
      activeThumb.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }
}

/**
 * Opens the Product Gallery Lightbox for a single product.
 * @param {any} product
 * @param {number} [startIndex=0]
 */
export function openProductLightbox(product, startIndex = 0) {
  const modal = document.getElementById('product-lightbox');
  if (!modal) return;

  const gallery = getProductGallery(product);
  if (!gallery.length) return;

  lightboxProduct = product;
  lightboxImages = gallery;

  const titleEl = document.getElementById('lightbox-title');
  const catEl = document.getElementById('lightbox-category');
  const descEl = document.getElementById('lightbox-description');
  const specsEl = document.getElementById('lightbox-specs');

  if (titleEl) titleEl.textContent = product.name || '';
  if (catEl) catEl.textContent = product.category || 'Artisanal Reserve';
  if (descEl) {
    descEl.classList.add('rich-text');
    descEl.innerHTML = renderFormattedHtml(product.description || product.shortDescription || '');
  }

  if (specsEl) {
    const specs = Array.isArray(product.specifications) ? product.specifications : [];
    if (specs.length > 0) {
      specsEl.innerHTML = `
        <h4 class="lightbox-specs-heading">Specifications</h4>
        <dl class="lightbox-specs-list">
          ${specs
            .map(
              (s) => `
              <div class="lightbox-spec-row">
                <dt>${escapeHtml(s.label)}</dt>
                <dd>${escapeHtml(s.value)}</dd>
              </div>
            `
            )
            .join('')}
        </dl>
      `;
      specsEl.style.display = 'block';
    } else {
      specsEl.innerHTML = '';
      specsEl.style.display = 'none';
    }
  }

  renderLightboxSlide(startIndex);
  modal.hidden = false;
  requestAnimationFrame(() => {
    modal.classList.add('is-open');
  });
  document.body.classList.add('modal-open');

  const closeBtn = document.getElementById('lightbox-close');
  if (closeBtn) closeBtn.focus();
}

export function closeProductLightbox() {
  const modal = document.getElementById('product-lightbox');
  if (!modal || modal.hidden) return;
  modal.classList.remove('is-open');
  modal.hidden = true;
  document.body.classList.remove('modal-open');
  lightboxProduct = null;
  lightboxImages = [];
}

function wireLightboxControls() {
  if (lightboxWired) return;
  lightboxWired = true;

  const modal = document.getElementById('product-lightbox');
  const closeBtn = document.getElementById('lightbox-close');
  const prevBtn = document.getElementById('lightbox-prev');
  const nextBtn = document.getElementById('lightbox-next');
  const thumbsEl = document.getElementById('lightbox-thumbs');
  const stageEl = document.getElementById('lightbox-stage');
  const inquireBtn = document.getElementById('lightbox-inquire-btn');

  if (!modal) return;

  closeBtn?.addEventListener('click', closeProductLightbox);

  prevBtn?.addEventListener('click', () => {
    renderLightboxSlide(lightboxIndex - 1);
  });

  nextBtn?.addEventListener('click', () => {
    renderLightboxSlide(lightboxIndex + 1);
  });

  thumbsEl?.addEventListener('click', (e) => {
    const thumb = e.target.closest('[data-slide-index]');
    if (!thumb) return;
    const idx = Number(thumb.getAttribute('data-slide-index'));
    if (!Number.isNaN(idx)) {
      renderLightboxSlide(idx);
    }
  });

  inquireBtn?.addEventListener('click', () => {
    const productName = lightboxProduct?.name || '';
    const subjectText = productName ? `Inquiry regarding ${productName}` : '';
    closeProductLightbox();

    const contactForm = document.getElementById('contact-form');
    if (contactForm) {
      const subjectInput = document.getElementById('contact-subject');
      if (subjectInput && subjectText) {
        subjectInput.value = subjectText;
      }
      document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' });
    } else {
      const target = subjectText
        ? `./contact.html?subject=${encodeURIComponent(subjectText)}`
        : './contact.html';
      window.location.href = target;
    }
  });

  // Click outside modal dialog closes it
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      closeProductLightbox();
    }
  });

  // Keyboard navigation
  document.addEventListener('keydown', (e) => {
    if (modal.hidden) return;
    if (e.key === 'Escape') {
      closeProductLightbox();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      renderLightboxSlide(lightboxIndex - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      renderLightboxSlide(lightboxIndex + 1);
    }
  });

  // Mobile touch/swipe support
  if (stageEl) {
    stageEl.addEventListener(
      'touchstart',
      (e) => {
        if (!e.touches || !e.touches[0]) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      },
      { passive: true }
    );

    stageEl.addEventListener(
      'touchend',
      (e) => {
        if (!e.changedTouches || !e.changedTouches[0]) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
          if (dx < 0) {
            renderLightboxSlide(lightboxIndex + 1);
          } else {
            renderLightboxSlide(lightboxIndex - 1);
          }
        }
      },
      { passive: true }
    );
  }
}
