/**
 * Sets the theme before the page is painted, so that it does not flash. It is
 * a file of its own because the security policy refuses scripts inside pages.
 * A chosen theme is kept in session storage, which the browser drops with the
 * tab, so that nothing the site stores outlasts the visit.
 */
(() => {
  const KEY = 'what-it-said-theme';
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  // Versions up to 0.2.0 kept the choice in local storage, where it outlasted
  // the visit. It is removed unread, so that an earlier choice no longer applies.
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Where storage is blocked, the page can neither read nor clear it.
  }
  const chosen = () => {
    try {
      return sessionStorage.getItem(KEY);
    } catch {
      return null;
    }
  };
  const apply = () => {
    root.dataset.theme = chosen() ?? (system.matches ? 'dark' : 'light');
  };
  system.addEventListener('change', apply);
  apply();
})();
