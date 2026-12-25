// WGS-84 / EGM96 standard aerospace constants
export const EARTH_RADIUS_KM = 6378.137;
export const EARTH_FLATTENING = 1 / 298.257223563;
export const EARTH_MU_KM3_S2 = 398600.4418;
export const EARTH_J2 = 1.08262668e-3;
export const EARTH_OMEGA_RAD_S = 7.2921150e-5;
export const STANDARD_GRAVITY_M_S2 = 9.80665;
export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;
export const SEC_PER_DAY = 86400;
export const MS_PER_MIN = 60_000;
export const MS_PER_HOUR = 3_600_000;
export const MS_PER_DAY = 86_400_000;

// Conjunction risk thresholds (NASA CARA / CCSDS CDM aligned operational bands)
export const PC_EMERGENCY = 1e-4; // Maneuver decision threshold (1 in 10,000)
export const PC_ACTION = 1e-5;    // Elevated screening / planning threshold
export const PC_WATCH = 1e-6;     // Watch / heightened tracking

export const MISS_EMERGENCY_KM = 1.0;
export const MISS_ACTION_KM = 2.5;
export const MISS_WATCH_KM = 5.0;
