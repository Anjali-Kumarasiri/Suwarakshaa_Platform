import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { api } from "../api";
import { validCoordinates, rankShelters, nearestAvailable } from "../mapUtils";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const tone = (p) => (p >= 5 ? "#b3261e" : p >= 4 ? "#e4572e" : p >= 3 ? "#f4a62a" : "#2f9a74");
const available = (s) => String(s.status).toLowerCase() === "open" && Number(s.spaces) > 0;

export default function MapPage({ staff = false }) {
  const el = useRef(null), map = useRef(null), layer = useRef(null), me = useRef(null), accuracyCircle = useRef(null);
  const markers = useRef(new Map()), watch = useRef(null), generation = useRef(0), mounted = useRef(false), pickMode = useRef(false), framed = useRef(null);
  const [rows, setRows] = useState([]), [pos, setPos] = useState(null);
  const [note, setNote] = useState(""), [locationNote, setLocationNote] = useState(""), [locating, setLocating] = useState(false);
  const [picking, setPicking] = useState(false), [tileErr, setTileErr] = useState(false), [loaded, setLoaded] = useState(false), [refresh, setRefresh] = useState(0);
  const located = useMemo(() => rows.filter(r => validCoordinates(r.latitude, r.longitude)), [rows]);
  const list = useMemo(() => staff ? located : rankShelters(rows, pos), [staff, located, rows, pos]);
  const nearest = staff ? null : nearestAvailable(list, pos);

  const stopLocation = () => {
    generation.current += 1;
    if (watch.current !== null) { navigator.geolocation?.clearWatch(watch.current); watch.current = null; }
  };
  const cancelPick = () => { pickMode.current = false; setPicking(false); };

  useEffect(() => {
    mounted.current = true;
    const m = L.map(el.current).setView([7.2, 79.87], 9);
    const t = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a> contributors" }).addTo(m);
    t.on("tileerror", () => setTileErr(true)); t.on("load", () => setTileErr(false));
    layer.current = L.layerGroup().addTo(m); map.current = m;
    const resize = () => m.invalidateSize();
    const fix = setTimeout(resize, 300);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(el.current);
    m.on("click", (e) => {
      if (staff || !pickMode.current) return;
      cancelPick();
      setPos({ lat: e.latlng.lat, lng: e.latlng.lng, source: "manual" });
      setLocationNote(""); framed.current = null;
    });
    return () => {
      mounted.current = false; stopLocation(); clearTimeout(fix); observer?.disconnect(); m.remove();
      map.current = null; layer.current = null; me.current = null; accuracyCircle.current = null; markers.current.clear(); framed.current = null; pickMode.current = false;
    };
  }, [staff]);

  useEffect(() => {
    let active = true, pending = false;
    setLoaded(false); setNote(""); setRows([]);
    const load = async () => {
      if (pending) return;
      pending = true;
      try {
        const d = staff ? (await api.cases("unresolved")).items : await api.publicShelters();
        if (!Array.isArray(d)) throw new Error("Unexpected map data from the server.");
        if (active) { setRows(d); setLoaded(true); setNote(""); }
      } catch (e) { if (active) { setNote(e.message); setLoaded(false); } }
      finally { pending = false; }
    };
    load();
    const poll = setInterval(load, staff ? 30000 : 60000);
    return () => { active = false; clearInterval(poll); };
  }, [staff, refresh]);

  useEffect(() => {
    const g = layer.current, m = map.current; if (!g || !m) return;
    g.clearLayers(); markers.current.clear();
    located.forEach(r => {
      const ll = [Number(r.latitude), Number(r.longitude)];
      const html = staff ? `<b>${esc(r.referenceNo)}</b><br>${esc(r.category)} · ${esc(r.peopleAffected)} people<br>${esc(r.status)}`
        : `<b>${esc(r.name)}</b><br>${esc(r.address)}<br>${esc(Math.max(0, Number(r.spaces) || 0))} spaces free · ${esc(r.status)}${r.isAccessible ? " · accessible" : ""}`;
      const marker = L.circleMarker(ll, { radius: 10, color: "#fff", weight: 2, fillColor: staff ? tone(r.finalPriority) : available(r) ? "#0d5c63" : "#777", fillOpacity: 0.9 }).bindPopup(html).addTo(g);
      markers.current.set(staff ? r.requestId : r.shelterId, marker);
    });
    if (located.length && !me.current) m.fitBounds(located.map(r => [Number(r.latitude), Number(r.longitude)]), { padding: [40, 40], maxZoom: 13 });
  }, [located, staff]);

  const showNearest = () => {
    if (!nearest || !pos) return;
    map.current?.fitBounds([[pos.lat, pos.lng], [Number(nearest.latitude), Number(nearest.longitude)]], { padding: [45, 45], maxZoom: 13 });
    markers.current.get(nearest.shelterId)?.openPopup();
  };
  useEffect(() => {
    const m = map.current; if (staff || !pos || !m) return;
    const ll = [pos.lat, pos.lng];
    const label = pos.source === "manual" ? "Selected location (approximate)" : "You are here (device location)";
    if (me.current) me.current.setLatLng(ll).setPopupContent(label);
    else me.current = L.circleMarker(ll, { radius: 9, color: "#fff", weight: 3, fillColor: "#1d6fe0", fillOpacity: 1 }).bindPopup(label).addTo(m);
    if (accuracyCircle.current) { accuracyCircle.current.remove(); accuracyCircle.current = null; }
    if (pos.source === "device" && Number.isFinite(pos.accuracy)) accuracyCircle.current = L.circle(ll, { radius: pos.accuracy, color: "#1d6fe0", weight: 1, fillOpacity: 0.08, interactive: false }).addTo(m).bringToBack();
    // Fit both points once when a location or its nearest shelter first becomes available.
    const key = `${pos.source}:${nearest?.shelterId ?? "none"}`;
    if (framed.current !== key) {
      framed.current = key;
      if (nearest) m.fitBounds([ll, [Number(nearest.latitude), Number(nearest.longitude)]], { padding: [45, 45], maxZoom: 13 });
      else m.setView(ll, 13);
    }
  }, [pos, nearest?.shelterId, nearest?.latitude, nearest?.longitude, staff]);

  const locate = () => {
    cancelPick(); stopLocation();
    if (!window.isSecureContext) { setLocating(false); setLocationNote("Device location requires HTTPS or localhost. Use Select location on map instead."); return; }
    if (!navigator.geolocation) { setLocating(false); setLocationNote("This browser does not support device location. Select your location on the map."); return; }
    setLocating(true); setLocationNote("Getting your location…"); framed.current = null;
    const token = generation.current;
    const current = () => mounted.current && token === generation.current;
    const success = p => {
      if (!current()) return;
      setPos({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, source: "device" });
      setLocating(false); setLocationNote("");
    };
    const error = e => {
      if (!current()) return;
      stopLocation(); setLocating(false);
      setLocationNote(e.code === 1 ? "Location permission denied. Allow location in browser settings, or select it on the map."
        : e.code === 2 ? "Device location unavailable. Enable device location services, or select it on the map."
        : "Location request timed out. Try again or select your location on the map.");
    };
    // A low-power fix works on more laptops; continue watching while the map is open.
    const opts = { enableHighAccuracy: false, timeout: 12000, maximumAge: 30000 };
    navigator.geolocation.getCurrentPosition(p => {
      if (!current()) return;
      success(p);
      watch.current = navigator.geolocation.watchPosition(success, error, opts);
    }, error, opts);
  };
  const startPick = () => {
    stopLocation(); setLocating(false); pickMode.current = true; setPicking(true); setLocationNote("");
  };
  const focusShelter = s => {
    map.current?.setView([Number(s.latitude), Number(s.longitude)], 13);
    markers.current.get(s.shelterId)?.openPopup();
  };

  return <div>
    {staff && <Link to="/console" className="back">← Dashboard</Link>}
    <h2>{staff ? "Open requests map" : "Shelters near you"}</h2>
    {staff ? <p className="muted">Colour shows priority: <span style={{ color: "#2f9a74" }}>●</span> low <span style={{ color: "#f4a62a" }}>●</span> medium <span style={{ color: "#e4572e" }}>●</span> high <span style={{ color: "#b3261e" }}>●</span> critical. Updates every 30 seconds.</p> : <>
      <div className="map-actions"><button type="button" onClick={locate} disabled={locating}>{locating ? "Getting location…" : "Show my location"}</button><button type="button" onClick={picking ? cancelPick : startPick}>{picking ? "Cancel selection" : "Select location on map"}</button><button type="button" onClick={() => setRefresh(n => n + 1)}>Refresh shelters</button></div>
      {picking && <p role="status">Click or tap your approximate location on the map.</p>}
      {locationNote && <p role="status" className={locating ? "muted" : "error"}>{locationNote}</p>}
      {pos && <p className="muted" role="status">{pos.source === "manual" ? "Using your selected location (not GPS)." : `Device location found${Number.isFinite(pos.accuracy) ? ` · estimated accuracy ${Math.round(pos.accuracy)} m` : ""}.`} Distances are approximate.</p>}
    </>}
    <div ref={el} className="map" aria-label={staff ? "Open requests map" : "Shelter map"} style={picking ? { cursor: "crosshair" } : undefined} />
    {tileErr && <p className="error">Some map tiles could not load. Check your internet connection.</p>}
    {note && <p className="error" role="alert">Could not load {staff ? "requests" : "public shelters"}: {note} {rows.length > 0 && "Previously loaded results may be outdated."}</p>}
    {!loaded && !note && <p className="muted" role="status">Loading {staff ? "requests" : "shelters"}…</p>}
    {!staff && nearest && <div className="card" aria-live="polite"><h3>Nearest listed available shelter</h3><b>{nearest.name}</b><p>{nearest.d.toFixed(1)} km away (straight-line) · {nearest.spaces} spaces listed free</p><p className="muted">Confirm availability and safe travel routes with local authorities before travelling.</p><button type="button" onClick={showNearest}>Show nearest shelter on map</button></div>}
    {!staff && pos && loaded && !nearest && <p className="muted">No open public shelters with free spaces and valid coordinates are listed.</p>}
    {!staff && !pos && <p className="muted">Allow device location or select a location to find nearby shelters.</p>}
    <div className="card">
      {loaded && rows.length === 0 && <p className="muted">{staff ? "No open requests." : "No public shelters listed yet."}</p>}
      {rows.length > located.length && <p className="muted">{rows.length - located.length} {staff ? "request(s)" : "shelter(s)"} have no valid coordinates and cannot be mapped.</p>}
      {list.map(s => staff
        ? <p key={s.requestId}><b>{s.referenceNo}</b> · {s.category} · {s.peopleAffected} people <span className="pill">{s.status}</span></p>
        : <div className="shelter-map-row" key={s.shelterId}><b>{s.name}</b> · {Math.max(0, Number(s.spaces) || 0)} spaces · {s.status}{s.d != null && ` · ${s.d.toFixed(1)} km away`}<br /><span className="muted">{s.address}</span><div className="map-actions"><button type="button" onClick={() => focusShelter(s)}>Show on map</button><a href={`https://www.google.com/maps/dir/?api=1&destination=${s.latitude},${s.longitude}`} target="_blank" rel="noreferrer">Directions</a></div></div>)}
    </div>
  </div>;
}
