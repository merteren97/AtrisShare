export type ThumbnailOverlayStyle = "crimson" | "gold" | "clean";
export type ThumbnailOverlayPosition = "bottom" | "top" | "center";

export interface ComposeThumbnailOptions {
  sourceDataUrl: string;
  headline: string;
  badgeText?: string;
  aspectRatio: "16:9" | "9:16";
  style: ThumbnailOverlayStyle;
  position: ThumbnailOverlayPosition;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith("data:") && !src.startsWith("blob:")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load source image for thumbnail composition."));
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0] ?? "";
  for (let i = 1; i < words.length; i += 1) {
    const word = words[i] ?? "";
    const candidate = `${current} ${word}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      if (lines.length >= maxLines - 1) {
        current = words.slice(i).join(" ");
        break;
      }
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

const FONT_FAMILY = '"Segoe UI", "Inter", system-ui, -apple-system, sans-serif';

export async function composeThumbnailWithText(
  options: ComposeThumbnailOptions
): Promise<string> {
  const { sourceDataUrl, headline, badgeText, aspectRatio, style, position } = options;
  const cleanHeadline = headline.trim();
  if (!sourceDataUrl) {
    throw new Error("Missing source image.");
  }
  if (!cleanHeadline) {
    throw new Error("Missing headline text.");
  }

  const width = aspectRatio === "9:16" ? 720 : 1280;
  const height = aspectRatio === "9:16" ? 1280 : 720;

  const img = await loadImage(sourceDataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable.");
  }

  // Center-crop (object-cover) with subtle cinematic punch
  const srcRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const dstRatio = width / height;
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (srcRatio > dstRatio) {
    sw = img.naturalHeight * dstRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / dstRatio;
    sy = (img.naturalHeight - sh) / 2;
  }

  ctx.save();
  ctx.filter = "contrast(1.08) saturate(1.12)";
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
  ctx.filter = "none";
  ctx.restore();

  // Subtle global edge darkening for broadcast polish
  const edgeVig = ctx.createRadialGradient(
    width / 2,
    height / 2,
    Math.min(width, height) * 0.25,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.72
  );
  edgeVig.addColorStop(0, "rgba(9, 9, 11, 0)");
  edgeVig.addColorStop(1, "rgba(9, 9, 11, 0.32)");
  ctx.fillStyle = edgeVig;
  ctx.fillRect(0, 0, width, height);

  // Directional dark gradient vignette behind the text zone
  if (position === "bottom") {
    const grad = ctx.createLinearGradient(0, height * 0.38, 0, height);
    grad.addColorStop(0, "rgba(9, 9, 11, 0)");
    grad.addColorStop(0.5, "rgba(9, 9, 11, 0.56)");
    grad.addColorStop(1, "rgba(9, 9, 11, 0.90)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, height * 0.38, width, height * 0.62);
  } else if (position === "top") {
    const grad = ctx.createLinearGradient(0, 0, 0, height * 0.62);
    grad.addColorStop(0, "rgba(9, 9, 11, 0.90)");
    grad.addColorStop(0.5, "rgba(9, 9, 11, 0.54)");
    grad.addColorStop(1, "rgba(9, 9, 11, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height * 0.62);
  } else {
    const grad = ctx.createLinearGradient(0, height * 0.16, 0, height * 0.84);
    grad.addColorStop(0, "rgba(9, 9, 11, 0)");
    grad.addColorStop(0.28, "rgba(9, 9, 11, 0.62)");
    grad.addColorStop(0.72, "rgba(9, 9, 11, 0.62)");
    grad.addColorStop(1, "rgba(9, 9, 11, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, height * 0.16, width, height * 0.68);
  }

  // Fit headline in 2–3 tight punchy lines (68px..96px bold)
  const padX = aspectRatio === "9:16" ? 48 : 72;
  const maxTextWidth = width - padX * 2;
  const displayHeadline = cleanHeadline.toLocaleUpperCase("tr-TR");
  const maxLines = 3;

  let fontSize = aspectRatio === "9:16" ? 84 : 96;
  let lines: string[] = [];
  while (fontSize >= 68) {
    ctx.font = `900 ${fontSize}px ${FONT_FAMILY}`;
    lines = wrapLines(ctx, displayHeadline, maxTextWidth, maxLines);
    const widest = lines.reduce((acc, l) => Math.max(acc, ctx.measureText(l).width), 0);
    if (widest <= maxTextWidth && lines.length <= 3) break;
    fontSize -= 4;
  }
  ctx.font = `900 ${fontSize}px ${FONT_FAMILY}`;
  if (lines.length === 0) {
    lines = wrapLines(ctx, displayHeadline, maxTextWidth, maxLines);
  }

  const lineHeight = Math.round(fontSize * 1.08);
  const cleanBadge = (badgeText ?? "").trim().toLocaleUpperCase("tr-TR");
  const badgeFontSize = aspectRatio === "9:16" ? 24 : 26;
  const badgeHeight = cleanBadge ? badgeFontSize + 20 : 0;
  const badgeGap = cleanBadge ? 18 : 0;
  const headlineBlockHeight = lines.length * lineHeight;
  const accentUnderlineH = style === "crimson" ? 10 : 0;
  const accentUnderlineGap = style === "crimson" ? 14 : 0;
  const totalBlockHeight = badgeHeight + badgeGap + headlineBlockHeight + accentUnderlineGap + accentUnderlineH;

  let blockTopY = 0;
  if (position === "bottom") {
    blockTopY = height - (aspectRatio === "9:16" ? 120 : 80) - totalBlockHeight;
  } else if (position === "top") {
    blockTopY = aspectRatio === "9:16" ? 108 : 66;
  } else {
    blockTopY = Math.round((height - totalBlockHeight) / 2);
  }

  const centerX = width / 2;

  // Optional clean style frosted pill backdrop behind text block
  if (style === "clean") {
    const widestLine = lines.reduce((acc, l) => Math.max(acc, ctx.measureText(l).width), 0);
    const pillPadX = 38;
    const pillPadY = 24;
    const pillW = Math.min(width - 40, widestLine + pillPadX * 2);
    const pillH = headlineBlockHeight + pillPadY * 2;
    const pillY = blockTopY + badgeHeight + badgeGap - pillPadY;
    ctx.save();
    ctx.fillStyle = "rgba(9, 9, 11, 0.72)";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, centerX - pillW / 2, pillY, pillW, pillH, 24);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Optional top badge pill
  if (cleanBadge) {
    ctx.save();
    ctx.font = `800 ${badgeFontSize}px ${FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const badgeTextW = ctx.measureText(cleanBadge).width;
    const badgePadX = 22;
    const badgeW = Math.min(maxTextWidth, badgeTextW + badgePadX * 2);
    const badgeX = centerX - badgeW / 2;
    const badgeY = blockTopY;

    ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle =
      style === "gold"
        ? "#BE123C"
        : style === "clean"
          ? "rgba(255, 255, 255, 0.16)"
          : "#F43F5E";
    drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeHeight, 999);
    ctx.fill();

    ctx.shadowColor = "transparent";
    if (style === "clean") {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(cleanBadge, centerX, badgeY + badgeHeight / 2 + 1);
    ctx.restore();
  }

  // Headline lines: crisp stroke + deep drop shadow + vibrant fill
  ctx.save();
  ctx.font = `900 ${fontSize}px ${FONT_FAMILY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;

  const textStartY = blockTopY + badgeHeight + badgeGap;
  const fillColor = style === "gold" ? "#FACC15" : "#FFFFFF";

  lines.forEach((line, idx) => {
    const y = textStartY + idx * lineHeight;

    // Deep drop shadow pass
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
    ctx.shadowBlur = 22;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 10;
    ctx.lineWidth = 14;
    ctx.strokeStyle = "#09090B";
    ctx.strokeText(line, centerX, y);
    ctx.restore();

    // Crisp dark outline pass
    ctx.lineWidth = 14;
    ctx.strokeStyle = "#09090B";
    ctx.strokeText(line, centerX, y);

    // Vibrant foreground fill
    ctx.fillStyle = fillColor;
    ctx.fillText(line, centerX, y);
  });

  // Broadcast Crimson accent bar under headline for "crimson" style
  if (style === "crimson") {
    const barW = Math.min(260, maxTextWidth * 0.34);
    const barY = textStartY + headlineBlockHeight + accentUnderlineGap;
    ctx.shadowColor = "rgba(244, 63, 94, 0.65)";
    ctx.shadowBlur = 18;
    ctx.fillStyle = "#F43F5E";
    drawRoundedRect(ctx, centerX - barW / 2, barY, barW, accentUnderlineH, 999);
    ctx.fill();
  }
  ctx.restore();

  const maxBytes = 1_900_000;
  const qualities = [0.92, 0.85, 0.78, 0.7, 0.6];
  let result = "";
  for (const quality of qualities) {
    result = canvas.toDataURL("image/jpeg", quality);
    const commaIdx = result.indexOf(",");
    const b64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
    const approxBytes = Math.floor(b64.length * 0.75);
    if (approxBytes <= maxBytes) {
      return result;
    }
  }
  return result;
}
