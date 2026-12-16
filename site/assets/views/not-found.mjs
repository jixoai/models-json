import { searchPath } from '../lib/routes.mjs';
import { escapeHtml } from '../lib/format.mjs';

export function renderNotFound({ root, route, meta }) {
  const path = route.name === 'detail' ? route.provider + '/' + route.id : location.pathname;
  root.innerHTML = `
    <div class="page">
      <div class="empty-state">
        <p class="eyebrow">404</p>
        <h1>Page not found</h1>
        <p><code>${escapeHtml(path)}</code> is not a route on this site.</p>
        <p>
          <a class="button primary" href="${searchPath({})}" data-link>Search models</a>
          <a class="button" href="/calculator/" data-link>Price calculator</a>
          <a class="button ghost" href="/" data-link>Home</a>
        </p>
      </div>
    </div>
  `;
}
