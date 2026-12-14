@echo off
setlocal
cd /d "%~dp0\.."
where node >nul 2>nul || (echo Node.js 24+ is required.& exit /b 1)
where npm >nul 2>nul || (echo npm 12+ is required.& exit /b 1)
for /f "tokens=1 delims=." %%n in ('npm --version') do set NPM_MAJOR=%%n
if %NPM_MAJOR% LSS 12 (echo Capacitor 9 requires npm 12+. Current: & npm --version & exit /b 1)
for /f "tokens=1 delims=v." %%v in ('node -p "process.versions.node"') do set NODE_MAJOR=%%v
if %NODE_MAJOR% LSS 24 (echo Capacitor 9 requires Node.js 24+. Current: & node --version & exit /b 1)
if "%ANDROID_HOME%"=="" if "%ANDROID_SDK_ROOT%"=="" (echo Set ANDROID_HOME or ANDROID_SDK_ROOT after installing Android SDK 37.& exit /b 2)
call npm install || exit /b 1
call npm install-scripts approve esbuild || exit /b 1
call npm install-scripts approve @tailwindcss/oxide || exit /b 1
call npm rebuild esbuild @tailwindcss/oxide || exit /b 1
call npm ls --depth=0 || exit /b 1
call npm run build || exit /b 1
call npx cap sync android || exit /b 1
cd android
call gradlew.bat assembleDebug || exit /b 1
cd ..
if not exist release mkdir release
copy /Y android\app\build\outputs\apk\debug\app-debug.apk release\LE_DUONG_TREKKING_3.1.1-debug.apk >nul
echo APK created: release\LE_DUONG_TREKKING_3.1.1-debug.apk
endlocal
