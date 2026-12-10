/* Shared header search: tracks + forums */
(function () {
  'use strict';

  var DEBOUNCE_MS = 250;
  var MIN_QUERY = 2;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function resultLink(href, title, meta, snippet) {
    return '<a class="ph-search-result" href="' + esc(href) + '">' +
      '<div class="ph-search-title">' + esc(title) + '</div>' +
      (meta ? '<div class="ph-search-meta">' + esc(meta) + '</div>' : '') +
      (snippet ? '<div class="ph-search-snippet">' + esc(snippet) + '</div>' : '') +
      '</a>';
  }

  function init(input) {
    var scope = input.getAttribute('data-search-scope') || 'tracks';
    var box = input.closest('.search-box');
    if (!box) return;

    var results = document.createElement('div');
    results.className = 'ph-search-results';
    results.setAttribute('role', 'listbox');
    box.appendChild(results);

    input.setAttribute('autocomplete', 'off');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');

    var timer = null;
    var controller = null;
    var active = -1;
    var query = '';

    function items() {
      return Array.prototype.slice.call(results.querySelectorAll('.ph-search-result'));
    }

    function close() {
      results.classList.remove('open');
      input.setAttribute('aria-expanded', 'false');
      active = -1;
    }

    function setActive(index) {
      var list = items();
      if (!list.length) return;
      if (index < 0) index = list.length - 1;
      if (index >= list.length) index = 0;
      list.forEach(function (el) { el.classList.remove('active'); });
      active = index;
      list[active].classList.add('active');
      list[active].scrollIntoView({ block: 'nearest' });
    }

    function render(data) {
      var rows = [];

      if (scope === 'forum') {
        var threads = data.threads || [];
        if (threads.length) {
          rows.push('<div class="ph-search-group">Forums</div>');
          rows.push(threads.map(function (t) {
            var meta = t.category_name + ' · ' + t.reply_count + ' repl' + (t.reply_count === 1 ? 'y' : 'ies');
            return resultLink('/forums/thread-' + t.id, t.title, meta, t.snippet);
          }).join(''));
        }
      } else {
        var tracks = data.tracks || [];
        if (tracks.length) {
          rows.push('<div class="ph-search-group">Tracks</div>');
          rows.push(tracks.map(function (t) {
            return resultLink('/track/' + t.youtube_id, t.title, t.artist);
          }).join(''));
        }
      }

      if (!rows.length) {
        results.innerHTML = '<div class="ph-search-empty">No results for “' + esc(query) + '”</div>';
      } else {
        results.innerHTML = rows.join('') +
          '<div class="ph-search-hint">Enter to open · Esc to close</div>';
      }

      active = -1;
      results.classList.add('open');
      input.setAttribute('aria-expanded', 'true');
    }

    function run() {
      query = input.value.trim();

      if (query.length < MIN_QUERY) {
        close();
        results.innerHTML = '';
        return;
      }

      if (controller) controller.abort();
      controller = new AbortController();

      var url = '/api/search?type=' + encodeURIComponent(scope) +
        '&q=' + encodeURIComponent(query);

      fetch(url, { signal: controller.signal })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (data) {
          if (!data || input.value.trim() !== query) return;
          render(data);
        })
        .catch(function (err) {
          if (err && err.name === 'AbortError') return;
        });
    }

    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(run, DEBOUNCE_MS);
    });

    input.addEventListener('focus', function () {
      if (input.value.trim().length >= MIN_QUERY && results.innerHTML) {
        results.classList.add('open');
        input.setAttribute('aria-expanded', 'true');
      }
    });

    input.addEventListener('keydown', function (event) {
      var list = items();

      if (event.key === 'ArrowDown') {
        if (!list.length) return;
        event.preventDefault();
        setActive(active + 1);
        return;
      }

      if (event.key === 'ArrowUp') {
        if (!list.length) return;
        event.preventDefault();
        setActive(active - 1);
        return;
      }

      if (event.key === 'Enter') {
        if (!list.length) return;
        event.preventDefault();
        var target = list[active >= 0 ? active : 0];
        if (target) window.location.href = target.getAttribute('href');
        return;
      }

      if (event.key === 'Escape') {
        close();
        input.blur();
      }
    });

    document.addEventListener('click', function (event) {
      if (!box.contains(event.target)) close();
    });
  }

  function boot() {
    var inputs = document.querySelectorAll('input[data-search-scope]');
    Array.prototype.forEach.call(inputs, init);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
