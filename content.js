(() => {
  const DOWNLOADABLE_EXTENSIONS = [
    // Audio
    'mp3', 'wav', 'flac', 'aac', 'ogg', 'wma', 'm4a',
    // Video
    'mp4', 'avi', 'mkv', 'mov', 'wmv', 'flv', 'webm', 'm4v',
    // Documents
    'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'rtf', 'odt', 'ods',
    // Images
    'jpg', 'jpeg', 'png', 'gif', 'bmp', 'svg', 'webp', 'ico', 'tiff', 'tif',
    // Archives
    'zip', 'rar', '7z', 'tar', 'gz', 'bz2',
    // Executables / Installers
    'exe', 'msi', 'dmg', 'deb', 'rpm', 'apk',
    // Other
    'iso', 'torrent', 'epub', 'mobi'
  ];

  const EXT_REGEX = new RegExp(
    `\\.(${DOWNLOADABLE_EXTENSIONS.join('|')})(\\?[^"'\\s]*)?$`,
    'i'
  );

  const CATEGORY_MAP = {
    audio: ['mp3', 'wav', 'flac', 'aac', 'ogg', 'wma', 'm4a'],
    video: ['mp4', 'avi', 'mkv', 'mov', 'wmv', 'flv', 'webm', 'm4v'],
    document: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'rtf', 'odt', 'ods', 'epub', 'mobi'],
    image: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'svg', 'webp', 'ico', 'tiff', 'tif'],
    archive: ['zip', 'rar', '7z', 'tar', 'gz', 'bz2'],
    executable: ['exe', 'msi', 'dmg', 'deb', 'rpm', 'apk'],
    other: ['iso', 'torrent']
  };

  function getCategory(ext) {
    ext = ext.toLowerCase();
    for (const [category, extensions] of Object.entries(CATEGORY_MAP)) {
      if (extensions.includes(ext)) return category;
    }
    return 'other';
  }

  function getFilename(url) {
    try {
      const pathname = new URL(url).pathname;
      const segments = pathname.split('/');
      const last = segments[segments.length - 1];
      return decodeURIComponent(last) || url;
    } catch {
      return url;
    }
  }

  function getExtension(url) {
    const match = url.match(/\.([a-zA-Z0-9]+)(\?.*)?$/);
    return match ? match[1].toLowerCase() : '';
  }

  function scanPage() {
    const urls = new Set();
    const files = [];

    // Scan all <a> tags
    document.querySelectorAll('a[href]').forEach(a => {
      const href = a.href;
      if (href && EXT_REGEX.test(href) && !urls.has(href)) {
        urls.add(href);
        const ext = getExtension(href);
        files.push({
          url: href,
          filename: getFilename(href),
          extension: ext,
          category: getCategory(ext),
          source: 'link'
        });
      }
    });

    // Scan <img> tags for full-res images
    document.querySelectorAll('img[src]').forEach(img => {
      const src = img.src;
      if (src && !urls.has(src) && !src.startsWith('data:')) {
        const ext = getExtension(src);
        if (['jpg', 'jpeg', 'png', 'gif', 'bmp', 'svg', 'webp', 'tiff', 'tif'].includes(ext)) {
          urls.add(src);
          files.push({
            url: src,
            filename: getFilename(src),
            extension: ext,
            category: 'image',
            source: 'image'
          });
        }
      }
    });

    // Scan <video> and <source> tags
    document.querySelectorAll('video[src], video source[src]').forEach(el => {
      const src = el.src;
      if (src && !urls.has(src)) {
        const ext = getExtension(src);
        if (ext) {
          urls.add(src);
          files.push({
            url: src,
            filename: getFilename(src),
            extension: ext,
            category: getCategory(ext),
            source: 'video'
          });
        }
      }
    });

    // Scan <audio> and <source> tags
    document.querySelectorAll('audio[src], audio source[src]').forEach(el => {
      const src = el.src;
      if (src && !urls.has(src)) {
        const ext = getExtension(src);
        if (ext) {
          urls.add(src);
          files.push({
            url: src,
            filename: getFilename(src),
            extension: ext,
            category: getCategory(ext),
            source: 'audio'
          });
        }
      }
    });

    // Scan <embed> and <object> tags
    document.querySelectorAll('embed[src], object[data]').forEach(el => {
      const src = el.src || el.data;
      if (src && !urls.has(src)) {
        const ext = getExtension(src);
        if (ext && DOWNLOADABLE_EXTENSIONS.includes(ext)) {
          urls.add(src);
          files.push({
            url: src,
            filename: getFilename(src),
            extension: ext,
            category: getCategory(ext),
            source: 'embed'
          });
        }
      }
    });

    return files;
  }

  return scanPage();
})();
