/* ==========================================================================
   SKYLINE — app.js
   Weather + air quality are pulled from Open-Meteo (free, no key required).
   An OPTIONAL OpenWeatherMap key can be dropped in below for extra polish
   (better geocoding, historical data) but nothing here depends on it.
   ========================================================================== */

const CONFIG = {
  // Optional. Leave blank — the app works fully without it.
  OPENWEATHER_API_KEY: '',
  WEATHER_BASE: 'https://api.open-meteo.com/v1/forecast',
  AIR_BASE: 'https://air-quality-api.open-meteo.com/v1/air-quality',
  GEOCODE_BASE: 'https://geocoding-api.open-meteo.com/v1/search',
  CACHE_MS: 5 * 60 * 1000
};

const dataCache = new Map();
function cacheKey(type, lat, lon){ return `${type}_${lat.toFixed(2)}_${lon.toFixed(2)}`; }
function getCache(k){ const c = dataCache.get(k); return (c && Date.now()-c.t < CONFIG.CACHE_MS) ? c.v : null; }
function setCache(k,v){ dataCache.set(k, {v, t: Date.now()}); }

const FAVORITE_CITIES = [
  { name: 'New Delhi', lat: 28.6139, lon: 77.2090 },
  { name: 'Mumbai', lat: 19.0760, lon: 72.8777 },
  { name: 'Bangalore', lat: 12.9716, lon: 77.5946 },
  { name: 'Jaipur', lat: 26.9124, lon: 75.7873 },
  { name: 'Kolkata', lat: 22.5726, lon: 88.3639 },
  { name: 'Chennai', lat: 13.0827, lon: 80.2707 },
  { name: 'Hyderabad', lat: 17.3850, lon: 78.4867 },
  { name: 'Pune', lat: 18.5204, lon: 73.8567 }
];

let currentCity = FAVORITE_CITIES[0];
let map = null;
let markers = [];
let skybandRAF = null;
let earthRenderer = null;
let latestAir = null;
let latestWeather = null;

/* ---------------------------- AQI helpers ---------------------------- */
// US EPA AQI breakpoints
function getAQIInfo(aqi){
  if (aqi == null) return { label:'—', color:'#8B96A3', advisory:'No data yet.', key:'unknown' };
  if (aqi <= 50)  return { label:'Good', color:'var(--aqi-good)', advisory:'Air quality is satisfactory. Enjoy normal outdoor activity.', key:'good' };
  if (aqi <= 100) return { label:'Moderate', color:'var(--aqi-moderate)', advisory:'Acceptable, but unusually sensitive people should consider limiting prolonged exertion outdoors.', key:'moderate' };
  if (aqi <= 150) return { label:'Unhealthy for Sensitive Groups', color:'var(--aqi-sensitive)', advisory:'Children, elderly, and people with respiratory or heart conditions should reduce prolonged outdoor exertion.', key:'sensitive' };
  if (aqi <= 200) return { label:'Unhealthy', color:'var(--aqi-unhealthy)', advisory:'Everyone may begin to experience health effects. Limit outdoor exertion.', key:'unhealthy' };
  if (aqi <= 300) return { label:'Very Unhealthy', color:'var(--aqi-very)', advisory:'Health alert: everyone may experience more serious effects. Avoid outdoor exertion.', key:'very' };
  return { label:'Hazardous', color:'var(--aqi-hazard)', advisory:'Emergency conditions. Stay indoors and keep activity levels low.', key:'hazard' };
}

