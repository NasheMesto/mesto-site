@echo off
cd /d "%~dp0"
echo Dreams: http://127.0.0.1:4317
echo Keep this window open while drawing.
node server.mjs
pause
