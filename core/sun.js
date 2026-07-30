/**
 * core/sun.js - Standalone, zero-dependency Meeus/NOAA Solar Calculation Engine
 * 
 * Provides high-accuracy solar position, sunrise/sunset times, twilight phases,
 * shadow geometry, and yearly solstice envelope calculation.
 * License: MIT
 */

// Helper trigonometric functions operating in degrees
const rad = deg => (deg * Math.PI) / 180;
const deg = rad => (rad * 180) / Math.PI;

/**
 * Calculates Julian Day from a JS Date object (UTC).
 */
export function getJulianDay(date) {
  return date.getTime() / 86400000 + 2440587.5;
}

/**
 * Calculates Julian Century T from Julian Day.
 */
export function getJulianCentury(jd) {
  return (jd - 2451545.0) / 36525.0;
}

/**
 * Solves Meeus / NOAA Solar Parameters for a given Date and UTC time.
 */
export function getSolarParameters(date) {
  const jd = getJulianDay(date);
  const T = getJulianCentury(jd);

  // Geometric Mean Longitude of Sun (degrees)
  let L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;
  if (L0 < 0) L0 += 360;

  // Geometric Mean Anomaly of Sun (degrees)
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);

  // Eccentricity of Earth's Orbit
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);

  // Sun Equation of Center (degrees)
  const C =
    Math.sin(rad(M)) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(rad(2 * M)) * (0.019993 - 0.000101 * T) +
    Math.sin(rad(3 * M)) * 0.000289;

  // Sun True Longitude (degrees)
  const sunTrueLong = L0 + C;

  // Sun Apparent Longitude (degrees)
  const Omega = 125.04 - 1934.13 * T;
  const lambda = sunTrueLong - 0.00569 - 0.00478 * Math.sin(rad(Omega));

  // Mean Obliquity of Ecliptic (degrees)
  const meanObliq = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;

  // Obliquity Correction (degrees)
  const obliqCorr = meanObliq + 0.00256 * Math.cos(rad(Omega));

  // Sun Declination (degrees)
  const declination = deg(Math.asin(Math.sin(rad(obliqCorr)) * Math.sin(rad(lambda))));

  // Equation of Time (minutes)
  const y = Math.tan(rad(obliqCorr / 2)) ** 2;
  const eqTime =
    4 *
    deg(
      y * Math.sin(rad(2 * L0)) -
        2 * e * Math.sin(rad(M)) +
        4 * e * y * Math.sin(rad(M)) * Math.cos(rad(2 * L0)) -
        0.5 * y * y * Math.sin(rad(4 * L0)) -
        1.25 * e * e * Math.sin(rad(2 * M))
    );

  return { T, declination, eqTime };
}

/**
 * Calculates Sun position (Altitude, Compass Bearing) for lat, lng, date.
 * Bearing: 0° = North, 90° = East, 180° = South, 270° = West.
 */
export function sunAt({ lat, lng, date = new Date() }) {
  const d = new Date(date);
  const { declination, eqTime } = getSolarParameters(d);

  // UTC minutes of day
  const utcMinutes = d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60 + d.getUTCMilliseconds() / 60000;

  // True Solar Time (minutes)
  let tst = (utcMinutes + eqTime + 4 * lng) % 1440;
  if (tst < 0) tst += 1440;

  // Hour Angle (degrees)
  let ha = tst / 4 - 180;
  if (ha < -180) ha += 360;

  // Solar Zenith Angle (degrees)
  const phi = rad(lat);
  const delta = rad(declination);
  const H = rad(ha);

  const cosZenith = Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.cos(H);
  const zenith = deg(Math.acos(Math.max(-1, Math.min(1, cosZenith))));

  // True Altitude (degrees, without atmospheric refraction)
  let altitude = 90 - zenith;

  // Atmospheric Refraction Correction
  let refraction = 0;
  if (altitude > 85) {
    refraction = 0;
  } else if (altitude > 5) {
    refraction = 58.1 / Math.tan(rad(altitude)) - 0.07 / Math.pow(Math.tan(rad(altitude)), 3) + 0.000086 / Math.pow(Math.tan(rad(altitude)), 5);
    refraction /= 3600;
  } else if (altitude > -0.575) {
    refraction = 1735 + altitude * (-518.2 + altitude * (103.4 + altitude * (-12.79 + altitude * 0.711)));
    refraction /= 3600;
  } else {
    refraction = -20.774 / Math.tan(rad(altitude)) / 3600;
  }
  refraction = Math.max(0, refraction);
  const apparentAltitude = altitude + refraction;

  // Compass Bearing (0° N, 90° E, 180° S, 270° W)
  const yAz = -Math.sin(H);
  const xAz = Math.tan(delta) * Math.cos(phi) - Math.sin(phi) * Math.cos(H);
  let az = deg(Math.atan2(yAz, xAz));
  let bearing = (az + 360) % 360;

  return {
    altitude: apparentAltitude,
    trueAltitude: altitude,
    zenith,
    azimuth: az,
    bearing
  };
}

