@echo off
cd /d "%~dp0"
set DREAMS_TEST_MODE=0
set DREAMS_WORLD=event
echo Dreams: http://127.0.0.1:4317
echo Keep this window open while drawing.
node server.mjs
pause
