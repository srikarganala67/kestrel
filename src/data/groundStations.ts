import type { GroundStation } from '../types/orbital';

// Real public SSA radar, optical, and telemetry ground station locations
export const GROUND_STATIONS: GroundStation[] = [
  { id: 'istrac', name: 'ISTRAC Bengaluru', agency: 'ISRO', sensorType: 'Telemetry', latDeg: 13.0339, lonDeg: 77.5122, footprintDeg: 19 },
  { id: 'svalbard', name: 'SvalSat', agency: 'KSAT', sensorType: 'Telemetry', latDeg: 78.2298, lonDeg: 15.4078, footprintDeg: 21 },
  { id: 'goldstone', name: 'Goldstone', agency: 'NASA DSN', sensorType: 'Radar', latDeg: 35.4267, lonDeg: -116.8900, footprintDeg: 19 },
  { id: 'kwajalein', name: 'Space Fence (Kwajalein)', agency: 'USSF', sensorType: 'Radar', latDeg: 8.7167, lonDeg: 167.7333, footprintDeg: 20 },
  { id: 'madrid', name: 'Robledo (Madrid)', agency: 'NASA DSN', sensorType: 'Radar', latDeg: 40.4314, lonDeg: -4.2481, footprintDeg: 19 },
  { id: 'canberra', name: 'Tidbinbilla', agency: 'CSIRO / DSN', sensorType: 'Telemetry', latDeg: -35.4014, lonDeg: 148.9817, footprintDeg: 19 },
  { id: 'kourou', name: 'Kourou', agency: 'ESA / CNES', sensorType: 'Optical', latDeg: 5.2514, lonDeg: -52.8047, footprintDeg: 19 },
  { id: 'pokerflat', name: 'Poker Flat', agency: 'LeoLabs / UAF', sensorType: 'Radar', latDeg: 65.1170, lonDeg: -147.4330, footprintDeg: 20 },
  { id: 'kiwi', name: 'Kiwi Space Radar', agency: 'LeoLabs', sensorType: 'Radar', latDeg: -45.0383, lonDeg: 170.0958, footprintDeg: 20 },
];
