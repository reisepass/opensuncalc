/**
 * app.js - openSunCalc Application Logic
 * 
 * Interactive map, solar direction ray drawing, URL hash state sync,
 * search autocomplete, time scrubbing, and responsive UI.
 */

import sunCalc from './core/sun.js';

// STATE MANAGEMENT
const state = {
  lat: 51.5074,
  lng: -0.1278,
  zoom: 13,
  date: new Date(), // Selected date
  currentMinute: new Date().getHours() * 60 + new Date().getMinutes(), // Selected minute (0..1439)
  basemapIndex: 0,
  basemaps: []
};

// DOM ELEMENTS
const $ = id => document.getElementById(id);
const mapEl = $('map');
const searchInput = $('search-input');
const searchResults = $('search-results');
const btnGps = $('btn-gps');
const btnBasemap = $('btn-basemap');
const btnToday = $('btn-today');
const timeScrubber = $('time-scrubber');
const datePicker = $('date-picker');

const heroTitle = $('hero-title');
const heroTime = $('hero-time');
const heroSub = $('hero-sub');
const heroBearing = $('hero-bearing');
const heroDirection = $('hero-direction');
const scrubberCurrentTime = $('scrubber-current-time');

let map, marker, tileLayer;
let raySunset, raySunrise, rayCurrentSun, solsticePolygon, solsticeLineSummer, solsticeLineWinter;

// HELPER: Convert compass bearing to cardinal direction name (N, NE, E, SE, S, SW, W, NW)
function bearingToCardinal(bearing) {
  const directions = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const index = Math.round(bearing / 22.5) % 16;
  return directions[index];
}

// HELPER: Destination point given start lat, lng, bearing (deg), and distance (km)
function destinationPoint(lat, lng, bearing, distanceKm = 30) {
  const R = 6371; // Earth radius in km
  const rad = d => (d * Math.PI) / 180;
  const deg = r => (r * 180) / Math.PI;

  const δ = distanceKm / R;
  const θ = rad(bearing);
  const φ1 = rad(lat);
  const λ1 = rad(lng);

  const sinφ2 = Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ);
  const φ2 = Math.asin(sinφ2);
  const y = Math.sin(θ) * Math.sin(δ) * Math.cos(φ1);
  const x = Math.cos(δ) - Math.sin(φ1) * sinφ2;
  const λ2 = λ1 + Math.atan2(y, x);

  return [deg(φ2), deg(λ2)];
}

