import { useEffect, useState } from "react";
import { ActionIcon, Badge, Button, Card, FileButton, Group, Image, Loader, Menu, Modal, Stack, Text, TextInput } from "@mantine/core";
import { DateInput } from "@mantine/dates";
import { modals } from "@mantine/modals";
import { api } from "../../api";
import { notifyError, notifyOk } from "../common";
import { fmtDate, iso } from "../../lib";
import type { ProjectDetail, ProjectPhoto } from "../../types";

/** object URL картинок галереи; освобождаются при размонтировании. */
function usePhotoUrls(photos: ProjectPhoto[]) {
  const [urls, setUrls] = useState<Record<number, string>>({});
  useEffect(() => {
    let alive = true;
    const made: string[] = [];
    photos.filter((ph) => !urls[ph.id]).forEach((ph) =>
      api.blobUrl(`/project-photos/${ph.id}/file/`).then((u) => {
        if (!u) return;
        if (!alive) { URL.revokeObjectURL(u); return; }
        made.push(u);
        setUrls((x) => ({ ...x, [ph.id]: u }));
      }));
    return () => { alive = false; };
  }, [photos.map((ph) => ph.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => Object.values(urls).forEach(URL.revokeObjectURL), []); // eslint-disable-line react-hooks/exhaustive-deps
  return urls;
}

const label = (ph: ProjectPhoto) => [ph.caption, fmtDate(ph.taken_at ?? ph.created_at)].filter(Boolean).join(" · ");

/** «Фото площадки» в Обзоре: обложка, лента миниатюр, просмотр с подписью и действиями. */
export function PhotoGallery({ p, userId, onChanged }: { p: ProjectDetail; userId: number; onChanged: (photos: ProjectPhoto[]) => void }) {
  const photos = p.photos;
  const urls = usePhotoUrls(photos);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const cover = photos[0];
  const THUMBS = 4;

  const upload = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    try {
      onChanged(await api.uploadMany<ProjectPhoto[]>(`/projects/${p.id}/photos/`, files));
      notifyOk(files.length > 1 ? `Загружено фото: ${files.length}` : "Фото загружено");
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card h="100%">
      <Group justify="space-between" mb="sm">
        <Text size="xs" fw={700} tt="uppercase" c="dimmed">Фото площадки{photos.length ? ` · ${photos.length}` : ""}</Text>
        {p.can.work && (
          <FileButton multiple accept="image/*" onChange={upload}>
            {(props) => <Button {...props} size="xs" variant="light" loading={busy}>+ Добавить фото</Button>}
          </FileButton>
        )}
      </Group>
      {!cover ? (
        <Stack align="center" justify="center" h={280} bg="gray.0" style={{ borderRadius: 12 }}>
          <Text size="sm" c="dimmed">Фото площадки пока нет</Text>
        </Stack>
      ) : (
        <>
          <div className="clickable" style={{ position: "relative", height: 280, borderRadius: 12, overflow: "hidden", background: "var(--mantine-color-gray-1)" }}
            onClick={() => setOpen(0)}>
            {urls[cover.id] ? <Image src={urls[cover.id]} alt={cover.caption || `Площадка ${p.name}`} h={280} fit="cover" /> : <Loader size="sm" m="md" />}
            <Badge pos="absolute" top={10} right={10} variant="white">Обложка</Badge>
            <Text size="xs" c="white" pos="absolute" bottom={10} left={10} px={10} py={4}
              style={{ background: "rgba(30,30,79,.78)", borderRadius: 20 }}>{label(cover)}</Text>
          </div>
          {photos.length > 1 && (
            <Group gap={8} mt={8} wrap="nowrap">
              {photos.slice(1, 1 + THUMBS).map((ph, i) => (
                <div key={ph.id} className="clickable" onClick={() => setOpen(i + 1)}
                  style={{ flex: 1, height: 62, borderRadius: 8, background: `center/cover no-repeat url(${urls[ph.id] ?? ""}) var(--mantine-color-gray-1)` }} />
              ))}
              {photos.length > 1 + THUMBS && (
                <Stack className="clickable" onClick={() => setOpen(1 + THUMBS)} justify="center" align="center" h={62} bg="indigo.0"
                  style={{ flex: 1, borderRadius: 8 }}><Text fw={700} c="indigo" size="sm">+{photos.length - 1 - THUMBS}</Text></Stack>
              )}
            </Group>
          )}
        </>
      )}
      {open !== null && photos[open] && (
        <Viewer p={p} userId={userId} index={open} urls={urls} onIndex={setOpen} onClose={() => setOpen(null)} onChanged={onChanged} />
      )}
    </Card>
  );
}

function Viewer({ p, userId, index, urls, onIndex, onClose, onChanged }: {
  p: ProjectDetail; userId: number; index: number; urls: Record<number, string>;
  onIndex: (i: number) => void; onClose: () => void; onChanged: (photos: ProjectPhoto[]) => void;
}) {
  const ph = p.photos[index];
  const n = p.photos.length;
  const [edit, setEdit] = useState(false);
  const [caption, setCaption] = useState(ph.caption);
  const [taken, setTaken] = useState<string | null>(ph.taken_at);
  useEffect(() => { setEdit(false); setCaption(ph.caption); setTaken(ph.taken_at); }, [ph.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (f: () => Promise<ProjectPhoto[]>, ok: string) => {
    try { onChanged(await f()); notifyOk(ok); } catch (e) { notifyError(e); }
  };
  const save = () => run(async () => {
    await api.patch(`/project-photos/${ph.id}/`, { caption, taken_at: iso(taken) });
    setEdit(false);
    return p.photos.map((x) => (x.id === ph.id ? { ...x, caption, taken_at: iso(taken) } : x));
  }, "Подпись сохранена");
  const canDelete = p.can.manage || ph.uploaded_by === userId;

  return (
    <Modal opened onClose={onClose} size="xl" title={<Text fw={700}>{p.name} · фото {index + 1} из {n}</Text>}>
      <div style={{ position: "relative", background: "var(--mantine-color-dark-8)", borderRadius: 12, overflow: "hidden" }}>
        {urls[ph.id] ? <Image src={urls[ph.id]} alt={ph.caption || p.name} mah="65vh" fit="contain" /> : <Loader m="xl" />}
        {n > 1 && (
          <>
            <ActionIcon variant="white" radius="xl" size="lg" pos="absolute" left={10} top="50%" aria-label="Предыдущее"
              onClick={() => onIndex((index - 1 + n) % n)}>‹</ActionIcon>
            <ActionIcon variant="white" radius="xl" size="lg" pos="absolute" right={10} top="50%" aria-label="Следующее"
              onClick={() => onIndex((index + 1) % n)}>›</ActionIcon>
          </>
        )}
      </div>
      {edit ? (
        <Group mt="md" align="flex-end">
          <TextInput style={{ flex: 1 }} label="Подпись" value={caption} onChange={(e) => setCaption(e.currentTarget.value)} />
          <DateInput label="Дата съёмки" valueFormat="DD.MM.YYYY" clearable value={taken} onChange={setTaken} w={160} />
          <Button variant="default" onClick={() => setEdit(false)}>Отмена</Button>
          <Button onClick={save}>Сохранить</Button>
        </Group>
      ) : (
        <Group mt="md" justify="space-between" wrap="nowrap">
          <div>
            <Group gap="xs"><Text fw={600}>{ph.caption || "Без подписи"}</Text>{index === 0 && <Badge variant="light">Обложка</Badge>}</Group>
            <Text size="xs" c="dimmed">снято {fmtDate(ph.taken_at ?? ph.created_at)} · загрузил {ph.uploaded_by_name ?? "импорт"}</Text>
          </div>
          {(p.can.work || canDelete) && (
            <Menu position="bottom-end">
              <Menu.Target><Button variant="default" size="xs">Действия</Button></Menu.Target>
              <Menu.Dropdown>
                {p.can.work && index > 0 && <Menu.Item onClick={() => run(async () => {
                  const list = await api.post<ProjectPhoto[]>(`/project-photos/${ph.id}/cover/`);
                  onIndex(0);
                  return list;
                }, "Обложка выбрана")}>Сделать обложкой</Menu.Item>}
                {p.can.work && <Menu.Item onClick={() => setEdit(true)}>Изменить подпись и дату</Menu.Item>}
                {canDelete && <Menu.Item color="red" onClick={() => modals.openConfirmModal({
                  title: "Удалить фото?", labels: { confirm: "Удалить", cancel: "Отмена" }, confirmProps: { color: "red" },
                  onConfirm: () => run(async () => {
                    await api.del(`/project-photos/${ph.id}/`);
                    const rest = p.photos.filter((x) => x.id !== ph.id);
                    if (!rest.length) onClose(); else onIndex(Math.min(index, rest.length - 1));
                    return rest;
                  }, "Фото удалено"),
                })}>Удалить</Menu.Item>}
              </Menu.Dropdown>
            </Menu>
          )}
        </Group>
      )}
    </Modal>
  );
}
