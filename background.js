const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 1500;
const MAX_CONCURRENT = 4;

// Track active download jobs
const jobs = new Map();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'downloadFiles') {
    handleDownloadFiles(message.files, message.asZip, sender);
    sendResponse({ started: true });
  } else if (message.action === 'getProgress') {
    const job = jobs.get(message.jobId);
    sendResponse(job ? { ...job } : null);
  } else if (message.action === 'cancelJob') {
    const job = jobs.get(message.jobId);
    if (job) job.cancelled = true;
    sendResponse({ cancelled: true });
  }
  return true;
});

async function handleDownloadFiles(files, asZip, sender) {
  const jobId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  const job = {
    id: jobId,
    total: files.length,
    completed: 0,
    failed: 0,
    currentFile: '',
    bytesLoaded: 0,
    bytesTotal: 0,
    status: 'downloading',
    cancelled: false,
    errors: []
  };
  jobs.set(jobId, job);

  // Notify popup about the job
  broadcastProgress(jobId);

  if (asZip) {
    await downloadAsZip(files, job, jobId);
  } else {
    await downloadIndividually(files, job, jobId);
  }

  jobs.delete(jobId);
}

async function downloadIndividually(files, job, jobId) {
  const queue = [...files];
  const active = [];

  while (queue.length > 0 || active.length > 0) {
    if (job.cancelled) {
      job.status = 'cancelled';
      broadcastProgress(jobId);
      return;
    }

    while (active.length < MAX_CONCURRENT && queue.length > 0) {
      const file = queue.shift();
      const promise = downloadSingleFile(file, job, jobId).then(() => {
        active.splice(active.indexOf(promise), 1);
      });
      active.push(promise);
    }

    if (active.length > 0) {
      await Promise.race(active);
    }
  }

  job.status = 'complete';
  broadcastProgress(jobId);
}

async function downloadSingleFile(file, job, jobId) {
  job.currentFile = file.filename;
  broadcastProgress(jobId);

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      await new Promise((resolve, reject) => {
        chrome.downloads.download({ url: file.url, conflictAction: 'uniquify' }, (downloadId) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(downloadId);
          }
        });
      });
      job.completed++;
      broadcastProgress(jobId);
      return;
    } catch (err) {
      if (attempt < MAX_RETRIES) {
        await sleep(RETRY_DELAY_MS * (attempt + 1));
      } else {
        job.failed++;
        job.errors.push({ filename: file.filename, error: err.message });
        broadcastProgress(jobId);
      }
    }
  }
}

async function downloadAsZip(files, job, jobId) {
  job.status = 'fetching';
  broadcastProgress(jobId);

  const fetchedFiles = [];
  let totalBytes = 0;

  // Fetch files with concurrency limit
  const queue = [...files];
  const active = [];

  while (queue.length > 0 || active.length > 0) {
    if (job.cancelled) {
      job.status = 'cancelled';
      broadcastProgress(jobId);
      return;
    }

    while (active.length < MAX_CONCURRENT && queue.length > 0) {
      const file = queue.shift();
      const promise = fetchFileForZip(file, job, jobId).then(result => {
        if (result) {
          fetchedFiles.push(result);
          totalBytes += result.data.byteLength;
        }
        active.splice(active.indexOf(promise), 1);
      });
      active.push(promise);
    }

    if (active.length > 0) {
      await Promise.race(active);
    }
  }

  if (fetchedFiles.length === 0) {
    job.status = 'error';
    job.errors.push({ filename: 'ZIP', error: 'No files could be fetched' });
    broadcastProgress(jobId);
    return;
  }

  // Build ZIP
  job.status = 'zipping';
  job.currentFile = 'Creating ZIP archive...';
  broadcastProgress(jobId);

  try {
    const zipBlob = await buildZip(fetchedFiles);
    const blobUrl = URL.createObjectURL(zipBlob);

    await new Promise((resolve, reject) => {
      chrome.downloads.download(
        { url: blobUrl, filename: 'BigDownloads.zip', conflictAction: 'uniquify' },
        (downloadId) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            // Clean up blob URL after download starts
            setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
            resolve(downloadId);
          }
        }
      );
    });

    job.status = 'complete';
    broadcastProgress(jobId);
  } catch (err) {
    job.status = 'error';
    job.errors.push({ filename: 'ZIP', error: err.message });
    broadcastProgress(jobId);
  }
}

async function fetchFileForZip(file, job, jobId) {
  job.currentFile = file.filename;
  broadcastProgress(jobId);

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await fetch(file.url, { mode: 'cors' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const contentLength = response.headers.get('content-length');
      if (contentLength) {
        job.bytesTotal += parseInt(contentLength, 10);
      }

      const data = await response.arrayBuffer();
      job.bytesLoaded += data.byteLength;
      job.completed++;
      broadcastProgress(jobId);

      return { filename: file.filename, data };
    } catch (err) {
      if (attempt < MAX_RETRIES) {
        await sleep(RETRY_DELAY_MS * (attempt + 1));
      } else {
        job.failed++;
        job.errors.push({ filename: file.filename, error: err.message });
        broadcastProgress(jobId);
        return null;
      }
    }
  }
  return null;
}

