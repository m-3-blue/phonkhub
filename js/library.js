/* Library: playlists, shared playlists, discover, live refresh */
(function () {
  'use strict';

  var state = {
    currentId: null,
    revision: null,
    currentData: null,
    playlists: [],
    saved: [],
  };

  var currentUser = null;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function api(path, options) {
    return fetch(path, Object.assign({ credentials: 'include' }, options || {}));
  }

  function currentTab() {
    var path = window.location.pathname.replace(/\/+$/, '');
    return path === '/library/discover' ? 'discover' : 'library';
  }

  function discoverQuery() {
    var input = document.getElementById('discoverSearch');
    return input ? input.value.trim() : '';
  }

  function ownerLabel(p) {
    var name = p.owner_display_name || p.owner_username || 'unknown';
    return 'by <a href="/@' + encodeURIComponent(p.owner_username) + '">@' + esc(p.owner_username) + '</a>';
  }

  function badge(isPublic) {
    return isPublic
      ? '<span class="playlist-badge public">Public</span>'
      : '<span class="playlist-badge private">Private</span>';
  }

  function toast(message) {
    var el = document.createElement('div');
    el.textContent = message;
    el.style.cssText = 'position:fixed;left:50%;bottom:2rem;transform:translateX(-50%);z-index:9999;' +
      'background:#1a1a1a;border:1px solid #ff9900;color:#f0ece4;padding:0.7rem 1.1rem;' +
      'font-family:Barlow Condensed,sans-serif;font-size:0.8rem;letter-spacing:0.06em;text-transform:uppercase;';
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 2200);
  }

  // ---------- HEADER ----------
  async function initHeader() {
    var actions = document.getElementById('headerActions');
    if (!actions) return;

    try {
      var res = await api('/api/auth?action=me');
      var data = await res.json();
      currentUser = data.user || null;
    } catch (err) {
      currentUser = null;
    }

    if (currentUser) {
      var userChip = document.createElement('a');
      userChip.className = 'action-chip';
      userChip.href = '/@' + currentUser.username;
      userChip.textContent = currentUser.display_name || currentUser.username;

      var logout = document.createElement('a');
      logout.className = 'action-chip accent';
      logout.href = '#';
      logout.textContent = 'Log Out';
      logout.addEventListener('click', async function (e) {
        e.preventDefault();
        await api('/api/auth?action=logout', { method: 'POST' });
        window.location.href = '/';
      });

      actions.appendChild(userChip);
      actions.appendChild(logout);
    } else {
      var login = document.createElement('a');
      login.className = 'action-chip';
      login.href = '/login';
      login.textContent = 'Log In';

      var signup = document.createElement('a');
      signup.className = 'action-chip accent';
      signup.href = '/signup';
      signup.textContent = 'Sign Up';

      actions.appendChild(login);
      actions.appendChild(signup);
    }
  }

  // ---------- SIDEBAR ----------
  function playlistItemHtml(p) {
    var badges = badge(Number(p.is_public) === 1);
    var removeLabel = Number(p.is_owner) === 1 ? 'Delete playlist' : 'Remove from library';
    var removeIcon = Number(p.is_owner) === 1
      ? '<svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>'
      : '<svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"></path></svg>';

    return '<button class="playlist-item" data-id="' + p.id + '" data-owner="' + (Number(p.is_owner) === 1 ? '1' : '0') + '">' +
      '<span class="playlist-item-main">' +
        '<span class="playlist-item-name">' + esc(p.name) + '</span>' +
        '<span class="playlist-item-owner">' + ownerLabel(p) + '</span>' +
      '</span>' +
      '<span class="playlist-item-side">' +
        badges +
        '<span class="playlist-count">' + (p.track_count || 0) + '</span>' +
        '<span class="icon-btn" data-action="' + (Number(p.is_owner) === 1 ? 'delete' : 'unsave') + '" data-id="' + p.id + '" title="' + removeLabel + '">' + removeIcon + '</span>' +
      '</span>' +
    '</button>';
  }

  function renderList(containerId, rows, emptyMessage) {
    var container = document.getElementById(containerId);
    if (!container) return;

    if (!rows || rows.length === 0) {
      container.innerHTML = '<div class="sidebar-muted">' + esc(emptyMessage) + '</div>';
      return;
    }

    container.innerHTML = rows.map(playlistItemHtml).join('');

    Array.prototype.forEach.call(container.querySelectorAll('[data-action]'), function (btn) {
      btn.addEventListener('click', function (event) {
        event.stopPropagation();
        var id = parseInt(btn.getAttribute('data-id'), 10);
        var action = btn.getAttribute('data-action');
        if (action === 'delete') deletePlaylist(id);
        if (action === 'unsave') unsavePlaylist(id);
      });
    });

    Array.prototype.forEach.call(container.querySelectorAll('.playlist-item'), function (btn) {
      btn.addEventListener('click', function () {
        if (currentTab() === 'discover') setTab('library', true);
        viewPlaylist(parseInt(btn.getAttribute('data-id'), 10));
      });
    });
  }

  async function loadLists(selectId, autoSelect) {
    if (!currentUser) return;
    if (autoSelect === undefined) autoSelect = currentTab() === 'library';

    try {
      var res = await api('/api/playlists?action=list');
      if (!res.ok) return;
      var data = await res.json();

      state.playlists = data.playlists || [];
      state.saved = data.savedPlaylists || [];

      renderList('playlistList', state.playlists, 'No playlists yet.');
      renderList('savedList', state.saved, 'No saved playlists yet.');

      var ids = state.playlists.concat(state.saved).map(function (p) { return Number(p.id); });

      if (selectId) {
        viewPlaylist(selectId);
      } else if (state.currentId && ids.indexOf(Number(state.currentId)) === -1) {
        state.currentId = null;
        state.revision = null;
        document.getElementById('libraryContent').innerHTML = '<div class="empty-state">Select a playlist to view its tracks</div>';
      } else if (autoSelect !== false && !state.currentId && ids.length) {
        viewPlaylist(ids[0]);
      }
    } catch (err) {
      console.error(err);
    }
  }

  function markActive(id) {
    Array.prototype.forEach.call(document.querySelectorAll('.playlist-item'), function (el) {
      el.classList.toggle('active', Number(el.getAttribute('data-id')) === Number(id));
    });
  }

  // ---------- TABS ----------
  function setTab(tab, push) {
    var isDiscover = tab === 'discover';

    Array.prototype.forEach.call(document.querySelectorAll('.library-tab'), function (el) {
      var active = el.getAttribute('data-tab') === tab;
      el.classList.toggle('active', active);
      el.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    var libraryContent = document.getElementById('libraryContent');
    var discoverContent = document.getElementById('discoverContent');
    if (libraryContent) libraryContent.hidden = isDiscover;
    if (discoverContent) discoverContent.hidden = !isDiscover;

    document.title = isDiscover ? 'Discover Playlists — PhonkHub' : 'My Library — PhonkHub';
    document.body.classList.toggle('library-discover-mode', isDiscover);

    if (push) {
      var target = isDiscover ? '/library/discover' : '/library';
      if (window.location.pathname !== target) {
        window.history.pushState({ tab: tab }, '', target);
      }
    }

    if (isDiscover) loadDiscover(discoverQuery());
  }

  function setupTabs() {
    Array.prototype.forEach.call(document.querySelectorAll('.library-tab'), function (tab) {
      tab.addEventListener('click', function (event) {
        event.preventDefault();
        var target = tab.getAttribute('data-tab');
        setTab(target, true);
        if (target === 'library' && currentUser && !state.currentId) loadLists();
      });
    });

    window.addEventListener('popstate', function () {
      var tab = currentTab();
      setTab(tab, false);
      if (tab === 'library' && currentUser && !state.currentId) loadLists();
    });
  }

  // ---------- PLAYLIST VIEW ----------
  async function viewPlaylist(id) {
    markActive(id);
    var main = document.getElementById('libraryContent');
    main.innerHTML = '<div class="empty-state">Loading tracks...</div>';

    try {
      var res = await api('/api/playlists?action=view&id=' + encodeURIComponent(id));
      var data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load playlist');

      state.currentId = Number(id);
      state.currentData = data;
      state.revision = data.revision;
      renderPlaylist(data);
    } catch (err) {
      main.innerHTML = '<div class="empty-state">' + esc(err.message) + '</div>';
    }
  }

  function actionButtons(data) {
    var p = data.playlist;
    var html = '';

    if (data.is_owner) {
      html += '<button class="playlist-action" data-action="toggle-public">' +
        (Number(p.is_public) === 1 ? 'Make Private' : 'Make Public') + '</button>';
    }

    if (Number(p.is_public) === 1) {
      html += '<button class="playlist-action" data-action="copy">Share</button>';
    } else {
      html += '<button class="playlist-action" data-action="copy" disabled title="Make this playlist public to share it">Share</button>';
    }

    if (data.is_owner) {
      html += '<button class="playlist-action" data-action="delete">Delete</button>';
    } else if (data.is_saved) {
      html += '<button class="playlist-action" data-action="unsave">Remove from Library</button>';
    } else if (currentUser) {
      html += '<button class="playlist-action accent" data-action="save">Save to Library</button>';
    } else {
      html += '<a class="playlist-action accent" href="/login">Log in to save</a>';
    }

    return html;
  }

  function renderPlaylist(data) {
    var main = document.getElementById('libraryContent');
    var p = data.playlist;
    var tracks = data.tracks || [];
    var ownerName = p.owner.display_name || p.owner.username;
    var ownerHref = '/@' + encodeURIComponent(p.owner.username);

    var html = '<div class="playlist-header">' +
      '<div class="playlist-header-top">' +
        '<div>' +
          '<div class="playlist-title">' + esc(p.name) + '</div>' +
          '<div class="playlist-owner">by <a href="' + ownerHref + '">' + esc(ownerName) + '</a>' +
            ' · ' + tracks.length + ' track' + (tracks.length === 1 ? '' : 's') +
            ' · ' + (Number(p.is_public) === 1 ? 'Public' : 'Private') + '</div>' +
        '</div>' +
        '<div class="playlist-actions">' + actionButtons(data) + '</div>' +
      '</div>' +
    '</div>';

    if (data.is_editable) {
      html += '<div class="add-track-box">' +
        '<input id="addTrackSearch" class="add-track-search" type="search" placeholder="Search tracks to add..." autocomplete="off" />' +
        '<div id="addTrackResults" class="add-track-results"></div>' +
      '</div>';
    }

    if (tracks.length === 0) {
      html += '<div class="empty-state">This playlist is empty.' +
        (data.is_editable ? ' Search above to add a track.' : '') + '</div>';
    } else {
      html += '<div class="track-grid">' + tracks.map(function (t) {
        var addedBy = t.added_by_username
          ? 'Added by <a href="/@' + encodeURIComponent(t.added_by_username) + '">@' + esc(t.added_by_username) + '</a>'
          : 'Added by unknown';

        return '<div class="track-card-wrap" data-track-id="' + t.id + '">' +
          '<a class="track-card" href="/track/' + encodeURIComponent(t.youtube_id) + '">' +
            '<div class="thumb-wrap"><img loading="lazy" src="https://i.ytimg.com/vi/' + encodeURIComponent(t.youtube_id) + '/hqdefault.jpg" alt="' + esc(t.title) + '"></div>' +
            '<div class="track-header">' +
              '<span class="card-rank">' + t.position + '</span>' +
              '<div class="track-meta">' +
                '<div class="card-title">' + esc(t.title) + '</div>' +
                '<div class="card-artist">' + esc(t.artist) + '</div>' +
              '</div>' +
            '</div>' +
          '</a>' +
          '<div class="card-footer">' +
            '<span class="added-by">' + addedBy + '</span>' +
            (t.can_remove ? '<button class="remove-track-btn" data-remove="' + t.id + '">Remove</button>' : '') +
          '</div>' +
        '</div>';
      }).join('') + '</div>';
    }

    main.innerHTML = html;

    Array.prototype.forEach.call(main.querySelectorAll('[data-remove]'), function (btn) {
      btn.addEventListener('click', function () {
        removeTrack(parseInt(btn.getAttribute('data-remove'), 10));
      });
    });

    Array.prototype.forEach.call(main.querySelectorAll('[data-action]'), function (btn) {
      btn.addEventListener('click', function () {
        var action = btn.getAttribute('data-action');
        if (action === 'toggle-public') togglePublic();
        if (action === 'copy') copyShare();
        if (action === 'delete') deletePlaylist(state.currentId);
        if (action === 'unsave') unsavePlaylist(state.currentId);
        if (action === 'save') savePlaylist(state.currentId);
      });
    });

    var addInput = document.getElementById('addTrackSearch');
    if (addInput) {
      setupAddTrackSearch(addInput);
      if (window.PHSearchClear) window.PHSearchClear.attach(addInput);
    }
  }

  // ---------- ADD TRACK SEARCH ----------
  var addSearchTimer = null;
  var addSearchController = null;

  function setupAddTrackSearch(input) {
    var results = document.getElementById('addTrackResults');
    if (!results) return;

    input.addEventListener('input', function () {
      clearTimeout(addSearchTimer);
      var q = input.value.trim();

      if (q.length < 2) {
        results.classList.remove('open');
        results.innerHTML = '';
        return;
      }

      addSearchTimer = setTimeout(function () {
        if (addSearchController) addSearchController.abort();
        addSearchController = new AbortController();

        fetch('/api/search?type=tracks&q=' + encodeURIComponent(q), { signal: addSearchController.signal })
          .then(function (res) { return res.ok ? res.json() : null; })
          .then(function (data) {
            if (!data || input.value.trim() !== q) return;
            var existingIds = (state.currentData && state.currentData.tracks ? state.currentData.tracks : []).map(function (t) {
              return Number(t.id);
            });
            var tracks = (data.tracks || []).filter(function (t) {
              return existingIds.indexOf(Number(t.id)) === -1;
            });

            if (tracks.length === 0) {
              results.innerHTML = '<div class="sidebar-muted" style="padding:0.8rem;">No tracks found</div>';
            } else {
              results.innerHTML = tracks.map(function (t) {
                return '<button class="add-track-result" data-add-track="' + t.id + '">' +
                  '<strong>' + esc(t.title) + '</strong>' +
                  '<span>' + esc(t.artist) + '</span>' +
                '</button>';
              }).join('');
            }

            results.classList.add('open');

            Array.prototype.forEach.call(results.querySelectorAll('[data-add-track]'), function (btn) {
              btn.addEventListener('click', async function () {
                var trackId = parseInt(btn.getAttribute('data-add-track'), 10);
                var ok = await toggleTrack(state.currentId, trackId);
                if (ok) {
                  input.value = '';
                  results.classList.remove('open');
                  results.innerHTML = '';
                  await refreshCurrent(true);
                  loadLists(state.currentId);
                }
              });
            });
          })
          .catch(function (err) {
            if (err && err.name === 'AbortError') return;
          });
      }, 250);
    });

    document.addEventListener('click', function (event) {
      if (!input.parentElement.contains(event.target)) {
        results.classList.remove('open');
      }
    });
  }

  // ---------- ACTIONS ----------
  async function toggleTrack(playlistId, trackId) {
    try {
      var res = await api('/api/playlists?action=toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playlist_id: playlistId, track_id: trackId }),
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) {
        alert(data.error || 'Could not update playlist');
        return false;
      }
      return true;
    } catch (err) {
      alert('Could not update playlist');
      return false;
    }
  }

  async function removeTrack(trackId) {
    if (!state.currentId) return;
    var ok = await toggleTrack(state.currentId, trackId);
    if (ok) {
      await refreshCurrent(true);
      loadLists(state.currentId);
    }
  }

  async function togglePublic() {
    if (!state.currentData) return;
    var p = state.currentData.playlist;
    var next = Number(p.is_public) === 1 ? 0 : 1;

    try {
      var res = await api('/api/playlists?action=toggle-public', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: p.id, is_public: next }),
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) throw new Error(data.error || 'Could not update playlist');

      toast(next ? 'Playlist is now public' : 'Playlist is now private');
      await viewPlaylist(p.id);
      loadLists();
      loadDiscover(discoverQuery());
    } catch (err) {
      alert(err.message);
    }
  }

  async function copyShare() {
    if (!state.currentId) return;
    var url = window.location.origin + '/playlist/' + state.currentId;

    try {
      await navigator.clipboard.writeText(url);
      toast('Share link copied');
    } catch (err) {
      window.prompt('Copy this playlist link:', url);
    }
  }

  async function deletePlaylist(id) {
    if (!id) return;
    if (!confirm('Delete this playlist? Tracks saved inside it will be removed.')) return;

    try {
      var res = await api('/api/playlists?action=delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: id }),
      });
      if (!res.ok) throw new Error('Failed to delete');

      if (Number(state.currentId) === Number(id)) {
        state.currentId = null;
        state.revision = null;
        document.getElementById('libraryContent').innerHTML = '<div class="empty-state">Select a playlist to view its tracks</div>';
      }
      loadLists();
      loadDiscover(discoverQuery());
    } catch (err) {
      alert('Error deleting playlist');
    }
  }

  async function unsavePlaylist(id) {
    if (!id) return;
    if (!confirm('Remove this playlist from your library?')) return;

    try {
      var res = await api('/api/playlists?action=unsave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: id }),
      });
      if (!res.ok) throw new Error('Failed to remove');

      if (Number(state.currentId) === Number(id)) {
        state.currentId = null;
        state.revision = null;
        document.getElementById('libraryContent').innerHTML = '<div class="empty-state">Select a playlist to view its tracks</div>';
      }
      loadLists();
      loadDiscover(discoverQuery());
    } catch (err) {
      alert('Error removing playlist');
    }
  }

  async function savePlaylist(id) {
    if (!currentUser) {
      window.location.href = '/login';
      return;
    }
    if (!id) return;

    try {
      var res = await api('/api/playlists?action=save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: id }),
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) throw new Error(data.error || 'Could not save playlist');

      toast('Playlist saved to your library');
      await loadLists();
      if (currentTab() === 'library' && Number(state.currentId) === Number(id)) {
        await viewPlaylist(id);
      }
      loadDiscover(discoverQuery());
    } catch (err) {
      alert(err.message);
    }
  }

  // ---------- DISCOVER ----------
  async function loadDiscover(q) {
    var container = document.getElementById('discoverGrid');
    if (!container) return;

    try {
      var res = await api('/api/playlists?action=public&q=' + encodeURIComponent(q || ''));
      var data = await res.json();
      var rows = data.playlists || [];

      if (!res.ok) throw new Error('Could not load public playlists');

      if (rows.length === 0) {
        container.innerHTML = '<div class="empty-state">' +
          (q ? 'No public playlists match “' + esc(q) + '”.' : 'No public playlists yet.') +
        '</div>';
        return;
      }

      container.innerHTML = rows.map(function (p) {
        var isOwner = Number(p.is_owner) === 1;
        var isSaved = Number(p.is_saved) === 1;
        var count = Number(p.track_count) || 0;
        var button = '';

        if (isOwner) {
          button = '<span class="playlist-badge public">Yours</span>';
        } else if (isSaved) {
          button = '<button class="discover-save saved" data-discover="unsave" data-id="' + p.id + '">Saved</button>';
        } else if (currentUser) {
          button = '<button class="discover-save" data-discover="save" data-id="' + p.id + '">Add to Library</button>';
        } else {
          button = '<a class="discover-save" href="/login" style="text-decoration:none;">Log in to save</a>';
        }

        return '<div class="discover-card" data-playlist-id="' + p.id + '" role="link" tabindex="0">' +
          '<div>' +
            '<a class="discover-card-name" href="/playlist/' + p.id + '">' + esc(p.name) + '</a>' +
            '<div class="discover-card-owner">' + ownerLabel(p) + '</div>' +
            '<div class="discover-card-meta">' + count + ' track' + (count === 1 ? '' : 's') + ' · Public</div>' +
          '</div>' +
          '<div class="discover-card-footer">' + button + '</div>' +
        '</div>';
      }).join('');

      Array.prototype.forEach.call(container.querySelectorAll('[data-discover]'), function (btn) {
        btn.addEventListener('click', async function () {
          var id = parseInt(btn.getAttribute('data-id'), 10);
          if (btn.getAttribute('data-discover') === 'save') {
            await savePlaylist(id);
          } else {
            await unsavePlaylist(id);
          }
        });
      });

      function openCard(card) {
        var id = card.getAttribute('data-playlist-id');
        if (id) window.location.href = '/playlist/' + id;
      }

      Array.prototype.forEach.call(container.querySelectorAll('.discover-card'), function (card) {
        card.addEventListener('click', function (event) {
          if (event.target.closest('a, button, [data-discover]')) return;
          openCard(card);
        });

        card.addEventListener('keydown', function (event) {
          if (event.target !== card) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openCard(card);
          }
        });
      });
    } catch (err) {
      container.innerHTML = '<div class="empty-state">Could not load public playlists.</div>';
    }
  }

  // ---------- LIVE REFRESH (on focus) ----------
  async function refreshCurrent(force) {
    if (!state.currentId) return;

    try {
      var res = await api('/api/playlists?action=view&id=' + state.currentId);
      if (res.status === 403 || res.status === 404) {
        toast(res.status === 403 ? 'This playlist is no longer public' : 'This playlist was deleted');
        state.currentId = null;
        state.currentData = null;
        state.revision = null;
        await loadLists();
        return;
      }
      if (!res.ok) return;
      var data = await res.json();

      if (force || data.revision !== state.revision) {
        state.revision = data.revision;
        state.currentData = data;
        renderPlaylist(data);
      }
    } catch (err) {}
  }

  var focusBusy = false;
  async function onFocus() {
    if (focusBusy) return;

    var tab = currentTab();
    if (!currentUser && tab !== 'discover') return;

    focusBusy = true;
    try {
      if (tab === 'discover') {
        if (currentUser) await loadLists(null, false);
        await loadDiscover(discoverQuery());
      } else {
        await loadLists();
        await refreshCurrent();
      }
    } finally {
      focusBusy = false;
    }
  }

  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) onFocus();
  });

  // ---------- CREATE ----------
  function setupCreate() {
    var btn = document.getElementById('createPlaylistBtn');
    if (!btn) return;

    btn.addEventListener('click', async function () {
      if (!currentUser) {
        window.location.href = '/login';
        return;
      }

      var name = prompt('Enter a name for your new playlist:');
      if (!name || !name.trim()) return;

      var makePublic = confirm('Make this playlist public?\n\nOK = public (anyone with the link can view and save it)\nCancel = private');

      try {
        var res = await api('/api/playlists?action=create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: name.trim(), is_public: makePublic ? 1 : 0 }),
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) throw new Error(data.error || 'Failed to create');

        setTab('library', true);
        await loadLists(data.id);
        loadDiscover(discoverQuery());
      } catch (err) {
        alert(err.message);
      }
    });
  }

  function setupDiscoverSearch() {
    var input = document.getElementById('discoverSearch');
    if (!input) return;

    if (window.PHSearchClear) window.PHSearchClear.attach(input);

    var timer = null;
    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        loadDiscover(input.value.trim());
      }, 250);
    });
  }

  // ---------- BOOT ----------
  (async function boot() {
    await initHeader();
    setupCreate();
    setupTabs();
    setupDiscoverSearch();

    var tab = currentTab();

    if (!currentUser) {
      var main = document.getElementById('libraryContent');
      if (main) main.innerHTML = '<div class="empty-state">Log in to view your library</div>';
      var createBtn = document.getElementById('createPlaylistBtn');
      if (createBtn) createBtn.style.display = 'none';

      var playlistList = document.getElementById('playlistList');
      if (playlistList) playlistList.innerHTML = '<div class="sidebar-muted">Log in to see your playlists.</div>';
      var savedList = document.getElementById('savedList');
      if (savedList) savedList.innerHTML = '<div class="sidebar-muted">Log in to see saved playlists.</div>';

      setTab(tab, false);
      return;
    }

    await loadLists(tab === 'library' ? undefined : null, tab === 'library');
    setTab(tab, false);
  })();
})();
