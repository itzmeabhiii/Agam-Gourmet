// Customer Brands infinite horizontal marquee / image-wheel showcase and directory

import { escapeHtml, sanitizeUrl } from './storage.js';

/**
 * Renders one customer logo item. Opens websiteUrl in a new tab only when provided.
 * @param {any} customer
 * @returns {string}
 */
function renderCustomerCard(customer) {
  const name = escapeHtml(customer.brandName);
  const logoSrc = sanitizeUrl(customer.logo, { allowDataImage: true });
  const showcaseSrc = sanitizeUrl(customer.showcaseImage, { allowDataImage: true });
  const websiteUrl = sanitizeUrl(customer.websiteUrl);
  const hasUrl = /^https?:\/\//i.test(websiteUrl);

  const innerContent = `
    <div class="customer-logo-frame">
      ${
        logoSrc
          ? `<img
              src="${escapeHtml(logoSrc)}"
              alt="${name} logo"
              loading="lazy"
              referrerpolicy="no-referrer"
              class="customer-logo-img"
              onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"
            />
            <span class="customer-logo-fallback" style="display:none;">${name}</span>`
          : `<span class="customer-logo-fallback">${name}</span>`
      }
    </div>
    ${
      showcaseSrc
        ? `<div class="customer-showcase-thumb">
            <img src="${escapeHtml(showcaseSrc)}" alt="${name} showcase" loading="lazy" referrerpolicy="no-referrer" />
          </div>`
        : ''
    }
    <div class="customer-brand-caption">
      <span class="customer-brand-name">${name}</span>
      ${hasUrl ? '<span class="customer-external-cue" aria-hidden="true">&#8599;</span>' : ''}
    </div>
  `;

  if (hasUrl) {
    return `
      <a
        href="${escapeHtml(websiteUrl)}"
        target="_blank"
        rel="noopener noreferrer"
        class="customer-marquee-card is-linked"
        aria-label="Visit ${name} website (opens in new tab)"
      >
        ${innerContent}
      </a>
    `;
  }

  return `
    <div class="customer-marquee-card" aria-label="${name}">
      ${innerContent}
    </div>
  `;
}

/**
 * Initializes the horizontal infinite marquee and optional partner directory grid.
 * @param {any[]} customers
 */
export function initCustomersShowcase(customers) {
  const active = (Array.isArray(customers) ? customers : [])
    .filter((c) => c && c.active !== false)
    .sort((a, b) => (Number(a.order) || 999) - (Number(b.order) || 999));

  const marqueeTrack = document.getElementById('customers-marquee-track');
  const directoryGrid = document.getElementById('customers-directory-grid');

  if (marqueeTrack) {
    if (active.length === 0) {
      marqueeTrack.innerHTML = `
        <div class="empty-state">
          <p>Partner hospitality and culinary brands will appear here once added in the Admin Portal.</p>
        </div>
      `;
      marqueeTrack.classList.remove('is-animated');
    } else {
      const cardsHtml = active.map(renderCustomerCard).join('');
      marqueeTrack.innerHTML = `
        <div class="marquee-group">${cardsHtml}</div>
        <div class="marquee-group" aria-hidden="true">${cardsHtml}</div>
      `;
      marqueeTrack.classList.add('is-animated');
    }
  }

  if (directoryGrid) {
    if (active.length === 0) {
      directoryGrid.innerHTML = `
        <div class="empty-state">
          <p>No active partner brands configured yet.</p>
        </div>
      `;
    } else {
      directoryGrid.innerHTML = active.map(renderCustomerCard).join('');
    }
  }
}
