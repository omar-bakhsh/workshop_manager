/* وضع ليلي موحد: مفتاح واحد darkMode مع قراءة المفاتيح القديمة ومزامنتها */
(function () {
  function isDarkStored() {
    try {
      return localStorage.getItem('darkMode') === 'true'
        || localStorage.getItem('adminDarkMode') === 'true'
        || localStorage.getItem('dark_mode') === '1'
        || localStorage.getItem('theme') === 'dark';
    } catch (e) { return false; }
  }
  function sync(dark) {
    try {
      localStorage.setItem('darkMode', dark ? 'true' : 'false');
      localStorage.setItem('adminDarkMode', dark ? 'true' : 'false');
      localStorage.setItem('dark_mode', dark ? '1' : '0');
      localStorage.setItem('theme', dark ? 'dark' : 'light');
    } catch (e) {}
  }
  function apply() {
    if (!document.body) return;
    if (isDarkStored()) document.body.classList.add('dark-mode');
    new MutationObserver(function () {
      sync(document.body.classList.contains('dark-mode'));
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
  if (document.body) apply();
  else document.addEventListener('DOMContentLoaded', apply);
})();
