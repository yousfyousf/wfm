from __future__ import annotations

from datetime import datetime
from pathlib import Path
import subprocess
import sys
from typing import Optional
from urllib.parse import urlencode

from PyQt6.QtCore import QRegularExpression, QSize, Qt, QTimer, QUrl
from PyQt6.QtGui import QDesktopServices, QPixmap, QRegularExpressionValidator
from PyQt6.QtWidgets import (
    QAbstractItemView,
    QComboBox,
    QCompleter,
    QFileDialog,
    QFrame,
    QGridLayout,
    QHBoxLayout,
    QHeaderView,
    QInputDialog,
    QLabel,
    QLineEdit,
    QMainWindow,
    QMessageBox,
    QPushButton,
    QScrollArea,
    QTableWidget,
    QTableWidgetItem,
    QVBoxLayout,
    QWidget,
)

from calculations import (
    DEFAULT_ASSIGNMENT_ISSUES,
    DEFAULT_CONTRACTORS,
    DEFAULT_REPORT_ISSUES,
    DEFAULT_REPORT_TYPES,
    try_calculate_assignment_minutes,
    validate_report_payload,
)
from config import APP_VERSION, SettingsManager
from database import DatabaseManager, ReportRecord
from excel_exporter import export_excel_atomic
from onedrive_sync import (
    AutoBackupWorker,
    GraphOneDriveClient,
    SyncWorker,
    should_run_daily_backup,
)
from ui_settings import SettingsDialog


