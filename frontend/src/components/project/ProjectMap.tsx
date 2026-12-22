import { useEffect, useRef, useState } from "react";
import { Button, Card, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { api } from "../../api";
import { notifyError, notifyOk } from "../common";
import type { ProjectDetail } from "../../types";

// Центры городов портфеля — куда смотрит карта, пока у проекта нет отметки.
const CITY_CENTER: Record<string, [number, number]> = {
  "Астана": [51.128, 71.430],
  "Алматы": [43.238, 76.946],
  "Атырау": [47.106, 51.917],
  "Шымкент": [42.341, 69.590],
  "Ташкент": [41.311, 69.280],
};
const KZ: [number, number] = [48.0, 67.0];
const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

const pin = L.divIcon({ className: "gpp-pin", html: "<span></span>", iconSize: [30, 30], iconAnchor: [15, 34] });

/** Координаты из «51.089, 71.4168», ссылки 2ГИС (…/51.089,71.4168 или m=71.41,51.08) или Google (@51.08,71.41). */
export function parseCoords(s: string): [number, number] | null {
  const t = s.trim();
  const twoGis = t.match(/2gis\.[a-z]+\/.*[?&]m=(-?\d+(?:\.\d+)?)(?:%2C|,)(-?\d+(?:\.\d+)?)/i);
  if (twoGis) return check(+twoGis[2], +twoGis[1]); // у 2ГИС в m= сначала долгота
  const g = t.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (g) return check(+g[1], +g[2]);
  const plain = t.match(/(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)/);
  return plain ? check(+plain[1], +plain[2]) : null;
}
const check = (lat: number, lng: number): [number, number] | null =>
  Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null;
const fmt = (ll: [number, number]) => `${ll[0].toFixed(6)}, ${ll[1].toFixed(6)}`;

function useLeaflet(el: React.RefObject<HTMLDivElement | null>, center: [number, number], zoom: number) {
  const map = useRef<L.Map | null>(null);
  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current, { scrollWheelZoom: false }).setView(center, zoom);
    L.tileLayer(TILES, { attribution: ATTRIBUTION, maxZoom: 19 }).addTo(m);
    map.current = m;
    return () => { m.remove(); map.current = null; };
    // карта создаётся один раз; центр меняем через setView
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return map;
}

/** Карточка «Расположение» в Обзоре: карта с меткой, адрес, правка отметки. */
export function ProjectMap({ p, onSaved }: { p: ProjectDetail; onSaved: (p: ProjectDetail) => void }) {
  const point: [number, number] | null = p.latitude && p.longitude ? [+p.latitude, +p.longitude] : null;
  const el = useRef<HTMLDivElement>(null);
  const map = useLeaflet(el, point ?? CITY_CENTER[p.city] ?? KZ, point ? 15 : CITY_CENTER[p.city] ? 11 : 4);
  const [edit, setEdit] = useState(false);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const marker = point ? L.marker(point, { icon: pin }).addTo(m) : null;
    if (point) m.setView(point, Math.max(m.getZoom(), 15));
    return () => { marker?.remove(); };
  }, [map, p.latitude, p.longitude]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Card h="100%">
      <Group justify="space-between" mb="sm">
        <Text size="xs" fw={700} tt="uppercase" c="dimmed">Расположение</Text>
        {p.can.edit && <Button size="xs" variant="light" onClick={() => setEdit(true)}>{point ? "Изменить отметку" : "Указать на карте"}</Button>}
      </Group>
      <div style={{ position: "relative" }}>
        <div ref={el} style={{ height: 280, borderRadius: 12, border: "1px solid var(--mantine-color-gray-3)" }} />
        {!point && (
          <Text size="sm" c="dimmed" ta="center" pos="absolute" bg="white" px="sm" py={4}
            style={{ left: "50%", top: "50%", transform: "translate(-50%,-50%)", zIndex: 1, borderRadius: 20 }}>
            Место проекта ещё не отмечено
          </Text>
        )}
      </div>
      <Group justify="space-between" mt="sm" gap="xs">
        <div>
          <Text size="sm" fw={600}>{p.address || (point ? "Адрес не указан" : "—")}</Text>
          {point && <Text size="xs" c="dimmed">{fmt(point)}</Text>}
        </div>
        {point && (
          <Button size="xs" variant="default" component="a" target="_blank" rel="noopener noreferrer"
            href={`https://2gis.kz/geo/${point[1]},${point[0]}?m=${point[1]},${point[0]}/17`}>Открыть в 2ГИС ↗</Button>
        )}
      </Group>
      {edit && <EditLocation p={p} point={point} onClose={() => setEdit(false)} onSaved={(x) => { setEdit(false); onSaved(x); }} />}
    </Card>
  );
}

