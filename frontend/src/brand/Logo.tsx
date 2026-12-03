import { LOGO_CROP, logoColor } from "./assets";

const RATIO = 5234 / 1650;

/** Лого без полей исходного файла, высотой h пикселей. */
export function Logo({ h = 28 }: { h?: number }) {
  const imgH = h / LOGO_CROP.height;
  const imgW = imgH * RATIO;
  return (
    <div
      role="img"
      aria-label="BI Property"
      style={{ height: h, width: imgW * LOGO_CROP.width, overflow: "hidden", position: "relative", flex: "none" }}
    >
      <img
        src={logoColor}
        alt=""
        style={{ position: "absolute", height: imgH, width: imgW, left: -imgW * LOGO_CROP.left, top: -imgH * LOGO_CROP.top, maxWidth: "none" }}
      />
    </div>
  );
}
