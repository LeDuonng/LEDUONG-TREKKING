@echo off
setlocal
cd /d "%~dp0\.."
if "%LDT_KEYSTORE_PATH%"=="" (echo Set LDT_KEYSTORE_PATH.& exit /b 3)
if "%LDT_KEYSTORE_PASSWORD%"=="" (echo Set LDT_KEYSTORE_PASSWORD.& exit /b 3)
if "%LDT_KEY_ALIAS%"=="" (echo Set LDT_KEY_ALIAS.& exit /b 3)
if "%LDT_KEY_PASSWORD%"=="" (echo Set LDT_KEY_PASSWORD.& exit /b 3)
if not exist "%LDT_KEYSTORE_PATH%" (echo Keystore not found.& exit /b 4)
if "%ANDROID_HOME%"=="" if "%ANDROID_SDK_ROOT%"=="" (echo Set ANDROID_HOME or ANDROID_SDK_ROOT.& exit /b 2)
for /f "tokens=1 delims=v." %%v in ('node -p "process.versions.node"') do set NODE_MAJOR=%%v
if %NODE_MAJOR% LSS 24 (echo Node.js 24+ required.& exit /b 1)
for /f "tokens=1 delims=." %%n in ('npm --version') do set NPM_MAJOR=%%n
if %NPM_MAJOR% LSS 12 (echo npm 12+ required.& exit /b 1)
call npm install || exit /b 1
call npm install-scripts approve esbuild || exit /b 1
call npm install-scripts approve @tailwindcss/oxide || exit /b 1
call npm rebuild esbuild @tailwindcss/oxide || exit /b 1
call npm ls --depth=0 || exit /b 1
call npm run build || exit /b 1
call npx cap sync android || exit /b 1
cd android
call gradlew.bat assembleRelease || exit /b 1
cd ..
if not exist release mkdir release
copy /Y android\app\build\outputs\apk\release\app-release.apk release\LE_DUONG_TREKKING_3.1.1-release.apk >nul
echo Signed APK created in release\
endlocal
