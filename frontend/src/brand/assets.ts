import type { CSSProperties } from "react";
// Лого BI Property (BI Property-01.png, 5234×1650 с большими полями).
import logo from "./logo.png";
// Фото для шапки дашборда и «Продажи · Север» (Астана, вечер; 1200×800).
import hero from "./dashboard-hero.jpg";

export const logoColor = logo;

// Видимая часть лого внутри файла (доли ширины/высоты) — чтобы обрезать поля.
export const LOGO_CROP = { left: 0.045, top: 0.31, width: 0.905, height: 0.52 };

/** Фон шапки-баннера: фото под тёмно-синим градиентом слева, чтобы читался белый текст. */
export const heroStyle = (minHeight: number): CSSProperties => ({
  background: `linear-gradient(100deg, rgba(18,24,66,.95) 0%, rgba(30,42,120,.80) 28%, rgba(50,60,160,.25) 52%, rgba(80,70,200,.05) 100%), url(${hero}) center 46%/cover no-repeat, #1E1E4F`,
  color: "#fff", border: 0, minHeight, display: "flex", flexDirection: "column", justifyContent: "flex-end",
  textShadow: "0 1px 8px rgba(0,0,0,.35)",
});
