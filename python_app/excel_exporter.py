from __future__ import annotations

from io import BytesIO
from pathlib import Path
from typing import Iterable

from openpyxl import Workbook
from openpyxl.drawing.image import Image as XLImage
from openpyxl.drawing.spreadsheet_drawing import AnchorMarker, TwoCellAnchor
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from PIL import Image as PILImage

from calculations import EXCEL_COLUMNS, SUMMARY_EXCEL_COLUMNS, sort_key_month_year
from database import ReportRecord

HEADER_FILL = PatternFill(start_color="1E3A5F", end_color="1E3A5F", fill_type="solid")
ZEBRA_FILL = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
HEADER_FONT = Font(name="Cairo", size=11, bold=True, color="FFFFFF")
BODY_FONT = Font(name="Cairo", size=10, color="0F172A")
THIN_SIDE = Side(border_style="thin", color="CBD5E1")
CELL_BORDER = Border(left=THIN_SIDE, right=THIN_SIDE, top=THIN_SIDE, bottom=THIN_SIDE)
CENTER_ALIGN = Alignment(horizontal="center", vertical="center", wrap_text=True)

COLUMN_WIDTHS = {
    1: 6,    # م
    2: 14,   # المقاول
    3: 22,   # نوع البلاغ
    4: 16,   # الموقع
    5: 20,   # أمر العمل \ العملية
    6: 15,   # تاريخ العملية
    7: 15,   # وقت بدء العملية
    8: 19,   # وقت الاستلام بالواتساب
    9: 15,   # تاريخ الإسناد
    10: 16,  # وقت إسناد العملية
    11: 22,  # مشكلة البلاغ
    12: 16,  # التسجيل&للاسناد
    13: 28,  # مشكلة الإسناد
    14: 19,  # صورة قبل
    15: 19,  # صورة بعد
}

SUMMARY_COLUMN_WIDTHS = {
    1: 6,   # م
    2: 14,  # المقاول
    3: 16,  # الموقع
    4: 20,  # أمر العمل
    5: 15,  # تاريخ العملية
    6: 16,  # وقت بدء العملية
    7: 21,  # وقت الاستلام بالواتس اب
    8: 15,  # تاريخ الإسناد
    9: 17,  # وقت إسناد العملية
}

THUMB_MAX_WIDTH = 115
THUMB_MAX_HEIGHT = 82
IMAGE_ROW_HEIGHT_PT = 68


def _build_thumbnail_image(image_path: str) -> XLImage | None:
    if not image_path:
        return None
    path = Path(image_path)
    if not path.exists() or not path.is_file():
        return None
    try:
        with PILImage.open(path) as img:
            rgb_img = img.convert("RGB")
            rgb_img.thumbnail((THUMB_MAX_WIDTH, THUMB_MAX_HEIGHT), PILImage.Resampling.LANCZOS)
            buf = BytesIO()
            rgb_img.save(buf, format="PNG")
            buf.seek(0)
            xl_img = XLImage(buf)
            xl_img.width = rgb_img.width
            xl_img.height = rgb_img.height
            return xl_img
    except Exception:
        return None


def _attach_floating_cell_image(ws, xl_img: XLImage, col_1_based: int, row_1_based: int) -> None:
    """
    Attach an image floating OVER the target cell and bound to its boundaries
    (TwoCellAnchor editAs='twoCell': Move and size with cells) for full compatibility
    with Excel 2010, 2012, 2016, 2019, and 365 (never Excel 365 Insert-in-Cell).
    """
    col0 = col_1_based - 1
    row0 = row_1_based - 1
    pad_emu = 47625
    end_x_emu = 1238250
    end_y_emu = 815975
    anchor = TwoCellAnchor(
        _from=AnchorMarker(col=col0, colOff=pad_emu, row=row0, rowOff=pad_emu),
        to=AnchorMarker(col=col0, colOff=end_x_emu, row=row0, rowOff=end_y_emu),
        editAs="twoCell",
    )
    xl_img.anchor = anchor
    ws.add_image(xl_img)


def _assignment_formula(row_idx: int) -> str:
    """
    Dynamic Excel formula computing rounded minute difference between:
    (I{r} + J{r}) and (F{r} + G{r}) where dates are DD-MM-YYYY text.
    """
    return (
        f"=IFERROR(ROUND((("
        f"DATE(VALUE(RIGHT(I{row_idx},4)),VALUE(MID(I{row_idx},4,2)),VALUE(LEFT(I{row_idx},2)))+TIMEVALUE(J{row_idx})"
        f")-("
        f"DATE(VALUE(RIGHT(F{row_idx},4)),VALUE(MID(F{row_idx},4,2)),VALUE(LEFT(F{row_idx},2)))+TIMEVALUE(G{row_idx})"
        f"))*1440,0), 0)"
    )


