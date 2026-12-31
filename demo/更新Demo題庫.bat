@echo off
chcp 65001 >nul
echo ============================================
echo   做完先玩 / DoFirst — 題庫與語言包一鍵同步
echo ============================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sync_data_bundle.ps1"
echo.
echo 完成！而家重新整理瀏覽器入面嘅 demo\index.html 就會見到最新改動。
echo.
pause
