/* ---------------- STORAGE ---------------- */
const PL_KEY = 'tararea_playlist';
const STATS_KEY = 'tararea_stats';
const PLAYED_KEY = 'tararea_played';

function loadPlaylist(){ try{ return JSON.parse(localStorage.getItem(PL_KEY)) || []; }catch(e){ return []; } }
function savePlaylist(list){ localStorage.setItem(PL_KEY, JSON.stringify(list)); }
function loadStats(){ try{ return JSON.parse(localStorage.getItem(STATS_KEY)) || {played:0,wins:0,streak:0,best:0}; }catch(e){ return {played:0,wins:0,streak:0,best:0}; } }
function saveStats(s){ localStorage.setItem(STATS_KEY, JSON.stringify(s)); }
function loadPlayed(){ try{ return JSON.parse(localStorage.getItem(PLAYED_KEY)) || []; }catch(e){ return []; } }
function savePlayed(ids){ localStorage.setItem(PLAYED_KEY, JSON.stringify(ids)); }

let playlist = loadPlaylist();
let stats = loadStats();
let playedIds = loadPlayed();

/* ---------------- DEEZER JSONP ---------------- */
let jsonpCounter = 0;
function deezerSearch(query){
  return new Promise((resolve, reject) => {
    const cbName = 'dzcb_' + (jsonpCounter++);
    const script = document.createElement('script');
    const timeout = setTimeout(() => { cleanup(); reject(new Error('timeout')); }, 8000);
    function cleanup(){
      clearTimeout(timeout);
      delete window[cbName];
      if(script.parentNode) script.parentNode.removeChild(script);
    }
    window[cbName] = function(data){
      cleanup();
      resolve(data && data.data ? data.data : []);
    };
    script.src = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&output=jsonp&callback=${cbName}`;
    script.onerror = () => { cleanup(); reject(new Error('network')); };
    document.body.appendChild(script);
  });
}

/* ---------------- TABS ---------------- */
const tabPlayBtn = document.getElementById('tabPlayBtn');
const tabLibBtn = document.getElementById('tabLibBtn');
const panelPlay = document.getElementById('panelPlay');
const panelLib = document.getElementById('panelLib');

tabPlayBtn.onclick = () => switchTab('play');
tabLibBtn.onclick = () => switchTab('lib');

function switchTab(name){
  const isPlay = name === 'play';
  tabPlayBtn.classList.toggle('active', isPlay);
  tabLibBtn.classList.toggle('active', !isPlay);
  panelPlay.classList.toggle('active', isPlay);
  panelLib.classList.toggle('active', !isPlay);
  if(isPlay) refreshPlayAvailability();
}

/* ---------------- LIBRARY UI ---------------- */
const searchInput = document.getElementById('searchInput');
const searchResults = document.getElementById('searchResults');
const libList = document.getElementById('libList');
const libTitle = document.getElementById('libTitle');

let searchDebounce;
searchInput.addEventListener('input', () => {
  clearTimeout(searchDebounce);
  const q = searchInput.value.trim();
  if(!q){ searchResults.innerHTML = ''; return; }
  searchDebounce = setTimeout(async () => {
    searchResults.innerHTML = `<div style="color:var(--muted); font-size:13px; padding:8px;">Buscando...</div>`;
    try{
      const data = await deezerSearch(q);
      renderSearchResults(data.slice(0, 12));
    }catch(e){
      searchResults.innerHTML = `<div style="color:var(--danger); font-size:13px; padding:8px;">No se pudo buscar. Revisá tu conexión.</div>`;
    }
  }, 400);
});

function renderSearchResults(tracks){
  if(!tracks.length){
    searchResults.innerHTML = `<div style="color:var(--muted); font-size:13px; padding:8px;">Sin resultados.</div>`;
    return;
  }
  searchResults.innerHTML = '';
  tracks.forEach(t => {
    if(!t.preview) return;
    const already = playlist.some(p => p.id === t.id);
    const card = document.createElement('div');
    card.className = 'track-card';
    card.innerHTML = `
      <img src="${t.album.cover_small}" alt="">
      <div class="track-info">
        <div class="track-title">${escapeHtml(t.title_short || t.title)}</div>
        <div class="track-artist">${escapeHtml(t.artist.name)}</div>
      </div>
      <button class="add-btn" ${already ? 'disabled' : ''}>${already ? '✓' : '+'}</button>
    `;
    card.querySelector('.add-btn').onclick = () => {
      if(already) return;
      playlist.push({
        id: t.id,
        title: t.title_short || t.title,
        artist: t.artist.name,
        preview: t.preview,
        cover: t.album.cover_medium || t.album.cover_small
      });
      savePlaylist(playlist);
      renderSearchResults(tracks);
      renderLibList();
      refreshPlayAvailability();
    };
    searchResults.appendChild(card);
  });
}

function renderLibList(){
  libTitle.textContent = `Tu lista (${playlist.length})`;
  libList.innerHTML = '';
  if(!playlist.length){
    libList.innerHTML = `<div style="color:var(--muted); font-size:13px;">Vacía por ahora. Buscá canciones arriba para agregarlas.</div>`;
    return;
  }
  playlist.forEach(t => {
    const card = document.createElement('div');
    card.className = 'track-card';
    card.innerHTML = `
      <img src="${t.cover}" alt="">
      <div class="track-info">
        <div class="track-title">${escapeHtml(t.title)}</div>
        <div class="track-artist">${escapeHtml(t.artist)}</div>
      </div>
      <button class="rm-btn">✕</button>
    `;
    card.querySelector('.rm-btn').onclick = () => {
      playlist = playlist.filter(p => p.id !== t.id);
      savePlaylist(playlist);
      renderLibList();
      refreshPlayAvailability();
      const q = searchInput.value.trim();
      if(q) searchInput.dispatchEvent(new Event('input'));
    };
    libList.appendChild(card);
  });
}

function escapeHtml(s){
  return String(s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
}

/* ---------------- GAME ---------------- */
const DURATIONS = [1,2,4,7,11,16];
const audioEl = document.getElementById('audioEl');
const vinyl = document.getElementById('vinyl');
const tonearm = document.getElementById('tonearm');
const attemptNum = document.getElementById('attemptNum');
const snippetSec = document.getElementById('snippetSec');
const pipsEl = document.getElementById('pips');
const playBtn = document.getElementById('playBtn');
const skipBtn = document.getElementById('skipBtn');
const guessInput = document.getElementById('guessInput');
const suggestionsEl = document.getElementById('suggestions');
const emptyState = document.getElementById('emptyState');
const gameArea = document.getElementById('gameArea');
const deckEl = document.querySelector('.deck');

let game = { song:null, attempt:0, results:[], playTimeout:null, over:false };

function refreshPlayAvailability(){
  if(playlist.length === 0){
    emptyState.style.display = 'block';
    gameArea.style.display = 'none';
  } else {
    emptyState.style.display = 'none';
    gameArea.style.display = 'block';
    if(!game.song) newRound();
  }
  renderStats();
}

function pickNextSong(){
  // limpiar ids "jugados" que ya no están en la playlist (canciones borradas)
  playedIds = playedIds.filter(id => playlist.some(p => p.id === id));

  let candidates = playlist.filter(p => !playedIds.includes(p.id));
  let cycleReset = false;

  if(candidates.length === 0){
    // ya sonaron todas: arrancamos un ciclo nuevo
    playedIds = [];
    candidates = playlist;
    cycleReset = true;
  }

  const song = candidates[Math.floor(Math.random() * candidates.length)];
  playedIds.push(song.id);
  savePlayed(playedIds);
  return { song, cycleReset };
}

function newRound(){
  clearTimeout(game.playTimeout);
  audioEl.pause();
  const { song, cycleReset } = pickNextSong();
  game = { song, attempt:0, results:[], playTimeout:null, over:false };
  audioEl.src = song.preview;
  guessInput.value = '';
  guessInput.disabled = false;
  suggestionsEl.style.display = 'none';
  vinyl.classList.remove('spin');
  tonearm.style.transform = 'rotate(-18deg)';
  playBtn.disabled = false;
  playBtn.textContent = '▶ Reproducir clip';
  renderAttemptUI();
  renderCycleNote(cycleReset);
}

function renderCycleNote(cycleReset){
  const el = document.getElementById('cycleNote');
  if(cycleReset && playlist.length > 1){
    el.textContent = '🔄 Sonaron todas — empieza una vuelta nueva';
    setTimeout(() => { el.textContent = ''; }, 4000);
  } else {
    el.textContent = '';
  }
}

function renderAttemptUI(){
  attemptNum.textContent = game.attempt + 1;
  snippetSec.textContent = DURATIONS[game.attempt];
  pipsEl.innerHTML = '';
  for(let i=0;i<6;i++){
    const p = document.createElement('div');
    p.className = 'pip' + (game.results[i] ? ' ' + game.results[i] : '');
    pipsEl.appendChild(p);
  }
  const remaining = 5 - game.attempt;
  skipBtn.disabled = game.over;
  skipBtn.textContent = game.attempt < 5 ? `SALTAR → ${DURATIONS[game.attempt+1]}s` : 'ÚLTIMO INTENTO';
}

function angleForAttempt(i){
  return -18 + (i * 11); // de afuera hacia el centro del disco
}

function playSnippet(){
  clearTimeout(game.playTimeout);
  audioEl.currentTime = 0;
  audioEl.play().catch(()=>{});
  vinyl.classList.add('spin');
  tonearm.style.transform = `rotate(${angleForAttempt(game.attempt)}deg)`;
  playBtn.disabled = true;
  const ms = DURATIONS[game.attempt] * 1000;
  game.playTimeout = setTimeout(() => {
    audioEl.pause();
    vinyl.classList.remove('spin');
    playBtn.disabled = false;
    playBtn.textContent = '▶ Repetir clip';
  }, ms);
}

playBtn.onclick = playSnippet;

skipBtn.onclick = () => {
  if(game.over) return;
  registerAttempt('skip', null);
};

let guessDebounce;
guessInput.addEventListener('input', () => {
  const q = guessInput.value.trim();
  if(!q){ suggestionsEl.style.display = 'none'; return; }

  clearTimeout(guessDebounce);
  suggestionsEl.innerHTML = `<div class="suggestion" style="color:var(--muted);font-size:12px;pointer-events:none;">Buscando...</div>`;
  suggestionsEl.style.display = 'block';

  guessDebounce = setTimeout(async () => {
    try{
      const results = await deezerSearch(q);
      if(!results.length){ suggestionsEl.style.display = 'none'; return; }
      suggestionsEl.innerHTML = '';
      results.slice(0, 8).forEach(t => {
        if(!t.preview) return;
        const row = document.createElement('div');
        row.className = 'suggestion';
        row.innerHTML = `<img src="${t.album.cover_small}" alt=""><div><div class="sname">${escapeHtml(t.title_short||t.title)}</div><div class="sartist">${escapeHtml(t.artist.name)}</div></div>`;
        row.onclick = () => {
          guessInput.value = t.title_short || t.title;
          suggestionsEl.style.display = 'none';
          submitGuess({ id: t.id, title: t.title_short || t.title, artist: t.artist.name, preview: t.preview, cover: t.album.cover_medium || t.album.cover_small });
        };
        suggestionsEl.appendChild(row);
      });
      suggestionsEl.style.display = 'block';
    }catch(e){
      suggestionsEl.style.display = 'none';
    }
  }, 350);
});

document.addEventListener('click', (e) => {
  if(!e.target.closest('.guess-row')) suggestionsEl.style.display = 'none';
});

function normalize(s){
  return (s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
}

function submitGuess(song){
  if(game.over) return;
  if(song.id === game.song.id){
    registerAttempt('correct', song);
  } else {
    registerAttempt('wrong', song);
  }
}

function registerAttempt(type, guessed){
  game.results[game.attempt] = type;

  if(type === 'correct'){
    finishGame(true);
    return;
  }

  if(type === 'wrong'){
    deckEl.classList.add('shake');
    setTimeout(()=>deckEl.classList.remove('shake'), 350);
  }

  game.attempt++;
  guessInput.value = '';
  suggestionsEl.style.display = 'none';

  if(game.attempt >= 6){
    finishGame(false);
    return;
  }

  renderAttemptUI();
  playSnippet();
}

function finishGame(won){
  game.over = true;
  clearTimeout(game.playTimeout);
  guessInput.disabled = true;
  skipBtn.disabled = true;
  vinyl.classList.remove('spin');
  tonearm.style.transform = 'rotate(40deg)';

  stats.played++;
  if(won){ stats.wins++; stats.streak++; stats.best = Math.max(stats.best, stats.streak); }
  else { stats.streak = 0; }
  saveStats(stats);
  renderStats();

  openModal(won);
}

function renderStats(){
  document.getElementById('statStreak').textContent = stats.streak;
  document.getElementById('statBest').textContent = stats.best;
  document.getElementById('statPct').textContent = stats.played ? Math.round(stats.wins/stats.played*100) + '%' : '0%';
}

/* ---------------- MODAL ---------------- */
const overlay = document.getElementById('overlay');
const modalCover = document.getElementById('modalCover');
const modalTag = document.getElementById('modalTag');
const modalTitle = document.getElementById('modalTitle');
const modalArtist = document.getElementById('modalArtist');
const modalReplay = document.getElementById('modalReplay');
const modalNext = document.getElementById('modalNext');

function openModal(won){
  modalCover.src = game.song.cover;
  modalTitle.textContent = game.song.title;
  modalArtist.textContent = game.song.artist;
  modalTag.textContent = won ? `¡ACERTASTE EN ${game.attempt+1}!` : 'SE TE ACABARON LOS INTENTOS';
  modalTag.className = 'result-tag ' + (won ? 'win' : 'lose');
  overlay.classList.add('show');
}

modalReplay.onclick = () => {
  audioEl.currentTime = 0;
  audioEl.play().catch(()=>{});
};

modalNext.onclick = () => {
  overlay.classList.remove('show');
  audioEl.pause();
  newRound();
};

/* ---------------- BULK IMPORT ---------------- */
const bulkInput = document.getElementById('bulkInput');
const bulkSearchBtn = document.getElementById('bulkSearchBtn');
const bulkStatus = document.getElementById('bulkStatus');
const bulkResults = document.getElementById('bulkResults');
const bulkAddBtn = document.getElementById('bulkAddBtn');

let bulkMatches = []; // { line, track|null }

bulkSearchBtn.onclick = async () => {
  const lines = bulkInput.value.split('\n').map(l => l.trim()).filter(Boolean);
  if(!lines.length){
    bulkStatus.textContent = 'Pegá al menos una línea con el formato Título - Artista.';
    bulkStatus.className = 'io-msg err';
    return;
  }

  bulkMatches = [];
  bulkResults.innerHTML = '';
  bulkAddBtn.style.display = 'none';
  bulkSearchBtn.disabled = true;

  for(let i = 0; i < lines.length; i++){
    bulkStatus.textContent = `Buscando ${i + 1} / ${lines.length}...`;
    bulkStatus.className = 'io-msg';
    try{
      const data = await deezerSearch(lines[i]);
      const track = (data && data[0] && data[0].preview) ? data[0] : null;
      bulkMatches.push({ line: lines[i], track });
    }catch(e){
      bulkMatches.push({ line: lines[i], track: null });
    }
    await new Promise(r => setTimeout(r, 150)); // no saturar la API
  }

  bulkSearchBtn.disabled = false;
  renderBulkResults();
};

function renderBulkResults(){
  bulkResults.innerHTML = '';
  let foundCount = 0;

  bulkMatches.forEach((m, idx) => {
    const row = document.createElement('div');
    const isDup = m.track && playlist.some(p => p.id === m.track.id);

    if(!m.track){
      row.className = 'bulk-item notfound';
      row.innerHTML = `
        <div class="bi-info">
          <div class="bi-title">${escapeHtml(m.line)}</div>
          <div class="bi-sub">No se encontró en Deezer</div>
        </div>
        <div class="bi-tag dup">SIN MATCH</div>
      `;
      bulkResults.appendChild(row);
      return;
    }

    foundCount++;
    row.className = 'bulk-item';
    row.innerHTML = `
      <input type="checkbox" data-idx="${idx}" ${isDup ? 'disabled' : 'checked'}>
      <img src="${m.track.album.cover_small}" alt="">
      <div class="bi-info">
        <div class="bi-title">${escapeHtml(m.track.title_short || m.track.title)}</div>
        <div class="bi-sub">${escapeHtml(m.track.artist.name)}</div>
      </div>
      ${isDup ? '<div class="bi-tag dup">YA LA TENÉS</div>' : ''}
    `;
    bulkResults.appendChild(row);
  });

  bulkStatus.textContent = `${foundCount} de ${bulkMatches.length} encontradas. Desmarcá las que no quieras agregar.`;
  bulkStatus.className = 'io-msg ok';
  bulkAddBtn.style.display = foundCount ? 'block' : 'none';
}

bulkAddBtn.onclick = () => {
  const checks = bulkResults.querySelectorAll('input[type="checkbox"]:checked');
  let added = 0;
  checks.forEach(cb => {
    const m = bulkMatches[Number(cb.dataset.idx)];
    if(!m || !m.track) return;
    const t = m.track;
    if(playlist.some(p => p.id === t.id)) return;
    playlist.push({
      id: t.id,
      title: t.title_short || t.title,
      artist: t.artist.name,
      preview: t.preview,
      cover: t.album.cover_medium || t.album.cover_small
    });
    added++;
  });
  savePlaylist(playlist);
  renderLibList();
  refreshPlayAvailability();

  bulkStatus.textContent = `Se agregaron ${added} canciones a tu lista.`;
  bulkStatus.className = 'io-msg ok';
  bulkResults.innerHTML = '';
  bulkAddBtn.style.display = 'none';
  bulkInput.value = '';
  bulkMatches = [];
};

const clearBtn = document.getElementById('clearBtn');
clearBtn.onclick = () => {
  if(!playlist.length){ showIoMsg('La lista ya está vacía.', false); return; }
  if(!confirm(`¿Borrar las ${playlist.length} canciones de tu lista? Esto no se puede deshacer.`)) return;
  playlist = [];
  playedIds = [];
  savePlaylist(playlist);
  savePlayed(playedIds);
  renderLibList();
  refreshPlayAvailability();
  showIoMsg('Lista borrada.', true);
};

/* ---------------- EXPORT / IMPORT ---------------- */
const exportBtn = document.getElementById('exportBtn');
const importBtn = document.getElementById('importBtn');
const importFile = document.getElementById('importFile');
const ioMsg = document.getElementById('ioMsg');

function showIoMsg(text, ok){
  ioMsg.textContent = text;
  ioMsg.className = 'io-msg ' + (ok ? 'ok' : 'err');
  setTimeout(() => { ioMsg.textContent = ''; ioMsg.className = 'io-msg'; }, 4000);
}

exportBtn.onclick = () => {
  if(!playlist.length){
    showIoMsg('Tu lista está vacía, no hay nada para descargar.', false);
    return;
  }
  const payload = {
    app: 'tararea',
    version: 1,
    exportedAt: new Date().toISOString(),
    songs: playlist
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tararea-playlist-${new Date().toISOString().slice(0,10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showIoMsg(`Se descargó tu lista (${playlist.length} canciones).`, true);
};

importBtn.onclick = () => importFile.click();

importFile.addEventListener('change', () => {
  const file = importFile.files[0];
  if(!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try{
      const data = JSON.parse(reader.result);
      const songs = Array.isArray(data) ? data : data.songs;
      if(!Array.isArray(songs)) throw new Error('formato inválido');

      let added = 0;
      songs.forEach(s => {
        if(s && s.id && s.title && s.artist && s.preview && !playlist.some(p => p.id === s.id)){
          playlist.push({ id:s.id, title:s.title, artist:s.artist, preview:s.preview, cover:s.cover || '' });
          added++;
        }
      });
      savePlaylist(playlist);
      renderLibList();
      refreshPlayAvailability();
      showIoMsg(added > 0 ? `Se agregaron ${added} canciones nuevas.` : 'No había canciones nuevas para agregar.', true);
    }catch(e){
      showIoMsg('No se pudo leer el archivo. ¿Es un .json exportado desde acá?', false);
    }
    importFile.value = '';
  };
  reader.readAsText(file);
});

/* ---------------- INIT ---------------- */
renderLibList();
refreshPlayAvailability();
switchTab('play');
