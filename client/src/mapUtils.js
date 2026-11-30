export function validCoordinates(lat, lng) {
  return [lat, lng].every(v => (typeof v === 'number' || typeof v === 'string') && String(v).trim() !== '' && Number.isFinite(Number(v))) && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180 && !(Number(lat) === 0 && Number(lng) === 0);
}
export function distanceKm(a, b, c, d) {
  const r = Math.PI / 180;
  const x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, x))));
}
export function rankShelters(rows, pos) {
  const located = rows.filter(s => validCoordinates(s.latitude, s.longitude));
  if (!pos) return located;
  return located.map(s => ({ ...s, d: distanceKm(pos.lat, pos.lng, Number(s.latitude), Number(s.longitude)) })).sort((a, b) => a.d - b.d);
}
export function nearestAvailable(ranked, pos) {
  return pos ? ranked.find(s => String(s.status).toLowerCase() === 'open' && Number(s.spaces) > 0) ?? null : null;
}
