// Storefront preview behaviour: demo cart (localStorage), add to cart, quantity stepper,
// mobile menu drawer, SKU search and the cart page. No data leaves the browser.
import { normaliseSku, esc, money } from './lib.js?v=4245788901';
import { productGrid, skuMatch, cartLine, cartTotals } from './templates.js?v=4245788901';

const CART_KEY = 'rsc-preview-cart';
let catalogue;
const products = () => (catalogue ??= fetch('data/products.json').then(r => {
  if (!r.ok) throw Error('Catalogue unavailable');
  return r.json();
}).catch(err => { catalogue = undefined; throw err; }));
function readCart(all) {
  let raw;
  try { raw = JSON.parse(localStorage.getItem(CART_KEY)); } catch { return []; }
  if (!Array.isArray(raw)) return [];
  const lines = new Map();
  for (const line of raw) {
    if (!line || typeof line.sku !== 'string') continue;
    const p = all.find(p => normaliseSku(p.sku) === normaliseSku(line.sku));
    const qty = Number(line.qty);
    if (p && Number.isSafeInteger(qty) && qty > 0) lines.set(p.sku, (lines.get(p.sku) || 0) + qty);
  }
  return [...lines].map(([sku, qty]) => ({sku, qty}));
}
const writeCart = lines => { try { localStorage.setItem(CART_KEY, JSON.stringify(lines)); } catch { /* private mode */ } renderCount(); };
async function renderCount() {
  const n = readCart(await products()).reduce((s, l) => s + l.qty, 0);
  document.querySelectorAll('[data-testid="cart-count"]').forEach(el => { el.textContent = n; el.hidden = n === 0; });
}

// Centred confirmation card (same markup and classes as the Magento store's success message).
const TICK = '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
function closeAdded() { document.querySelector('.rsc-added')?.remove(); }
function showAdded({ title, html, cartLink = true }) {
  closeAdded();
  const el = document.createElement('div');
  el.className = 'rsc-added';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.dataset.testid = 'added-to-cart';
  el.innerHTML = `<div class="rsc-added__backdrop" data-added-close></div>
    <div class="rsc-added__card">
      <span class="rsc-added__icon">${TICK}</span>
      <p class="rsc-added__title">${esc(title)}</p>
      <p class="rsc-added__text">${html}</p>
      <div class="rsc-added__actions">
        ${cartLink ? '<a class="rsc-btn rsc-btn--primary" href="cart.html">View cart</a>' : ''}
        <button type="button" class="rsc-btn rsc-btn--outline" data-added-close>Continue shopping</button>
      </div>
    </div>`;
  document.body.append(el);
  el.querySelector('[data-added-close].rsc-btn')?.focus({ preventScroll: true });
  clearTimeout(showAdded.timer);
  showAdded.timer = setTimeout(closeAdded, 6000);
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-added-close]')) closeAdded(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAdded(); });

async function addToCart(sku, qty) {
  const lines = readCart(await products());
  const line = lines.find((l) => l.sku === sku);
  if (line) line.qty += qty; else lines.push({ sku, qty });
  writeCart(lines);
  const p = (await products()).find((x) => x.sku === sku);
  showAdded({ title: 'Added to cart', html: `${qty} × <strong>${esc(p?.name || sku)}</strong>${p?.perUnit ? ` <span class="rsc-cart-unit">${esc(p.perUnit)}</span>` : ''}` });
}

document.addEventListener('submit', (e) => {
  const form = e.target.closest('[data-rsc-add]');
  if (!form) return;
  e.preventDefault();
  const qty = Math.max(1, parseInt(form.querySelector('input[name="qty"]')?.value || '1', 10) || 1);
  addToCart(form.dataset.sku, qty);
});

document.addEventListener('click', (e) => {
  const step = e.target.closest('[data-qty-step]');
  if (step) {
    const input = step.parentElement.querySelector('input');
    input.value = Math.max(1, (parseInt(input.value, 10) || 0) + Number(step.dataset.qtyStep));
  }
  if (e.target.closest('[data-menu-open]')) document.querySelector('#rsc-menu')?.showModal();
  if (e.target.closest('[data-menu-close]')) document.querySelector('#rsc-menu')?.close();
});

// Mark the current category in the navy bar and the drawer.
document.querySelectorAll('.rsc-nav__link, #rsc-menu a').forEach((a) => {
  if (a.href === location.origin + location.pathname) a.setAttribute('aria-current', 'page');
});

