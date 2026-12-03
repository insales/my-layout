import { startPageLayout } from './page/layout.js';
import { listenForQuickCheckoutErrors } from './quick-checkout.js';

window.addEventListener('load', () => {
  listenForQuickCheckoutErrors();
  startPageLayout();
  document.body.classList.add('settings_loaded');
});
