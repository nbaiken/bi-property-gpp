import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ActionIcon, Button, Group, Portal, Text, Tooltip } from "@mantine/core";
import { notifyError } from "../components/common";
import { Logo } from "../brand/Logo";
import { fmtDate } from "../lib";
import { buildPdf, type PdfPage } from "./pdf";

/**
 * Слайды для выгрузки в PDF и режима презентации. Одна и та же колода рисуется
 * на экране (презентация) и снимается в картинки (PDF), поэтому PDF выглядит как сайт.
 * Слайд — 1280×720 (16:9, в PDF снимается в 2560×1440); содержимое, не влезшее по высоте, обрезается —
 * длинные таблицы режем на несколько слайдов заранее (см. chunk).
 */
export const SLIDE_W = 1280;
export const SLIDE_H = 720;
const PAD_X = 40, PAD_Y = 28, HEAD = 56;
/** Высота области под содержимое слайда (под заголовком). */
export const BODY_H = SLIDE_H - PAD_Y * 2 - HEAD;

export interface Slide {
  title: string;
  /** обложка: без шапки, содержимое на весь слайд */
  cover?: boolean;
  body: ReactNode;
}

/** Делит список на куски по n — для длинных таблиц на несколько слайдов. */
export function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out.length ? out : [[]];
}

/** «Заголовок (2/3)», если частей несколько. */
export const part = (title: string, i: number, n: number) => (n > 1 ? `${title} (${i + 1}/${n})` : title);

function SlideFrame({ slide, deck, n, total }: { slide: Slide; deck: string; n: number; total: number }) {
  return (
    <div className="deck-slide" style={{
      width: SLIDE_W, height: SLIDE_H, background: "#f5f6fa", position: "relative", overflow: "hidden",
      padding: slide.cover ? 0 : `${PAD_Y}px ${PAD_X}px`, boxSizing: "border-box", display: "flex", flexDirection: "column",
    }}>
      {!slide.cover && (
        <Group justify="space-between" align="center" wrap="nowrap" h={HEAD} style={{ flexShrink: 0 }}>
          <div style={{ minWidth: 0 }}>
            <Text size="sm" c="dimmed" fw={600} truncate>{deck}</Text>
            <Text fz={24} fw={700} lh={1.2} truncate>{slide.title}</Text>
          </div>
          <Group gap="lg" wrap="nowrap" style={{ flexShrink: 0 }}>
            <Text size="sm" c="dimmed">{fmtDate(new Date().toISOString())} · {n}/{total}</Text>
            <Logo h={22} />
          </Group>
        </Group>
      )}
      <div style={{ flex: 1, minHeight: 0, overflow: "hidden", paddingTop: slide.cover ? 0 : 12 }}>{slide.body}</div>
    </div>
  );
}

const frames = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Ждём, пока отрисуются графики (они меряют контейнер после первого кадра) и загрузятся картинки. */
async function settle(root: HTMLElement) {
  await document.fonts.ready;
  await frames();
  await sleep(400);
  await Promise.all([...root.querySelectorAll("img")].map((img) => (img.complete ? null : img.decode().catch(() => null))));
  await frames();
}

async function capture(root: HTMLElement, onProgress: (done: number, total: number) => void): Promise<PdfPage[]> {
  const { toCanvas, getFontEmbedCSS } = await import("html-to-image");
  const slides = [...root.querySelectorAll<HTMLElement>(".deck-slide")];
  const fontEmbedCSS = await getFontEmbedCSS(slides[0]).catch(() => undefined);
  const pages: PdfPage[] = [];
  for (const [i, el] of slides.entries()) {
    onProgress(i, slides.length);
    const canvas = await toCanvas(el, { width: SLIDE_W, height: SLIDE_H, pixelRatio: 2, backgroundColor: "#f5f6fa", fontEmbedCSS });
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.9));
    if (!blob) throw new Error("Не удалось снять слайд " + (i + 1));
    pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height });
  }
  return pages;
}

function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const nav = (off: boolean) => ({ background: "transparent", color: "#fff", opacity: off ? 0.3 : 1, fontSize: 22 });

