from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Optional
from urllib.parse import quote

from PyQt6.QtCore import QObject, QThread, pyqtSignal

from config import AppSettings, get_app_data_dir
from database import DatabaseManager, ReportRecord
from excel_exporter import export_excel_atomic, export_excel_bytes

GRAPH_SCOPES = ["Files.ReadWrite", "User.Read"]


def should_run_daily_backup(
    enabled: bool,
    last_backup_date: str,
    today_str: Optional[str] = None,
) -> bool:
    if not enabled:
        return False
    today = today_str or datetime.now().strftime("%Y-%m-%d")
    return (last_backup_date or "").strip() != today


class GraphOneDriveClient:
    """Handles Microsoft Graph API authentication (MSAL) and direct OneDrive file upload."""

    def __init__(self, cache_path: Optional[Path] = None) -> None:
        self.cache_path = cache_path or (get_app_data_dir() / "msal_token_cache.bin")

    def _load_cache(self):
        import msal  # type: ignore

        cache = msal.SerializableTokenCache()
        if self.cache_path.exists():
            try:
                cache.deserialize(self.cache_path.read_text(encoding="utf-8"))
            except Exception:
                pass
        return cache

    def _save_cache(self, cache) -> None:
        if cache.has_state_changed:
            self.cache_path.parent.mkdir(parents=True, exist_ok=True)
            self.cache_path.write_text(cache.serialize(), encoding="utf-8")

    def _build_app(self, client_id: str, tenant_id: str, cache):
        import msal  # type: ignore

        authority = f"https://login.microsoftonline.com/{tenant_id.strip() or 'common'}"
        return msal.PublicClientApplication(
            client_id=client_id.strip(),
            authority=authority,
            token_cache=cache,
        )

    def get_signed_in_account(self, client_id: str, tenant_id: str) -> Optional[str]:
        if not client_id.strip():
            return None
        try:
            cache = self._load_cache()
            app = self._build_app(client_id, tenant_id, cache)
            accounts = app.get_accounts()
            if accounts:
                return accounts[0].get("username")
        except Exception:
            pass
        return None

    def sign_in_interactive(self, client_id: str, tenant_id: str) -> str:
        if not client_id.strip():
            raise ValueError("يرجى إدخال معرف التطبيق (Client ID) من بوابة Azure أولاً.")
        cache = self._load_cache()
        app = self._build_app(client_id, tenant_id, cache)
        result = app.acquire_token_interactive(scopes=GRAPH_SCOPES)
        self._save_cache(cache)
        if "access_token" not in result:
            err_msg = result.get("error_description") or result.get("error") or "فشل تسجيل الدخول"
            raise RuntimeError(err_msg)
        account = app.get_accounts()
        return account[0].get("username", "تم تسجيل الدخول") if account else "تم تسجيل الدخول"

    def sign_out(self) -> None:
        if self.cache_path.exists():
            self.cache_path.unlink()

    def acquire_token_silent_only(self, client_id: str, tenant_id: str) -> str:
        if not client_id.strip():
            raise RuntimeError("لم يتم ضبط Client ID الخاص بتطبيق مايكروسوفت.")
        cache = self._load_cache()
        app = self._build_app(client_id, tenant_id, cache)
        accounts = app.get_accounts()
        if not accounts:
            raise RuntimeError("يرجى تسجيل الدخول بحساب مايكروسوفت من الإعدادات أولاً.")
        result = app.acquire_token_silent(GRAPH_SCOPES, account=accounts[0])
        self._save_cache(cache)
        if not result or "access_token" not in result:
            raise RuntimeError("انتهت صلاحية الجلسة. يرجى إعادة تسجيل الدخول بحساب مايكروسوفت.")
        return result["access_token"]

    def upload_binary_bytes(
        self,
        client_id: str,
        tenant_id: str,
        remote_path: str,
        content: bytes,
        content_type: str = "application/octet-stream",
    ) -> None:
        import requests  # type: ignore

        token = self.acquire_token_silent_only(client_id, tenant_id)
        cleaned_path = remote_path.strip().lstrip("/") or "متابعة البلاغات.xlsx"
        encoded_path = quote(cleaned_path, safe="/")
        headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": content_type,
        }

        if len(content) <= 4 * 1024 * 1024:
            url = f"https://graph.microsoft.com/v1.0/me/drive/root:/{encoded_path}:/content"
            resp = requests.put(url, headers=headers, data=content, timeout=45)
            if resp.status_code not in (200, 201):
                raise RuntimeError(f"فشل الرفع ({resp.status_code}): {resp.text[:250]}")
            return

        session_url = f"https://graph.microsoft.com/v1.0/me/drive/root:/{encoded_path}:/createUploadSession"
        session_resp = requests.post(
            session_url,
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
            json={"item": {"@microsoft.graph.conflictBehavior": "replace"}},
            timeout=30,
        )
        if session_resp.status_code not in (200, 201):
            raise RuntimeError(f"تعذر إنشاء جلسة رفع ({session_resp.status_code}): {session_resp.text[:200]}")

        upload_url = session_resp.json()["uploadUrl"]
        chunk_size = 320 * 1024 * 10
        total = len(content)
        offset = 0
        while offset < total:
            end = min(offset + chunk_size, total)
            chunk = content[offset:end]
            chunk_headers = {
                "Content-Length": str(len(chunk)),
                "Content-Range": f"bytes {offset}-{end - 1}/{total}",
            }
            put_resp = requests.put(upload_url, headers=chunk_headers, data=chunk, timeout=60)
            if put_resp.status_code not in (200, 201, 202):
                raise RuntimeError(f"فشل رفع جزء من الملف ({put_resp.status_code}): {put_resp.text[:200]}")
            offset = end

    def upload_excel_bytes(
        self,
        client_id: str,
        tenant_id: str,
        remote_path: str,
        content: bytes,
    ) -> None:
        self.upload_binary_bytes(
            client_id=client_id,
            tenant_id=tenant_id,
            remote_path=remote_path,
            content=content,
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )


