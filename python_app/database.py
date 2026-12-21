from __future__ import annotations

from contextlib import closing, contextmanager
from dataclasses import dataclass
from datetime import datetime
import hashlib
import json
from pathlib import Path
import re
import shutil
import sqlite3
import tempfile
from typing import Iterator, Optional
import uuid
import zipfile

from calculations import (
    DEFAULT_LOCATIONS,
    calculate_assignment_minutes,
    extract_month_year,
    normalize_work_order,
    sort_key_month_year,
)
from config import get_app_data_dir


@dataclass
class ReportRecord:
    id: Optional[int]
    contractor: str
    report_type: str
    location: str
    work_order: str
    operation_date: str
    operation_start_time: str
    whatsapp_received_time: str
    assignment_date: str
    assignment_time: str
    report_issue: str
    assignment_delay_minutes: int
    assignment_issue: str
    before_image_path: str
    after_image_path: str
    month_year: str
    created_at: str = ""
    updated_at: str = ""


class DatabaseManager:
    def __init__(
        self,
        db_path: Optional[Path] = None,
        attachments_dir: Optional[Path] = None,
    ) -> None:
        data_dir = get_app_data_dir()
        self.db_path = db_path or (data_dir / "reports.db")
        self.attachments_dir = attachments_dir or (data_dir / "attachments")
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.attachments_dir.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        """Open a connection that commits (or rolls back) and is always closed.

        sqlite3's own ``with conn:`` only commits; it does not close the
        connection, which keeps the database file locked on Windows (file
        deletes, backups and restores then fail with WinError 32).
        """
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        try:
            with conn:
                yield conn
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS reports (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    contractor TEXT NOT NULL,
                    report_type TEXT NOT NULL,
                    location TEXT NOT NULL,
                    work_order TEXT NOT NULL,
                    operation_date TEXT NOT NULL,
                    operation_start_time TEXT NOT NULL,
                    whatsapp_received_time TEXT NOT NULL DEFAULT '',
                    assignment_date TEXT NOT NULL,
                    assignment_time TEXT NOT NULL,
                    report_issue TEXT NOT NULL DEFAULT '',
                    assignment_delay_minutes INTEGER NOT NULL,
                    assignment_issue TEXT NOT NULL DEFAULT '',
                    before_image_path TEXT NOT NULL DEFAULT '',
                    after_image_path TEXT NOT NULL DEFAULT '',
                    month_year TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_reports_month_year ON reports(month_year)"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_reports_work_order ON reports(work_order)"
            )

    def copy_attachment(self, source_path: str, prefix: str) -> str:
        """Copy selected image into local attachments directory so it stays intact."""
        if not source_path:
            return ""
        src = Path(self._resolve_attachment_path(source_path))
        if not src.exists():
            return ""
        # Already stored inside attachments_dir
        try:
            if src.resolve().parent == self.attachments_dir.resolve():
                return str(src)
        except Exception:
            pass

        ext = src.suffix.lower() or ".png"
        dest_name = f"{prefix}_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{uuid.uuid4().hex[:6]}{ext}"
        dest = self.attachments_dir / dest_name
        shutil.copy2(src, dest)
        return str(dest)

    def _resolve_attachment_path(self, raw_path: str) -> str:
        if not raw_path:
            return ""
        path = Path(raw_path)
        if path.is_absolute():
            return str(path)
        # Portable archives store ``attachments/<filename>`` references.
        candidate = self.attachments_dir / path.name
        return str(candidate) if candidate.exists() else str(path)

    def _row_to_record(self, row: sqlite3.Row) -> ReportRecord:
        return ReportRecord(
            id=row["id"],
            contractor=row["contractor"],
            report_type=row["report_type"],
            location=row["location"],
            work_order=str(row["work_order"]),
            operation_date=row["operation_date"],
            operation_start_time=row["operation_start_time"],
            whatsapp_received_time=row["whatsapp_received_time"] or "",
            assignment_date=row["assignment_date"],
            assignment_time=row["assignment_time"],
            report_issue=row["report_issue"] or "",
            assignment_delay_minutes=int(row["assignment_delay_minutes"]),
            assignment_issue=row["assignment_issue"] or "",
            before_image_path=self._resolve_attachment_path(row["before_image_path"] or ""),
            after_image_path=self._resolve_attachment_path(row["after_image_path"] or ""),
            month_year=row["month_year"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )

    def insert_report(self, record: ReportRecord) -> int:
        now_iso = datetime.now().isoformat(timespec="seconds")
        work_order = normalize_work_order(record.work_order)
        delay_mins = calculate_assignment_minutes(
            record.operation_date,
            record.operation_start_time,
            record.assignment_date,
            record.assignment_time,
        )
        month_year = extract_month_year(record.operation_date)
        before_path = self.copy_attachment(record.before_image_path, "before")
        after_path = self.copy_attachment(record.after_image_path, "after")

        with self._connect() as conn:
            dup = conn.execute(
                "SELECT id FROM reports WHERE work_order = ?",
                (work_order,),
            ).fetchone()
            if dup is not None:
                raise ValueError(
                    f"رقم CCB / أمر العمل ({work_order}) مسجل مسبقاً ولا يمكن إضافته أكثر من مرة."
                )
            cursor = conn.execute(
                """
                INSERT INTO reports (
                    contractor, report_type, location, work_order,
                    operation_date, operation_start_time, whatsapp_received_time,
                    assignment_date, assignment_time, report_issue,
                    assignment_delay_minutes, assignment_issue,
                    before_image_path, after_image_path, month_year,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record.contractor.strip(),
                    record.report_type.strip(),
                    record.location.strip(),
                    work_order,
                    record.operation_date.strip(),
                    record.operation_start_time.strip(),
                    record.whatsapp_received_time.strip(),
                    record.assignment_date.strip(),
                    record.assignment_time.strip(),
                    record.report_issue.strip(),
                    delay_mins,
                    record.assignment_issue.strip(),
                    before_path,
                    after_path,
                    month_year,
                    now_iso,
                    now_iso,
                ),
            )
            return int(cursor.lastrowid)

    def update_report(self, record: ReportRecord) -> None:
        if record.id is None:
            raise ValueError("لا يمكن تحديث سجل بدون معرف.")
        now_iso = datetime.now().isoformat(timespec="seconds")
        work_order = normalize_work_order(record.work_order)
        delay_mins = calculate_assignment_minutes(
            record.operation_date,
            record.operation_start_time,
            record.assignment_date,
            record.assignment_time,
        )
        month_year = extract_month_year(record.operation_date)
        before_path = self.copy_attachment(record.before_image_path, "before")
        after_path = self.copy_attachment(record.after_image_path, "after")

        with self._connect() as conn:
            dup = conn.execute(
                "SELECT id FROM reports WHERE work_order = ? AND id != ?",
                (work_order, record.id),
            ).fetchone()
            if dup is not None:
                raise ValueError(
                    f"رقم CCB / أمر العمل ({work_order}) مسجل مسبقاً في بلاغ آخر ولا يمكن تكراره."
                )
            conn.execute(
                """
                UPDATE reports SET
                    contractor = ?,
                    report_type = ?,
                    location = ?,
                    work_order = ?,
                    operation_date = ?,
                    operation_start_time = ?,
                    whatsapp_received_time = ?,
                    assignment_date = ?,
                    assignment_time = ?,
                    report_issue = ?,
                    assignment_delay_minutes = ?,
                    assignment_issue = ?,
                    before_image_path = ?,
                    after_image_path = ?,
                    month_year = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (
                    record.contractor.strip(),
                    record.report_type.strip(),
                    record.location.strip(),
                    work_order,
                    record.operation_date.strip(),
                    record.operation_start_time.strip(),
                    record.whatsapp_received_time.strip(),
                    record.assignment_date.strip(),
                    record.assignment_time.strip(),
                    record.report_issue.strip(),
                    delay_mins,
                    record.assignment_issue.strip(),
                    before_path,
                    after_path,
                    month_year,
                    now_iso,
                    record.id,
                ),
            )

    def delete_report(self, report_id: int) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM reports WHERE id = ?", (report_id,))

    def get_report_by_id(self, report_id: int) -> Optional[ReportRecord]:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM reports WHERE id = ?", (report_id,)).fetchone()
            return self._row_to_record(row) if row else None

    def list_reports(
        self,
        month_year: Optional[str] = None,
        search_query: str = "",
    ) -> list[ReportRecord]:
        clauses: list[str] = []
        params: list[str] = []

        if month_year:
            clauses.append("month_year = ?")
            params.append(month_year)

        q = search_query.strip()
        if q:
            clauses.append("(work_order LIKE ? OR location LIKE ?)")
            like_q = f"%{q}%"
            params.extend([like_q, like_q])

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        sql = f"SELECT * FROM reports {where_sql} ORDER BY id ASC"
        with self._connect() as conn:
            rows = conn.execute(sql, params).fetchall()
            return [self._row_to_record(r) for r in rows]

    def list_all_reports_grouped_by_month(self) -> dict[str, list[ReportRecord]]:
        all_rows = self.list_reports()
        grouped: dict[str, list[ReportRecord]] = {}
        for rec in all_rows:
            grouped.setdefault(rec.month_year, []).append(rec)
        return dict(sorted(grouped.items(), key=lambda kv: sort_key_month_year(kv[0])))

    def list_distinct_months(self) -> list[str]:
        with self._connect() as conn:
            rows = conn.execute("SELECT DISTINCT month_year FROM reports").fetchall()
        months = {r["month_year"] for r in rows if r["month_year"]}
        current_month = datetime.now().strftime("%m-%Y")
        months.add(current_month)
        return sorted(months, key=sort_key_month_year, reverse=True)

    def list_known_locations(self) -> list[str]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT DISTINCT location FROM reports WHERE location != '' ORDER BY location ASC"
            ).fetchall()
        seen = list(DEFAULT_LOCATIONS)
        for row in rows:
            loc = row["location"].strip()
            if loc and loc not in seen:
                seen.append(loc)
        return seen

    def create_sqlite_backup(
        self,
        dest_dir: Path,
        keep_count: int = 14,
        date_str: Optional[str] = None,
    ) -> Path:
        """Create a consistent atomic SQLite backup using sqlite3.Connection.backup and rotate older files."""
        dest_dir.mkdir(parents=True, exist_ok=True)
        stamp = date_str or datetime.now().strftime("%Y-%m-%d")
        target_path = dest_dir / f"reports_backup_{stamp}.db"
        tmp_path = dest_dir / f".reports_backup_{stamp}_{uuid.uuid4().hex[:6]}.tmp.db"

        src_conn = sqlite3.connect(self.db_path)
        dst_conn = sqlite3.connect(tmp_path)
        try:
            with dst_conn:
                src_conn.backup(dst_conn)
        finally:
            dst_conn.close()
            src_conn.close()

        tmp_path.replace(target_path)

        if keep_count > 0:
            backups = sorted(dest_dir.glob("reports_backup_*.db"))
            while len(backups) > keep_count:
                oldest = backups.pop(0)
                try:
                    oldest.unlink()
                except OSError:
                    pass
        return target_path

    def export_sqlite_backup_bytes(self) -> bytes:
        """Return an atomic SQLite snapshot as bytes for cloud upload."""
        import tempfile

        with tempfile.TemporaryDirectory() as tmp:
            snap_path = self.create_sqlite_backup(Path(tmp), keep_count=0)
            return snap_path.read_bytes()

    def create_portable_backup(
        self,
        dest_dir: Path,
        keep_count: int = 14,
        date_str: Optional[str] = None,
    ) -> Path:
        """Create an atomic ZIP backup containing SQLite and its referenced images."""
        dest_dir.mkdir(parents=True, exist_ok=True)
        stamp = date_str or datetime.now().strftime("%Y-%m-%d")
        archive_path = dest_dir / f"reports_backup_{stamp}.zip"
        tmp_archive = dest_dir / f".reports_backup_{stamp}_{uuid.uuid4().hex[:6]}.tmp.zip"
        database_name = f"reports_backup_{stamp}.db"
        manifest = {
            "format": "wfm-python-backup-v1",
            "created_at": datetime.now().isoformat(timespec="seconds"),
            "database": database_name,
            "attachments": 0,
            "missing_attachments": 0,
        }

        with tempfile.TemporaryDirectory(prefix="wfm-portable-backup-") as temp_dir:
            snapshot_path = self.create_sqlite_backup(
                Path(temp_dir), keep_count=0, date_str=stamp
            )
            attachment_members: dict[str, tuple[Path, str]] = {}
            with closing(sqlite3.connect(snapshot_path)) as conn:
                with conn:
                    rows = conn.execute(
                        "SELECT id, before_image_path, after_image_path FROM reports"
                    ).fetchall()
                    for report_id, before_path, after_path in rows:
                        updated_paths: list[str] = []
                        for raw_path in (before_path or "", after_path or ""):
                            if not raw_path:
                                updated_paths.append("")
                                continue
                            source = Path(self._resolve_attachment_path(raw_path))
                            if not source.is_file():
                                manifest["missing_attachments"] += 1
                                updated_paths.append(raw_path)
                                continue
                            cache_key = str(source.resolve())
                            member = attachment_members.get(cache_key)
                            if member is None:
                                content_hash = hashlib.sha256(source.read_bytes()).hexdigest()[:16]
                                safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", source.name) or "image"
                                member_name = f"attachments/{content_hash}_{safe_name}"
                                member = (source, member_name)
                                attachment_members[cache_key] = member
                            updated_paths.append(member[1])
                        conn.execute(
                            "UPDATE reports SET before_image_path = ?, after_image_path = ? WHERE id = ?",
                            (updated_paths[0], updated_paths[1], report_id),
                        )

            manifest["attachments"] = len(attachment_members)
            with zipfile.ZipFile(tmp_archive, "w", compression=zipfile.ZIP_DEFLATED) as archive:
                archive.write(snapshot_path, arcname=database_name)
                for source, member_name in attachment_members.values():
                    archive.write(source, arcname=member_name)
                archive.writestr(
                    "manifest.json",
                    json.dumps(manifest, ensure_ascii=False, indent=2),
                )

        tmp_archive.replace(archive_path)
        if keep_count > 0:
            backups = sorted(dest_dir.glob("reports_backup_*.zip"))
            while len(backups) > keep_count:
                try:
                    backups.pop(0).unlink()
                except OSError:
                    pass
        return archive_path