/* ---------------------------- Fetching ---------------------------- */
async function fetchWeather(lat, lon){
  const key = cacheKey('w', lat, lon);
  const cached = getCache(key);
  if (cached) return cached;
  const url = `${CONFIG.WEATHER_BASE}?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code,visibility` +
    `&hourly=precipitation_probability,temperature_2m` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset` +
    `&timezone=auto&forecast_days=7`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('weather fetch failed');
  const data = await res.json();
  setCache(key, data);
  return data;
}

async function fetchAirQuality(lat, lon){
  const key = cacheKey('a', lat, lon);
  const cached = getCache(key);
  if (cached) return cached;
  const url = `${CONFIG.AIR_BASE}?latitude=${lat}&longitude=${lon}` +
    `&current=us_aqi,pm2_5,pm10,ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide` +
    `&hourly=us_aqi&timezone=auto&forecast_days=2`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('air quality fetch failed');
  const data = await res.json();
  setCache(key, data);
  return data;
}

async function geocodeCity(query){
  const url = `${CONFIG.GEOCODE_BASE}?name=${encodeURIComponent(query)}&count=5&language=en&format=json`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = await res.json();
  return data.results || [];
}

/* ---------------------------- Weather icons ---------------------------- */
function weatherEmoji(code){
  if (code === 0) return '☀️';
  if ([1,2].includes(code)) return '🌤️';
  if (code === 3) return '☁️';
  if ([45,48].includes(code)) return '🌫️';
  if ([51,53,55,56,57].includes(code)) return '🌦️';
  if ([61,63,65,66,67,80,81,82].includes(code)) return '🌧️';
  if ([71,73,75,77,85,86].includes(code)) return '❄️';
  if ([95,96,99].includes(code)) return '⛈️';
  return '🌡️';
}

/* ---------------------------- Rendering ---------------------------- */
function renderReadings(weather, air){
  const c = air.current, w = weather.current;
  const aqi = Math.round(c.us_aqi);
  const info = getAQIInfo(aqi);

  document.getElementById('aqiNumber').textContent = aqi;
  document.getElementById('aqiNumber').style.color = info.color;
  document.getElementById('aqiCategory').textContent = info.label;
  document.getElementById('aqiCategory').style.color = info.color;
  document.getElementById('aqiAdvisory').textContent = info.advisory;

  document.getElementById('pollutantRow').innerHTML = `
    <span class="pollutant-chip">PM2.5 ${c.pm2_5?.toFixed(1) ?? '--'}</span>
    <span class="pollutant-chip">PM10 ${c.pm10?.toFixed(1) ?? '--'}</span>
    <span class="pollutant-chip">O₃ ${c.ozone?.toFixed(0) ?? '--'}</span>
    <span class="pollutant-chip">NO₂ ${c.nitrogen_dioxide?.toFixed(0) ?? '--'}</span>
    <span class="pollutant-chip">SO₂ ${c.sulphur_dioxide?.toFixed(0) ?? '--'}</span>
    <span class="pollutant-chip">CO ${c.carbon_monoxide?.toFixed(0) ?? '--'}</span>
  `;

  document.getElementById('tempValue').textContent = `${Math.round(w.temperature_2m)}°C`;
  document.getElementById('feelsLike').textContent = `feels like ${Math.round(w.apparent_temperature)}°C`;
  document.getElementById('humidityValue').textContent = `${w.relative_humidity_2m}%`;
  document.getElementById('windValue').textContent = `wind ${Math.round(w.wind_speed_10m)} km/h`;

  document.getElementById('locationName').textContent = currentCity.name;
  drawSkyband(aqi);
  renderCitySidebarValue(currentCity.name, aqi);
}

function renderForecast(weather){
  const d = weather.daily;
  const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const strip = d.time.map((date, i) => {
    const dt = new Date(date);
    return `
      <div class="card glass forecast-day">
        <div class="d">${days[dt.getDay()]}</div>
        <div class="icon">${weatherEmoji(d.weather_code[i])}</div>
        <div class="hi">${Math.round(d.temperature_2m_max[i])}°</div>
        <div class="lo">${Math.round(d.temperature_2m_min[i])}°</div>
      </div>`;
  }).join('');
  document.getElementById('forecastStrip').innerHTML = strip;
  renderMoonPhase();
}

function renderPrecipChart(weather){
  const canvas = document.getElementById('precipChart');
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 600, h = 180;
  canvas.width = w * dpr; canvas.height = h * dpr;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0,0,w,h);

  const probs = weather.hourly.precipitation_probability.slice(0, 24);
  const barW = w / probs.length;
  const styles = getComputedStyle(document.documentElement);
  ctx.fillStyle = styles.getPropertyValue('--steel').trim() || '#4A6FA1';
  probs.forEach((p, i) => {
    const barH = (p/100) * (h - 20);
    ctx.globalAlpha = 0.35 + (p/100)*0.65;
    ctx.fillRect(i*barW + 2, h - barH - 14, barW - 4, barH);
  });
  ctx.globalAlpha = 1;
  ctx.fillStyle = styles.getPropertyValue('--text-muted').trim() || '#666';
  ctx.font = '10px Inter';
  ctx.fillText('now', 2, h - 2);
  ctx.fillText('+24h', w - 30, h - 2);
}

function renderMoonPhase(){
  const now = new Date();
  const lunarCycle = 29.53058867;
  const known = new Date(Date.UTC(2000,0,6,18,14));
  const diff = (now - known) / 86400000;
  const phase = ((diff % lunarCycle) + lunarCycle) % lunarCycle;
  const frac = phase / lunarCycle;
  let name, icon;
  if (frac < 0.03 || frac > 0.97) { name='New Moon'; icon='🌑'; }
  else if (frac < 0.22) { name='Waxing Crescent'; icon='🌒'; }
  else if (frac < 0.28) { name='First Quarter'; icon='🌓'; }
  else if (frac < 0.47) { name='Waxing Gibbous'; icon='🌔'; }
  else if (frac < 0.53) { name='Full Moon'; icon='🌕'; }
  else if (frac < 0.72) { name='Waning Gibbous'; icon='🌖'; }
  else if (frac < 0.78) { name='Last Quarter'; icon='🌗'; }
  else { name='Waning Crescent'; icon='🌘'; }
  document.getElementById('moonIcon').textContent = icon;
  document.getElementById('moonPhase').textContent = name;
}

/* ---------------------------- Sky band (signature element) ---------------------------- */
function drawSkyband(aqi){
  const canvas = document.getElementById('skybandCanvas');
  const ctx = canvas.getContext('2d');
  const info = getAQIInfo(aqi);
  const dpr = window.devicePixelRatio || 1;
  const parent = canvas.parentElement;
  const w = parent.clientWidth, h = parent.clientHeight;
  canvas.width = w*dpr; canvas.height = h*dpr;
  ctx.scale(dpr, dpr);

  // turbulence increases with AQI: clean air = slow calm gradient, dirty air = fast noisy motion
  const turbulence = Math.min(1, aqi/300);
  const colorMap = {
    good:'#4FB477', moderate:'#E4C05C', sensitive:'#E08D4B',
    unhealthy:'#D9534F', very:'#8E5FA8', hazard:'#7A2E32', unknown:'#4A6FA1'
  };
  const base = colorMap[info.key];
  document.getElementById('skybandLabel').textContent =
    aqi==null ? 'Reading the air…' : `${currentCity.name} · AQI ${aqi} · ${info.label}`;

  if (skybandRAF) cancelAnimationFrame(skybandRAF);
  let t = 0;
  function frame(){
    t += 0.006 + turbulence*0.02;
    ctx.clearRect(0,0,w,h);
    const grad = ctx.createLinearGradient(0,0,w,h);
    const wobble = Math.sin(t) * (10 + turbulence*30);
    grad.addColorStop(0, shade(base, 18));
    grad.addColorStop(0.5 + Math.sin(t*0.7)*0.08, base);
    grad.addColorStop(1, shade(base, -22));
    ctx.fillStyle = grad;
    ctx.fillRect(0,0,w,h);

    // noise streaks scaled by turbulence — visualizes "dirty" vs "clear" air
    const streaks = Math.round(4 + turbulence*22);
    ctx.globalAlpha = 0.08 + turbulence*0.12;
    for(let i=0;i<streaks;i++){
      const y = (Math.sin(t*1.3 + i)*0.5+0.5) * h;
      const x = ((t*40 + i*70) % (w+200)) - 100;
      ctx.fillStyle = '#fff';
      ctx.fillRect(x, y, 60 + wobble, 2);
    }
    ctx.globalAlpha = 1;
    skybandRAF = requestAnimationFrame(frame);
  }
  frame();
}
function shade(hex, percent){
  const n = parseInt(hex.slice(1),16);
  const r = Math.min(255,Math.max(0,(n>>16)+percent));
  const g = Math.min(255,Math.max(0,((n>>8)&0xff)+percent));
  const b = Math.min(255,Math.max(0,(n&0xff)+percent));
  return `rgb(${r},${g},${b})`;
}

/* ---------------------------- 3D Earth (ambient, restrained) ---------------------------- */
function init3DEarth(){
  const mount = document.getElementById('earthMount');
  if (!mount){ console.warn('[Skyline] #earthMount not found in the DOM'); return; }
  if (!window.THREE){ console.warn('[Skyline] THREE is undefined — the three.min.js <script> tag did not load. Check your network/CDN access.'); return; }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha:true, antialias:true });
  } catch(e){
    console.warn('[Skyline] WebGL is unavailable in this browser/context — skipping the 3D globe.', e);
    return;
  }

  const w = 68, h = 68;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, w/h, 0.1, 10);
  camera.position.z = 2.6;
  renderer.setSize(w,h);
  mount.innerHTML = '';
  mount.appendChild(renderer.domElement);

  const geo = new THREE.SphereGeometry(1, 32, 32);
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  const mat = new THREE.MeshStandardMaterial({ color:0x4A6FA1, roughness:0.7 });
  const EARTH_TEXTURE_URLS = [
    'https://unpkg.com/three@0.152.2/examples/textures/planets/earth_atmos_2048.jpg',
    'https://raw.githubusercontent.com/mrdoob/three.js/r152/examples/textures/planets/earth_atmos_2048.jpg'
  ];
  function tryLoadTexture(i){
    if (i >= EARTH_TEXTURE_URLS.length){
      console.warn('[Skyline] All earth texture sources failed — keeping the plain blue sphere.');
      return;
    }
    loader.load(
      EARTH_TEXTURE_URLS[i],
      (tex)=>{ mat.map = tex; mat.needsUpdate = true; },
      undefined,
      ()=>{ console.warn(`[Skyline] Earth texture source ${i+1} failed, trying next…`); tryLoadTexture(i+1); }
    );
  }
  tryLoadTexture(0);
  const sphere = new THREE.Mesh(geo, mat);
  scene.add(sphere);
  scene.add(new THREE.AmbientLight(0xffffff, 0.7));
  const sun = new THREE.DirectionalLight(0xffffff, 0.8);
  sun.position.set(3,2,4);
  scene.add(sun);

  earthRenderer = { renderer, scene, camera, sphere };
  (function animate(){
    sphere.rotation.y += 0.004;
    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  })();
}

/* ---------------------------- Map ---------------------------- */
function initMap(){
  map = L.map('map').setView([currentCity.lat, currentCity.lon], 5);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(map);
  updateMapMarkers();
}

async function updateMapMarkers(){
  if (!map) return;
  markers.forEach(m => map.removeLayer(m));
  markers = [];
  for (const city of FAVORITE_CITIES){
    try {
      const air = await fetchAirQuality(city.lat, city.lon);
      const aqi = Math.round(air.current.us_aqi);
      const info = getAQIInfo(aqi);
      const marker = L.circleMarker([city.lat, city.lon], {
        radius: 9, color: info.color, fillColor: info.color, fillOpacity: 0.85, weight: 2
      }).addTo(map).bindPopup(`<b>${city.name}</b><br>AQI ${aqi} · ${info.label}`);
      marker.on('click', () => selectCity(city));
      markers.push(marker);
    } catch(e) { /* skip city on failure */ }
  }
}

/* ---------------------------- Sidebar & city selection ---------------------------- */
function populateCitySidebar(){
  const list = document.getElementById('cityList');
  list.innerHTML = FAVORITE_CITIES.map(c => `
    <div class="city-row" data-name="${c.name}">
      <div class="dot" style="background:#8B96A3"></div>
      <div class="name">${c.name}</div>
      <div class="val mono" id="val-${c.name.replace(/\s+/g,'')}">--</div>
    </div>
  `).join('');
  list.querySelectorAll('.city-row').forEach(row => {
    row.addEventListener('click', () => {
      const city = FAVORITE_CITIES.find(c => c.name === row.dataset.name);
      if (city) selectCity(city);
    });
  });
}

function renderCitySidebarValue(name, aqi){
  document.querySelectorAll('.city-row').forEach(r => r.classList.toggle('active', r.dataset.name === name));
  const el = document.getElementById(`val-${name.replace(/\s+/g,'')}`);
  if (el) el.textContent = aqi;
  const dot = document.querySelector(`.city-row[data-name="${CSS.escape(name)}"] .dot`);
  if (dot) dot.style.background = getAQIInfo(aqi).color;
}

async function selectCity(city){
  currentCity = city;
  document.getElementById('locationName').textContent = city.name + ' — loading…';
  try {
    const [weather, air] = await Promise.all([
      fetchWeather(city.lat, city.lon),
      fetchAirQuality(city.lat, city.lon)
    ]);
    latestWeather = weather; latestAir = air;
    renderReadings(weather, air);
    renderForecast(weather);
    renderPrecipChart(weather);
    computeBestWindows();
    if (map) map.setView([city.lat, city.lon], 6);
  } catch(e){
    document.getElementById('locationName').textContent = city.name + ' — data unavailable';
  }
}

/* ---------------------------- Search ---------------------------- */
async function handleSearch(){
  const q = document.getElementById('citySearch').value.trim();
  if (!q) return;
  const results = document.getElementById('searchResults');
  results.innerHTML = 'Searching…';
  const matches = await geocodeCity(q);
  if (!matches.length){ results.innerHTML = 'No matches found.'; return; }
  results.innerHTML = matches.map(m => `
    <div class="city-row" data-lat="${m.latitude}" data-lon="${m.longitude}" data-name="${m.name}">
      <div class="name">${m.name}${m.admin1 ? ', '+m.admin1 : ''} <span style="opacity:.6">${m.country ?? ''}</span></div>
    </div>
  `).join('');
  results.querySelectorAll('.city-row').forEach(row => {
    row.addEventListener('click', () => {
      const city = { name: row.dataset.name, lat: parseFloat(row.dataset.lat), lon: parseFloat(row.dataset.lon) };
      if (!FAVORITE_CITIES.some(c => c.name === city.name)) {
        FAVORITE_CITIES.push(city);
        populateCitySidebar();
      }
      selectCity(city);
      results.innerHTML = '';
      document.getElementById('citySearch').value = '';
    });
  });
}

/* ---------------------------- Tabs & theme ---------------------------- */
function initTabs(){
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
      if (btn.dataset.tab === 'map' && map) setTimeout(()=>map.invalidateSize(), 50);
    });
  });
}

function initTheme(){
  const saved = localStorage.getItem('skyline_theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved);
  updateThemeLabel(saved);
  document.getElementById('themeToggle').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('skyline_theme', next);
    updateThemeLabel(next);
  });
}
function updateThemeLabel(theme){
  document.getElementById('themeToggle').textContent = theme === 'dark' ? '☀️ Light mode' : '🌙 Dark mode';
}

function tickClock(){
  document.getElementById('clock').textContent = new Date().toLocaleString(undefined, {
    weekday:'short', hour:'2-digit', minute:'2-digit'
  });
}

/* ---------------------------- Health Assistant ---------------------------- */
let selectedConditions = new Set();
function initHealthAssistant(){
  document.querySelectorAll('#conditionChips .chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const cond = chip.dataset.cond;
      chip.classList.toggle('selected');
      selectedConditions.has(cond) ? selectedConditions.delete(cond) : selectedConditions.add(cond);
    });
  });
  document.getElementById('assessBtn').addEventListener('click', assessHealthRisk);
}

function assessHealthRisk(){
  const aqi = latestAir ? Math.round(latestAir.current.us_aqi) : null;
  const age = parseInt(document.getElementById('healthAge').value) || null;
  const activity = document.getElementById('healthActivity').value;
  const info = getAQIInfo(aqi);

  let riskScore = (aqi || 0) / 100;
  if (age && (age < 12 || age > 65)) riskScore *= 1.4;
  if (activity === 'high') riskScore *= 1.25;
  if (selectedConditions.has('asthma') || selectedConditions.has('heart')) riskScore *= 1.5;
  if (selectedConditions.has('pregnancy') || selectedConditions.has('child')) riskScore *= 1.3;

  let level, advice = [];
  if (riskScore < 0.6){ level = 'Low personal risk'; }
  else if (riskScore < 1.2){ level = 'Moderate personal risk'; }
  else if (riskScore < 2){ level = 'High personal risk'; }
  else { level = 'Very high personal risk'; }

  advice.push(aqi <= 100 ? 'Normal outdoor activity is fine.' : 'Consider shifting outdoor exertion to a cleaner window if possible.');
  if (selectedConditions.has('asthma')) advice.push('Keep rescue inhaler accessible; watch for early symptoms like tightness or coughing.');
  if (selectedConditions.has('heart')) advice.push('Avoid sudden strenuous exertion outdoors on higher-AQI days.');
  if (selectedConditions.has('pregnancy')) advice.push('Limit prolonged outdoor exposure above moderate AQI.');
  if (selectedConditions.has('child') || selectedConditions.has('elderly')) advice.push('Children and older adults should shorten outdoor play/errands on unhealthy-AQI days.');
  if (activity === 'high' && aqi > 100) advice.push('Swap high-intensity outdoor workouts for an indoor session today.');
  if (aqi > 150) advice.push('An N95/KN95 mask meaningfully reduces PM2.5 exposure outdoors.');

  document.getElementById('riskOutput').innerHTML = `
    <div class="risk-banner glass" style="border-left-color:${info.color}">
      <div class="aqi-category" style="color:${info.color}">${level}</div>
      <div class="aqi-advisory">Based on AQI ${aqi ?? '--'} (${info.label}) and your profile.</div>
      <ul class="precaution-list">${advice.map(a => `<li>${a}</li>`).join('')}</ul>
    </div>
  `;
}

/* ---------------------------- Scheduler ---------------------------- */
const ACTIVITY_TYPES = {
  'run': { name:'Morning Run', icon:'🏃' },
  'cycle': { name:'Cycling', icon:'🚴' },
  'walk': { name:'Walk', icon:'🚶' },
  'yoga': { name:'Outdoor Yoga', icon:'🧘' },
  'park': { name:'Park Visit', icon:'🏞️' },
  'sports': { name:'Outdoor Sports', icon:'⚽' },
  'commute': { name:'Commute', icon:'🏢' },
  'garden': { name:'Gardening', icon:'🌱' }
};
let scheduledActivities = [];

function initScheduler(){
  const grid = document.getElementById('activityGrid');
  grid.innerHTML = Object.entries(ACTIVITY_TYPES).map(([key,a]) => `
    <div class="activity-opt glass" data-key="${key}">
      <span class="ic">${a.icon}</span>${a.name}
    </div>
  `).join('');
  grid.querySelectorAll('.activity-opt').forEach(opt => {
    opt.addEventListener('click', () => {
      const key = opt.dataset.key;
      if (!scheduledActivities.includes(key)) scheduledActivities.push(key);
      computeBestWindows();
    });
  });
}

function computeBestWindows(){
  const list = document.getElementById('scheduleList');
  if (!latestAir || !scheduledActivities.length){
    list.innerHTML = '<p style="font-size:12.5px;color:var(--text-muted);">Pick an activity above to see the cleanest hours to do it.</p>';
    return;
  }
  const hourly = latestAir.hourly;
  const now = new Date();
  const upcoming = hourly.time.map((t,i) => ({ time: new Date(t), aqi: hourly.us_aqi[i] }))
    .filter(h => h.time >= now).slice(0, 48);
  if (!upcoming.length){ list.innerHTML = ''; return; }

  const best = upcoming.reduce((a,b) => a.aqi < b.aqi ? a : b);
  const worst = upcoming.reduce((a,b) => a.aqi > b.aqi ? a : b);

  list.innerHTML = scheduledActivities.map(key => {
    const a = ACTIVITY_TYPES[key];
    return `
      <div class="schedule-item">
        <span>${a.icon} ${a.name}</span>
        <span class="win window-good">Best: ${fmtHour(best.time)} (AQI ${Math.round(best.aqi)})</span>
        <span class="win window-bad">Avoid: ${fmtHour(worst.time)} (AQI ${Math.round(worst.aqi)})</span>
      </div>`;
  }).join('');
}
function fmtHour(d){ return d.toLocaleString(undefined,{ weekday:'short', hour:'numeric' }); }

/* ---------------------------- Init ---------------------------- */
// Each step is isolated: if one throws (e.g. map or globe fails to load),
// it's logged to the console but the rest of the app still starts up.
function safeInit(name, fn){
  try { fn(); }
  catch(e){ console.error(`[Skyline] ${name} failed to initialize:`, e); }
}

document.addEventListener('DOMContentLoaded', () => {
  safeInit('theme', initTheme);
  safeInit('tabs', initTabs);
  safeInit('city sidebar', populateCitySidebar);
  safeInit('map', initMap);
  safeInit('health assistant', initHealthAssistant);
  safeInit('scheduler', initScheduler);
  safeInit('3D earth', init3DEarth);
  safeInit('clock', () => { tickClock(); setInterval(tickClock, 30000); });

  safeInit('search wiring', () => {
    document.getElementById('searchBtn').addEventListener('click', handleSearch);
    document.getElementById('citySearch').addEventListener('keydown', e => { if (e.key === 'Enter') handleSearch(); });
  });

  safeInit('key note', () => {
    const note = document.getElementById('keyNote');
    note.innerHTML = 'Weather and air quality run on the free Open-Meteo API — no key needed. Add an OpenWeatherMap key in <code>CONFIG.OPENWEATHER_API_KEY</code> (app.js) later if you want to extend it.';
  });

  safeInit('initial city load', () => selectCity(currentCity));

  window.addEventListener('resize', () => {
    if (latestAir) safeInit('skyband resize', () => drawSkyband(Math.round(latestAir.current.us_aqi)));
    if (latestWeather) safeInit('precip chart resize', () => renderPrecipChart(latestWeather));
  });
});