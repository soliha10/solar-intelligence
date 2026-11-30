// Inspection report PDF, generated in the browser with jsPDF. Same sections and wording as the former
// ReportLab report (legacy/services/api/app/reports/pdf.py). DejaVu Sans is embedded for Cyrillic.
import { jsPDF } from "jspdf";
import {
  CATALOG,
  DEFECT_STATUS,
  DETECTION_SOURCE,
  IMAGE_TYPE,
  INSPECTION_STATUS,
  INSPECTION_TYPE,
  label,
  MISSION_STATUS,
  SEVERITY,
  TASK_PRIORITY,
  TASK_STATUS,
} from "./catalog";
import type { DefectRow, InspectionRow, PlantRow, TaskRow } from "./types";

export interface ReportImage {
  id: number;
  name: string;
  image_type: string;
  mime: string;
  data: Uint8Array;
  width: number | null;
  height: number | null;
}

export interface ReportInput {
  platform_name: string;
  report_number: string;
  generated_at: string;
  generated_by: string;
  plant: PlantRow;
  inspection: InspectionRow;
  defects: DefectRow[];
  images: ReportImage[];
  tasks: (TaskRow & { assignee: string | null })[];
  simulated: boolean;
  disclaimer: string | null;
  mission: Record<string, unknown> | null;
  /** Which image a defect box belongs to (capture for missions, uploaded image otherwise). */
  by_image: (d: DefectRow) => number | null;
}

export interface Fonts {
  regular: ArrayBuffer;
  bold: ArrayBuffer;
}

type RGB = [number, number, number];
const NAVY: RGB = [15, 23, 42];
const SLATE: RGB = [71, 85, 105];
const LINE: RGB = [203, 213, 225];
const ZEBRA: RGB = [248, 250, 252];
const WARN_BG: RGB = [254, 243, 199];
const WARN_FG: RGB = [146, 64, 14];
const SEVERITY_COLORS: Record<string, RGB> = { CRITICAL: [220, 38, 38], HIGH: [234, 88, 12], MEDIUM: [202, 138, 4], LOW: [22, 163, 74] };
const SEVERITY_ORDER = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 15;
const CONTENT_W = PAGE_W - 2 * MARGIN;
const TOP = 16;
const BOTTOM = PAGE_H - 16;

function base64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

const fmt = (v: unknown): string => {
  if (v === null || v === undefined || v === "") return "-";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) return `${v.slice(0, 10)} ${v.slice(11, 16)} UTC`;
  return String(v);
};

interface Cell {
  text: string;
  color?: RGB;
  bold?: boolean;
}
type CellInput = string | Cell;

class Writer {
  readonly doc: jsPDF;
  y = TOP;
  private readonly family: string;

  constructor(fonts: Fonts | null) {
    this.doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    if (fonts) {
      this.doc.addFileToVFS("DejaVuSans.ttf", base64(fonts.regular));
      this.doc.addFileToVFS("DejaVuSans-Bold.ttf", base64(fonts.bold));
      this.doc.addFont("DejaVuSans.ttf", "DejaVu", "normal");
      this.doc.addFont("DejaVuSans-Bold.ttf", "DejaVu", "bold");
      this.family = "DejaVu";
    } else {
      this.family = "helvetica"; // tests without font files: no Cyrillic glyphs, layout still checked
    }
    this.font(9);
  }

  font(size: number, bold = false, color: RGB = [0, 0, 0]) {
    this.doc.setFont(this.family, bold ? "bold" : "normal");
    this.doc.setFontSize(size);
    this.doc.setTextColor(...color);
  }

  lines(text: string, width: number): string[] {
    return this.doc.splitTextToSize(text, width) as string[];
  }

  ensure(height: number) {
    if (this.y + height > BOTTOM) {
      this.doc.addPage();
      this.y = TOP;
    }
  }

  paragraph(text: string, size = 9, color: RGB = [0, 0, 0], bold = false, gap = 1.5) {
    this.font(size, bold, color);
    const lh = size * 0.45;
    for (const line of this.lines(text, CONTENT_W)) {
      this.ensure(lh);
      this.doc.text(line, MARGIN, this.y + lh * 0.8);
      this.y += lh;
    }
    this.y += gap;
  }

  heading(text: string) {
    this.ensure(14);
    this.y += 3;
    this.paragraph(text, 13, NAVY, true, 2);
  }

