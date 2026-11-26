"""Inspection report PDF rendering (ReportLab). Pure rendering: no database access."""

import io
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime

from PIL import Image as PILImage
from PIL import ImageDraw
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    Image,
    KeepTogether,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

NAVY = colors.HexColor("#0f172a")
SLATE = colors.HexColor("#475569")
LINE = colors.HexColor("#cbd5e1")
ACCENT = colors.HexColor("#16a34a")
WARN_BG = colors.HexColor("#fef3c7")
WARN_FG = colors.HexColor("#92400e")
SEVERITY_COLORS = {
    "CRITICAL": colors.HexColor("#dc2626"),
    "HIGH": colors.HexColor("#ea580c"),
    "MEDIUM": colors.HexColor("#ca8a04"),
    "LOW": colors.HexColor("#16a34a"),
}
SEVERITY_ORDER = ["CRITICAL", "HIGH", "MEDIUM", "LOW"]
BOX_RGB = {"CRITICAL": (220, 38, 38), "HIGH": (234, 88, 12), "MEDIUM": (202, 138, 4), "LOW": (22, 163, 74)}


@dataclass
class ReportDefect:
    id: int
    title: str
    defect_type: str
    severity: str
    status: str
    detection_source: str
    latitude: float | None
    longitude: float | None
    panel_identifier: str | None
    recommendation: str | None
    image_id: int | None
    bounding_box: dict | None


@dataclass
class ReportImage:
    id: int
    name: str
    image_type: str
    data: bytes


@dataclass
class ReportTask:
    id: int
    title: str
    status: str
    priority: str
    assignee: str | None
    defect_id: int | None


@dataclass
class ReportContext:
    platform_name: str
    report_number: str
    generated_at: datetime
    generated_by: str
    plant: dict[str, object]
    inspection: dict[str, object]
    defects: list[ReportDefect]
    images: list[ReportImage]
    tasks: list[ReportTask]
    simulated: bool
    disclaimer: str | None
    category_labels: dict[str, str] = field(default_factory=dict)
    mission: dict[str, object] | None = None


def _styles():
    base = getSampleStyleSheet()
    return {
        "title": ParagraphStyle("title", parent=base["Title"], fontSize=20, textColor=NAVY, alignment=TA_LEFT, spaceAfter=2),
        "subtitle": ParagraphStyle("subtitle", parent=base["Normal"], fontSize=9, textColor=SLATE),
        "h2": ParagraphStyle("h2", parent=base["Heading2"], fontSize=13, textColor=NAVY, spaceBefore=10, spaceAfter=6),
        "body": ParagraphStyle("body", parent=base["Normal"], fontSize=9, leading=12),
        "small": ParagraphStyle("small", parent=base["Normal"], fontSize=7.5, leading=9.5, textColor=SLATE),
        "cell": ParagraphStyle("cell", parent=base["Normal"], fontSize=8, leading=10),
        "warn": ParagraphStyle("warn", parent=base["Normal"], fontSize=9, leading=12, textColor=WARN_FG),
    }


