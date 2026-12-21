from __future__ import annotations

from dataclasses import asdict, dataclass, field
import json
import os
from pathlib import Path
import sys
from typing import Optional

APP_VERSION = "2.0.96"

def get_app_data_dir() -> Path:
    """Return persistent directory for SQLite DB, settings, attachments, and MSAL cache."""
    if os.name == "nt":
        base = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local")
        target = base / "BalaghatTracker"
    else:
        target = Path.home() / ".local" / "share" / "balaghat_tracker"
    target.mkdir(parents=True, exist_ok=True)
    return target


def detect_windows_onedrive_folders() -> list[str]:
    """Auto-detect local OneDrive sync directories across env vars, Registry, and home folder."""
    candidates: list[str] = []

    for env_key in ("OneDriveCommercial", "OneDriveConsumer", "OneDrive"):
        val = os.environ.get(env_key)
        if val and os.path.isdir(val) and val not in candidates:
            candidates.append(val)

    if sys.platform == "win32":
        try:
            import winreg  # type: ignore

            accounts_key_path = r"Software\Microsoft\OneDrive\Accounts"
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, accounts_key_path) as accounts_key:
                subkey_count = winreg.QueryInfoKey(accounts_key)[0]
                for i in range(subkey_count):
                    sub_name = winreg.EnumKey(accounts_key, i)
                    with winreg.OpenKey(accounts_key, sub_name) as sub_key:
                        try:
                            folder_path, _ = winreg.QueryValueEx(sub_key, "UserFolder")
                            if folder_path and os.path.isdir(folder_path) and folder_path not in candidates:
                                candidates.append(folder_path)
                        except OSError:
                            pass
        except Exception:
            pass

    home = Path.home()
    for entry in home.glob("OneDrive*"):
        if entry.is_dir():
            s = str(entry)
            if s not in candidates:
                candidates.append(s)

    return candidates


@dataclass
class AppSettings:
    sync_mode: str = "local_folder"  # "local_folder" | "graph_api"
    auto_sync_enabled: bool = True
    local_onedrive_dir: str = ""
    excel_filename: str = "متابعة البلاغات.xlsx"
    graph_client_id: str = ""
    graph_tenant_id: str = "common"
    graph_remote_path: str = "متابعة البلاغات/متابعة البلاغات.xlsx"
    custom_contractors: list[str] = field(default_factory=list)
    custom_report_types: list[str] = field(default_factory=list)
    custom_report_issues: list[str] = field(default_factory=list)
    custom_assignment_issues: list[str] = field(default_factory=list)
    auto_backup_enabled: bool = True
    auto_backup_mode: str = "local_folder"  # "local_folder" | "cloud"
    auto_backup_local_dir: str = ""
    auto_backup_cloud_path: str = "متابعة البلاغات/Backups"
    auto_backup_keep_count: int = 14
    last_auto_backup_date: str = ""
    last_auto_backup_status: str = ""

    def resolved_local_excel_path(self) -> Optional[Path]:
        folder = self.local_onedrive_dir.strip()
        if not folder:
            detected = detect_windows_onedrive_folders()
            if detected:
                folder = detected[0]
        if not folder:
            return None
        return Path(folder) / self.excel_filename

    def resolved_backup_dir(self) -> Path:
        folder = self.auto_backup_local_dir.strip()
        if folder:
            target = Path(folder)
        else:
            target = get_app_data_dir() / "backups"
        target.mkdir(parents=True, exist_ok=True)
        return target


class SettingsManager:
    def __init__(self, settings_path: Optional[Path] = None) -> None:
        self.path = settings_path or (get_app_data_dir() / "settings.json")

    def load(self) -> AppSettings:
        if not self.path.exists():
            settings = AppSettings()
            detected = detect_windows_onedrive_folders()
            if detected:
                settings.local_onedrive_dir = detected[0]
            self.save(settings)
            return settings

        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
            defaults = asdict(AppSettings())
            defaults.update({k: v for k, v in raw.items() if k in defaults})
            settings = AppSettings(**defaults)
            if not settings.local_onedrive_dir:
                detected = detect_windows_onedrive_folders()
                if detected:
                    settings.local_onedrive_dir = detected[0]
            return settings
        except Exception:
            return AppSettings()

    def save(self, settings: AppSettings) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(
            json.dumps(asdict(settings), ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
