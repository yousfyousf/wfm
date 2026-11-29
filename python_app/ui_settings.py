from __future__ import annotations

from typing import Callable, Optional

from PyQt6.QtCore import Qt
from PyQt6.QtWidgets import (
    QButtonGroup,
    QCheckBox,
    QDialog,
    QFileDialog,
    QFormLayout,
    QGroupBox,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QMessageBox,
    QPushButton,
    QRadioButton,
    QVBoxLayout,
)

from config import AppSettings, detect_windows_onedrive_folders
from onedrive_sync import GraphOneDriveClient


class SettingsDialog(QDialog):
    def __init__(
        self,
        settings: AppSettings,
        graph_client: GraphOneDriveClient,
        parent=None,
        run_backup_callback: Optional[Callable[[AppSettings], None]] = None,
    ) -> None:
        super().__init__(parent)
        self.setWindowTitle("إعدادات المزامنة والنسخ الاحتياطي التلقائي")
        self.setLayoutDirection(Qt.LayoutDirection.RightToLeft)
        self.setMinimumWidth(640)
        self.settings = settings
        self.graph_client = graph_client
        self.run_backup_callback = run_backup_callback

        self._build_ui()
        self._load_values()

    def _build_ui(self) -> None:
        root = QVBoxLayout(self)
        root.setSpacing(14)

        self.auto_sync_chk = QCheckBox("مزامنة وتحديث ملف الإكسيل تلقائياً بعد كل إضافة أو تعديل أو حذف")
        root.addWidget(self.auto_sync_chk)

        # Method selection
        mode_group = QGroupBox("طريقة المزامنة والرفع إلى OneDrive")
        mode_layout = QVBoxLayout(mode_group)

        self.radio_local = QRadioButton(
            "الطريقة الأولى: المزامنة المباشرة عبر مجلد OneDrive على الويندوز (الأسرع والأبسط)"
        )
        self.radio_graph = QRadioButton(
            "الطريقة الثانية: الرفع السحابي المباشر عبر Microsoft Graph API (MSAL)"
        )
        self.mode_btn_group = QButtonGroup(self)
        self.mode_btn_group.addButton(self.radio_local)
        self.mode_btn_group.addButton(self.radio_graph)
        mode_layout.addWidget(self.radio_local)
        mode_layout.addWidget(self.radio_graph)
        root.addWidget(mode_group)

        # Local OneDrive Group
        self.local_box = QGroupBox("إعدادات مجلد OneDrive المحلي")
        local_form = QFormLayout(self.local_box)

        folder_row = QHBoxLayout()
        self.local_dir_edit = QLineEdit()
        self.local_dir_edit.setPlaceholderText(r"مثال: C:\Users\Name\OneDrive\البلاغات")
        self.browse_btn = QPushButton("استعراض...")
        self.detect_btn = QPushButton("اكتشاف تلقائي")
        folder_row.addWidget(self.local_dir_edit, 1)
        folder_row.addWidget(self.detect_btn)
        folder_row.addWidget(self.browse_btn)
        local_form.addRow("مسار مجلد OneDrive:", folder_row)

        self.excel_name_edit = QLineEdit()
        local_form.addRow("اسم ملف الإكسيل:", self.excel_name_edit)
        root.addWidget(self.local_box)

        # Graph API Group
        self.graph_box = QGroupBox("إعدادات Microsoft Graph API")
        graph_form = QFormLayout(self.graph_box)

        self.client_id_edit = QLineEdit()
        self.client_id_edit.setPlaceholderText("Application (client) ID من Azure App Registration")
        graph_form.addRow("Client ID:", self.client_id_edit)

        self.tenant_id_edit = QLineEdit()
        self.tenant_id_edit.setPlaceholderText("common أو organizations أو consumers")
        graph_form.addRow("Tenant ID:", self.tenant_id_edit)

        self.remote_path_edit = QLineEdit()
        self.remote_path_edit.setPlaceholderText("متابعة البلاغات/متابعة البلاغات.xlsx")
        graph_form.addRow("المسار في OneDrive:", self.remote_path_edit)

        auth_row = QHBoxLayout()
        self.account_status_lbl = QLabel("الحالة: غير مسجل")
        self.signin_btn = QPushButton("تسجيل الدخول بحساب مايكروسوفت")
        self.signout_btn = QPushButton("تسجيل الخروج")
        auth_row.addWidget(self.account_status_lbl, 1)
        auth_row.addWidget(self.signin_btn)
        auth_row.addWidget(self.signout_btn)
        graph_form.addRow("حساب مايكروسوفت:", auth_row)
        root.addWidget(self.graph_box)

        # SQLite Daily Auto-Backup Group
        self.backup_box = QGroupBox("النسخ الاحتياطي التلقائي لقاعدة بيانات SQLite (يومياً عند الفتح)")
        backup_layout = QVBoxLayout(self.backup_box)

        self.auto_backup_chk = QCheckBox("تفعيل النسخ الاحتياطي التلقائي لقاعدة البيانات كل يوم عند فتح البرنامج")
        backup_layout.addWidget(self.auto_backup_chk)

        backup_mode_row = QHBoxLayout()
        self.radio_backup_local = QRadioButton("نسخ إلى مجلد محلي على الجهاز")
        self.radio_backup_cloud = QRadioButton("نسخ إلى السحابة (OneDrive Cloud)")
        self.backup_btn_group = QButtonGroup(self)
        self.backup_btn_group.addButton(self.radio_backup_local)
        self.backup_btn_group.addButton(self.radio_backup_cloud)
        backup_mode_row.addWidget(self.radio_backup_local)
        backup_mode_row.addWidget(self.radio_backup_cloud)
        backup_layout.addLayout(backup_mode_row)

        backup_form = QFormLayout()
        backup_dir_row = QHBoxLayout()
        self.backup_local_dir_edit = QLineEdit()
        self.backup_local_dir_edit.setPlaceholderText("يستخدم مجلد backups داخل بيانات البرنامج افتراضياً")
        self.backup_browse_btn = QPushButton("استعراض...")
        backup_dir_row.addWidget(self.backup_local_dir_edit, 1)
        backup_dir_row.addWidget(self.backup_browse_btn)
        backup_form.addRow("مجلد النسخ المحلي:", backup_dir_row)

        self.backup_cloud_path_edit = QLineEdit()
        self.backup_cloud_path_edit.setPlaceholderText("متابعة البلاغات/Backups")
        backup_form.addRow("مسار السحابة:", self.backup_cloud_path_edit)
        backup_layout.addLayout(backup_form)

        backup_footer = QHBoxLayout()
        self.last_backup_lbl = QLabel("آخر نسخة احتياطية: لم يتم بعد")
        self.backup_now_btn = QPushButton("نسخ احتياطي الآن")
        backup_footer.addWidget(self.last_backup_lbl, 1)
        backup_footer.addWidget(self.backup_now_btn)
        backup_layout.addLayout(backup_footer)
        root.addWidget(self.backup_box)

        # Dialog Actions
        actions_row = QHBoxLayout()
        actions_row.addStretch(1)
        self.cancel_btn = QPushButton("إلغاء")
        self.save_btn = QPushButton("حفظ الإعدادات")
        self.save_btn.setObjectName("PrimaryBtn")
        actions_row.addWidget(self.cancel_btn)
        actions_row.addWidget(self.save_btn)
        root.addLayout(actions_row)

        # Signals
        self.radio_local.toggled.connect(self._toggle_mode_boxes)
        self.browse_btn.clicked.connect(self._browse_folder)
        self.detect_btn.clicked.connect(self._auto_detect_folder)
        self.signin_btn.clicked.connect(self._handle_signin)
        self.signout_btn.clicked.connect(self._handle_signout)
        self.auto_backup_chk.toggled.connect(self._toggle_backup_fields)
        self.radio_backup_local.toggled.connect(self._toggle_backup_fields)
        self.backup_browse_btn.clicked.connect(self._browse_backup_folder)
        self.backup_now_btn.clicked.connect(self._handle_backup_now)
        self.save_btn.clicked.connect(self._handle_save)
        self.cancel_btn.clicked.connect(self.reject)

    def _load_values(self) -> None:
        self.auto_sync_chk.setChecked(self.settings.auto_sync_enabled)
        if self.settings.sync_mode == "graph_api":
            self.radio_graph.setChecked(True)
        else:
            self.radio_local.setChecked(True)

        self.local_dir_edit.setText(self.settings.local_onedrive_dir)
        self.excel_name_edit.setText(self.settings.excel_filename or "متابعة البلاغات.xlsx")
        self.client_id_edit.setText(self.settings.graph_client_id)
        self.tenant_id_edit.setText(self.settings.graph_tenant_id or "common")
        self.remote_path_edit.setText(self.settings.graph_remote_path or "متابعة البلاغات/متابعة البلاغات.xlsx")

        self.auto_backup_chk.setChecked(self.settings.auto_backup_enabled)
        if self.settings.auto_backup_mode == "cloud":
            self.radio_backup_cloud.setChecked(True)
        else:
            self.radio_backup_local.setChecked(True)
        self.backup_local_dir_edit.setText(self.settings.auto_backup_local_dir)
        self.backup_cloud_path_edit.setText(self.settings.auto_backup_cloud_path or "متابعة البلاغات/Backups")
        last_txt = self.settings.last_auto_backup_date or "لم يتم بعد"
        if self.settings.last_auto_backup_status:
            last_txt = f"{last_txt} ({self.settings.last_auto_backup_status})"
        self.last_backup_lbl.setText(f"آخر نسخة احتياطية: {last_txt}")

        self._refresh_account_label()
        self._toggle_mode_boxes()
        self._toggle_backup_fields()

    def _toggle_mode_boxes(self) -> None:
        is_local = self.radio_local.isChecked()
        self.local_box.setEnabled(is_local)
        self.graph_box.setEnabled(not is_local)

    def _toggle_backup_fields(self) -> None:
        enabled = self.auto_backup_chk.isChecked()
        is_local = self.radio_backup_local.isChecked()
        self.radio_backup_local.setEnabled(enabled)
        self.radio_backup_cloud.setEnabled(enabled)
        self.backup_local_dir_edit.setEnabled(enabled and is_local)
        self.backup_browse_btn.setEnabled(enabled and is_local)
        self.backup_cloud_path_edit.setEnabled(enabled and not is_local)

    def _browse_folder(self) -> None:
        start_dir = self.local_dir_edit.text().strip() or ""
        chosen = QFileDialog.getExistingDirectory(self, "اختر مجلد داخل OneDrive", start_dir)
        if chosen:
            self.local_dir_edit.setText(chosen)

    def _browse_backup_folder(self) -> None:
        start_dir = self.backup_local_dir_edit.text().strip() or ""
        chosen = QFileDialog.getExistingDirectory(self, "اختر مجلد حفظ النسخ الاحتياطية لـ SQLite", start_dir)
        if chosen:
            self.backup_local_dir_edit.setText(chosen)

    def _auto_detect_folder(self) -> None:
        folders = detect_windows_onedrive_folders()
        if folders:
            self.local_dir_edit.setText(folders[0])
            QMessageBox.information(self, "تم الاكتشاف", f"تم العثور على مجلد OneDrive:\n{folders[0]}")
        else:
            QMessageBox.warning(
                self,
                "لم يتم العثور",
                "لم يتم اكتشاف مجلد OneDrive تلقائياً على الجهاز. يرجى اختيار المجلد يدوياً.",
            )

    def _refresh_account_label(self) -> None:
        acc = self.graph_client.get_signed_in_account(
            self.client_id_edit.text(),
            self.tenant_id_edit.text(),
        )
        if acc:
            self.account_status_lbl.setText(f"مسجل باسم: {acc}")
        else:
            self.account_status_lbl.setText("الحالة: غير مسجل")

    def _handle_signin(self) -> None:
        try:
            username = self.graph_client.sign_in_interactive(
                self.client_id_edit.text(),
                self.tenant_id_edit.text(),
            )
            self._refresh_account_label()
            QMessageBox.information(self, "تم تسجيل الدخول", f"تم ربط الحساب بنجاح:\n{username}")
        except Exception as exc:
            QMessageBox.critical(self, "خطأ في تسجيل الدخول", str(exc))

    def _handle_signout(self) -> None:
        self.graph_client.sign_out()
        self._refresh_account_label()
        QMessageBox.information(self, "تم تسجيل الخروج", "تم مسح بيانات الجلسة المحفوظة محلياً.")

    def _apply_form_to_settings(self) -> None:
        filename = self.excel_name_edit.text().strip() or "متابعة البلاغات.xlsx"
        if not filename.lower().endswith(".xlsx"):
            filename += ".xlsx"

        self.settings.auto_sync_enabled = self.auto_sync_chk.isChecked()
        self.settings.sync_mode = "graph_api" if self.radio_graph.isChecked() else "local_folder"
        self.settings.local_onedrive_dir = self.local_dir_edit.text().strip()
        self.settings.excel_filename = filename
        self.settings.graph_client_id = self.client_id_edit.text().strip()
        self.settings.graph_tenant_id = self.tenant_id_edit.text().strip() or "common"
        self.settings.graph_remote_path = (
            self.remote_path_edit.text().strip() or "متابعة البلاغات/متابعة البلاغات.xlsx"
        )
        self.settings.auto_backup_enabled = self.auto_backup_chk.isChecked()
        self.settings.auto_backup_mode = "cloud" if self.radio_backup_cloud.isChecked() else "local_folder"
        self.settings.auto_backup_local_dir = self.backup_local_dir_edit.text().strip()
        self.settings.auto_backup_cloud_path = (
            self.backup_cloud_path_edit.text().strip() or "متابعة البلاغات/Backups"
        )

    def _handle_backup_now(self) -> None:
        self._apply_form_to_settings()
        if self.run_backup_callback is not None:
            self.run_backup_callback(self.settings)

    def _handle_save(self) -> None:
        self._apply_form_to_settings()
        self.accept()

