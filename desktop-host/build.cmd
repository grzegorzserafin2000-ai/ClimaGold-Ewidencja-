@echo off
cd /d "%~dp0"
py -3.12 -m venv .venv || exit /b 1
call .venv\Scripts\activate.bat
python -m pip install pywebview==5.4 pyinstaller==6.12.0 || exit /b 1
python -m PyInstaller --noconfirm --clean --onefile --windowed --name ClimaGold --version-file version_info.txt --collect-all webview --hidden-import=webview.platforms.edgechromium launcher.py || exit /b 1
echo Gotowe: dist\ClimaGold.exe
