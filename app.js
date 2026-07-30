/**
 * app.js - openSunCalc Minimal Application Logic
 * 
 * Interactive map, labeled solar direction rays, URL hash state sync,
 * search autocomplete, time scrubbing, and ultra-minimal mobile UI.
 */

import sunCalc from './core/sun.js';

// STATE MANAGEMENT
const state = {
  lat: 52.5174,
  lng: 13.3951,
  zoom: 13,
  date: new Date(),
  currentMinute: new Date().getHours() * 60 + new Date().getMinutes(),
  basemapIndex: 0,
  basemaps: []
};

// DOM ELEMENTS
const $ = id => document.getElementById(id);
const mapEl = $('map');
const searchInput = $('search-input');
const searchResults = $('search-results');
const btnGps = $('btn-gps');
const btnToday = $('btn-today');
const btnToggleDetails = $('btn-toggle-details');
const expandedPanel = $('expanded-panel');

const timeScrubber = $('time-scrubber');
const datePicker = $('date-picker');

const heroBadge = $('hero-badge');
const heroTime = $('hero-time');
const heroSub = $('hero-sub');
const heroBearing = $('hero-bearing');
const heroDirection = $('hero-direction');
const scrubberCurrentTime = $('scrubber-current-time');

let map, marker, tileLayer;
let raySunset, raySunrise, rayCurrentSun, solsticePolygon;

// HELPER: Convert compass bearing to cardinal direction name
function bearingToCardinal(bearing) {
  const directions = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const index = Math.round(bearing / 22.5) % 16;
  return directions[index];
}