/** Полноэкранный показ: стрелки/пробел — листать, Esc — выйти. */
function Presentation({ slides, deck, onClose, onPdf }: { slides: Slide[]; deck: string; onClose: () => void; onPdf: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const [scale, setScale] = useState(1);
  const go = useCallback((d: number) => setI((x) => Math.max(0, Math.min(slides.length - 1, x + d))), [slides.length]);

  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / SLIDE_W, (window.innerHeight - 48) / SLIDE_H));
    fit();
    window.addEventListener("resize", fit);
    const el = ref.current;
    let entered = false;
    el?.requestFullscreen?.().then(() => (entered = true)).catch(() => {});
    // вышли из полноэкранного режима (Esc в браузере) — закрываем показ
    const onFs = () => { if (entered && !document.fullscreenElement) onClose(); };
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      window.removeEventListener("resize", fit);
      document.removeEventListener("fullscreenchange", onFs);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [onClose]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (["ArrowRight", "PageDown", " ", "Enter"].includes(e.key)) { e.preventDefault(); go(1); }
      else if (["ArrowLeft", "PageUp", "Backspace"].includes(e.key)) { e.preventDefault(); go(-1); }
      else if (e.key === "Home") setI(0);
      else if (e.key === "End") setI(slides.length - 1);
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [go, onClose, slides.length]);

  return (
    <Portal>
      <div ref={ref} style={{ position: "fixed", inset: 0, zIndex: 1000, background: "#11142b", display: "flex", flexDirection: "column" }}>
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
          <div style={{ width: SLIDE_W * scale, height: SLIDE_H * scale, flexShrink: 0 }}>
            <div style={{ transform: `scale(${scale})`, transformOrigin: "top left", width: SLIDE_W, height: SLIDE_H, boxShadow: "0 10px 40px rgba(0,0,0,.4)" }}>
              <SlideFrame key={i} slide={slides[i]} deck={deck} n={i + 1} total={slides.length} />
            </div>
          </div>
        </div>
        <Group h={48} px="md" justify="space-between" wrap="nowrap" style={{ color: "#fff", flexShrink: 0 }}>
          <Text size="sm" c="gray.4" truncate>{deck} · {slides[i].title}</Text>
          <Group gap="xs" wrap="nowrap">
            <ActionIcon variant="subtle" color="gray.3" size="lg" aria-label="Предыдущий слайд" disabled={i === 0} onClick={() => go(-1)} style={nav(i === 0)}>‹</ActionIcon>
            <Text size="sm" c="gray.3" w={64} ta="center">{i + 1} / {slides.length}</Text>
            <ActionIcon variant="subtle" color="gray.3" size="lg" aria-label="Следующий слайд" disabled={i === slides.length - 1} onClick={() => go(1)} style={nav(i === slides.length - 1)}>›</ActionIcon>
          </Group>
          <Group gap="xs" wrap="nowrap">
            <Button size="xs" variant="subtle" color="gray.3" onClick={onPdf}>Скачать PDF</Button>
            <Tooltip label="Выйти (Esc)"><Button size="xs" variant="white" color="dark" onClick={onClose}>Закрыть</Button></Tooltip>
          </Group>
        </Group>
      </div>
    </Portal>
  );
}

/**
 * Кнопки «Презентация» и «Скачать PDF». slides — null, пока данные не загружены.
 * file — имя файла без расширения; deck — подпись в шапке каждого слайда.
 */
export function DeckButtons({ slides, deck, file, variant = "default" }: {
  slides: Slide[] | null; deck: string; file: string; variant?: "default" | "white";
}) {
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [render, setRender] = useState(false);
  const hidden = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setShow(false), []);

  const pdf = async () => {
    if (!slides || busy) return;
    setBusy("Готовим PDF…");
    setRender(true);
    try {
      await frames();
      const root = hidden.current!;
      await settle(root);
      const pages = await capture(root, (d, t) => setBusy(`PDF: слайд ${d + 1} из ${t}…`));
      saveFile(buildPdf(pages, `${deck} — ${fmtDate(new Date().toISOString())}`), `${file} — ${fmtDate(new Date().toISOString())}.pdf`);
    } catch (e) {
      notifyError(e);
    } finally {
      setRender(false);
      setBusy(null);
    }
  };

  const white = variant === "white";
  return (
    <>
      <Group gap="xs" wrap="nowrap" className="no-print">
        <Button size="xs" variant={white ? "white" : "default"} color={white ? "dark" : undefined} disabled={!slides} onClick={() => setShow(true)}
          leftSection={<span aria-hidden>▶</span>}>Презентация</Button>
        <Button size="xs" variant={white ? "white" : "filled"} color={white ? "dark" : undefined} disabled={!slides} loading={!!busy}
          onClick={pdf} leftSection={<span aria-hidden>⤓</span>}>Скачать PDF</Button>
      </Group>
      {busy && (
        <Portal>
          <div style={{ position: "fixed", bottom: 20, left: "50%", transform: "translateX(-50%)", zIndex: 1100, background: "#1E1E4F", color: "#fff", padding: "8px 16px", borderRadius: 10 }}>
            <Text size="sm">{busy}</Text>
          </div>
        </Portal>
      )}
      {render && slides && (
        // вне экрана, но в настоящем размере: графики меряют контейнер и рисуются как на слайде
        <Portal>
          <div ref={hidden} aria-hidden style={{ position: "fixed", left: -100000, top: 0, width: SLIDE_W, pointerEvents: "none" }}>
            {slides.map((s, i) => <SlideFrame key={i} slide={s} deck={deck} n={i + 1} total={slides.length} />)}
          </div>
        </Portal>
      )}
      {show && slides && <Presentation slides={slides} deck={deck} onClose={close} onPdf={() => { setShow(false); pdf(); }} />}
    </>
  );
}