def _table(data, col_widths, header=True, zebra=True):
    t = Table(data, colWidths=col_widths, repeatRows=1 if header else 0)
    style = [
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LINEBELOW", (0, 0), (-1, -1), 0.25, LINE),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]
    if header:
        style += [
            ("BACKGROUND", (0, 0), (-1, 0), NAVY),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ]
    if zebra:
        for r in range(1 if header else 0, len(data)):
            if r % 2 == 0:
                style.append(("BACKGROUND", (0, r), (-1, r), colors.HexColor("#f8fafc")))
    t.setStyle(TableStyle(style))
    return t


def _kv_table(rows, styles):
    data = [[Paragraph(f"<b>{k}</b>", styles["cell"]), Paragraph(str(v), styles["cell"])] for k, v in rows]
    return _table(data, [45 * mm, 125 * mm], header=False)


def _fmt(value: object) -> str:
    if value is None or value == "":
        return "—"
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d %H:%M UTC")
    if isinstance(value, date):
        return value.isoformat()
    return str(value)


def _annotated_thumbnail(img: ReportImage, defects: list[ReportDefect], max_w: float, max_h: float):
    with PILImage.open(io.BytesIO(img.data)) as src:
        pil = src.convert("RGB")
    draw = ImageDraw.Draw(pil)
    stroke = max(2, pil.width // 200)
    for d in defects:
        b = d.bounding_box
        if not b:
            continue
        rgb = BOX_RGB.get(d.severity, (255, 255, 255))
        draw.rectangle([b["x"], b["y"], b["x"] + b["width"], b["y"] + b["height"]], outline=rgb, width=stroke)
        draw.text((b["x"] + stroke + 2, b["y"] + stroke + 2), f"#{d.id}", fill=rgb)
    pil.thumbnail((1000, 1000))
    buf = io.BytesIO()
    pil.save(buf, format="JPEG", quality=82)
    buf.seek(0)
    ratio = min(max_w / pil.width, max_h / pil.height)
    return Image(buf, width=pil.width * ratio, height=pil.height * ratio)


def render_inspection_report(ctx: ReportContext) -> bytes:
    styles = _styles()
    buf = io.BytesIO()

    def on_page(canvas, doc):  # noqa: ANN001
        canvas.saveState()
        canvas.setFillColor(NAVY)
        canvas.rect(0, A4[1] - 8 * mm, A4[0], 8 * mm, fill=1, stroke=0)
        canvas.setFillColor(colors.white)
        canvas.setFont("Helvetica-Bold", 8)
        canvas.drawString(15 * mm, A4[1] - 5.3 * mm, ctx.platform_name.upper())
        canvas.drawRightString(A4[0] - 15 * mm, A4[1] - 5.3 * mm, ctx.report_number)
        canvas.setFillColor(SLATE)
        canvas.setFont("Helvetica", 7)
        footer = f"Page {doc.page}"
        if ctx.simulated:
            footer = "Contains SIMULATED (demo) diagnostics — not validated AI results  ·  " + footer
        canvas.drawRightString(A4[0] - 15 * mm, 8 * mm, footer)
        canvas.drawString(15 * mm, 8 * mm, f"Generated {_fmt(ctx.generated_at)}")
        canvas.restoreState()

    doc = SimpleDocTemplate(
        buf, pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm, topMargin=16 * mm, bottomMargin=16 * mm,
        title=f"Inspection report {ctx.report_number}", author=ctx.platform_name,
    )
    story: list = []
    story.append(Paragraph("Inspection Report", styles["title"]))
    story.append(
        Paragraph(
            f"{ctx.report_number} &nbsp;·&nbsp; Generated {_fmt(ctx.generated_at)} by {ctx.generated_by}",
            styles["subtitle"],
        )
    )
    story.append(Spacer(1, 6 * mm))

    if ctx.simulated:
        text = (
            "<b>SIMULATED INSPECTION — SYNTHETIC DATA.</b> " + (ctx.disclaimer or "")
            + " Findings must not be used for operational decisions without real-world validation."
            if ctx.mission
            else "<b>SIMULATED DIAGNOSTICS.</b> "
            + (ctx.disclaimer or "Some findings in this report were generated by the demo diagnostics provider.")
            + " Defects marked DEMO must not be used for operational decisions without on-site verification."
        )
        banner = Table(
            [[Paragraph(text, styles["warn"])]],
            colWidths=[180 * mm],
        )
        banner.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), WARN_BG),
            ("BOX", (0, 0), (-1, -1), 0.8, WARN_FG),
            ("LEFTPADDING", (0, 0), (-1, -1), 8), ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ]))
        story += [banner, Spacer(1, 5 * mm)]

    p, i = ctx.plant, ctx.inspection
    story.append(Paragraph("Plant information", styles["h2"]))
    story.append(_kv_table([
        ("Plant", p["name"]),
        ("Location", f"{p['location_name']} ({p['latitude']:.5f}, {p['longitude']:.5f})"),
        ("Installed capacity", f"{p['installed_capacity_mw']} MW"),
        ("Panel count", f"{p['panel_count']:,}"),
        ("Panel manufacturer", _fmt(p.get("panel_manufacturer"))),
        ("Commissioning date", _fmt(p.get("commissioning_date"))),
    ], styles))

    story.append(Paragraph("Inspection", styles["h2"]))
    story.append(_kv_table([
        ("Title", i["title"]),
        ("Inspection date", _fmt(i["inspection_date"])),
        ("Inspection type", str(i["inspection_type"]).replace("_", " ")),
        ("Status", i["status"]),
        ("Uploaded images", i["total_images"]),
        ("Detected defects", len(ctx.defects)),
    ], styles))

    if ctx.mission:
        mi = ctx.mission
        story.append(Paragraph("Drone mission (simulated)", styles["h2"]))
        story.append(_kv_table([
            ("Mission", mi["code"]),
            ("Drone", f"{mi['drone_name']} — {mi['drone_model']} (simulated, serial {mi['drone_serial']})"),
            ("Rows flown", mi["rows"]),
            ("Inspected panels", f"{mi['scanned']} of {mi['total']} planned"),
            ("Mission status", mi["status"]),
            ("Started / finished", f"{_fmt(mi['started_at'])} / {_fmt(mi['completed_at'])}"),
            ("Flight parameters", f"altitude {mi['altitude']} m · speed {mi['speed']} m/s"),
            ("AI models", mi["models"] or "—"),
        ], styles))

    # --- Summary ----------------------------------------------------------
    sev = Counter(d.severity for d in ctx.defects)
    cat = Counter(d.defect_type for d in ctx.defects)
    story.append(Paragraph("Defect summary", styles["h2"]))
    sev_rows = [["Severity", "Count"]] + [[s, str(sev.get(s, 0))] for s in SEVERITY_ORDER]
    sev_table = _table(sev_rows, [40 * mm, 20 * mm])
    for idx, s in enumerate(SEVERITY_ORDER, start=1):
        sev_table.setStyle(TableStyle([("TEXTCOLOR", (0, idx), (0, idx), SEVERITY_COLORS[s]), ("FONTNAME", (0, idx), (0, idx), "Helvetica-Bold")]))
    cat_rows = [["Category", "Count"]] + [
        [ctx.category_labels.get(k, k), str(v)] for k, v in cat.most_common()
    ] if cat else [["Category", "Count"], ["No defects recorded", "0"]]
    cat_table = _table(cat_rows, [70 * mm, 20 * mm])
    summary = Table([[sev_table, cat_table]], colWidths=[75 * mm, 105 * mm])
    summary.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0)]))
    story.append(summary)

    # --- Defect list ------------------------------------------------------
    story.append(Paragraph("Defect list", styles["h2"]))
    if ctx.defects:
        rows = [["ID", "Defect", "Category", "Severity", "Status", "Source", "Location"]]
        for d in sorted(ctx.defects, key=lambda x: (SEVERITY_ORDER.index(x.severity), x.id)):
            loc = f"{d.latitude:.6f}, {d.longitude:.6f}" if d.latitude is not None else "Unavailable"
            if d.panel_identifier:
                loc += f"<br/>Panel {d.panel_identifier}"
            rows.append([
                f"#{d.id}",
                Paragraph(d.title, styles["cell"]),
                Paragraph(ctx.category_labels.get(d.defect_type, d.defect_type), styles["cell"]),
                Paragraph(f'<font color="{SEVERITY_COLORS[d.severity].hexval()}"><b>{d.severity}</b></font>', styles["cell"]),
                Paragraph(d.status.replace("_", " "), styles["cell"]),
                Paragraph(f"<b>{d.detection_source}</b>" if d.detection_source == "DEMO" else d.detection_source, styles["cell"]),
                Paragraph(loc, styles["cell"]),
            ])
        story.append(_table(rows, [12 * mm, 42 * mm, 32 * mm, 18 * mm, 22 * mm, 16 * mm, 38 * mm]))
    else:
        story.append(Paragraph("No defects were recorded for this inspection.", styles["body"]))

    # --- Recommendations --------------------------------------------------
    recs: dict[str, list[int]] = {}
    for d in ctx.defects:
        if d.recommendation:
            recs.setdefault(d.recommendation, []).append(d.id)
    if recs:
        story.append(Paragraph("Recommendations", styles["h2"]))
        for text, ids in recs.items():
            refs = ", ".join(f"#{x}" for x in ids)
            story.append(Paragraph(f"• {text} <font color='#475569'>(defects {refs})</font>", styles["body"]))
            story.append(Spacer(1, 1.5 * mm))

    # --- Maintenance ------------------------------------------------------
    story.append(Paragraph("Maintenance status", styles["h2"]))
    if ctx.tasks:
        counts = Counter(t.status for t in ctx.tasks)
        story.append(Paragraph(
            " &nbsp;·&nbsp; ".join(f"<b>{k.replace('_', ' ')}</b>: {v}" for k, v in sorted(counts.items())), styles["body"]
        ))
        story.append(Spacer(1, 2 * mm))
        rows = [["Task", "Title", "Defect", "Priority", "Status", "Assignee"]]
        for t in ctx.tasks:
            rows.append([
                f"#{t.id}", Paragraph(t.title, styles["cell"]), f"#{t.defect_id}" if t.defect_id else "—",
                t.priority, t.status.replace("_", " "), Paragraph(t.assignee or "Unassigned", styles["cell"]),
            ])
        story.append(_table(rows, [14 * mm, 62 * mm, 16 * mm, 20 * mm, 26 * mm, 42 * mm]))
    else:
        story.append(Paragraph("No maintenance tasks have been created for defects in this inspection.", styles["body"]))

    # --- Images -----------------------------------------------------------
    if ctx.images:
        story.append(PageBreak())
        story.append(Paragraph("Inspection images", styles["h2"]))
        story.append(Paragraph(
            "Boxes mark the image regions associated with each defect record (colour = severity)."
            + (" For DEMO records the regions are illustrative placements, not model detections." if ctx.simulated else ""),
            styles["small"],
        ))
        story.append(Spacer(1, 3 * mm))
        by_image: dict[int, list[ReportDefect]] = {}
        for d in ctx.defects:
            if d.image_id is not None:
                by_image.setdefault(d.image_id, []).append(d)
        cells = []
        for img in ctx.images:
            try:
                thumb = _annotated_thumbnail(img, by_image.get(img.id, []), 85 * mm, 60 * mm)
            except Exception:  # noqa: BLE001 - an unreadable image must not break the report
                continue
            ids = ", ".join(f"#{d.id}" for d in by_image.get(img.id, [])) or "no defects"
            caption = Paragraph(f"<b>{img.image_type}</b> · {img.name}<br/>Defects: {ids}", styles["small"])
            cells.append([thumb, caption])
        rows = []
        for k in range(0, len(cells), 2):
            pair = cells[k:k + 2]
            rows.append([Table([[c[0]], [c[1]]], colWidths=[88 * mm]) for c in pair] + ([""] if len(pair) == 1 else []))
        if rows:
            grid = Table(rows, colWidths=[90 * mm, 90 * mm])
            grid.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("BOTTOMPADDING", (0, 0), (-1, -1), 8)]))
            story.append(KeepTogether(grid) if len(rows) == 1 else grid)

    doc.build(story, onFirstPage=on_page, onLaterPages=on_page)
    return buf.getvalue()