async function renderSearch() {
  const root = document.querySelector('[data-search-results]');
  if (!root) return;
  const q = (new URLSearchParams(location.search).get('q') || '').trim();
  document.querySelector('#search').value = q;
  document.querySelector('[data-search-term]').textContent = q ? `Search results for: '${q}'` : 'Search';
  const all = await products();
  const exact = all.find((p) => normaliseSku(p.sku) === normaliseSku(q));
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = all.filter((p) => {
    const hay = `${p.sku} ${p.name} ${p.category}`.toLowerCase();
    return tokens.length && tokens.every((t) => hay.includes(t));
  });
  const ordered = exact ? [exact, ...hits.filter((p) => p !== exact)] : hits;
  root.innerHTML = (exact ? skuMatch(exact) : '') +
    (ordered.length
      ? `<p class="rsc-listing-count">${ordered.length} ${ordered.length === 1 ? 'product' : 'products'}</p>${productGrid(ordered)}`
      : `<p class="rsc-empty">No products match <strong>${esc(q)}</strong>. Try a SKU such as FOAM75MM 24M, or browse a category.</p>`);
}

async function renderCartPage() {
  const root = document.querySelector('[data-cart]');
  if (!root) return;
  const all = await products();
  const lines = readCart(all);
  if (!lines.length) {
    root.innerHTML = '<p class="rsc-empty">Your cart is empty. Add a product to check out. <a class="rsc-link" href="eps-cladding.html">Browse EPS Cladding</a></p>';
    return;
  }
  const subtotal = lines.reduce((s, l) => s + l.qty * all.find((p) => p.sku === l.sku).price, 0);
  root.innerHTML = `<div class="rsc-cart">
      <div class="rsc-cart__lines">${lines.map((l) => cartLine(l, all.find((p) => p.sku === l.sku))).join('')}
        <div class="rsc-cart__actions"><button type="button" class="rsc-btn rsc-btn--outline" data-update-cart>Update Shopping Cart</button></div>
      </div>
      <aside class="rsc-cart__summary"><h2 class="rsc-pdp__section" style="margin:0 0 .75rem;font:700 1.25rem/1.2 var(--font-heading);color:var(--color-rsc-navy)">Summary</h2>
        ${cartTotals(subtotal)}
        <a href="checkout.html" class="rsc-btn rsc-btn--primary">Proceed to checkout</a>
        <a href="#" id="clear-cart-btn" data-clear-cart style="color: #b91c1c; font-size: 13px; text-decoration: underline; margin-top: 10px; display: inline-block; cursor: pointer;">Clear Shopping Cart</a>
      </aside></div>`;
}


async function renderCheckoutSummary() {
  const box = document.querySelector('[data-checkout-summary]');
  if (!box) return;
  const list = box.querySelector('[data-checkout-list]');
  const totals = box.querySelector('[data-checkout-totals]');
  const all = await products();
  const lines = readCart(all).map(({sku, qty}) => ({p: all.find(p => p.sku === sku), qty})).filter(l => l.p && Number.isSafeInteger(l.qty) && l.qty > 0);
  list.innerHTML = lines.length ? lines.map(({p, qty}) => `<p>${esc(p.name)} × ${qty} — ${money(p.price * qty)}</p>`).join('') : '<p>Your cart is empty.</p>';
  box.querySelector('[data-place-order]').disabled = !lines.length;
  totals.innerHTML = lines.length ? cartTotals(lines.reduce((sum, {p, qty}) => sum + p.price * qty, 0)) : '';
}


document.addEventListener('click', async (e) => {
  const clearBtn = e.target.closest('[data-clear-cart]');
  if (clearBtn) {
    localStorage.removeItem(CART_KEY);
    renderCartPage();
    renderCount();
    return;
  }

  if (e.target.closest('[data-update-cart]')) {
    const lines = readCart(await products());
    document.querySelectorAll('[data-role="cart-item-qty"]').forEach((input) => {
      const line = lines.find((l) => l.sku === input.dataset.sku);
      if (line) line.qty = Math.max(1, parseInt(input.value, 10) || 1);
    });
    writeCart(lines);
    renderCartPage();
  }
  const remove = e.target.closest('[data-remove]');
  if (remove) { writeCart(readCart(await products()).filter((l) => l.sku !== remove.dataset.remove)); renderCartPage(); }
});

// Only a validated checkout submission completes a demo order. Merely visiting
// or reloading the confirmation page must never change an existing basket.
const checkoutForm = document.querySelector('#checkoutForm');
checkoutForm?.addEventListener('submit', async event => {
  event.preventDefault();
  const button = checkoutForm.querySelector('[data-place-order]');
  if (button.disabled || !checkoutForm.reportValidity()) return;
  button.disabled = true;
  try {
    const all = await products();
    if (!readCart(all).length) { await renderCheckoutSummary(); return; }
    localStorage.removeItem(CART_KEY);
    location.assign('order-success.html');
  } catch {
    button.disabled = false;
    checkoutForm.querySelector('[data-order-error]').textContent = 'Unable to complete this demo order. Please try again.';
  }
});

function syncCart() { renderCount(); renderCartPage(); renderCheckoutSummary(); }
window.addEventListener('storage', e => { if (!e.key || e.key === CART_KEY) syncCart(); });
window.addEventListener('pageshow', e => { if (e.persisted) syncCart(); });
syncCart();
renderSearch();