function EditLocation({ p, point, onClose, onSaved }: {
  p: ProjectDetail; point: [number, number] | null; onClose: () => void; onSaved: (p: ProjectDetail) => void;
}) {
  const [pos, setPos] = useState<[number, number] | null>(point);
  const [coords, setCoords] = useState(point ? fmt(point) : "");
  const [address, setAddress] = useState(p.address);
  const [saving, setSaving] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);

  const place = (ll: [number, number], pan = false) => {
    setPos(ll);
    const m = map.current;
    if (!m) return;
    if (marker.current) marker.current.setLatLng(ll);
    else {
      marker.current = L.marker(ll, { icon: pin, draggable: true }).addTo(m);
      marker.current.on("dragend", () => {
        const x = marker.current!.getLatLng();
        setPos([x.lat, x.lng]);
        setCoords(fmt([x.lat, x.lng]));
      });
    }
    if (pan) m.setView(ll, Math.max(m.getZoom(), 16));
  };

  // окно Modal монтирует содержимое после анимации — карту создаём, когда div уже на месте
  const ready = (node: HTMLDivElement | null) => {
    (el as React.MutableRefObject<HTMLDivElement | null>).current = node;
    if (!node || map.current) return;
    const m = L.map(node).setView(point ?? CITY_CENTER[p.city] ?? KZ, point ? 16 : CITY_CENTER[p.city] ? 12 : 5);
    L.tileLayer(TILES, { attribution: ATTRIBUTION, maxZoom: 19 }).addTo(m);
    m.on("click", (e: L.LeafletMouseEvent) => { place([e.latlng.lat, e.latlng.lng]); setCoords(fmt([e.latlng.lat, e.latlng.lng])); });
    map.current = m;
    if (point) place(point);
    setTimeout(() => m.invalidateSize(), 250);
  };
  useEffect(() => () => { map.current?.remove(); map.current = null; marker.current = null; }, []);

  const save = async (clear = false) => {
    setSaving(true);
    try {
      const body = clear || !pos
        ? { latitude: null, longitude: null, address }
        : { latitude: pos[0].toFixed(6), longitude: pos[1].toFixed(6), address };
      onSaved(await api.patch<ProjectDetail>(`/projects/${p.id}/`, body));
      notifyOk(clear ? "Отметка убрана" : "Расположение сохранено");
    } catch (e) {
      notifyError(e);
    } finally {
      setSaving(false);
    }
  };
  const typed = coords.trim() ? parseCoords(coords) : null;

  return (
    <Modal opened onClose={onClose} size={880} title={<Text fw={700}>Расположение проекта · {p.name}</Text>}>
      <Stack>
        <Text size="sm" c="indigo" bg="indigo.0" px="sm" py={8} style={{ borderRadius: 10 }}>
          Кликните по карте, чтобы поставить метку, или перетащите её. Можно вставить координаты или ссылку из 2ГИС / Google Карт.
        </Text>
        <div ref={ready} style={{ height: 420, borderRadius: 12, border: "1px solid var(--mantine-color-gray-3)" }} />
        <Group grow align="flex-start">
          <TextInput label="Адрес" placeholder="Город, улица, ориентир" value={address} onChange={(e) => setAddress(e.currentTarget.value)} />
          <TextInput label="Координаты или ссылка" placeholder="51.089, 71.4168" value={coords}
            error={coords.trim() && !typed ? "Не удалось распознать координаты" : undefined}
            onChange={(e) => setCoords(e.currentTarget.value)}
            onBlur={() => { if (typed) { place(typed, true); setCoords(fmt(typed)); } }} />
        </Group>
        <Group justify="space-between">
          {point ? <Button variant="subtle" color="red" size="xs" loading={saving} onClick={() => save(true)}>Убрать отметку</Button> : <span />}
          <Group gap="xs">
            <Button variant="default" onClick={onClose}>Отмена</Button>
            <Button loading={saving} disabled={!pos && !address.trim()} onClick={() => save()}>Сохранить</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}