// INITIALIZE BASEMAPS & LEAFLET MAP
async function initMap() {
  try {
    const res = await fetch('./basemaps.json');
    const data = await res.json();
    state.basemaps = data.sources;
  } catch (err) {
    console.warn('Could not load basemaps.json, using fallback', err);
    state.basemaps = [{
      id: 'carto-positron',
      name: 'Carto Positron',
      url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
      subdomains: 'abcd',
      attribution: '&copy; CARTO &copy; OpenStreetMap contributors',
      maxZoom: 19
    }];
  }

  // Parse initial state from hash if present
  parseHash();

  // Create Leaflet Map
  map = L.map(mapEl, {
    zoomControl: false,
    attributionControl: false
  }).setView([state.lat, state.lng], state.zoom);

  // Load Tile Layer
  setBasemap(state.basemapIndex);

  // Create Draggable Marker
  const customIcon = L.divIcon({
    className: 'custom-pin',
    html: `<div style="
      width: 22px; 
      height: 22px; 
      background: #f97316; 
      border: 3px solid #ffffff; 
      border-radius: 50%; 
      box-shadow: 0 0 15px rgba(249,115,22,0.8);
      cursor: grab;
    "></div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11]
  });

  marker = L.marker([state.lat, state.lng], {
    draggable: true,
    icon: customIcon
  }).addTo(map);

  marker.on('drag', e => {
    const pos = e.target.getLatLng();
    state.lat = pos.lat;
    state.lng = pos.lng;
    updateCalculations();
  });

  marker.on('dragend', () => {
    syncHash();
  });

  map.on('click', e => {
    state.lat = e.latlng.lat;
    state.lng = e.latlng.lng;
    marker.setLatLng([state.lat, state.lng]);
    updateCalculations();
    syncHash();
  });

  map.on('moveend', () => {
    state.zoom = map.getZoom();
    syncHash();
  });

  // Init UI controls & calculations
  initControls();
  updateCalculations();
}

// SWITCH BASEMAP
function setBasemap(index) {
  if (!state.basemaps.length) return;
  state.basemapIndex = index % state.basemaps.length;
  const cfg = state.basemaps[state.basemapIndex];

  if (tileLayer) map.removeLayer(tileLayer);

  const options = {
    attribution: cfg.attribution,
    maxZoom: cfg.maxZoom || 19,
    r: ''
  };

  if (cfg.subdomains) {
    options.subdomains = cfg.subdomains;
  }

  tileLayer = L.tileLayer(cfg.url, options).addTo(map);

  tileLayer.on('tileerror', () => {
    console.warn('Tile load error on source:', cfg.id);
  });
}

// MAIN UPDATE & DRAWING LOGIC
function updateCalculations() {
  const activeDate = new Date(state.date);
  const hours = Math.floor(state.currentMinute / 60);
  const mins = state.currentMinute % 60;
  activeDate.setHours(hours, mins, 0, 0);

  // 1. Calculate Solar Times for the selected date
  const times = sunCalc.sunTimes({ lat: state.lat, lng: state.lng, date: state.date });
  
  // 2. Calculate Sun Position at current scrubber time
  const currentSun = sunCalc.sunAt({ lat: state.lat, lng: state.lng, date: activeDate });

  // 3. Calculate Shadow
  const shadowInfo = sunCalc.shadow({ lat: state.lat, lng: state.lng, date: activeDate, height: 1 });

  // 4. Calculate Solstice Envelope
  const yearEnv = sunCalc.yearEnvelope({ lat: state.lat, lng: state.lng, year: activeDate.getFullYear() });

  // UPDATE HERO READOUT
  const pad = n => String(n).padStart(2, '0');
  const formatTime = d => d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : 'N/A';

  const sunsetTimeStr = formatTime(times.sunset);
  const currentTimeStr = `${pad(hours)}:${pad(mins)}`;
  scrubberCurrentTime.textContent = currentTimeStr;

  if (times.sunset) {
    heroTitle.textContent = `SUNSET TODAY (${activeDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })})`;
    heroTime.textContent = sunsetTimeStr;
    const diffMs = times.sunset.getTime() - activeDate.getTime();
    const diffMins = Math.round(diffMs / 60000);

    if (diffMins > 0) {
      const h = Math.floor(diffMins / 60);
      const m = diffMins % 60;
      heroSub.textContent = `In ${h > 0 ? h + 'h ' : ''}${m}m • Sun altitude ${currentSun.altitude.toFixed(1)}°`;
    } else if (diffMins > -60) {
      heroSub.textContent = `Sunset in progress / recent • Sun altitude ${currentSun.altitude.toFixed(1)}°`;
    } else {
      heroSub.textContent = `After sunset • Sun altitude ${currentSun.altitude.toFixed(1)}°`;
    }

    const setBearing = Math.round(times.sunsetBearing || 0);
    heroBearing.textContent = `${setBearing}°`;
    heroDirection.textContent = `LOOK ${bearingToCardinal(setBearing)}`;
  } else {
    heroTitle.textContent = 'POLAR DAY / NIGHT';
    heroTime.textContent = times.polarState === 'alwaysUp' ? '24h Sun' : '24h Night';
    heroSub.textContent = `Sun altitude ${currentSun.altitude.toFixed(1)}°`;
    heroBearing.textContent = `${Math.round(currentSun.bearing)}°`;
    heroDirection.textContent = bearingToCardinal(currentSun.bearing);
  }

  // UPDATE METRICS GRID
  $('val-sunrise').textContent = formatTime(times.sunrise);
  $('val-sunrise-bearing').textContent = times.sunriseBearing ? `${Math.round(times.sunriseBearing)}° (${bearingToCardinal(times.sunriseBearing)})` : 'N/A';

  $('val-noon').textContent = formatTime(times.solarNoon);
  const noonSun = times.solarNoon ? sunCalc.sunAt({ lat: state.lat, lng: state.lng, date: times.solarNoon }) : null;
  $('val-noon-alt').textContent = noonSun ? `Alt: ${noonSun.altitude.toFixed(1)}°` : '--°';

  $('val-sunset').textContent = formatTime(times.sunset);
  $('val-sunset-bearing').textContent = times.sunsetBearing ? `${Math.round(times.sunsetBearing)}° (${bearingToCardinal(times.sunsetBearing)})` : 'N/A';

  $('val-golden').textContent = formatTime(times.goldenHourStart);

  if (times.sunrise && times.sunset) {
    const dayMins = Math.round((times.sunset - times.sunrise) / 60000);
    $('val-daylight').textContent = `${Math.floor(dayMins / 60)}h ${dayMins % 60}m`;
  } else {
    $('val-daylight').textContent = times.polarState === 'alwaysUp' ? '24h 00m' : '0h 00m';
  }

  if (shadowInfo.isNight) {
    $('val-shadow').textContent = 'Night';
    $('val-shadow-dir').textContent = 'No shadow';
  } else {
    const sLen = shadowInfo.shadowLength;
    $('val-shadow').textContent = sLen > 100 ? '> 100 m' : `${sLen.toFixed(2)} m`;
    $('val-shadow-dir').textContent = `Dir: ${Math.round(shadowInfo.shadowBearing)}°`;
  }

  // DRAW MAP RAYS
  drawMapRays(times, currentSun, yearEnv);
}

// DRAW SUN RAYS ON LEAFLET MAP
function drawMapRays(times, currentSun, yearEnv) {
  const origin = [state.lat, state.lng];
  const rayLengthKm = 40;

  // Clear previous layers
  if (raySunset) map.removeLayer(raySunset);
  if (raySunrise) map.removeLayer(raySunrise);
  if (rayCurrentSun) map.removeLayer(rayCurrentSun);
  if (solsticePolygon) map.removeLayer(solsticePolygon);
  if (solsticeLineSummer) map.removeLayer(solsticeLineSummer);
  if (solsticeLineWinter) map.removeLayer(solsticeLineWinter);

  // 1. Solstice Envelope (Summer & Winter Sunset Range)
  if (yearEnv.summerSolstice.sunsetBearing && yearEnv.winterSolstice.sunsetBearing) {
    const ptSummer = destinationPoint(state.lat, state.lng, yearEnv.summerSolstice.sunsetBearing, rayLengthKm);
    const ptWinter = destinationPoint(state.lat, state.lng, yearEnv.winterSolstice.sunsetBearing, rayLengthKm);

    solsticePolygon = L.polygon([origin, ptSummer, ptWinter], {
      color: 'transparent',
      fillColor: '#f97316',
      fillOpacity: 0.08
    }).addTo(map);

    solsticeLineSummer = L.polyline([origin, ptSummer], {
      color: 'rgba(255,255,255,0.25)',
      weight: 1,
      dashArray: '4, 4'
    }).addTo(map);

    solsticeLineWinter = L.polyline([origin, ptWinter], {
      color: 'rgba(255,255,255,0.25)',
      weight: 1,
      dashArray: '4, 4'
    }).addTo(map);
  }

  // 2. Sunrise Ray
  if (times.sunriseBearing !== null) {
    const ptRise = destinationPoint(state.lat, state.lng, times.sunriseBearing, rayLengthKm);
    raySunrise = L.polyline([origin, ptRise], {
      color: '#f59e0b',
      weight: 3.5,
      opacity: 0.85
    }).addTo(map);
  }

  // 3. Sunset Ray
  if (times.sunsetBearing !== null) {
    const ptSet = destinationPoint(state.lat, state.lng, times.sunsetBearing, rayLengthKm);
    raySunset = L.polyline([origin, ptSet], {
      color: '#f97316',
      weight: 4,
      opacity: 0.95
    }).addTo(map);
  }

  // 4. Current Sun Direction Ray
  const ptCurrent = destinationPoint(state.lat, state.lng, currentSun.bearing, rayLengthKm);
  rayCurrentSun = L.polyline([origin, ptCurrent], {
    color: '#fbbf24',
    weight: 3,
    dashArray: '6, 6',
    opacity: 0.9
  }).addTo(map);
}

// UI CONTROLS & EVENT LISTENERS
function initControls() {
  // Scrubber input
  timeScrubber.addEventListener('input', e => {
    state.currentMinute = parseInt(e.target.value, 10);
    updateCalculations();
  });

  // Date picker
  const formatDateVal = d => d.toISOString().split('T')[0];
  datePicker.value = formatDateVal(state.date);

  datePicker.addEventListener('change', e => {
    if (e.target.value) {
      state.date = new Date(e.target.value + 'T12:00:00');
      clearActiveChips();
      updateCalculations();
      syncHash();
    }
  });

  // Date Chips
  $('chip-today').addEventListener('click', () => {
    state.date = new Date();
    state.currentMinute = state.date.getHours() * 60 + state.date.getMinutes();
    timeScrubber.value = state.currentMinute;
    datePicker.value = formatDateVal(state.date);
    setActiveChip('chip-today');
    updateCalculations();
    syncHash();
  });

  $('chip-tomorrow').addEventListener('click', () => {
    const tom = new Date();
    tom.setDate(tom.getDate() + 1);
    state.date = tom;
    datePicker.value = formatDateVal(state.date);
    setActiveChip('chip-tomorrow');
    updateCalculations();
    syncHash();
  });

  $('chip-solstice-summer').addEventListener('click', () => {
    state.date = new Date(Date.UTC(new Date().getFullYear(), 5, 21, 12, 0, 0));
    datePicker.value = formatDateVal(state.date);
    setActiveChip('chip-solstice-summer');
    updateCalculations();
    syncHash();
  });

  $('chip-solstice-winter').addEventListener('click', () => {
    state.date = new Date(Date.UTC(new Date().getFullYear(), 11, 21, 12, 0, 0));
    datePicker.value = formatDateVal(state.date);
    setActiveChip('chip-solstice-winter');
    updateCalculations();
    syncHash();
  });

  // GPS Button
  btnGps.addEventListener('click', () => {
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        pos => {
          state.lat = pos.coords.latitude;
          state.lng = pos.coords.longitude;
          map.flyTo([state.lat, state.lng], 14);
          marker.setLatLng([state.lat, state.lng]);
          updateCalculations();
          syncHash();
        },
        err => alert('GPS location failed or denied.'),
        { enableHighAccuracy: true }
      );
    }
  });

  // Basemap Cycle Button
  btnBasemap.addEventListener('click', () => {
    setBasemap(state.basemapIndex + 1);
  });

  // Today Reset Button
  btnToday.addEventListener('click', () => {
    $('chip-today').click();
  });

  // Search Autocomplete via Photon API (Komoot)
  let searchTimeout;
  searchInput.addEventListener('input', e => {
    clearTimeout(searchTimeout);
    const query = e.target.value.trim();

    if (query.length < 2) {
      searchResults.classList.remove('active');
      return;
    }

    searchTimeout = setTimeout(async () => {
      try {
        const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=5`);
        const data = await res.json();

        searchResults.innerHTML = '';
        if (data.features && data.features.length) {
          data.features.forEach(feat => {
            const props = feat.properties;
            const name = [props.name, props.city, props.country].filter(Boolean).join(', ');
            const [lng, lat] = feat.geometry.coordinates;

            const item = document.createElement('div');
            item.className = 'search-item';
            item.textContent = name;
            item.addEventListener('click', () => {
              state.lat = lat;
              state.lng = lng;
              map.flyTo([lat, lng], 13);
              marker.setLatLng([lat, lng]);
              searchInput.value = props.name || name;
              searchResults.classList.remove('active');
              updateCalculations();
              syncHash();
            });
            searchResults.appendChild(item);
          });
          searchResults.classList.add('active');
        } else {
          searchResults.classList.remove('active');
        }
      } catch (err) {
        console.warn('Search error:', err);
      }
    }, 250);
  });

  // Close search results when clicking outside
  document.addEventListener('click', e => {
    if (!searchInput.contains(e.target) && !searchResults.contains(e.target)) {
      searchResults.classList.remove('active');
    }
  });
}

