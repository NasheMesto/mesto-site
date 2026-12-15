@echo off
cd /d "%~dp0"
set DREAMS_TEST_MODE=1
set DREAMS_WORLD=sandbox
echo Dreams TEST: http://127.0.0.1:4317
echo No waiting between attempts. Keep this window open.
node server.mjs
pause
