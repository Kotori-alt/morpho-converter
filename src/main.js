const state = {
  video: { file: null, path: null },
  audio: { file: null, path: null },
  image: { file: null, path: null, img: null },
  subtitle: { file: null, path: null }
};

const tauri = window.__TAURI__?.tauri;
const fs = window.__TAURI__?.fs;
const pathApi = window.__TAURI__?.path;

function switchTab(id, btn) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById('panel-' + id).classList.add('active');
}

function dzDrag(e, id) {
  e.preventDefault();
  document.getElementById(id).classList.add('drag-over');
}
function dzLeave(id) {
  document.getElementById(id).classList.remove('drag-over');
}
function dzDrop(e, type) {
  e.preventDefault();
  const dzId = 'dz-' + (type === 'subtitle' ? 'sub' : type);
  document.getElementById(dzId).classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (!file) return;
  processFile(file, type);
}

function fileSelected(input, type) {
  if (!input.files[0]) return;
  processFile(input.files[0], type);
}

function getLocalFilePath(file) {
  if (!file) return null;
  if ('path' in file && file.path) return file.path;
  return null;
}

async function ensureLocalInputPath(type) {
  const entry = state[type];
  if (!entry || !entry.file) return null;
  if (entry.path) return entry.path;
  const filePath = getLocalFilePath(entry.file);
  if (filePath) {
    entry.path = filePath;
    return filePath;
  }
  if (!fs || !pathApi || !pathApi.appLocalDataDir) return null;

  try {
    const baseDir = await pathApi.appLocalDataDir();
    const sep = pathApi.separator || '/';
    const cleanName = entry.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const targetPath = `${baseDir}${baseDir.endsWith(sep) ? '' : sep}morpho-${Date.now()}-${cleanName}`;
    const buffer = await entry.file.arrayBuffer();
    await fs.writeBinaryFile({ path: targetPath, contents: new Uint8Array(buffer) });
    entry.path = targetPath;
    return targetPath;
  } catch (err) {
    console.warn('Unable to create temp input path', err);
    return null;
  }
}

function processFile(file, type) {
  state[type].file = file;
  state[type].path = getLocalFilePath(file);
  const nameEl = document.getElementById('fn-' + type);
  const sizeEl = document.getElementById('fs-' + type);
  const infoEl = document.getElementById('fi-' + type);
  if (nameEl) {
    nameEl.textContent = file.name;
    sizeEl.textContent = formatSize(file.size) + ' · ' + (file.type || 'unknown type');
    infoEl.classList.add('show');
  }
  const btn = document.getElementById(type[0] + 'btn');
  if (btn) btn.disabled = false;
  if (type === 'image') loadImagePreview(file);
  if (type === 'subtitle') loadSubtitleFile(file);
}

function removeFile(type) {
  state[type].file = null;
  state[type].path = null;
  document.getElementById('fi-' + type).classList.remove('show');
  document.getElementById(type[0] + 'btn').disabled = true;
  document.getElementById('file-' + type).value = '';
  if (type === 'image') {
    document.getElementById('img-preview').classList.remove('show');
  }
  hideOutput(type);
}

