document.addEventListener('DOMContentLoaded', () => {
  // DOM elements
  const scanningState = document.getElementById('scanningState');
  const emptyState = document.getElementById('emptyState');
  const filterBar = document.getElementById('filterBar');
  const filterChips = document.getElementById('filterChips');
  const searchInput = document.getElementById('searchInput');
  const fileList = document.getElementById('fileList');
  const fileCountBadge = document.getElementById('fileCount');
  const actionBar = document.getElementById('actionBar');
  const selectAll = document.getElementById('selectAll');
  const selectedCount = document.getElementById('selectedCount');
  const downloadSelected = document.getElementById('downloadSelected');
  const downloadZip = document.getElementById('downloadZip');
  const progressSection = document.getElementById('progressSection');
  const progressLabel = document.getElementById('progressLabel');
  const progressPercent = document.getElementById('progressPercent');
  const progressBar = document.getElementById('progressBar');
  const progressFiles = document.getElementById('progressFiles');
  const progressETA = document.getElementById('progressETA');
  const progressErrors = document.getElementById('progressErrors');
  const refreshBtn = document.getElementById('refreshBtn');

  let allFiles = [];
  let activeFilter = 'all';
  let searchQuery = '';
  let downloadStartTime = null;

  // Start scanning
  scanPage();

  // Refresh button
  refreshBtn.addEventListener('click', () => {
    // Reset state
    allFiles = [];
    activeFilter = 'all';
    searchQuery = '';
    searchInput.value = '';

    // Show scanning spinner
    scanningState.hidden = false;
    emptyState.hidden = true;
    filterBar.hidden = true;
    fileList.hidden = true;
    actionBar.hidden = true;
    progressSection.hidden = true;
    fileCountBadge.textContent = '0 files';

    // Spin the refresh icon
    refreshBtn.classList.add('spinning');

    scanPage().finally(() => {
      refreshBtn.classList.remove('spinning');
    });
  });

  async function scanPage() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) {
        showEmpty();
        return;
      }

      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js']
      });

      const files = results?.[0]?.result;
      if (!files || files.length === 0) {
        showEmpty();
        return;
      }

      allFiles = files;
      showFiles();
    } catch (err) {
      console.error('Scan error:', err);
      showEmpty();
    }
  }

  function showEmpty() {
    scanningState.hidden = true;
    emptyState.hidden = false;
  }

  function showFiles() {
    scanningState.hidden = true;
    filterBar.hidden = false;
    fileList.hidden = false;
    actionBar.hidden = false;

    fileCountBadge.textContent = `${allFiles.length} file${allFiles.length !== 1 ? 's' : ''}`;

    buildFilterChips();
    renderFileList();
  }

  function buildFilterChips() {
    const categories = {};
    allFiles.forEach(f => {
      categories[f.category] = (categories[f.category] || 0) + 1;
    });

    filterChips.innerHTML = '';

    // "All" chip
    const allChip = createChip('all', 'All', allFiles.length);
    filterChips.appendChild(allChip);

    const order = ['image', 'document', 'audio', 'video', 'archive', 'executable', 'other'];
    order.forEach(cat => {
      if (categories[cat]) {
        filterChips.appendChild(createChip(cat, capitalize(cat), categories[cat]));
      }
    });
  }

  function createChip(value, label, count) {
    const chip = document.createElement('button');
    chip.className = `chip${activeFilter === value ? ' active' : ''}`;
    chip.innerHTML = `${label} <span class="chip-count">${count}</span>`;
    chip.addEventListener('click', () => {
      activeFilter = value;
      document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      renderFileList();
    });
    return chip;
  }

  function getFilteredFiles() {
    return allFiles.filter(f => {
      const matchesCategory = activeFilter === 'all' || f.category === activeFilter;
      const matchesSearch = !searchQuery ||
        f.filename.toLowerCase().includes(searchQuery) ||
        f.extension.toLowerCase().includes(searchQuery);
      return matchesCategory && matchesSearch;
    });
  }

  const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg', 'ico', 'tiff', 'tif'];

  function isImageFile(file) {
    return IMAGE_EXTENSIONS.includes(file.extension.toLowerCase());
  }

  function buildThumbnail(file) {
    if (isImageFile(file)) {
      const wrapper = document.createElement('div');
      wrapper.className = 'file-thumb';
      const img = document.createElement('img');
      img.src = file.url;
      img.alt = file.filename;
      img.loading = 'lazy';
      img.onerror = () => {
        // Replace with fallback on load failure
        wrapper.innerHTML = `<div class="thumb-fallback">${file.extension.slice(0, 4)}</div>`;
      };
      wrapper.appendChild(img);
      return wrapper;
    }
    const icon = document.createElement('div');
    icon.className = `file-icon ${file.category}`;
    icon.textContent = file.extension.slice(0, 4);
    return icon;
  }

  function renderFileList() {
    const filtered = getFilteredFiles();
    fileList.innerHTML = '';

    filtered.forEach((file, idx) => {
      const item = document.createElement('div');
      item.className = `file-item${file._selected ? ' selected' : ''}`;
      item.dataset.index = allFiles.indexOf(file);

      // Build checkbox
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = !!file._selected;

      // Build thumbnail or icon
      const visual = buildThumbnail(file);

      // Build info
      const info = document.createElement('div');
      info.className = 'file-info';
      info.innerHTML = `
        <div class="file-name" title="${escapeHtml(file.filename)}">${escapeHtml(file.filename)}</div>
        <div class="file-meta">
          <span class="file-ext">.${file.extension}</span>
          <span class="file-source">${file.source}</span>
        </div>
      `;

      item.appendChild(checkbox);
      item.appendChild(visual);
      item.appendChild(info);

      item.addEventListener('click', (e) => {
        if (e.target === checkbox) return;
        checkbox.checked = !checkbox.checked;
        toggleFile(parseInt(item.dataset.index), checkbox.checked);
        item.classList.toggle('selected', checkbox.checked);
      });

      checkbox.addEventListener('change', () => {
        toggleFile(parseInt(item.dataset.index), checkbox.checked);
        item.classList.toggle('selected', checkbox.checked);
      });

      fileList.appendChild(item);
    });

    updateSelectionUI();
  }

  function toggleFile(index, selected) {
    allFiles[index]._selected = selected;
    updateSelectionUI();
  }

  function updateSelectionUI() {
    const count = allFiles.filter(f => f._selected).length;
    selectedCount.textContent = `${count} selected`;
    downloadSelected.disabled = count === 0;
    downloadZip.disabled = count === 0;

    const filtered = getFilteredFiles();
    const filteredSelected = filtered.filter(f => f._selected).length;
    selectAll.checked = filtered.length > 0 && filteredSelected === filtered.length;
    selectAll.indeterminate = filteredSelected > 0 && filteredSelected < filtered.length;
  }

  // Select all
  selectAll.addEventListener('change', () => {
    const checked = selectAll.checked;
    getFilteredFiles().forEach(f => { f._selected = checked; });
    renderFileList();
  });

  // Search filter
  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value.toLowerCase();
    renderFileList();
  });

  // Download selected individually
  downloadSelected.addEventListener('click', () => {
    const selected = allFiles.filter(f => f._selected);
    if (selected.length === 0) return;
    startDownload(selected, false);
  });

  // Download as ZIP
  downloadZip.addEventListener('click', () => {
    const selected = allFiles.filter(f => f._selected);
    if (selected.length === 0) return;
    startDownload(selected, true);
  });

  function startDownload(files, asZip) {
    downloadStartTime = Date.now();

    // Show progress
    progressSection.hidden = false;
    progressBar.style.width = '0%';
    progressBar.className = 'progress-bar-fill';
    progressLabel.textContent = asZip ? 'Preparing ZIP...' : 'Downloading...';
    progressPercent.textContent = '0%';
    progressFiles.textContent = `0 / ${files.length} files`;
    progressETA.textContent = '';
    progressErrors.hidden = true;

    // Disable buttons during download
    downloadSelected.disabled = true;
    downloadZip.disabled = true;

    const cleanFiles = files.map(f => ({
      url: f.url,
      filename: f.filename,
      extension: f.extension
    }));

    chrome.runtime.sendMessage({
      action: 'downloadFiles',
      files: cleanFiles,
      asZip
    });
  }

  // Listen for progress updates
  chrome.runtime.onMessage.addListener((message) => {
    if (message.action !== 'progressUpdate') return;

    const p = message.progress;
    const percent = p.total > 0 ? Math.round((p.completed / p.total) * 100) : 0;

    progressBar.style.width = `${percent}%`;
    progressPercent.textContent = `${percent}%`;
    progressFiles.textContent = `${p.completed} / ${p.total} files`;

    if (p.currentFile) {
      progressLabel.textContent = truncateFilename(p.currentFile, 35);
    }

    // ETA calculation
    if (p.completed > 0 && downloadStartTime) {
      const elapsed = (Date.now() - downloadStartTime) / 1000;
      const rate = p.completed / elapsed;
      const remaining = (p.total - p.completed) / rate;
      progressETA.textContent = remaining > 0 ? formatETA(remaining) : '';
    }

    // Errors
    if (p.errors && p.errors.length > 0) {
      progressErrors.hidden = false;
      progressErrors.innerHTML = p.errors
        .map(e => `<div>${escapeHtml(e.filename)}: ${escapeHtml(e.error)}</div>`)
        .join('');
    }

    // Complete states
    if (p.status === 'complete') {
      progressBar.className = 'progress-bar-fill complete';
      progressBar.style.width = '100%';
      progressPercent.textContent = '100%';
      progressLabel.textContent = 'Download complete!';
      progressETA.textContent = '';
      if (p.failed > 0) {
        progressLabel.textContent = `Done (${p.failed} failed)`;
      }
      updateSelectionUI();
    } else if (p.status === 'error') {
      progressBar.className = 'progress-bar-fill error';
      progressLabel.textContent = 'Download failed';
      updateSelectionUI();
    } else if (p.status === 'cancelled') {
      progressLabel.textContent = 'Cancelled';
      updateSelectionUI();
    } else if (p.status === 'zipping') {
      progressLabel.textContent = 'Creating ZIP archive...';
      progressBar.style.width = '90%';
    }
  });

  // Helpers
  function capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function truncateFilename(name, max) {
    if (name.length <= max) return name;
    const ext = name.lastIndexOf('.');
    if (ext > 0 && name.length - ext < 8) {
      const extPart = name.slice(ext);
      const namePart = name.slice(0, max - extPart.length - 3);
      return namePart + '...' + extPart;
    }
    return name.slice(0, max - 3) + '...';
  }

  function formatETA(seconds) {
    if (seconds < 60) return `~${Math.ceil(seconds)}s left`;
    const mins = Math.floor(seconds / 60);
    const secs = Math.ceil(seconds % 60);
    return `~${mins}m ${secs}s left`;
  }
});
