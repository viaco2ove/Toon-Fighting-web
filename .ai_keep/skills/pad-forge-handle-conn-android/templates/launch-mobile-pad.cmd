@echo off
chcp 65001 >nul
title 手机手柄（USB 转发 + 虚拟手柄）
cd /d "%~dp0"

set "ADB=%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe"
if not exist "%ADB%" (
  for %%i in (adb.exe) do if not "%%~$PATH:i"=="" set "ADB=%%~$PATH:i"
)
if not exist "%ADB%" (
  echo 未找到 adb.exe，请先安装 Android SDK Platform-Tools 或把 adb 加入 PATH。
  pause
  exit /b 1
)

echo [1/3] 启动 PC 端服务（会请求一次管理员权限）……
start "" pwsh -NoProfile -ExecutionPolicy Bypass -File "%~dp0pad-web-server.ps1"
timeout /t 8 /nobreak >nul

echo [2/3] 建立 USB 端口转发 8765 …
"%ADB%" reverse tcp:8765 tcp:8765
if errorlevel 1 (
  echo 转发失败。请确认手机已用 USB 连接并开启「USB 调试」。
  "%ADB%" devices
  pause
  exit /b 1
)

echo [3/3] 在手机上打开发手柄页面 …
"%ADB%" shell am start -a android.intent.action.VIEW -d "http://127.0.0.1:8765/pad-handle.html"

echo.
echo 完成。手机上应该已经打开了「手机手柄」页面。
echo 页面状态栏变绿（已连接）后就能操作了。
echo 停止服务：关闭服务端的 PowerShell 窗口，或删除 %TEMP%\padweb.stop 文件。
echo.
pause