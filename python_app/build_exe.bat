@echo off
cd /d "%~dp0"
python -m pip install -r requirements.txt pyinstaller
python -m PyInstaller --noconfirm --clean BalaghatTracker.spec
echo.
echo Built EXE at: %cd%\dist\BalaghatTracker-PyQt6.exe
pause