// HELPER: Destination point given start lat, lng, bearing (deg), and distance (km)
function destinationPoint(lat, lng, bearing, distanceKm = 15) {
  const R = 6371;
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
    const res = await fetch('./basemaps.json?v=3');
    const data = await res.json();
    state.basemaps = data.sources;
  } catch (err) {
    state.basemaps = [{
      id: 'carto-positron',
      name: 'Carto Positron',
      url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
      subdomains: 'abcd',
      attribution: '&copy; CARTO &copy; OpenStreetMap'
    }];
  }

  parseHash();

  map = L.map(mapEl, {
    zoomControl: false,
    attributionControl: false
  }).setView([state.lat, state.lng], state.zoom);

  setBasemap(state.basemapIndex);

  const customIcon = L.divIcon({
    className: 'custom-pin',
    html: `<div style="
      width: 20px; 
      height: 20px; 
      background: #f97316; 
      border: 3px solid #ffffff; 
      border-radius: 50%; 
      box-shadow: 0 0 12px rgba(249,115,22,0.9);
      cursor: grab;
    "></div>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10]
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

  marker.on('dragend', () => syncHash());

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

  initControls();
  updateCalculations();
}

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

  if (cfg.subdomains) options.subdomains = cfg.subdomains;

  tileLayer = L.tileLayer(cfg.url, options).addTo(map);
}

// MAIN CALCULATIONS & LABELED RAYS
function updateCalculations() {
  const activeDate = new Date(state.date);
  const hours = Math.floor(state.currentMinute / 60);
  const mins = state.currentMinute % 60;
  activeDate.setHours(hours, mins, 0, 0);

  const times = sunCalc.sunTimes({ lat: state.lat, lng: state.lng, date: state.date });
  const currentSun = sunCalc.sunAt({ lat: state.lat, lng: state.lng, date: activeDate });
  const yearEnv = sunCalc.yearEnvelope({ lat: state.lat, lng: state.lng, year: activeDate.getFullYear() });

  const pad = n => String(n).padStart(2, '0');
  const formatTime = d => d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : 'N/A';

  const sunsetTimeStr = formatTime(times.sunset);
  const currentTimeStr = `${pad(hours)}:${pad(mins)}`;
  scrubberCurrentTime.textContent = currentTimeStr;

  if (times.sunset) {
    heroBadge.textContent = `🌅 SUNSET TODAY`;
    heroTime.textContent = sunsetTimeStr;
    const diffMs = times.sunset.getTime() - activeDate.getTime();
    const diffMins = Math.round(diffMs / 60000);

    if (diffMins > 0) {
      const h = Math.floor(diffMins / 60);
      const m = diffMins % 60;
      heroSub.textContent = `In ${h > 0 ? h + 'h ' : ''}${m}m • Sun ${currentSun.altitude.toFixed(1)}°`;
    } else {
      heroSub.textContent = `Sun altitude ${currentSun.altitude.toFixed(1)}°`;
    }

    const setBearing = Math.round(times.sunsetBearing || 0);
    heroBearing.textContent = `${setBearing}°`;
    heroDirection.textContent = bearingToCardinal(setBearing);
  } else {
    heroBadge.textContent = 'POLAR DAY/NIGHT';
    heroTime.textContent = times.polarState === 'alwaysUp' ? '24h Sun' : '24h Night';
    heroSub.textContent = `Sun ${currentSun.altitude.toFixed(1)}°`;
    heroBearing.textContent = `${Math.round(currentSun.bearing)}°`;
    heroDirection.textContent = bearingToCardinal(currentSun.bearing);
  }

  $('val-sunrise').textContent = formatTime(times.sunrise);
  $('val-noon').textContent = formatTime(times.solarNoon);
  $('val-sunset').textContent = formatTime(times.sunset);

  drawMapRays(times, currentSun, yearEnv, activeDate);
}

// DRAW RAYS WITH ON-MAP TEXT LABELS PROXIMATE TO PIN
function drawMapRays(times, currentSun, yearEnv, activeDate) {
  const origin = [state.lat, state.lng];
  const rayLengthKm = 25;
  const labelDistKm = 1.8; // Position label close to pin so it is always on screen

  if (raySunset) map.removeLayer(raySunset);
  if (raySunrise) map.removeLayer(raySunrise);
  if (rayCurrentSun) map.removeLayer(rayCurrentSun);
  if (solsticePolygon) map.removeLayer(solsticePolygon);

  const pad = n => String(n).padStart(2, '0');
  const formatTime = d => d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : 'N/A';

  // 1. Solstice Sector
  if (yearEnv.summerSolstice.sunsetBearing && yearEnv.winterSolstice.sunsetBearing) {
    const ptSummer = destinationPoint(state.lat, state.lng, yearEnv.summerSolstice.sunsetBearing, rayLengthKm);
    const ptWinter = destinationPoint(state.lat, state.lng, yearEnv.winterSolstice.sunsetBearing, rayLengthKm);

    solsticePolygon = L.polygon([origin, ptSummer, ptWinter], {
      color: 'transparent',
      fillColor: '#f97316',
      fillOpacity: 0.08
    }).addTo(map);
  }

  const createLabelMarker = (latlng, text, colorClass) => {
    const icon = L.divIcon({
      className: `map-line-label ${colorClass}`,
      html: `<div>${text}</div>`,
      iconSize: null
    });
    return L.marker(latlng, { icon, interactive: false });
  };

  // 2. Sunrise Ray & Label
  if (times.sunriseBearing !== null) {
    const ptRise = destinationPoint(state.lat, state.lng, times.sunriseBearing, rayLengthKm);
    const ptRiseLabel = destinationPoint(state.lat, state.lng, times.sunriseBearing, labelDistKm);
    const riseStr = formatTime(times.sunrise);
    const riseBearing = Math.round(times.sunriseBearing);

    raySunrise = L.layerGroup([
      L.polyline([origin, ptRise], { color: '#f59e0b', weight: 3.5, opacity: 0.95 }),
      createLabelMarker(ptRiseLabel, `🌅 Sunrise ${riseStr} (${riseBearing}° ${bearingToCardinal(riseBearing)})`, 'sunrise')
    ]).addTo(map);
  }

  // 3. Sunset Ray & Label
  if (times.sunsetBearing !== null) {
    const ptSet = destinationPoint(state.lat, state.lng, times.sunsetBearing, rayLengthKm);
    const ptSetLabel = destinationPoint(state.lat, state.lng, times.sunsetBearing, labelDistKm);
    const setStr = formatTime(times.sunset);
    const setBearing = Math.round(times.sunsetBearing);

    raySunset = L.layerGroup([
      L.polyline([origin, ptSet], { color: '#f97316', weight: 4, opacity: 0.95 }),
      createLabelMarker(ptSetLabel, `🌅 Sunset ${setStr} (${setBearing}° ${bearingToCardinal(setBearing)})`, 'sunset')
    ]).addTo(map);
  }

  // 4. Current Sun Direction Ray & Label
  const ptCurrent = destinationPoint(state.lat, state.lng, currentSun.bearing, rayLengthKm);
  const ptCurrentLabel = destinationPoint(state.lat, state.lng, currentSun.bearing, labelDistKm * 1.5);
  const curBearing = Math.round(currentSun.bearing);
  const curTimeStr = `${pad(activeDate.getHours())}:${pad(activeDate.getMinutes())}`;

  rayCurrentSun = L.layerGroup([
    L.polyline([origin, ptCurrent], { color: '#fbbf24', weight: 3, dashArray: '6, 6', opacity: 0.95 }),
    createLabelMarker(ptCurrentLabel, `☀️ Sun ${curTimeStr} (${curBearing}° ${bearingToCardinal(curBearing)})`, 'current')
  ]).addTo(map);
}

// UI CONTROLS & EVENT LISTENERS
function initControls() {
  btnToggleDetails.addEventListener('click', () => {
    expandedPanel.classList.toggle('active');
  });

  timeScrubber.addEventListener('input', e => {
    state.currentMinute = parseInt(e.target.value, 10);
    updateCalculations();
  });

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

  btnGps.addEventListener('click', () => {
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        pos => {
          state.lat = pos.coords.latitude;
          state.lng = pos.coords.longitude;
          map.flyTo([state.lat, state.lng], 13);
          marker.setLatLng([state.lat, state.lng]);
          updateCalculations();
          syncHash();
        },
        err => alert('GPS location failed or denied.'),
        { enableHighAccuracy: true }
      );
    }
  });

  btnToday.addEventListener('click', () => {
    $('chip-today').click();
  });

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

  const match1 = hash.match(/#\/@(-?\d+\.\d+),(-?\d+\.\d+),(\d+)\/(\d{4}-\d{2}-\d{2})\/(\d{2}:\d{2})/);
  if (match1) {
    state.lat = parseFloat(match1[1]);
    state.lng = parseFloat(match1[2]);
    state.zoom = parseInt(match1[3], 10);
    state.date = new Date(match1[4] + 'T12:00:00');
    const [h, m] = match1[5].split(':').map(Number);
    state.currentMinute = h * 60 + m;
  }
}

window.addEventListener('DOMContentLoaded', initMap);