function clearActiveChips() {
  document.querySelectorAll('.chip-btn').forEach(c => c.classList.remove('active'));
}

function setActiveChip(id) {
  clearActiveChips();
  $(id)?.classList.add('active');
}

// URL HASH SYNCING
function syncHash() {
  const pad = n => String(n).padStart(2, '0');
  const yyyy = state.date.getFullYear();
  const mm = pad(state.date.getMonth() + 1);
  const dd = pad(state.date.getDate());
  const dateStr = `${yyyy}-${mm}-${dd}`;

  const hh = pad(Math.floor(state.currentMinute / 60));
  const min = pad(state.currentMinute % 60);
  const timeStr = `${hh}:${min}`;

  const hash = `#/@${state.lat.toFixed(4)},${state.lng.toFixed(4)},${state.zoom}/${dateStr}/${timeStr}`;
  history.replaceState(null, '', hash);
}

function parseHash() {
  const hash = window.location.hash;
  if (!hash) return;

  // Format 1: #/@lat,lng,zoom/YYYY-MM-DD/HH:mm
  // Format 2: #/lat,lng,zoom/YYYY.MM.DD/HH:mm/1/3 (SunCalc compat)
  const match1 = hash.match(/#\/@(-?\d+\.\d+),(-?\d+\.\d+),(\d+)\/(\d{4}-\d{2}-\d{2})\/(\d{2}:\d{2})/);
  if (match1) {
    state.lat = parseFloat(match1[1]);
    state.lng = parseFloat(match1[2]);
    state.zoom = parseInt(match1[3], 10);
    state.date = new Date(match1[4] + 'T12:00:00');
    const [h, m] = match1[5].split(':').map(Number);
    state.currentMinute = h * 60 + m;
    return;
  }

  const match2 = hash.match(/#\/(-?\d+\.\d+),(-?\d+\.\d+),(\d+)\/(\d{4}\.\d{2}\.\d{2})\/(\d{2}:\d{2})/);
  if (match2) {
    state.lat = parseFloat(match2[1]);
    state.lng = parseFloat(match2[2]);
    state.zoom = parseInt(match2[3], 10);
    state.date = new Date(match2[4].replace(/\./g, '-') + 'T12:00:00');
    const [h, m] = match2[5].split(':').map(Number);
    state.currentMinute = h * 60 + m;
  }
}

// START APP WHEN DOM IS READY
window.addEventListener('DOMContentLoaded', initMap);