function loadImagePreview(file) {
  const reader = new FileReader();
  reader.onload = e => {
    const img = new Image();
    img.onload = () => {
      state.image.img = img;
      const prev = document.getElementById('img-preview');
      document.getElementById('img-preview-src').src = e.target.result;
      document.getElementById('img-dims').textContent = img.width + ' × ' + img.height + ' px';
      document.getElementById('img-orig-fmt').textContent = file.name.split('.').pop().toUpperCase();
      prev.classList.add('show');
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function updateImageSettings() {
  const fmt = document.getElementById('ifmt').value;
  document.getElementById('quality-setting').style.opacity = (fmt === 'png' || fmt === 'bmp') ? '.4' : '1';
}

function loadSubtitleFile(file) {
  const reader = new FileReader();
  reader.onload = e => {
    document.getElementById('sub-input').value = e.target.result;
    subAutoDetect();
  };
  reader.readAsText(file);
}

function subAutoDetect() {
  const txt = document.getElementById('sub-input').value.trim();
  if (!txt) return;
  let fmt = 'unknown';
  if (txt.startsWith('WEBVTT')) fmt = 'vtt';
  else if (/^\[Script Info\]/m.test(txt)) fmt = 'ass';
  else if (/^\d+\n\d{2}:\d{2}:\d{2},\d{3}/m.test(txt)) fmt = 'srt';
  else if (/^\d+:\d{2}:\d{2}\.\d{3}/m.test(txt)) fmt = 'sbv';
  else if (/^\[\d{2}:\d{2}:\d{2}/m.test(txt)) fmt = 'lrc';
  document.getElementById('sub-in-badge').textContent = fmt !== 'unknown' ? '(' + fmt.toUpperCase() + ' detected)' : '';
}

function detectSubFormat() {}

function simulateProgress(pfx, label) {
  showProgress(pfx, true);
  setStatus(pfx, label + '…');
  const steps = [0.14, 0.33, 0.58, 0.82, 1];
  steps.forEach((ratio, index) => {
    setTimeout(() => {
      setBar(pfx, ratio);
      setStatus(pfx, label + ' — ' + Math.round(ratio * 100) + '%');
    }, 220 * (index + 1));
  });
  return new Promise(resolve => setTimeout(() => {
    setBar(pfx, 1);
    setStatus(pfx, 'Ready ✓');
    resolve();
  }, 1200));
}

function showPlaceholderOutput(type, blob, fileName, extra = '') {
  const pfx = type[0];
  document.getElementById(pfx + 'out-name').textContent = fileName;
  document.getElementById(pfx + 'out-size').textContent = formatSize(blob.size) + (extra ? ' · ' + extra : '');
  const dl = document.getElementById(pfx + 'dl');
  dl.href = URL.createObjectURL(blob);
  dl.download = fileName;
  document.getElementById(pfx + 'out').classList.add('show');
}

function showError(message) {
  alert(message);
}

function invokeFFmpeg(kind, inputPath, outputName, options) {
  if (!tauri) {
    return Promise.reject(new Error('Tauri API unavailable'));
  }
  return tauri.invoke({
    cmd: 'convert_ffmpeg',
    payload: { kind, input_path: inputPath, output_name: outputName, options }
  });
}

async function loadOutputBlob(outputPath, mimeType) {
  if (!fs) {
    throw new Error('Tauri fs API unavailable');
  }
  const bytes = await fs.readBinaryFile(outputPath);
  let data = bytes;
  if (bytes instanceof ArrayBuffer) {
    data = new Uint8Array(bytes);
  } else if (ArrayBuffer.isView(bytes)) {
    data = new Uint8Array(bytes.buffer);
  }
  return new Blob([data], { type: mimeType });
}

function mimeFromExtension(ext) {
  const map = {
    mp4: 'video/mp4',
    webm: 'video/webm',
    avi: 'video/x-msvideo',
    mov: 'video/quicktime',
    mkv: 'video/x-matroska',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    aac: 'audio/aac',
    flac: 'audio/flac',
    opus: 'audio/opus',
    jpeg: 'image/jpeg',
    jpg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    bmp: 'image/bmp',
    srt: 'text/plain',
    vtt: 'text/plain',
    ass: 'text/plain',
    lrc: 'text/plain',
    txt: 'text/plain'
  };
  return map[ext.toLowerCase()] || 'application/octet-stream';
}

async function convertVideo() {
  const file = state.video.file;
  const inputPath = state.video.path;
  if (!file || !inputPath) {
    showError('Please select a local video file to convert.');
    return;
  }
  const btn = document.getElementById('vbtn');
  btn.disabled = true;
  hideOutput('video');

  const fmt = document.getElementById('vfmt').value;
  const res = document.getElementById('vres').value;
  const vbr = document.getElementById('vbr').value;
  const vabr = document.getElementById('vabr').value;
  const fps = document.getElementById('vfps').value;
  const outputName = nameWithout(file.name) + '.' + fmt;
  const localInputPath = await ensureLocalInputPath('video');
  if (!localInputPath) {
    showError('Unable to access the selected video path for native conversion.');
    btn.disabled = false;
    return;
  }
  try {
    await simulateProgress('v', 'Converting video');
    const outputPath = await invokeFFmpeg('video', localInputPath, outputName, {
      format: fmt,
      resolution: res,
      video_bitrate: vbr,
      audio_bitrate: vabr,
      fps: fps,
      sample_rate: null,
      channels: null,
      quality: null,
      width: null,
      height: null,
      keep_aspect: null
    });
    const blob = await loadOutputBlob(outputPath, mimeFromExtension(fmt));
    showPlaceholderOutput('video', blob, outputName, 'Converted locally');
  } catch (err) {
    showError(err.message || err);
  } finally {
    btn.disabled = false;
  }
}

async function convertAudio() {
  const file = state.audio.file;
  const inputPath = state.audio.path;
  if (!file || !inputPath) {
    showError('Please select a local audio file to convert.');
    return;
  }
  const btn = document.getElementById('abtn');
  btn.disabled = true;
  hideOutput('audio');

  const fmt = document.getElementById('afmt').value;
  const abr = document.getElementById('abr').value;
  const sr = document.getElementById('asr').value;
  const ch = document.getElementById('ach').value;
  const outputName = nameWithout(file.name) + '.' + fmt;
  const localInputPath = await ensureLocalInputPath('audio');
  if (!localInputPath) {
    showError('Unable to access the selected audio path for native conversion.');
    btn.disabled = false;
    return;
  }
  try {
    await simulateProgress('a', 'Converting audio');
    const outputPath = await invokeFFmpeg('audio', localInputPath, outputName, {
      format: fmt,
      resolution: null,
      video_bitrate: null,
      audio_bitrate: abr,
      fps: null,
      sample_rate: sr,
      channels: ch,
      quality: null,
      width: null,
      height: null,
      keep_aspect: null
    });
    const blob = await loadOutputBlob(outputPath, mimeFromExtension(fmt));
    showPlaceholderOutput('audio', blob, outputName, 'Converted locally');
  } catch (err) {
    showError(err.message || err);
  } finally {
    btn.disabled = false;
  }
}

async function convertImage() {
  const file = state.image.file;
  const inputPath = state.image.path;
  if (!file || !inputPath) {
    showError('Please select a local image file to convert.');
    return;
  }
  const btn = document.getElementById('ibtn');
  btn.disabled = true;
  hideOutput('image');

  const fmt = document.getElementById('ifmt').value;
  const quality = Number(document.getElementById('iquality').value);
  const width = Number(document.getElementById('iwidth').value) || null;
  const height = Number(document.getElementById('iheight').value) || null;
  const keepAspect = document.getElementById('iaspect').checked;
  const outputName = nameWithout(file.name) + '.' + fmt;
  const localInputPath = await ensureLocalInputPath('image');
  if (!localInputPath) {
    showError('Unable to access the selected image path for native conversion.');
    btn.disabled = false;
    return;
  }
  try {
    await simulateProgress('i', 'Converting image');
    const outputPath = await invokeFFmpeg('image', localInputPath, outputName, {
      format: fmt,
      resolution: null,
      video_bitrate: null,
      audio_bitrate: null,
      fps: null,
      sample_rate: null,
      channels: null,
      quality: quality,
      width: width,
      height: height,
      keep_aspect: keepAspect
    });
    const blob = await loadOutputBlob(outputPath, mimeFromExtension(fmt));
    showPlaceholderOutput('image', blob, outputName, 'Converted locally');
  } catch (err) {
    showError(err.message || err);
  } finally {
    btn.disabled = false;
  }
}

async function convertSubtitle() {
  const input = document.getElementById('sub-input').value.trim();
  if (!input) { alert('Please paste or load a subtitle file first.'); return; }
  const btn = document.getElementById('sbtn');
  btn.disabled = true;
  const outFmt = document.getElementById('soutfmt').value;
  document.getElementById('sub-out-badge').textContent = '(' + outFmt.toUpperCase() + ')';
  document.getElementById('sub-output').value = input;
  const file = state.subtitle.file;
  const outputName = nameWithout(file ? file.name : 'subtitle') + '.' + outFmt;
  const localInputPath = await ensureLocalInputPath('subtitle');

  if (localInputPath && tauri && fs) {
    try {
      await simulateProgress('s', 'Converting subtitle');
      const outputPath = await invokeFFmpeg('subtitle', localInputPath, outputName, {
        format: outFmt,
        resolution: null,
        video_bitrate: null,
        audio_bitrate: null,
        fps: null,
        sample_rate: null,
        channels: null,
        quality: null,
        width: null,
        height: null,
        keep_aspect: null
      });
      const blob = await loadOutputBlob(outputPath, mimeFromExtension(outFmt));
      showPlaceholderOutput('subtitle', blob, outputName, 'Converted locally');
      return;
    } catch (err) {
      showError(err.message || err);
    } finally {
      btn.disabled = false;
    }
  }

  simulateProgress('s', 'Previewing subtitle interaction').then(() => {
    const blob = new Blob([input], { type: 'text/plain' });
    showPlaceholderOutput('subtitle', blob, outputName, 'Design demo only');
    btn.disabled = false;
  });
}

function detectFormat(txt) {
  if (txt.startsWith('WEBVTT')) return 'vtt';
  if (/^\[Script Info\]/m.test(txt)) return 'ass';
  if (/^\d+\n\d{2}:\d{2}:\d{2},\d{3}\s*-->\s*/.test(txt)) return 'srt';
  if (/^\d+:\d{2}:\d{2}\.\d{3},\d+:\d{2}:\d{2}\.\d{3}/m.test(txt)) return 'sbv';
  if (/^\[\d{2}:\d{2}:\d{2}/m.test(txt)) return 'lrc';
  return 'unknown';
}

function parseSRT(txt) {
  const blocks = txt.trim().split(/\n\s*\n/);
  return blocks.map(b => {
    const lines = b.split('\n');
    const tc = lines[1] || '';
    const m = tc.match(/(\d{2}:\d{2}:\d{2},\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2},\d{3})/);
    if (!m) return null;
    return { start: srtToMs(m[1]), end: srtToMs(m[2]), text: lines.slice(2).join('\n') };
  }).filter(Boolean);
}

function parseVTT(txt) {
  const lines = txt.split('\n');
  const entries = [];
  let i = 0;
  while (i < lines.length) {
    const m = lines[i].match(/(\d{2}:\d{2}:\d{2}\.\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}\.\d{3})/);
    if (m) {
      const start = vttToMs(m[1]), end = vttToMs(m[2]);
      const text = [];
      i++;
      while (i < lines.length && lines[i].trim() !== '') { text.push(lines[i]); i++; }
      entries.push({ start, end, text: text.join('\n') });
    } else i++;
  }
  return entries;
}

function parseASS(txt) {
  const entries = [];
  const dialogueRe = /^Dialogue:\s*\d+,(\d+:\d{2}:\d{2}\.\d{2}),(\d+:\d{2}:\d{2}\.\d{2}),[^,]*,[^,]*,\d+,\d+,\d+,[^,]*,(.*)/;
  txt.split('\n').forEach(line => {
    const m = line.match(dialogueRe);
    if (m) entries.push({ start: assToMs(m[1]), end: assToMs(m[2]), text: m[3].replace(/\\N/g,'\n').replace(/\{[^}]*\}/g,'') });
  });
  return entries;
}

function parseSBV(txt) {
  const blocks = txt.trim().split(/\n\s*\n/);
  return blocks.map(b => {
    const lines = b.split('\n');
    const m = lines[0].match(/(\d+:\d{2}:\d{2}\.\d{3}),(\d+:\d{2}:\d{2}\.\d{3})/);
    if (!m) return null;
    return { start: sbvToMs(m[1]), end: sbvToMs(m[2]), text: lines.slice(1).join('\n') };
  }).filter(Boolean);
}

function parseLRC(txt) {
  const lines = txt.split('\n').filter(l => /^\[\d{2}:\d{2}/.test(l));
  return lines.map((l, i) => {
    const m = l.match(/^\[(\d{2}):(\d{2})\.(\d{2,3})\](.*)/);
    if (!m) return null;
    const start = (+m[1]*60 + parseFloat(m[2]))*1000 + parseInt(m[3].length===2?m[3]+'0':m[3]);
    const next = lines[i+1];
    let end = start + 3000;
    if (next) { const nm = next.match(/^\[(\d{2}):(\d{2})\.(\d{2,3})\]/); if (nm) end = (+nm[1]*60+parseFloat(nm[2]))*1000; }
    return { start, end, text: m[4].trim() };
  }).filter(Boolean);
}

function toSRT(entries) {
  return entries.map((e,i) => `${i+1}\n${msToSRT(e.start)} --> ${msToSRT(e.end)}\n${e.text}`).join('\n\n') + '\n';
}
function toVTT(entries) {
  return 'WEBVTT\n\n' + entries.map((e,i) => `${i+1}\n${msToVTT(e.start)} --> ${msToVTT(e.end)}\n${e.text}`).join('\n\n') + '\n';
}
function toASS(entries) {
  const hdr = `[Script Info]\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, Bold, Italic, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV\nStyle: Default,Arial,48,&H00FFFFFF,0,0,1,2,1,2,10,10,10\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
  const dlg = entries.map(e => `Dialogue: 0,${msToASS(e.start)},${msToASS(e.end)},Default,,0,0,0,,${e.text.replace(/\n/g,'\\N')}`).join('\n');
  return hdr + dlg + '\n';
}
function toLRC(entries) {
  return entries.map(e => `[${msToLRC(e.start)}]${e.text}`).join('\n') + '\n';
}
function toTXT(entries) {
  return entries.map(e => e.text).join('\n') + '\n';
}

function srtToMs(t) { const p=t.split(/[:,]/); return (+p[0])*3600000+(+p[1])*60000+(+p[2])*1000+(+p[3]); }
function vttToMs(t) { const p=t.split(/[:.]/); return (+p[0])*3600000+(+p[1])*60000+(+p[2])*1000+(+p[3]); }
function assToMs(t) { const p=t.split(/[:.]/); return (+p[0])*3600000+(+p[1])*60000+(+p[2])*1000+(+p[3])*10; }
function sbvToMs(t) { const p=t.split(/[:\.]/); return (+p[0])*3600000+(+p[1])*60000+(+p[2])*1000+(+p[3]); }
function pad(n,d=2) { return String(n).padStart(d,'0'); }
function msToSRT(ms) { const h=ms/3600000|0,m=(ms%3600000)/60000|0,s=(ms%60000)/1000|0,x=ms%1000; return `${pad(h)}:${pad(m)}:${pad(s)},${pad(x,3)}`; }
function msToVTT(ms) { const h=ms/3600000|0,m=(ms%3600000)/60000|0,s=(ms%60000)/1000|0,x=ms%1000; return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(x,3)}`; }
function msToASS(ms) { const h=ms/3600000|0,m=(ms%3600000)/60000|0,s=(ms%60000)/1000|0,x=Math.floor(ms%1000/10); return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(x)}`; }
function msToLRC(ms) { const m=ms/60000|0,s=(ms%60000)/1000|0,x=Math.floor(ms%1000/10); return `${pad(m)}:${pad(s)}.${pad(x)}`; }

function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes/1024).toFixed(1) + ' KB';
  return (bytes/1048576).toFixed(2) + ' MB';
}
function nameWithout(name) { return name.replace(/\.[^.]+$/, ''); }
function showProgress(pfx, show) {
  const el = document.getElementById(pfx + 'prog');
  if (!el) return;
  el.classList.toggle('show', show);
  if (show) { setBar(pfx, 0); }
}
function setBar(pfx, ratio) {
  const bar = document.getElementById(pfx + 'bar');
  const pct = Math.round(ratio * 100);
  if (bar) bar.style.width = pct + '%';
  const pctEl = document.getElementById(pfx + 'pct');
  if (pctEl) pctEl.textContent = pct + '%';
}
function setStatus(pfx, msg) {
  const el = document.getElementById(pfx + 'status');
  if (el) el.textContent = msg;
}
function hideOutput(type) {
  const pfx = type[0];
  const oc = document.getElementById(pfx + 'out');
  if (oc) oc.classList.remove('show');
}
function addLog(id, msg, cls='') {
  const log = document.getElementById(id);
  if (!log) return;
  log.classList.add('show');
  const d = document.createElement('div');
  d.className = 'log-entry ' + cls;
  d.textContent = '› ' + msg;
  log.appendChild(d);
  log.scrollTop = log.scrollHeight;
}

document.getElementById('iquality').addEventListener('input', function() {
  document.getElementById('qval').textContent = this.value;
  document.getElementById('qval2').textContent = this.value;
});
