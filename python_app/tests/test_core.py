from __future__ import annotations

import os
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from calculations import (
    EXCEL_COLUMNS,
    calculate_assignment_minutes,
    extract_month_year,
    validate_report_payload,
)
from database import DatabaseManager, ReportRecord


class CorePythonTests(unittest.TestCase):
    def test_minute_calculation_same_day_and_overnight(self) -> None:
        self.assertEqual(
            calculate_assignment_minutes("28-11-2026", "08:15", "28-11-2026", "08:47"),
            32,
        )
        # Overnight crossing midnight
        self.assertEqual(
            calculate_assignment_minutes("28-11-2026", "23:45", "29-11-2026", "00:15"),
            30,
        )

    def test_work_order_validation_14_digits(self) -> None:
        base = {
            "contractor": "الخريف",
            "report_type": "تسرب عداد",
            "location": "حائل",
            "work_order": "15027062015550",
            "operation_date": "28-11-2026",
            "operation_start_time": "08:15",
            "whatsapp_received_time": "",
            "assignment_date": "28-11-2026",
            "assignment_time": "08:47",
        }
        self.assertEqual(validate_report_payload(base), [])

        bad = dict(base, work_order="12345")
        errs = validate_report_payload(bad)
        self.assertTrue(any("14 خانة" in e for e in errs))

    def test_sqlite_crud_and_month_grouping(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = DatabaseManager(
                db_path=Path(tmp) / "test.db",
                attachments_dir=Path(tmp) / "att",
            )
            rec = ReportRecord(
                id=None,
                contractor="الخريف",
                report_type="تسرب عداد",
                location="حائل",
                work_order="15027062015550",
                operation_date="28-11-2026",
                operation_start_time="08:15",
                whatsapp_received_time="08:20",
                assignment_date="28-11-2026",
                assignment_time="08:47",
                report_issue="لا يوجد تسريب",
                assignment_delay_minutes=0,
                assignment_issue="",
                before_image_path="",
                after_image_path="",
                month_year="",
            )
            rid = db.insert_report(rec)
            rows = db.list_reports(month_year="11-2026", search_query="15027062015550")
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0].assignment_delay_minutes, 32)
            self.assertEqual(rows[0].work_order, "15027062015550")

            rows[0].location = "الشملي"
            rows[0].assignment_time = "09:00"
            db.update_report(rows[0])
            updated = db.get_report_by_id(rid)
            self.assertIsNotNone(updated)
            assert updated is not None
            self.assertEqual(updated.location, "الشملي")
            self.assertEqual(updated.assignment_delay_minutes, 45)

            db.delete_report(rid)
            self.assertEqual(len(db.list_reports(month_year="11-2026")), 0)

    def test_excel_columns_exact_count_and_month(self) -> None:
        self.assertEqual(len(EXCEL_COLUMNS), 15)
        self.assertEqual(EXCEL_COLUMNS[0], "م")
        self.assertEqual(EXCEL_COLUMNS[4], "أمر العمل \\ العملية")
        self.assertEqual(EXCEL_COLUMNS[11], "التسجيل&للاسناد")
        self.assertEqual(EXCEL_COLUMNS[14], "صورة بعد")
        self.assertEqual(extract_month_year("28-11-2026"), "11-2026")

    def test_sqlite_backup_and_rotation(self) -> None:
        import sqlite3
        from calculations import SUMMARY_EXCEL_COLUMNS

        self.assertEqual(len(SUMMARY_EXCEL_COLUMNS), 9)
        self.assertEqual(
            SUMMARY_EXCEL_COLUMNS,
            [
                "م",
                "المقاول",
                "الموقع",
                "أمر العمل",
                "تاريخ العملية",
                "وقت بدء العملية",
                "وقت الاستلام بالواتس اب",
                "تاريخ الإسناد",
                "وقت إسناد العملية",
            ],
        )

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            db = DatabaseManager(
                db_path=tmp_path / "reports.db",
                attachments_dir=tmp_path / "att",
            )
            db.insert_report(
                ReportRecord(
                    id=None,
                    contractor="الخريف",
                    report_type="تسرب عداد",
                    location="حائل",
                    work_order="15027062015550",
                    operation_date="28-11-2026",
                    operation_start_time="08:15",
                    whatsapp_received_time="08:20",
                    assignment_date="28-11-2026",
                    assignment_time="08:47",
                    report_issue="",
                    assignment_delay_minutes=0,
                    assignment_issue="",
                    before_image_path="",
                    after_image_path="",
                    month_year="",
                )
            )
            backup_dir = tmp_path / "backups"
            db.create_sqlite_backup(backup_dir, keep_count=2, date_str="2026-11-27")
            db.create_sqlite_backup(backup_dir, keep_count=2, date_str="2026-11-28")
            latest = db.create_sqlite_backup(backup_dir, keep_count=2, date_str="2026-11-29")

            files = sorted(p.name for p in backup_dir.glob("reports_backup_*.db"))
            self.assertEqual(files, ["reports_backup_2026-11-28.db", "reports_backup_2026-11-29.db"])

            conn = sqlite3.connect(latest)
            count = conn.execute("SELECT COUNT(*) FROM reports").fetchone()[0]
            conn.close()
            self.assertEqual(count, 1)

    def test_portable_backup_contains_and_restores_report_images(self) -> None:
        import json
        import sqlite3
        import zipfile
        from unittest.mock import patch

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            image_source = root / "meter-before.png"
            image_bytes = b"fake-png-image-data-for-backup-test"
            image_source.write_bytes(image_bytes)
            db = DatabaseManager(
                db_path=root / "reports.db",
                attachments_dir=root / "attachments",
            )
            report_id = db.insert_report(
                ReportRecord(
                    id=None,
                    contractor="الخريف",
                    report_type="تسرب عداد",
                    location="حائل",
                    work_order="15027062015551",
                    operation_date="28-11-2026",
                    operation_start_time="08:15",
                    whatsapp_received_time="08:20",
                    assignment_date="28-11-2026",
                    assignment_time="08:47",
                    report_issue="",
                    assignment_delay_minutes=0,
                    assignment_issue="",
                    before_image_path=str(image_source),
                    after_image_path="",
                    month_year="",
                )
            )

            real_connect = sqlite3.connect
            opened_connections = []

            def track_connection(*args, **kwargs):
                connection = real_connect(*args, **kwargs)
                opened_connections.append(connection)
                return connection

            with patch("database.sqlite3.connect", side_effect=track_connection):
                archive_path = db.create_portable_backup(
                    root / "backups", keep_count=2, date_str="2026-11-30"
                )
            self.assertGreaterEqual(len(opened_connections), 3)
            with self.assertRaises(sqlite3.ProgrammingError):
                opened_connections[-1].execute("SELECT 1")

            extract_dir = root / "restored"
            extract_dir.mkdir()
            with zipfile.ZipFile(archive_path) as archive:
                names = archive.namelist()
                image_members = [name for name in names if name.startswith("attachments/")]
                self.assertEqual(len(image_members), 1)
                self.assertEqual(archive.read(image_members[0]), image_bytes)
                manifest = json.loads(archive.read("manifest.json"))
                self.assertEqual(manifest["attachments"], 1)
                archive.extractall(extract_dir)

            restored_db = DatabaseManager(
                db_path=extract_dir / "reports_backup_2026-11-30.db",
                attachments_dir=extract_dir / "attachments",
            )
            restored = restored_db.get_report_by_id(report_id)
            self.assertIsNotNone(restored)
            assert restored is not None
            self.assertEqual(Path(restored.before_image_path).read_bytes(), image_bytes)

    def test_duplicate_work_order_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = DatabaseManager(
                db_path=Path(tmp) / "dup.db",
                attachments_dir=Path(tmp) / "att",
            )
            base_rec = ReportRecord(
                id=None,
                contractor="الخريف",
                report_type="تسرب عداد",
                location="حائل",
                work_order="15027062015550",
                operation_date="28-11-2026",
                operation_start_time="08:15",
                whatsapp_received_time="",
                assignment_date="28-11-2026",
                assignment_time="08:30",
                report_issue="",
                assignment_delay_minutes=0,
                assignment_issue="",
                before_image_path="",
                after_image_path="",
                month_year="",
            )
            db.insert_report(base_rec)
            with self.assertRaises(ValueError):
                db.insert_report(base_rec)


if __name__ == "__main__":
    unittest.main()
