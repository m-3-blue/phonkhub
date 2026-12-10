/* Themed clear button for search inputs (replaces the native blue X) */
(function () {
  'use strict';

  function attach(input) {
    if (!input || input.getAttribute('data-search-clear') === '1') return;
    input.setAttribute('data-search-clear', '1');
    input.classList.add('has-search-clear');

    var parent = input.parentElement;
    if (!parent) return;

    if (window.getComputedStyle(parent).position === 'static') {
      parent.style.position = 'relative';
    }

    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'search-clear';
    button.setAttribute('aria-label', 'Clear search');
    button.innerHTML = '&times;';

    function sync() {
      button.classList.toggle('show', input.value.length > 0);
    }

    button.addEventListener('mousedown', function (event) {
      event.preventDefault();
    });

    button.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
      sync();
    });

    input.addEventListener('input', sync);
    input.addEventListener('change', sync);

    parent.appendChild(button);
    sync();
  }

  window.PHSearchClear = { attach: attach };

  document.addEventListener('DOMContentLoaded', function () {
    Array.prototype.forEach.call(document.querySelectorAll('input[type="search"]'), attach);
  });
})();
