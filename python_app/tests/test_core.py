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


if __name__ == "__main__":
    unittest.main()
