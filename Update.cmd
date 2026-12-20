@echo off
setlocal
cd /d "%~dp0"
echo Smart Arm Robot - Publish dashboard to smart-arm-robot-5116b
echo Using existing Firebase CLI login for smartarmrobot1@gmail.com.
where npx.cmd >nul 2>&1
if errorlevel 1 goto portable
node -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)"
if not errorlevel 1 goto publish
:portable
echo Getting portable Node.js LTS from nodejs.org for this folder...
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $base='https://nodejs.org/dist/latest-v22.x/'; $list=(Invoke-WebRequest -UseBasicParsing ($base+'SHASUMS256.txt')).Content; if ($list -is [byte[]]) {$list=[Text.Encoding]::UTF8.GetString($list)}; $m=[regex]::Match($list,'(?m)^([a-f0-9]{64})\s+(node-v22\.\d+\.\d+-win-x64\.zip)'); if(!$m.Success){throw 'Node checksum missing'}; $file=$m.Groups[2].Value; Invoke-WebRequest -UseBasicParsing ($base+$file) -OutFile $file; if((Get-FileHash $file).Hash -ne $m.Groups[1].Value){throw 'Checksum mismatch'}; Expand-Archive $file -DestinationPath .runtime -Force"
if errorlevel 1 goto fail
for /d %%D in (".runtime\node-v22*") do set "PATH=%%~fD;%PATH%"
:publish
call npx.cmd --yes firebase-tools@14 deploy --only hosting --project smart-arm-robot-5116b --account smartarmrobot1@gmail.com
if errorlevel 1 goto fail
echo Dashboard published.
start "" "https://smart-arm-robot-5116b.web.app"
pause
exit /b 0
:fail
echo Deployment could not finish. If signed out, run npx.cmd --yes firebase-tools@14 login:add in this folder. Share the error text without passwords or codes.
pause
exit /b 1