class MainWindow(QMainWindow):
    def __init__(self) -> None:
        super().__init__()
        self.setWindowTitle(f"نظام إدارة ومتابعة البلاغات v{APP_VERSION} — المزامنة التلقائية مع OneDrive")
        self.setLayoutDirection(Qt.LayoutDirection.RightToLeft)
        self.resize(1380, 880)

        self.settings_mgr = SettingsManager()
        self.settings = self.settings_mgr.load()
        self.db = DatabaseManager()
        self.graph_client = GraphOneDriveClient()

        self.editing_report_id: Optional[int] = None
        self.assignment_date_manually_edited = False
        self.before_image_path = ""
        self.after_image_path = ""
        self.sync_worker: Optional[SyncWorker] = None
        self.backup_worker: Optional[AutoBackupWorker] = None
        self.pending_sync = False

        self._build_ui()
        self._apply_styles()
        self._init_defaults()
        self._refresh_months_and_table()
        self._refresh_completer()
        self._update_sync_badge("ready", "متصل وجاهز للمزامنة")
        QTimer.singleShot(500, self._check_daily_auto_backup)

    def _build_ui(self) -> None:
        central = QWidget()
        self.setCentralWidget(central)
        main_layout = QVBoxLayout(central)
        main_layout.setContentsMargins(18, 14, 18, 14)
        main_layout.setSpacing(12)

        # ── Top Header Bar ──
        header_card = QFrame()
        header_card.setObjectName("HeaderCard")
        header_layout = QHBoxLayout(header_card)
        header_layout.setContentsMargins(16, 10, 16, 10)

        title_col = QVBoxLayout()
        title_lbl = QLabel(f"نظام إدارة ومتابعة البلاغات — v{APP_VERSION}")
        title_lbl.setObjectName("AppTitle")
        sub_lbl = QLabel("تسجيل البلاغات الميدانية • حساب مدة الإسناد • التصدير والمزامنة الفورية مع OneDrive")
        sub_lbl.setObjectName("AppSubtitle")
        title_col.addWidget(title_lbl)
        title_col.addWidget(sub_lbl)
        header_layout.addLayout(title_col, 1)

        self.sync_status_lbl = QLabel("متصل ومحدّث")
        self.sync_status_lbl.setObjectName("SyncStatusReady")
        self.sync_now_btn = QPushButton("مزامنة فورية")
        self.sync_now_btn.setObjectName("SecondaryBtn")
        self.settings_btn = QPushButton("إعدادات OneDrive")
        self.settings_btn.setObjectName("SecondaryBtn")

        header_layout.addWidget(self.sync_status_lbl)
        header_layout.addWidget(self.sync_now_btn)
        header_layout.addWidget(self.settings_btn)
        main_layout.addWidget(header_card)

        # ── Form Card (Scrollable if small screen) ──
        form_scroll = QScrollArea()
        form_scroll.setWidgetResizable(True)
        form_scroll.setFrameShape(QFrame.Shape.NoFrame)
        form_scroll.setMaximumHeight(410)

        form_card = QFrame()
        form_card.setObjectName("Card")
        form_root = QVBoxLayout(form_card)
        form_root.setContentsMargins(16, 14, 16, 14)
        form_root.setSpacing(12)

        form_header_row = QHBoxLayout()
        self.form_mode_lbl = QLabel("تسجيل بلاغ جديد")
        self.form_mode_lbl.setObjectName("SectionTitle")
        self.calc_badge_lbl = QLabel("التسجيل & للإسناد: -- دقيقة")
        self.calc_badge_lbl.setObjectName("CalcBadge")
        form_header_row.addWidget(self.form_mode_lbl)
        form_header_row.addStretch(1)
        form_header_row.addWidget(self.calc_badge_lbl)
        form_root.addLayout(form_header_row)

        grid = QGridLayout()
        grid.setHorizontalSpacing(14)
        grid.setVerticalSpacing(10)

        # Row 0: المقاول | نوع البلاغ | الموقع | أمر العمل \ العملية
        self.contractor_cb = QComboBox()
        self.contractor_cb.setEditable(True)
        self.contractor_cb.addItems(DEFAULT_CONTRACTORS + self.settings.custom_contractors)

        self.report_type_cb = QComboBox()
        self.report_type_cb.setEditable(True)
        self.report_type_cb.addItems(DEFAULT_REPORT_TYPES + self.settings.custom_report_types)

        self.location_edit = QLineEdit()
        self.location_edit.setPlaceholderText("مثال: حائل، الشملي، الشنان...")

        self.work_order_edit = QLineEdit()
        self.work_order_edit.setPlaceholderText("15027062015550 (14 خانة)")
        self.work_order_edit.setMaxLength(14)
        self.work_order_edit.setValidator(QRegularExpressionValidator(QRegularExpression(r"^\d{0,14}$")))

        grid.addWidget(QLabel("المقاول *"), 0, 0)
        grid.addWidget(self.contractor_cb, 1, 0)
        grid.addWidget(QLabel("نوع البلاغ *"), 0, 1)
        grid.addWidget(self.report_type_cb, 1, 1)
        grid.addWidget(QLabel("الموقع * (إكمال تلقائي)"), 0, 2)
        grid.addWidget(self.location_edit, 1, 2)
        grid.addWidget(QLabel("أمر العمل \\ العملية * (14 خانة)"), 0, 3)
        grid.addWidget(self.work_order_edit, 1, 3)

        # Row 2-3: تاريخ العملية + زر اليوم | وقت بدء العملية | وقت الاستلام بالواتساب | تاريخ الإسناد
        op_date_row = QHBoxLayout()
        op_date_row.setSpacing(6)
        self.op_date_edit = QLineEdit()
        self.op_date_edit.setPlaceholderText("DD-MM-YYYY")
        self.op_date_edit.setMaxLength(10)
        self.today_btn = QPushButton("اليوم")
        self.today_btn.setObjectName("SmallBtn")
        op_date_row.addWidget(self.op_date_edit, 1)
        op_date_row.addWidget(self.today_btn)

        self.op_time_edit = QLineEdit()
        self.op_time_edit.setPlaceholderText("HH:MM (24 ساعة)")
        self.op_time_edit.setMaxLength(5)

        self.wa_time_edit = QLineEdit()
        self.wa_time_edit.setPlaceholderText("HH:MM (اختياري)")
        self.wa_time_edit.setMaxLength(5)

        self.assign_date_edit = QLineEdit()
        self.assign_date_edit.setPlaceholderText("DD-MM-YYYY")
        self.assign_date_edit.setMaxLength(10)

        grid.addWidget(QLabel("تاريخ العملية * (DD-MM-YYYY)"), 2, 0)
        grid.addLayout(op_date_row, 3, 0)
        grid.addWidget(QLabel("وقت بدء العملية * (24 ساعة)"), 2, 1)
        grid.addWidget(self.op_time_edit, 3, 1)
        grid.addWidget(QLabel("وقت الاستلام بالواتساب (اختياري)"), 2, 2)
        grid.addWidget(self.wa_time_edit, 3, 2)
        grid.addWidget(QLabel("تاريخ الإسناد * (DD-MM-YYYY)"), 2, 3)
        grid.addWidget(self.assign_date_edit, 3, 3)

        # Row 4-5: وقت إسناد العملية | مشكلة البلاغ | مشكلة الإسناد | الحساب التلقائي
        self.assign_time_edit = QLineEdit()
        self.assign_time_edit.setPlaceholderText("HH:MM (24 ساعة)")
        self.assign_time_edit.setMaxLength(5)

        self.report_issue_cb = QComboBox()
        self.report_issue_cb.setEditable(True)
        self.report_issue_cb.addItems(DEFAULT_REPORT_ISSUES + self.settings.custom_report_issues)

        self.assign_issue_cb = QComboBox()
        self.assign_issue_cb.setEditable(True)
        self.assign_issue_cb.addItems(DEFAULT_ASSIGNMENT_ISSUES + self.settings.custom_assignment_issues)

        self.delay_readonly_edit = QLineEdit()
        self.delay_readonly_edit.setReadOnly(True)
        self.delay_readonly_edit.setPlaceholderText("يحسب تلقائياً بالدقائق")

        grid.addWidget(QLabel("وقت إسناد العملية * (24 ساعة)"), 4, 0)
        grid.addWidget(self.assign_time_edit, 5, 0)
        grid.addWidget(QLabel("مشكلة البلاغ (قابل للكتابة)"), 4, 1)
        grid.addWidget(self.report_issue_cb, 5, 1)
        grid.addWidget(QLabel("مشكلة الإسناد (قابل للكتابة)"), 4, 2)
        grid.addWidget(self.assign_issue_cb, 5, 2)
        grid.addWidget(QLabel("التسجيل & للإسناد (بالدقائق)"), 4, 3)
        grid.addWidget(self.delay_readonly_edit, 5, 3)

        form_root.addLayout(grid)

        # Attachments & Submit Row
        bottom_form_row = QHBoxLayout()
        bottom_form_row.setSpacing(14)

        self.before_btn, self.before_clear_btn, self.before_thumb, self.before_path_lbl, before_box = (
            self._create_image_picker_widget("صورة قبل")
        )
        self.after_btn, self.after_clear_btn, self.after_thumb, self.after_path_lbl, after_box = (
            self._create_image_picker_widget("صورة بعد")
        )

        bottom_form_row.addWidget(before_box, 1)
        bottom_form_row.addWidget(after_box, 1)

        action_btns = QVBoxLayout()
        action_btns.setSpacing(8)
        self.save_btn = QPushButton("حفظ البلاغ والمزامنة")
        self.save_btn.setObjectName("PrimaryBtn")
        self.reset_btn = QPushButton("إفراغ الحقول / بلاغ جديد")
        self.reset_btn.setObjectName("SecondaryBtn")
        action_btns.addWidget(self.save_btn)
        action_btns.addWidget(self.reset_btn)
        bottom_form_row.addLayout(action_btns)

        form_root.addLayout(bottom_form_row)
        form_scroll.setWidget(form_card)
        main_layout.addWidget(form_scroll)

        # ── Table Preview Card ──
        table_card = QFrame()
        table_card.setObjectName("Card")
        table_layout = QVBoxLayout(table_card)
        table_layout.setContentsMargins(16, 12, 16, 12)
        table_layout.setSpacing(10)

        toolbar = QHBoxLayout()
        toolbar_title = QLabel("جدول معاينة البلاغات المسجلة")
        toolbar_title.setObjectName("SectionTitle")

        self.month_filter_cb = QComboBox()
        self.month_filter_cb.setMinimumWidth(130)

        self.search_edit = QLineEdit()
        self.search_edit.setPlaceholderText("بحث برقم أمر العمل أو الموقع...")
        self.search_edit.setMinimumWidth(260)

        self.count_lbl = QLabel("0 بلاغ")
        self.count_lbl.setObjectName("CountText")

        self.export_excel_btn = QPushButton("تصدير Excel الكامل")
        self.export_excel_btn.setObjectName("SecondaryBtn")

        self.export_summary_btn = QPushButton("تصدير المختصر (9 أعمدة)")
        self.export_summary_btn.setObjectName("SecondaryBtn")
        self.export_summary_btn.setToolTip(
            "تصدير الأعمدة المختارة فقط حسب الشهر المختار (م، المقاول، الموقع، أمر العمل، تاريخ العملية، وقت بدء العملية، وقت الاستلام بالواتس اب، تاريخ الإسناد، وقت إسناد العملية)"
        )

        self.whatsapp_export_btn = QPushButton("إرسال للواتساب")
        self.whatsapp_export_btn.setObjectName("SecondaryBtn")

        toolbar.addWidget(toolbar_title)
        toolbar.addSpacing(12)
        toolbar.addWidget(QLabel("الشهر والسنة:"))
        toolbar.addWidget(self.month_filter_cb)
        toolbar.addSpacing(12)
        toolbar.addWidget(self.search_edit, 1)
        toolbar.addWidget(self.count_lbl)
        toolbar.addWidget(self.export_excel_btn)
        toolbar.addWidget(self.export_summary_btn)
        toolbar.addWidget(self.whatsapp_export_btn)
        table_layout.addLayout(toolbar)

        self.table = QTableWidget(0, 16)
        self.table.setHorizontalHeaderLabels([
            "م",
            "المقاول",
            "نوع البلاغ",
            "الموقع",
            "أمر العمل \\ العملية",
            "تاريخ العملية",
            "وقت البدء",
            "الواتساب",
            "تاريخ الإسناد",
            "وقت الإسناد",
            "مشكلة البلاغ",
            "التسجيل&للاسناد (د)",
            "مشكلة الإسناد",
            "صورة قبل",
            "صورة بعد",
            "إجراءات",
        ])
        self.table.setSelectionBehavior(QAbstractItemView.SelectionBehavior.SelectRows)
        self.table.setEditTriggers(QAbstractItemView.EditTrigger.NoEditTriggers)
        self.table.setAlternatingRowColors(True)
        self.table.verticalHeader().setVisible(False)
        self.table.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.ResizeToContents)
        self.table.horizontalHeader().setStretchLastSection(True)
        table_layout.addWidget(self.table, 1)

        main_layout.addWidget(table_card, 1)

        # ── Signals ──
        self.today_btn.clicked.connect(self._fill_today)
        self.op_date_edit.textChanged.connect(self._on_op_date_changed)
        self.assign_date_edit.textEdited.connect(self._on_assign_date_manual_edit)
        self.op_date_edit.textChanged.connect(self._update_live_delay)
        self.op_time_edit.textChanged.connect(self._update_live_delay)
        self.assign_date_edit.textChanged.connect(self._update_live_delay)
        self.assign_time_edit.textChanged.connect(self._update_live_delay)

        self.before_btn.clicked.connect(lambda: self._pick_image("before"))
        self.before_clear_btn.clicked.connect(lambda: self._clear_image("before"))
        self.after_btn.clicked.connect(lambda: self._pick_image("after"))
        self.after_clear_btn.clicked.connect(lambda: self._clear_image("after"))

        self.save_btn.clicked.connect(self._handle_save)
        self.reset_btn.clicked.connect(self._reset_form)
        self.month_filter_cb.currentIndexChanged.connect(self._load_table)
        self.search_edit.textChanged.connect(self._load_table)
        self.sync_now_btn.clicked.connect(self._trigger_sync)
        self.settings_btn.clicked.connect(self._open_settings)
        self.export_excel_btn.clicked.connect(self._export_selected_month_excel)
        self.export_summary_btn.clicked.connect(self._export_selected_month_summary_excel)
        self.whatsapp_export_btn.clicked.connect(self._export_selected_month_to_whatsapp)

    def _create_image_picker_widget(self, label: str):
        box = QFrame()
        box.setObjectName("ImageBox")
        lay = QHBoxLayout(box)
        lay.setContentsMargins(10, 6, 10, 6)
        lay.setSpacing(10)

        thumb = QLabel("لا توجد صورة")
        thumb.setFixedSize(QSize(68, 52))
        thumb.setAlignment(Qt.AlignmentFlag.AlignCenter)
        thumb.setObjectName("ThumbPreview")

        info_col = QVBoxLayout()
        btn_row = QHBoxLayout()
        pick_btn = QPushButton(f"إرفاق {label}")
        pick_btn.setObjectName("SmallBtn")
        clear_btn = QPushButton("حذف")
        clear_btn.setObjectName("SmallDangerBtn")
        clear_btn.setVisible(False)
        btn_row.addWidget(pick_btn)
        btn_row.addWidget(clear_btn)

        path_lbl = QLabel("لم يتم اختيار ملف")
        path_lbl.setObjectName("MutedPath")
        info_col.addLayout(btn_row)
        info_col.addWidget(path_lbl)

        lay.addWidget(thumb)
        lay.addLayout(info_col, 1)
        return pick_btn, clear_btn, thumb, path_lbl, box

    def _apply_styles(self) -> None:
        self.setStyleSheet("""
            QWidget {
                font-family: "Cairo", "Segoe UI", "Tahoma", sans-serif;
                font-size: 13px;
                color: #0F172A;
                background-color: #F1F5F9;
            }
            #HeaderCard, #Card {
                background-color: #FFFFFF;
                border: 1px solid #CBD5E1;
                border-radius: 10px;
            }
            #ImageBox {
                background-color: #F8FAFC;
                border: 1px dashed #94A3B8;
                border-radius: 8px;
            }
            #ThumbPreview {
                background-color: #E2E8F0;
                border-radius: 6px;
                font-size: 10px;
                color: #475569;
            }
            #AppTitle {
                font-size: 18px;
                font-weight: 700;
                color: #0F172A;
                background: transparent;
            }
            #AppSubtitle {
                font-size: 12px;
                color: #475569;
                background: transparent;
            }
            #SectionTitle {
                font-size: 15px;
                font-weight: 700;
                color: #1E3A5F;
                background: transparent;
            }
            #CalcBadge {
                background-color: #EFF6FF;
                color: #1D4ED8;
                border: 1px solid #BFDBFE;
                border-radius: 6px;
                padding: 4px 10px;
                font-weight: 700;
            }
            #SyncStatusReady {
                background-color: #ECFDF5;
                color: #047857;
                border: 1px solid #A7F3D0;
                border-radius: 6px;
                padding: 6px 12px;
                font-weight: 600;
            }
            #SyncStatusBusy {
                background-color: #FFFBEB;
                color: #B45309;
                border: 1px solid #FDE68A;
                border-radius: 6px;
                padding: 6px 12px;
                font-weight: 600;
            }
            #SyncStatusError {
                background-color: #FEF2F2;
                color: #B91C1C;
                border: 1px solid #FECACA;
                border-radius: 6px;
                padding: 6px 12px;
                font-weight: 600;
            }
            QLineEdit, QComboBox {
                background-color: #FFFFFF;
                border: 1px solid #CBD5E1;
                border-radius: 6px;
                padding: 6px 10px;
                min-height: 20px;
            }
            QLineEdit:focus, QComboBox:focus {
                border: 1.5px solid #1E3A5F;
            }
            QLineEdit[readOnly="true"] {
                background-color: #F8FAFC;
                color: #1E3A5F;
                font-weight: 700;
            }
            QPushButton {
                border-radius: 6px;
                padding: 7px 14px;
                font-weight: 600;
            }
            #PrimaryBtn {
                background-color: #1E3A5F;
                color: #FFFFFF;
                border: none;
            }
            #PrimaryBtn:hover {
                background-color: #162D4A;
            }
            #SecondaryBtn {
                background-color: #F8FAFC;
                color: #0F172A;
                border: 1px solid #CBD5E1;
            }
            #SecondaryBtn:hover {
                background-color: #E2E8F0;
            }
            #SmallBtn {
                background-color: #E2E8F0;
                color: #0F172A;
                border: none;
                padding: 5px 10px;
            }
            #SmallDangerBtn {
                background-color: #FEE2E2;
                color: #B91C1C;
                border: none;
                padding: 5px 10px;
            }
            QTableWidget {
                background-color: #FFFFFF;
                border: 1px solid #CBD5E1;
                border-radius: 6px;
                gridline-color: #E2E8F0;
            }
            QHeaderView::section {
                background-color: #1E3A5F;
                color: #FFFFFF;
                font-weight: 700;
                padding: 6px;
                border: none;
            }
            #MutedPath {
                font-size: 11px;
                color: #64748B;
                background: transparent;
            }
            #CountText {
                font-weight: 700;
                color: #1E3A5F;
                background: transparent;
            }
        """)

    def _init_defaults(self) -> None:
        self.contractor_cb.setCurrentText("الخريف")
        today_str = datetime.now().strftime("%d-%m-%Y")
        self.op_date_edit.setText(today_str)
        self.assign_date_edit.setText(today_str)
        self.assignment_date_manually_edited = False

    def _fill_today(self) -> None:
        today_str = datetime.now().strftime("%d-%m-%Y")
        self.op_date_edit.setText(today_str)
        if not self.assignment_date_manually_edited:
            self.assign_date_edit.setText(today_str)

    def _on_op_date_changed(self, text: str) -> None:
        if not self.assignment_date_manually_edited:
            self.assign_date_edit.setText(text)

    def _on_assign_date_manual_edit(self) -> None:
        self.assignment_date_manually_edited = True

    def _update_live_delay(self) -> None:
        mins = try_calculate_assignment_minutes(
            self.op_date_edit.text(),
            self.op_time_edit.text(),
            self.assign_date_edit.text(),
            self.assign_time_edit.text(),
        )
        if mins is None:
            self.delay_readonly_edit.setText("")
            self.calc_badge_lbl.setText("التسجيل & للإسناد: -- دقيقة")
        else:
            self.delay_readonly_edit.setText(f"{mins} دقيقة")
            self.calc_badge_lbl.setText(f"التسجيل & للإسناد: {mins} دقيقة")

    def _pick_image(self, slot: str) -> None:
        file_path, _ = QFileDialog.getOpenFileName(
            self,
            "اختر صورة",
            "",
            "Images (*.png *.jpg *.jpeg *.bmp *.webp)",
        )
        if not file_path:
            return
        self._set_image_slot(slot, file_path)

    def _clear_image(self, slot: str) -> None:
        self._set_image_slot(slot, "")

    def _set_image_slot(self, slot: str, path: str) -> None:
        if slot == "before":
            self.before_image_path = path
            thumb_lbl, path_lbl, clear_btn = self.before_thumb, self.before_path_lbl, self.before_clear_btn
        else:
            self.after_image_path = path
            thumb_lbl, path_lbl, clear_btn = self.after_thumb, self.after_path_lbl, self.after_clear_btn

        if path and Path(path).exists():
            pix = QPixmap(path).scaled(
                QSize(68, 52),
                Qt.AspectRatioMode.KeepAspectRatio,
                Qt.TransformationMode.SmoothTransformation,
            )
            thumb_lbl.setPixmap(pix)
            path_lbl.setText(Path(path).name)
            path_lbl.setToolTip(path)
            clear_btn.setVisible(True)
        else:
            thumb_lbl.setPixmap(QPixmap())
            thumb_lbl.setText("لا توجد صورة")
            path_lbl.setText("لم يتم اختيار ملف")
            path_lbl.setToolTip("")
            clear_btn.setVisible(False)

    def _refresh_completer(self) -> None:
        locations = self.db.list_known_locations()
        completer = QCompleter(locations, self)
        completer.setCaseSensitivity(Qt.CaseSensitivity.CaseInsensitive)
        completer.setFilterMode(Qt.MatchFlag.MatchContains)
        self.location_edit.setCompleter(completer)

    def _refresh_months_and_table(self, select_month: Optional[str] = None) -> None:
        current_selected = select_month or self.month_filter_cb.currentText()
        months = self.db.list_distinct_months()
        self.month_filter_cb.blockSignals(True)
        self.month_filter_cb.clear()
        self.month_filter_cb.addItems(months)
        if current_selected in months:
            self.month_filter_cb.setCurrentText(current_selected)
        self.month_filter_cb.blockSignals(False)
        self._load_table()

    def _load_table(self) -> None:
        month_year = self.month_filter_cb.currentText().strip()
        search_q = self.search_edit.text()
        records = self.db.list_reports(month_year=month_year, search_query=search_q)
        self.count_lbl.setText(f"{len(records)} بلاغ")

        self.table.setRowCount(0)
        for idx, rec in enumerate(records, start=1):
            row_pos = self.table.rowCount()
            self.table.insertRow(row_pos)
            self.table.setRowHeight(row_pos, 38)

            cells = [
                str(idx),
                rec.contractor,
                rec.report_type,
                rec.location,
                rec.work_order,
                rec.operation_date,
                rec.operation_start_time,
                rec.whatsapp_received_time or "-",
                rec.assignment_date,
                rec.assignment_time,
                rec.report_issue or "-",
                str(rec.assignment_delay_minutes),
                rec.assignment_issue or "-",
                "مرفقة" if rec.before_image_path else "-",
                "مرفقة" if rec.after_image_path else "-",
            ]

            for col_i, val in enumerate(cells):
                item = QTableWidgetItem(val)
                item.setTextAlignment(Qt.AlignmentFlag.AlignCenter)
                self.table.setItem(row_pos, col_i, item)

            # Action buttons cell
            action_widget = QWidget()
            action_lay = QHBoxLayout(action_widget)
            action_lay.setContentsMargins(4, 2, 4, 2)
            action_lay.setSpacing(6)

            edit_btn = QPushButton("تعديل")
            edit_btn.setObjectName("SmallBtn")
            edit_btn.clicked.connect(lambda _=False, rid=rec.id: self._load_record_into_form(rid))

            del_btn = QPushButton("حذف")
            del_btn.setObjectName("SmallDangerBtn")
            del_btn.clicked.connect(lambda _=False, rid=rec.id: self._delete_record(rid))

            action_lay.addWidget(edit_btn)
            action_lay.addWidget(del_btn)
            self.table.setCellWidget(row_pos, 15, action_widget)

    def _handle_save(self) -> None:
        payload = {
            "contractor": self.contractor_cb.currentText(),
            "report_type": self.report_type_cb.currentText(),
            "location": self.location_edit.text(),
            "work_order": self.work_order_edit.text(),
            "operation_date": self.op_date_edit.text(),
            "operation_start_time": self.op_time_edit.text(),
            "whatsapp_received_time": self.wa_time_edit.text(),
            "assignment_date": self.assign_date_edit.text(),
            "assignment_time": self.assign_time_edit.text(),
        }
        errors = validate_report_payload(payload)
        if errors:
            QMessageBox.warning(self, "بيانات غير مكتملة", "\n".join(errors))
            return

        max_delay = getattr(self.settings, "max_delay_minutes_threshold", 15) or 15
        delay_mins = try_calculate_assignment_minutes(
            self.op_date_edit.text(),
            self.op_time_edit.text(),
            self.assign_date_edit.text(),
            self.assign_time_edit.text(),
        )
        if (
            delay_mins is not None
            and delay_mins > max_delay
            and not self.assign_issue_cb.currentText().strip()
        ):
            reason_choices = [
                item
                for item in (DEFAULT_ASSIGNMENT_ISSUES + self.settings.custom_assignment_issues)
                if item and item.strip()
            ]
            while True:
                chosen_reason, accepted = QInputDialog.getItem(
                    self,
                    "سبب تأخر التسجيل & للإسناد",
                    (
                        f"البلاغ تجاوز {max_delay} دقيقة ({delay_mins} دقيقة من التسجيل للإسناد).\n"
                        "لماذا تأخر التسجيل & للإسناد؟ اختر أو اكتب السبب:"
                    ),
                    reason_choices,
                    0,
                    True,
                )
                if not accepted:
                    return
                if chosen_reason.strip():
                    self.assign_issue_cb.setCurrentText(chosen_reason.strip())
                    break
                QMessageBox.warning(
                    self,
                    "مطلوب سبب التأخير",
                    f"يرجى كتابة أو اختيار سبب تجاوز الـ {max_delay} دقيقة قبل حفظ البلاغ.",
                )

        record = ReportRecord(
            id=self.editing_report_id,
            contractor=self.contractor_cb.currentText().strip(),
            report_type=self.report_type_cb.currentText().strip(),
            location=self.location_edit.text().strip(),
            work_order=self.work_order_edit.text().strip(),
            operation_date=self.op_date_edit.text().strip(),
            operation_start_time=self.op_time_edit.text().strip(),
            whatsapp_received_time=self.wa_time_edit.text().strip(),
            assignment_date=self.assign_date_edit.text().strip(),
            assignment_time=self.assign_time_edit.text().strip(),
            report_issue=self.report_issue_cb.currentText().strip(),
            assignment_delay_minutes=0,
            assignment_issue=self.assign_issue_cb.currentText().strip(),
            before_image_path=self.before_image_path,
            after_image_path=self.after_image_path,
            month_year="",
        )

        try:
            if self.editing_report_id is None:
                self.db.insert_report(record)
            else:
                self.db.update_report(record)
        except ValueError as exc:
            QMessageBox.warning(self, "بيانات مكررة أو غير صالحة", str(exc))
            return

        op_month = self.op_date_edit.text().strip()[3:]
        self._reset_form()
        self._refresh_completer()
        self._refresh_months_and_table(select_month=op_month)

        if self.settings.auto_sync_enabled:
            self._trigger_sync()

    def _load_record_into_form(self, report_id: Optional[int]) -> None:
        if report_id is None:
            return
        rec = self.db.get_report_by_id(report_id)
        if rec is None:
            return

        self.editing_report_id = rec.id
        self.form_mode_lbl.setText(f"تعديل البلاغ رقم #{rec.id}")
        self.save_btn.setText("تحديث البلاغ والمزامنة")

        self.contractor_cb.setCurrentText(rec.contractor)
        self.report_type_cb.setCurrentText(rec.report_type)
        self.location_edit.setText(rec.location)
        self.work_order_edit.setText(rec.work_order)

        self.assignment_date_manually_edited = True
        self.op_date_edit.setText(rec.operation_date)
        self.op_time_edit.setText(rec.operation_start_time)
        self.wa_time_edit.setText(rec.whatsapp_received_time)
        self.assign_date_edit.setText(rec.assignment_date)
        self.assign_time_edit.setText(rec.assignment_time)
        self.report_issue_cb.setCurrentText(rec.report_issue)
        self.assign_issue_cb.setCurrentText(rec.assignment_issue)
        self._set_image_slot("before", rec.before_image_path)
        self._set_image_slot("after", rec.after_image_path)
        self._update_live_delay()

    def _delete_record(self, report_id: Optional[int]) -> None:
        if report_id is None:
            return
        reply = QMessageBox.question(
            self,
            "تأكيد الحذف",
            "هل أنت متأكد من حذف هذا البلاغ نهائياً؟",
            QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.No,
        )
        if reply != QMessageBox.StandardButton.Yes:
            return

        self.db.delete_report(report_id)
        if self.editing_report_id == report_id:
            self._reset_form()
        self._refresh_months_and_table()
        if self.settings.auto_sync_enabled:
            self._trigger_sync()

    def _reset_form(self) -> None:
        self.editing_report_id = None
        self.form_mode_lbl.setText("تسجيل بلاغ جديد")
        self.save_btn.setText("حفظ البلاغ والمزامنة")

        self.contractor_cb.setCurrentText("الخريف")
        self.report_type_cb.setCurrentIndex(0)
        self.location_edit.clear()
        self.work_order_edit.clear()
        self.op_time_edit.clear()
        self.wa_time_edit.clear()
        self.assign_time_edit.clear()
        self.report_issue_cb.setCurrentText("")
        self.assign_issue_cb.setCurrentText("")
        self._set_image_slot("before", "")
        self._set_image_slot("after", "")

        self.assignment_date_manually_edited = False
        self._fill_today()
        self._update_live_delay()

    def _open_settings(self) -> None:
        dlg = SettingsDialog(
            self.settings,
            self.graph_client,
            self,
            run_backup_callback=lambda s: self._start_auto_backup(s, notify=True),
        )
        if dlg.exec():
            self.settings_mgr.save(self.settings)
            self._trigger_sync()

    def _check_daily_auto_backup(self) -> None:
        if should_run_daily_backup(
            self.settings.auto_backup_enabled,
            self.settings.last_auto_backup_date,
        ):
            self._start_auto_backup(self.settings, notify=False)

    def _start_auto_backup(self, target_settings, notify: bool = False) -> None:
        if self.backup_worker is not None and self.backup_worker.isRunning():
            return
        self.backup_worker = AutoBackupWorker(
            self.db,
            target_settings,
            self.graph_client,
            self,
        )
        self.backup_worker.finished_ok.connect(
            lambda bdate, dest: self._on_backup_success(bdate, dest, notify)
        )
        self.backup_worker.failed.connect(
            lambda err: self._on_backup_failed(err, notify)
        )
        self.backup_worker.start()

    def _on_backup_success(self, backup_date: str, dest_desc: str, notify: bool) -> None:
        self.settings.last_auto_backup_date = backup_date
        self.settings.last_auto_backup_status = dest_desc
        self.settings_mgr.save(self.settings)
        if notify:
            QMessageBox.information(
                self,
                "تم النسخ الاحتياطي",
                f"تم حفظ نسخة احتياطية لقاعدة بيانات SQLite بنجاح في:\n{dest_desc}",
            )

    def _on_backup_failed(self, err_msg: str, notify: bool) -> None:
        if notify:
            QMessageBox.warning(
                self,
                "تعذر النسخ الاحتياطي",
                f"حدث خطأ أثناء النسخ الاحتياطي التلقائي:\n{err_msg}",
            )

    def _update_sync_badge(self, state: str, message: str) -> None:
        self.sync_status_lbl.setText(message)
        if state == "syncing":
            self.sync_status_lbl.setObjectName("SyncStatusBusy")
        elif state == "error":
            self.sync_status_lbl.setObjectName("SyncStatusError")
        else:
            self.sync_status_lbl.setObjectName("SyncStatusReady")
        self.sync_status_lbl.style().unpolish(self.sync_status_lbl)
        self.sync_status_lbl.style().polish(self.sync_status_lbl)

    def _trigger_sync(self) -> None:
        if self.sync_worker is not None and self.sync_worker.isRunning():
            self.pending_sync = True
            return

        grouped = self.db.list_all_reports_grouped_by_month()
        self.sync_worker = SyncWorker(self.settings, grouped, self.graph_client, self)
        self.sync_worker.status_changed.connect(self._update_sync_badge)
        self.sync_worker.finished_ok.connect(self._on_sync_success)
        self.sync_worker.failed.connect(self._on_sync_failed)
        self.sync_worker.start()

    def _on_sync_success(self, msg: str) -> None:
        self._update_sync_badge("ready", msg)
        if self.pending_sync:
            self.pending_sync = False
            self._trigger_sync()

    def _on_sync_failed(self, err_msg: str, is_permission_error: bool) -> None:
        self._update_sync_badge(
            "error",
            "خطأ: الملف مفتوح في الإكسيل" if is_permission_error else "تعذرت المزامنة",
        )
        QMessageBox.warning(self, "تنبيه المزامنة مع OneDrive", err_msg)
        self.pending_sync = False

    def _export_selected_month_excel(self) -> None:
        self._export_month_with_format("detailed")

    def _export_selected_month_summary_excel(self) -> None:
        self._export_month_with_format("summary")

    def _export_month_with_format(self, export_fmt: str) -> None:
        month_year = self.month_filter_cb.currentText().strip() or datetime.now().strftime("%m-%Y")
        month_records = self.db.list_reports(month_year=month_year)
        safe_month = month_year.replace("/", "-").replace("\\", "-")
        suffix = "_مختصر_9_اعمدة" if export_fmt == "summary" else ""
        default_path = str(Path.home() / "Downloads" / f"متابعة_البلاغات_{safe_month}{suffix}.xlsx")
        chosen_path, _ = QFileDialog.getSaveFileName(
            self,
            "تصدير ملف الإكسيل",
            default_path,
            "Excel Files (*.xlsx)",
        )
        if not chosen_path:
            return
        try:
            export_excel_atomic({month_year: month_records}, Path(chosen_path), export_format=export_fmt)
            QMessageBox.information(self, "تم التصدير", f"تم حفظ ملف الإكسيل بنجاح:\n{chosen_path}")
        except Exception as exc:
            QMessageBox.warning(self, "خطأ في التصدير", f"تعذر حفظ ملف الإكسيل:\n{exc}")

    def _export_selected_month_to_whatsapp(self) -> None:
        month_year = self.month_filter_cb.currentText().strip() or datetime.now().strftime("%m-%Y")
        month_records = self.db.list_reports(month_year=month_year)

        choice_box = QMessageBox(self)
        choice_box.setWindowTitle("اختيار أعمدة المشاركة")
        choice_box.setText("هل تريد تصدير ومشاركة جميع الأعمدة أم الـ 9 أعمدة المحددة؟")
        detailed_btn = choice_box.addButton("تصدير جميع الأعمدة (15 عمود)", QMessageBox.ButtonRole.AcceptRole)
        summary_btn = choice_box.addButton("تصدير الـ 9 أعمدة المحددة فقط", QMessageBox.ButtonRole.ActionRole)
        cancel_btn = choice_box.addButton("إلغاء", QMessageBox.ButtonRole.RejectRole)
        choice_box.exec()

        clicked = choice_box.clickedButton()
        if clicked == cancel_btn or clicked is None:
            return
        export_fmt = "summary" if clicked == summary_btn else "detailed"

        safe_month = month_year.replace("/", "-").replace("\\", "-")
        suffix = "_مختصر_9_اعمدة" if export_fmt == "summary" else ""
        downloads_dir = Path.home() / "Downloads"
        downloads_dir.mkdir(parents=True, exist_ok=True)
        target_path = downloads_dir / f"متابعة_البلاغات_{safe_month}{suffix}.xlsx"

        try:
            export_excel_atomic({month_year: month_records}, target_path, export_format=export_fmt)
        except Exception as exc:
            QMessageBox.warning(
                self,
                "خطأ في التصدير",
                f"تعذر إنشاء ملف الإكسيل للشهر المختار:\n{exc}",
            )
            return

        if sys.platform.startswith("win"):
            try:
                subprocess.Popen(["explorer", f"/select,{target_path}"])
            except Exception:
                pass

        summary_text = (
            f"تقرير متابعة البلاغات — شهر {month_year}\n"
            f"إجمالي البلاغات: {len(month_records)}\n"
            f"ملف الإكسيل المرفق: {target_path.name}"
        )
        wa_url = f"whatsapp://send?{urlencode({'text': summary_text})}"
        QDesktopServices.openUrl(QUrl(wa_url))
        QMessageBox.information(
            self,
            "تم التصدير وفتح الواتساب",
            f"تم حفظ ملف إكسيل شهر {month_year} في:\n{target_path}\n\nتم فتح تطبيق الواتساب لإرفاق الملف وإرساله.",
        )