/**
 * Calculates Hour Angle for a given solar altitude threshold (e.g. -0.833° for sunrise/sunset).
 */
function getHourAngleForAltitude(lat, declination, altitudeDeg = -0.833) {
  const phi = rad(lat);
  const delta = rad(declination);
  const h0 = rad(altitudeDeg);

  const cosHA = (Math.sin(h0) - Math.sin(phi) * Math.sin(delta)) / (Math.cos(phi) * Math.cos(delta));

  if (cosHA > 1) return { polar: "alwaysDown", ha: null }; // Sun never reaches this altitude (polar night)
  if (cosHA < -1) return { polar: "alwaysUp", ha: null };  // Sun always above this altitude (midnight sun)

  return { polar: null, ha: deg(Math.acos(cosHA)) };
}

/**
 * Calculates key solar events (sunrise, sunset, twilight, golden hour, etc.) for a date and location.
 */
export function sunTimes({ lat, lng, date = new Date() }) {
  const d = new Date(date);
  // Normalize to UTC midnight of the target day
  const startOfDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0));

  const { declination, eqTime } = getSolarParameters(startOfDay);

  // Solar Noon in UTC minutes from midnight
  const solarNoonMinutes = 720 - 4 * lng - eqTime;

  const makeDate = minutes => {
    if (minutes === null || isNaN(minutes)) return null;
    return new Date(startOfDay.getTime() + minutes * 60000);
  };

  const getTimeForAngle = angle => {
    const { polar, ha } = getHourAngleForAltitude(lat, declination, angle);
    if (polar) return { rise: null, set: null, polar };

    const riseMin = solarNoonMinutes - ha * 4;
    const setMin = solarNoonMinutes + ha * 4;

    return {
      rise: makeDate(riseMin),
      set: makeDate(setMin),
      polar: null
    };
  };

  const standard = getTimeForAngle(-0.833);
  const civil = getTimeForAngle(-6.0);
  const nautical = getTimeForAngle(-12.0);
  const astro = getTimeForAngle(-18.0);
  const golden = getTimeForAngle(6.0);

  const noonDate = makeDate(solarNoonMinutes);
  const nadirDate = makeDate(solarNoonMinutes + 720);

  const sunriseBearing = standard.rise ? sunAt({ lat, lng, date: standard.rise }).bearing : null;
  const sunsetBearing = standard.set ? sunAt({ lat, lng, date: standard.set }).bearing : null;

  return {
    solarNoon: noonDate,
    nadir: nadirDate,
    sunrise: standard.rise,
    sunset: standard.set,
    sunriseBearing,
    sunsetBearing,
    civilDawn: civil.rise,
    civilDusk: civil.set,
    nauticalDawn: nautical.rise,
    nauticalDusk: nautical.set,
    astroDawn: astro.rise,
    astroDusk: astro.set,
    goldenHourEnd: golden.rise,
    goldenHourStart: golden.set,
    polarState: standard.polar
  };
}

/**
 * Calculates sunset bearing directly.
 */
export function sunsetBearing({ lat, lng, date = new Date() }) {
  const times = sunTimes({ lat, lng, date });
  return times.sunsetBearing;
}

/**
 * Calculates shadow length and direction for an object of given height.
 */
export function shadow({ lat, lng, date = new Date(), height = 1 }) {
  const pos = sunAt({ lat, lng, date });
  if (pos.altitude <= 0) {
    return { shadowLength: Infinity, shadowBearing: (pos.bearing + 180) % 360, isNight: true };
  }
  const length = height / Math.tan(rad(pos.altitude));
  return {
    shadowLength: length,
    shadowBearing: (pos.bearing + 180) % 360,
    isNight: false
  };
}

/**
 * Calculates yearly solstice envelope (summer & winter solstice sunset/sunrise bearings).
 */
export function yearEnvelope({ lat, lng, year = new Date().getFullYear() }) {
  const juneSolstice = new Date(Date.UTC(year, 5, 21, 12, 0, 0));
  const decSolstice = new Date(Date.UTC(year, 11, 21, 12, 0, 0));

  const juneTimes = sunTimes({ lat, lng, date: juneSolstice });
  const decTimes = sunTimes({ lat, lng, date: decSolstice });

  return {
    summerSolstice: {
      date: juneSolstice,
      sunriseBearing: juneTimes.sunriseBearing,
      sunsetBearing: juneTimes.sunsetBearing
    },
    winterSolstice: {
      date: decSolstice,
      sunriseBearing: decTimes.sunriseBearing,
      sunsetBearing: decTimes.sunsetBearing
    }
  };
}

export default {
  getJulianDay,
  getJulianCentury,
  getSolarParameters,
  sunAt,
  sunTimes,
  sunsetBearing,
  shadow,
  yearEnvelope
};