async function buildZip(files) {
  // Minimal ZIP builder without external dependencies
  // Uses the ZIP format specification to create a valid archive
  const encoder = new TextEncoder();
  const entries = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.filename);
    const data = new Uint8Array(file.data);
    const crc = crc32(data);

    // Local file header
    const header = new ArrayBuffer(30 + nameBytes.length);
    const hView = new DataView(header);
    hView.setUint32(0, 0x04034b50, true);   // Local file header signature
    hView.setUint16(4, 20, true);            // Version needed to extract
    hView.setUint16(6, 0, true);             // General purpose bit flag
    hView.setUint16(8, 0, true);             // Compression method (stored)
    hView.setUint16(10, 0, true);            // Last mod file time
    hView.setUint16(12, 0, true);            // Last mod file date
    hView.setUint32(14, crc, true);          // CRC-32
    hView.setUint32(18, data.length, true);  // Compressed size
    hView.setUint32(22, data.length, true);  // Uncompressed size
    hView.setUint16(26, nameBytes.length, true); // File name length
    hView.setUint16(28, 0, true);            // Extra field length
    new Uint8Array(header).set(nameBytes, 30);

    entries.push({
      nameBytes,
      data,
      crc,
      offset,
      headerSize: header.byteLength
    });

    offset += header.byteLength + data.length;
  }

  // Build central directory
  const centralParts = [];
  let centralSize = 0;

  for (const entry of entries) {
    const cdHeader = new ArrayBuffer(46 + entry.nameBytes.length);
    const cdView = new DataView(cdHeader);
    cdView.setUint32(0, 0x02014b50, true);    // Central directory header signature
    cdView.setUint16(4, 20, true);             // Version made by
    cdView.setUint16(6, 20, true);             // Version needed to extract
    cdView.setUint16(8, 0, true);              // General purpose bit flag
    cdView.setUint16(10, 0, true);             // Compression method
    cdView.setUint16(12, 0, true);             // Last mod file time
    cdView.setUint16(14, 0, true);             // Last mod file date
    cdView.setUint32(16, entry.crc, true);     // CRC-32
    cdView.setUint32(20, entry.data.length, true); // Compressed size
    cdView.setUint32(24, entry.data.length, true); // Uncompressed size
    cdView.setUint16(28, entry.nameBytes.length, true); // File name length
    cdView.setUint16(30, 0, true);             // Extra field length
    cdView.setUint16(32, 0, true);             // File comment length
    cdView.setUint16(34, 0, true);             // Disk number start
    cdView.setUint16(36, 0, true);             // Internal file attributes
    cdView.setUint32(38, 0, true);             // External file attributes
    cdView.setUint32(42, entry.offset, true);  // Relative offset of local header
    new Uint8Array(cdHeader).set(entry.nameBytes, 46);

    centralParts.push(new Uint8Array(cdHeader));
    centralSize += cdHeader.byteLength;
  }

  // End of central directory
  const eocd = new ArrayBuffer(22);
  const eocdView = new DataView(eocd);
  eocdView.setUint32(0, 0x06054b50, true);        // EOCD signature
  eocdView.setUint16(4, 0, true);                  // Disk number
  eocdView.setUint16(6, 0, true);                  // Disk with central directory
  eocdView.setUint16(8, entries.length, true);      // Entries on this disk
  eocdView.setUint16(10, entries.length, true);     // Total entries
  eocdView.setUint32(12, centralSize, true);        // Central directory size
  eocdView.setUint32(16, offset, true);             // Offset of central directory
  eocdView.setUint16(20, 0, true);                  // Comment length

  // Assemble the full ZIP
  const parts = [];
  for (const entry of entries) {
    // Rebuild local header
    const header = new ArrayBuffer(30 + entry.nameBytes.length);
    const hView = new DataView(header);
    hView.setUint32(0, 0x04034b50, true);
    hView.setUint16(4, 20, true);
    hView.setUint16(6, 0, true);
    hView.setUint16(8, 0, true);
    hView.setUint16(10, 0, true);
    hView.setUint16(12, 0, true);
    hView.setUint32(14, entry.crc, true);
    hView.setUint32(18, entry.data.length, true);
    hView.setUint32(22, entry.data.length, true);
    hView.setUint16(26, entry.nameBytes.length, true);
    hView.setUint16(28, 0, true);
    new Uint8Array(header).set(entry.nameBytes, 30);

    parts.push(new Uint8Array(header));
    parts.push(entry.data);
  }
  for (const cd of centralParts) {
    parts.push(cd);
  }
  parts.push(new Uint8Array(eocd));

  return new Blob(parts, { type: 'application/zip' });
}

// CRC-32 implementation
function crc32(data) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0);
    }
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function broadcastProgress(jobId) {
  const job = jobs.get(jobId);
  if (!job) return;
  chrome.runtime.sendMessage({
    action: 'progressUpdate',
    jobId,
    progress: {
      total: job.total,
      completed: job.completed,
      failed: job.failed,
      currentFile: job.currentFile,
      bytesLoaded: job.bytesLoaded,
      bytesTotal: job.bytesTotal,
      status: job.status,
      errors: job.errors
    }
  }).catch(() => {
    // Popup may be closed, ignore
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