class SyncWorker(QThread):
    """Background worker thread to keep the UI responsive during Excel generation & OneDrive upload."""

    status_changed = pyqtSignal(str, str)  # (state_code, arabic_message)
    finished_ok = pyqtSignal(str)
    failed = pyqtSignal(str, bool)  # (error_message, is_permission_error)

    def __init__(
        self,
        settings: AppSettings,
        grouped_reports: dict[str, list[ReportRecord]],
        graph_client: GraphOneDriveClient,
        parent: Optional[QObject] = None,
    ) -> None:
        super().__init__(parent)
        self.settings = settings
        self.grouped_reports = grouped_reports
        self.graph_client = graph_client

    def run(self) -> None:
        self.status_changed.emit("syncing", "جاري الرفع والتحديث...")
        try:
            if self.settings.sync_mode == "graph_api":
                data = export_excel_bytes(self.grouped_reports)
                self.graph_client.upload_excel_bytes(
                    self.settings.graph_client_id,
                    self.settings.graph_tenant_id,
                    self.settings.graph_remote_path,
                    data,
                )
                self.finished_ok.emit("متصل ومحدّث (OneDrive السحابي)")
            else:
                target = self.settings.resolved_local_excel_path()
                if target is None:
                    raise FileNotFoundError(
                        "لم يتم العثور على مجلد OneDrive تلقائياً. يرجى تحديد المجلد من الإعدادات."
                    )
                export_excel_atomic(self.grouped_reports, target)
                self.finished_ok.emit(f"متصل ومحدّث ({target.name})")
        except PermissionError:
            self.failed.emit(
                "تعذر تحديث ملف الإكسيل لأن الملف مفتوح حالياً في برنامج Excel.\n"
                "يرجى إغلاق ملف (متابعة البلاغات.xlsx) ثم الضغط على زر 'مزامنة فورية'.",
                True,
            )
        except Exception as exc:
            self.failed.emit(str(exc), False)


class AutoBackupWorker(QThread):
    """Background worker thread to execute daily SQLite backup locally or to OneDrive cloud."""

    finished_ok = pyqtSignal(str, str)  # (backup_date, destination_desc)
    failed = pyqtSignal(str)

    def __init__(
        self,
        db: DatabaseManager,
        settings: AppSettings,
        graph_client: GraphOneDriveClient,
        parent: Optional[QObject] = None,
    ) -> None:
        super().__init__(parent)
        self.db = db
        self.settings = settings
        self.graph_client = graph_client

    def run(self) -> None:
        today_str = datetime.now().strftime("%Y-%m-%d")
        try:
            if self.settings.auto_backup_mode == "cloud":
                # Keep a local portable backup, then upload the same full archive to OneDrive.
                local_dir = self.settings.resolved_backup_dir()
                backup_path = self.db.create_portable_backup(
                    local_dir,
                    keep_count=self.settings.auto_backup_keep_count,
                    date_str=today_str,
                )
                backup_bytes = backup_path.read_bytes()
                cloud_folder = (self.settings.auto_backup_cloud_path or "متابعة البلاغات/Backups").strip("/")
                remote_path = f"{cloud_folder}/reports_backup_{today_str}.zip"
                self.graph_client.upload_binary_bytes(
                    self.settings.graph_client_id,
                    self.settings.graph_tenant_id,
                    remote_path,
                    backup_bytes,
                    content_type="application/zip",
                )
                self.finished_ok.emit(today_str, f"السحابة ({remote_path})")
            else:
                local_dir = self.settings.resolved_backup_dir()
                backup_path = self.db.create_portable_backup(
                    local_dir,
                    keep_count=self.settings.auto_backup_keep_count,
                    date_str=today_str,
                )
                self.finished_ok.emit(today_str, str(backup_path))
        except Exception as exc:
            self.failed.emit(str(exc))