  table(widths: number[], rows: CellInput[][], opts: { header?: boolean; x?: number } = {}) {
    const header = opts.header ?? true;
    const x0 = opts.x ?? MARGIN;
    const size = 8;
    const lh = size * 0.42;
    rows.forEach((row, r) => {
      const cells = row.map((c) => (typeof c === "string" ? { text: c } : c));
      const isHeader = header && r === 0;
      const wrapped = cells.map((c, i) => {
        this.font(size, isHeader || !!c.bold);
        return this.lines(c.text, widths[i] - 2.4);
      });
      const h = Math.max(...wrapped.map((w) => w.length)) * lh + 2.8;
      this.ensure(h);
      if (isHeader) {
        this.doc.setFillColor(...NAVY);
        this.doc.rect(x0, this.y, widths.reduce((a, b) => a + b, 0), h, "F");
      } else if (r % 2 === 0) {
        this.doc.setFillColor(...ZEBRA);
        this.doc.rect(x0, this.y, widths.reduce((a, b) => a + b, 0), h, "F");
      }
      let x = x0;
      cells.forEach((c, i) => {
        this.font(size, isHeader || !!c.bold, isHeader ? [255, 255, 255] : c.color ?? [0, 0, 0]);
        wrapped[i].forEach((line, k) => this.doc.text(line, x + 1.2, this.y + 1.4 + lh * (k + 0.8)));
        x += widths[i];
      });
      this.doc.setDrawColor(...LINE);
      this.doc.setLineWidth(0.1);
      this.doc.line(x0, this.y + h, x, this.y + h);
      this.y += h;
    });
    this.y += 2;
  }

  kv(rows: [string, unknown][]) {
    this.table([45, CONTENT_W - 45], rows.map(([k, v]) => [{ text: k, bold: true }, fmt(v)]), { header: false });
  }
}