def build_workbook(
    grouped_reports: dict[str, list[ReportRecord]],
    export_format: str = "detailed",
) -> Workbook:
    wb = Workbook()
    default_ws = wb.active

    if not grouped_reports:
        ws = default_ws
        ws.title = "البلاغات"
        _configure_sheet(ws, [], export_format=export_format)
        return wb

    wb.remove(default_ws)
    sorted_months = sorted(grouped_reports.keys(), key=sort_key_month_year)

    for month_year in sorted_months:
        sheet_title = month_year[:31]
        ws = wb.create_sheet(title=sheet_title)
        _configure_sheet(ws, grouped_reports[month_year], export_format=export_format)

    return wb


def _configure_sheet(
    ws,
    records: Iterable[ReportRecord],
    export_format: str = "detailed",
) -> None:
    is_summary = export_format == "summary"
    headers = SUMMARY_EXCEL_COLUMNS if is_summary else EXCEL_COLUMNS
    widths_map = SUMMARY_COLUMN_WIDTHS if is_summary else COLUMN_WIDTHS

    ws.views.sheetView[0].rightToLeft = True
    ws.freeze_panes = "A2"

    # Header row
    ws.row_dimensions[1].height = 30
    for col_idx, header_text in enumerate(headers, start=1):
        cell = ws.cell(row=1, column=col_idx, value=header_text)
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
        cell.alignment = CENTER_ALIGN
        cell.border = CELL_BORDER
        ws.column_dimensions[get_column_letter(col_idx)].width = widths_map.get(col_idx, 16)

    records_list = list(records)
    for seq_idx, rec in enumerate(records_list, start=1):
        row_idx = seq_idx + 1
        if is_summary:
            values = [
                seq_idx,                          # A: م
                rec.contractor,                   # B: المقاول
                rec.location,                     # C: الموقع
                str(rec.work_order),              # D: أمر العمل (نص)
                rec.operation_date,               # E: تاريخ العملية
                rec.operation_start_time,         # F: وقت بدء العملية
                rec.whatsapp_received_time or "", # G: وقت الاستلام بالواتس اب
                rec.assignment_date,              # H: تاريخ الإسناد
                rec.assignment_time,              # I: وقت إسناد العملية
            ]
        else:
            values = [
                seq_idx,                          # A: م
                rec.contractor,                   # B: المقاول
                rec.report_type,                  # C: نوع البلاغ
                rec.location,                     # D: الموقع
                str(rec.work_order),              # E: أمر العمل \ العملية (نص)
                rec.operation_date,               # F: تاريخ العملية
                rec.operation_start_time,         # G: وقت بدء العملية
                rec.whatsapp_received_time or "", # H: وقت الاستلام بالواتساب
                rec.assignment_date,              # I: تاريخ الإسناد
                rec.assignment_time,              # J: وقت إسناد العملية
                rec.report_issue or "",           # K: مشكلة البلاغ
                _assignment_formula(row_idx),     # L: التسجيل&للاسناد
                rec.assignment_issue or "",       # M: مشكلة الإسناد
                "",                               # N: صورة قبل
                "",                               # O: صورة بعد
            ]

        has_image = False
        text_cols = (4, 5, 8) if is_summary else (5, 6, 9)
        for col_idx, val in enumerate(values, start=1):
            cell = ws.cell(row=row_idx, column=col_idx, value=val)
            cell.font = BODY_FONT
            cell.alignment = CENTER_ALIGN
            cell.border = CELL_BORDER
            if seq_idx % 2 == 0:
                cell.fill = ZEBRA_FILL
            if col_idx in text_cols:
                cell.number_format = "@"

        if not is_summary:
            before_img = _build_thumbnail_image(rec.before_image_path)
            if before_img is not None:
                _attach_floating_cell_image(ws, before_img, 14, row_idx)
                has_image = True

            after_img = _build_thumbnail_image(rec.after_image_path)
            if after_img is not None:
                _attach_floating_cell_image(ws, after_img, 15, row_idx)
                has_image = True

        ws.row_dimensions[row_idx].height = IMAGE_ROW_HEIGHT_PT if has_image else 24

    last_row = max(1, len(records_list) + 1)
    last_col_letter = get_column_letter(len(headers))
    ws.auto_filter.ref = f"A1:{last_col_letter}{last_row}"


def export_excel_atomic(
    grouped_reports: dict[str, list[ReportRecord]],
    target_path: Path,
    export_format: str = "detailed",
) -> Path:
    """
    Generate the .xlsx workbook and atomically write it to target_path.
    Raises PermissionError if the target file is currently locked/open in Excel.
    """
    target_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = target_path.with_name(f".{target_path.stem}.tmp_{id(grouped_reports)}.xlsx")

    wb = build_workbook(grouped_reports, export_format=export_format)
    try:
        wb.save(tmp_path)
        # On Windows, os.replace raises PermissionError if target_path is open in Excel
        tmp_path.replace(target_path)
    except Exception:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass
        raise
    return target_path


def export_excel_bytes(
    grouped_reports: dict[str, list[ReportRecord]],
    export_format: str = "detailed",
) -> bytes:
    """Return workbook bytes in memory for Microsoft Graph API upload."""
    wb = build_workbook(grouped_reports, export_format=export_format)
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()

