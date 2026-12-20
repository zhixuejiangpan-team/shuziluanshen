/* 独立版设置抽屉：仅主题与音效。 */
(function () {
  'use strict';
  var panel = document.getElementById('settingsPanel');
  var open = document.getElementById('settingsOpen');
  var close = document.getElementById('settingsClose');
  var backdrop = document.getElementById('settingsBackdrop');
  if (!panel || !open || !close || !backdrop) return;
  function setOpen(value) {
    panel.hidden = !value;
    panel.classList.toggle('open', value);
    backdrop.hidden = !value;
    open.setAttribute('aria-expanded', value ? 'true' : 'false');
    if (value) close.focus(); else open.focus();
  }
  open.addEventListener('click', function () { setOpen(panel.hidden); });
  close.addEventListener('click', function () { setOpen(false); });
  backdrop.addEventListener('click', function () { setOpen(false); });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !panel.hidden) setOpen(false);
  });
})();