export async function renderReport(ctx: ReportInput, fonts: Fonts | null): Promise<Blob> {
  const w = new Writer(fonts);
  const doc = w.doc;
  const p = ctx.plant;
  const i = ctx.inspection;
  doc.setProperties({ title: `Отчёт об инспекции ${ctx.report_number}`, author: ctx.platform_name });

  w.paragraph("Отчёт об инспекции", 20, NAVY, true, 1);
  w.paragraph(`${ctx.report_number}  ·  Сформирован ${fmt(ctx.generated_at)}, автор: ${ctx.generated_by}`, 9, SLATE, false, 5);

  if (ctx.simulated) {
    const text = ctx.mission
      ? `СМОДЕЛИРОВАННАЯ ИНСПЕКЦИЯ - СИНТЕТИЧЕСКИЕ ДАННЫЕ. ${ctx.disclaimer ?? ""} Результаты нельзя использовать для эксплуатационных решений без проверки в реальных условиях.`
      : `СМОДЕЛИРОВАННАЯ ДИАГНОСТИКА. ${ctx.disclaimer ?? "Часть результатов в этом отчёте получена демо-провайдером диагностики."} Дефекты с пометкой ДЕМО нельзя использовать для эксплуатационных решений без проверки на месте.`;
    w.font(9);
    const lines = w.lines(text, CONTENT_W - 8);
    const h = lines.length * 4.1 + 6;
    w.ensure(h);
    doc.setFillColor(...WARN_BG);
    doc.setDrawColor(...WARN_FG);
    doc.setLineWidth(0.3);
    doc.rect(MARGIN, w.y, CONTENT_W, h, "FD");
    w.font(9, false, WARN_FG);
    lines.forEach((line, k) => doc.text(line, MARGIN + 4, w.y + 4.5 + k * 4.1));
    w.y += h + 5;
  }

  w.heading("Сведения о СЭС");
  w.kv([
    ["СЭС", p.name],
    ["Местоположение", `${p.location_name} (${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)})`],
    ["Установленная мощность", `${p.installed_capacity_mw} МВт`],
    ["Количество панелей", p.panel_count.toLocaleString("ru-RU").replace(/ /g, " ")],
    ["Производитель панелей", p.panel_manufacturer],
    ["Дата ввода в эксплуатацию", p.commissioning_date],
  ]);

  w.heading("Инспекция");
  w.kv([
    ["Название", i.title],
    ["Дата инспекции", i.inspection_date],
    ["Тип инспекции", label(INSPECTION_TYPE, i.inspection_type)],
    ["Статус", label(INSPECTION_STATUS, i.status)],
    ["Загружено изображений", i.total_images],
    ["Обнаружено дефектов", ctx.defects.length],
  ]);

  const mi = ctx.mission;
  if (mi) {
    w.heading("Миссия дрона (симуляция)");
    w.kv([
      ["Миссия", mi.code],
      ["Дрон", `${mi.drone_name} - ${mi.drone_model} (симуляция, серийный № ${mi.drone_serial})`],
      ["Облетённые ряды", mi.rows],
      ["Проверено панелей", `${mi.scanned} из ${mi.total} запланированных`],
      ["Статус миссии", label(MISSION_STATUS, String(mi.status))],
      ["Начало / окончание", `${fmt(mi.started_at)} / ${fmt(mi.completed_at)}`],
      ["Параметры полёта", `высота ${mi.altitude} м · скорость ${mi.speed} м/с`],
      ["Модели ИИ", mi.models || "-"],
    ]);
  }

  // --- Summary --------------------------------------------------------------------------------
  w.heading("Сводка по дефектам");
  const sev: Record<string, number> = {};
  const cat: Record<string, number> = {};
  for (const d of ctx.defects) {
    sev[d.severity] = (sev[d.severity] ?? 0) + 1;
    cat[d.defect_type] = (cat[d.defect_type] ?? 0) + 1;
  }
  const yStart = w.y;
  w.table(
    [40, 20],
    [["Критичность", "Кол-во"], ...SEVERITY_ORDER.map((s) => [{ text: label(SEVERITY, s), bold: true, color: SEVERITY_COLORS[s] }, String(sev[s] ?? 0)])],
  );
  const yAfterSev = w.y;
  w.y = yStart;
  const catRows = Object.entries(cat).sort((a, b) => b[1] - a[1]);
  w.table(
    [70, 20],
    [["Категория", "Кол-во"], ...(catRows.length ? catRows.map(([k, v]) => [CATALOG[k as DefectRow["defect_type"]]?.label ?? k, String(v)]) : [["Дефекты не зарегистрированы", "0"]])],
    { x: MARGIN + 75 },
  );
  w.y = Math.max(w.y, yAfterSev);

  // --- Defect list ----------------------------------------------------------------------------
  w.heading("Перечень дефектов");
  if (ctx.defects.length) {
    const sorted = [...ctx.defects].sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || a.id - b.id);
    w.table(
      [10, 34, 28, 26, 22, 24, 36],
      [
        ["ID", "Дефект", "Категория", "Критичность", "Статус", "Источник", "Местоположение"],
        ...sorted.map((d) => [
          `#${d.id}`,
          d.title,
          CATALOG[d.defect_type]?.label ?? d.defect_type,
          { text: label(SEVERITY, d.severity), bold: true, color: SEVERITY_COLORS[d.severity] },
          label(DEFECT_STATUS, d.status),
          { text: label(DETECTION_SOURCE, d.detection_source), bold: d.detection_source === "DEMO" },
          (d.latitude !== null ? `${d.latitude.toFixed(6)}, ${d.longitude!.toFixed(6)}` : "Нет данных") + (d.panel_identifier ? `\nПанель ${d.panel_identifier}` : ""),
        ]),
      ],
    );
  } else {
    w.paragraph("В этой инспекции дефекты не зарегистрированы.");
  }

  // --- Recommendations ------------------------------------------------------------------------
  const recs = new Map<string, number[]>();
  for (const d of ctx.defects) if (d.recommendation) recs.set(d.recommendation, [...(recs.get(d.recommendation) ?? []), d.id]);
  if (recs.size) {
    w.heading("Рекомендации");
    for (const [text, ids] of recs) w.paragraph(`• ${text} (дефекты ${ids.map((x) => `#${x}`).join(", ")})`);
  }

  // --- Maintenance ----------------------------------------------------------------------------
  w.heading("Состояние обслуживания");
  if (ctx.tasks.length) {
    const counts: Record<string, number> = {};
    for (const t of ctx.tasks) counts[t.status] = (counts[t.status] ?? 0) + 1;
    w.paragraph(
      Object.entries(counts)
        .sort()
        .map(([k, v]) => `${label(TASK_STATUS, k)}: ${v}`)
        .join("  ·  "),
    );
    w.table(
      [14, 58, 16, 22, 26, 44],
      [
        ["Задача", "Название", "Дефект", "Приоритет", "Статус", "Исполнитель"],
        ...ctx.tasks.map((t) => [
          `#${t.id}`,
          t.title,
          t.defect_id ? `#${t.defect_id}` : "-",
          label(TASK_PRIORITY, t.priority),
          label(TASK_STATUS, t.status),
          t.assignee ?? "Не назначен",
        ]),
      ],
    );
  } else {
    w.paragraph("Задачи обслуживания по дефектам этой инспекции не создавались.");
  }

  // --- Images ---------------------------------------------------------------------------------
  const images = ctx.images.filter((im) => im.mime === "image/jpeg" || im.mime === "image/png");
  if (images.length) {
    doc.addPage();
    w.y = TOP;
    w.heading("Снимки инспекции");
    w.paragraph(
      "Рамки отмечают области снимка, связанные с каждой записью о дефекте (цвет = критичность)." +
        (ctx.simulated ? " Для записей ДЕМО области размещены условно и не являются обнаружениями модели." : ""),
      7.5,
      SLATE,
      false,
      3,
    );
    const byImage = new Map<number, DefectRow[]>();
    for (const d of ctx.defects) {
      const id = ctx.by_image(d);
      if (id !== null) byImage.set(id, [...(byImage.get(id) ?? []), d]);
    }
    const cellW = 88;
    const maxImgW = 85;
    const maxImgH = 60;
    images.forEach((im, k) => {
      const col = k % 2;
      if (col === 0) w.ensure(maxImgH + 14);
      const x = MARGIN + col * (cellW + 2);
      const iw = im.width ?? 640;
      const ih = im.height ?? 640;
      const ratio = Math.min(maxImgW / iw, maxImgH / ih);
      const dw = iw * ratio;
      const dh = ih * ratio;
      try {
        doc.addImage(im.data, im.mime === "image/png" ? "PNG" : "JPEG", x, w.y, dw, dh);
      } catch {
        return; // an unreadable image must not break the report
      }
      const defects = byImage.get(im.id) ?? [];
      for (const d of defects) {
        const b = d.bounding_box;
        if (!b) continue;
        const color = SEVERITY_COLORS[d.severity] ?? [255, 255, 255];
        doc.setDrawColor(...color);
        doc.setLineWidth(0.5);
        doc.rect(x + b.x * ratio, w.y + b.y * ratio, b.width * ratio, b.height * ratio, "S");
        w.font(6, true, color);
        doc.text(`#${d.id}`, x + b.x * ratio + 0.8, w.y + b.y * ratio + 2.6);
      }
      w.font(7.5, false, SLATE);
      const caption = `${label(IMAGE_TYPE, im.image_type)} · ${im.name}`;
      const ids = defects.map((d) => `#${d.id}`).join(", ") || "дефектов нет";
      doc.text(w.lines(caption, cellW - 2).slice(0, 2), x, w.y + dh + 3.5);
      doc.text(`Дефекты: ${ids}`, x, w.y + dh + 10.5);
      if (col === 1 || k === images.length - 1) w.y += maxImgH + 16;
    });
  }

  // --- Header and footer on every page -------------------------------------------------------
  const pages = doc.getNumberOfPages();
  for (let n = 1; n <= pages; n++) {
    doc.setPage(n);
    doc.setFillColor(...NAVY);
    doc.rect(0, 0, PAGE_W, 8, "F");
    w.font(8, true, [255, 255, 255]);
    doc.text(ctx.platform_name.toUpperCase(), MARGIN, 5.3);
    doc.text(ctx.report_number, PAGE_W - MARGIN, 5.3, { align: "right" });
    w.font(7, false, SLATE);
    let footer = `Стр. ${n}`;
    if (ctx.simulated) footer = `Содержит СМОДЕЛИРОВАННУЮ (демо) диагностику - не проверенные результаты ИИ  ·  ${footer}`;
    doc.text(footer, PAGE_W - MARGIN, PAGE_H - 8, { align: "right" });
    doc.text(`Сформирован ${fmt(ctx.generated_at)}`, MARGIN, PAGE_H - 8);
  }
  return doc.output("blob");
}
