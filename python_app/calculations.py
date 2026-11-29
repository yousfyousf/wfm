from __future__ import annotations

from datetime import datetime
import re
from typing import Optional

DATE_FORMAT = "%d-%m-%Y"
TIME_FORMAT = "%H:%M"

DEFAULT_CONTRACTORS = [
    "الخريف",
]

DEFAULT_REPORT_TYPES = [
    "انقطاع مياه",
    "تسرب عداد",
    "تسرب شبكة المياه",
    "تسرب من توصيلة منزلية",
    "طفح صرف",
    "الصرف الصحي",
]

DEFAULT_LOCATIONS = [
    "حائل",
    "الشملي",
    "الشنان",
    "الحائط",
    "موقق",
    "الودي",
    "الغزالة",
]

DEFAULT_REPORT_ISSUES = [
    "",
    "لا يوجد تسريب",
    "تسريب خزان العميل",
    "منطقة مرتفعة",
    "خارج الوردية",
    "شكوى فاتورة مرتفعة",
    "انسداد في العداد",
]

DEFAULT_ASSIGNMENT_ISSUES = [
    "",
    "تأخر في الإرسال من فرق حائل",
    "تأخر السيستم في الإسناد",
    "مشكلة السيستم في السحب",
    "راجع من الجودة بسبب خطأ في السيستم",
    "السيستم أسند البلاغ لفرق ميدانية حائل",
]

EXCEL_COLUMNS = [
    "م",
    "المقاول",
    "نوع البلاغ",
    "الموقع",
    "أمر العمل \\ العملية",
    "تاريخ العملية",
    "وقت بدء العملية",
    "وقت الاستلام بالواتساب",
    "تاريخ الإسناد",
    "وقت إسناد العملية",
    "مشكلة البلاغ",
    "التسجيل&للاسناد",
    "مشكلة الإسناد",
    "صورة قبل",
    "صورة بعد",
]

SUMMARY_EXCEL_COLUMNS = [
    "م",
    "المقاول",
    "الموقع",
    "أمر العمل",
    "تاريخ العملية",
    "وقت بدء العملية",
    "وقت الاستلام بالواتس اب",
    "تاريخ الإسناد",
    "وقت إسناد العملية",
]


def parse_date_ddmmyyyy(value: str) -> datetime:
    """Parse DD-MM-YYYY string into a datetime (at 00:00)."""
    cleaned = value.strip()
    if not re.fullmatch(r"\d{2}-\d{2}-\d{4}", cleaned):
        raise ValueError("صيغة التاريخ يجب أن تكون DD-MM-YYYY (مثال: 28-11-2026)")
    return datetime.strptime(cleaned, DATE_FORMAT)


def parse_time_hhmm(value: str) -> tuple[int, int]:
    """Parse 24-hour HH:MM string into (hour, minute)."""
    cleaned = value.strip()
    if not re.fullmatch(r"\d{2}:\d{2}", cleaned):
        raise ValueError("صيغة الوقت يجب أن تكون 24 ساعة HH:MM (مثال: 14:30)")
    hour, minute = map(int, cleaned.split(":"))
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        raise ValueError("الوقت خارج النطاق الصحيح (00:00 إلى 23:59)")
    return hour, minute


def combine_date_time(date_str: str, time_str: str) -> datetime:
    base = parse_date_ddmmyyyy(date_str)
    hour, minute = parse_time_hhmm(time_str)
    return base.replace(hour=hour, minute=minute, second=0, microsecond=0)


def calculate_assignment_minutes(
    op_date: str,
    op_time: str,
    assign_date: str,
    assign_time: str,
) -> int:
    """Return rounded integer minute difference: (assign_dt - op_dt)."""
    op_dt = combine_date_time(op_date, op_time)
    assign_dt = combine_date_time(assign_date, assign_time)
    delta_seconds = (assign_dt - op_dt).total_seconds()
    return int(round(delta_seconds / 60.0))


def try_calculate_assignment_minutes(
    op_date: str,
    op_time: str,
    assign_date: str,
    assign_time: str,
) -> Optional[int]:
    """Non-throwing version for live UI updates while the user is typing."""
    try:
        return calculate_assignment_minutes(op_date, op_time, assign_date, assign_time)
    except ValueError:
        return None


def extract_month_year(date_str: str) -> str:
    """Return MM-YYYY string from DD-MM-YYYY."""
    dt = parse_date_ddmmyyyy(date_str)
    return dt.strftime("%m-%Y")


def sort_key_month_year(month_year: str) -> tuple[int, int]:
    """Sort key (year, month) for MM-YYYY strings."""
    try:
        month_s, year_s = month_year.split("-")
        return (int(year_s), int(month_s))
    except Exception:
        return (0, 0)


def normalize_work_order(value: str) -> str:
    """Clean whitespace and preserve work order strictly as text."""
    return value.strip()


def validate_report_payload(payload: dict) -> list[str]:
    """Validate all required report fields and return Arabic error messages."""
    errors: list[str] = []

    if not str(payload.get("contractor", "")).strip():
        errors.append("يرجى إدخال اسم المقاول.")
    if not str(payload.get("report_type", "")).strip():
        errors.append("يرجى اختيار أو كتابة نوع البلاغ.")
    if not str(payload.get("location", "")).strip():
        errors.append("يرجى إدخال الموقع.")

    work_order = normalize_work_order(str(payload.get("work_order", "")))
    if not work_order:
        errors.append("يرجى إدخال رقم أمر العمل \\ العملية.")
    elif not work_order.isdigit():
        errors.append("رقم أمر العمل \\ العملية يجب أن يحتوي على أرقام فقط.")
    elif len(work_order) != 14:
        errors.append(f"رقم أمر العمل \\ العملية يجب أن يتكون من 14 خانة (المدخل حالياً {len(work_order)} خانة).")

    op_date = str(payload.get("operation_date", "")).strip()
    op_time = str(payload.get("operation_start_time", "")).strip()
    wa_time = str(payload.get("whatsapp_received_time", "")).strip()
    assign_date = str(payload.get("assignment_date", "")).strip()
    assign_time = str(payload.get("assignment_time", "")).strip()

    try:
        parse_date_ddmmyyyy(op_date)
    except ValueError as exc:
        errors.append(f"تاريخ العملية: {exc}")

    try:
        parse_time_hhmm(op_time)
    except ValueError as exc:
        errors.append(f"وقت بدء العملية: {exc}")

    if wa_time:
        try:
            parse_time_hhmm(wa_time)
        except ValueError as exc:
            errors.append(f"وقت الاستلام بالواتساب: {exc}")

    try:
        parse_date_ddmmyyyy(assign_date)
    except ValueError as exc:
        errors.append(f"تاريخ الإسناد: {exc}")

    try:
        parse_time_hhmm(assign_time)
    except ValueError as exc:
        errors.append(f"وقت إسناد العملية: {exc}")

    return errors
