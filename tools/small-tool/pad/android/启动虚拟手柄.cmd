@echo off
chcp 65001 >nul
title 虚拟手柄（键盘模拟）
cd /d "%~dp0"
echo 正在启动虚拟手柄桥接，会请求一次管理员权限……
pwsh -NoProfile -ExecutionPolicy Bypass -File "%~dp0virt-pad-bridge.ps1"
if errorlevel 1 (
  echo.
  echo 启动失败，请查看 virtpad.log
  pause
)