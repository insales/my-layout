import { startDock } from './dock/manager.js';
import { startPageLayout } from './page/layout.js';
import { listenForQuickCheckoutErrors } from './quick-checkout.js';

startDock();

window.addEventListener('load', () => {
  listenForQuickCheckoutErrors();
  startPageLayout();
  document.body.classList.add('settings_loaded');
});
