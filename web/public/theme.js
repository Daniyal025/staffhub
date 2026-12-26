// Applies the saved theme before first paint, so a dark-theme visit never flashes light. A file of
// its own because the browser policy allows no inline script.
(function () {
  let choice = 'system';
  try {
    choice = localStorage.getItem('staffhub.theme') ?? 'system';
  } catch {
    // Storage is off: follow the system.
  }
  const dark =
    choice === 'dark' ||
    (choice !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
