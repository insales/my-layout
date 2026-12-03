export function listenForQuickCheckoutErrors() {
  if (typeof EventBus === 'undefined') {
    return;
  }

  EventBus.subscribe('errors:insales:quick_checkout', () => {
    const heading = document.querySelector('.m-modal-heading');
    heading?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
}
