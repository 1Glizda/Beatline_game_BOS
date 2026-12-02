$ErrorActionPreference = "Stop"

try {
    Add-Type -AssemblyName PresentationFramework
    Add-Type -AssemblyName PresentationCore
    Add-Type -AssemblyName WindowsBase
    Add-Type -AssemblyName System.Windows.Forms

    # Native Win32 sleep-prevention + thread-safe child process runner
    # (Avoids PowerShell 5.1 Runspace crash when Process async events fire on ThreadPool threads)
    if (-not ("ManagedChildProcess" -as [type])) {
        Add-Type -Language CSharp @"
using System;
using System.Collections;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

public static class PowerKeepAwake {
    [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    public static extern uint SetThreadExecutionState(uint esFlags);
    public const uint ES_CONTINUOUS = 0x80000000;
    public const uint ES_SYSTEM_REQUIRED = 0x00000001;
    public const uint ES_DISPLAY_REQUIRED = 0x00000002;
}

public sealed class ManagedChildProcess {
    private readonly Process _proc;
    private readonly ConcurrentQueue<string> _lines = new ConcurrentQueue<string>();
    private readonly string _errPrefix;
    private volatile bool _exited = false;
    private volatile int _exitCode = 0;

    public ManagedChildProcess(string fileName, string arguments, string workingDir, string errPrefix, IDictionary envVars) {
        _errPrefix = errPrefix ?? "";
        var psi = new ProcessStartInfo();
        psi.FileName = fileName;
        psi.Arguments = arguments ?? "";
        if (!string.IsNullOrEmpty(workingDir)) {
            psi.WorkingDirectory = workingDir;
        }
        psi.UseShellExecute = false;
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;
        psi.CreateNoWindow = true;
        if (envVars != null) {
            foreach (DictionaryEntry entry in envVars) {
                psi.EnvironmentVariables[Convert.ToString(entry.Key)] = Convert.ToString(entry.Value);
            }
        }
        _proc = new Process();
        _proc.StartInfo = psi;
        _proc.EnableRaisingEvents = true;
        _proc.OutputDataReceived += (s, e) => {
            if (e.Data != null) _lines.Enqueue(e.Data);
        };
        _proc.ErrorDataReceived += (s, e) => {
            if (e.Data != null) _lines.Enqueue(_errPrefix + e.Data);
        };
        _proc.Exited += (s, e) => {
            try { _exitCode = _proc.ExitCode; } catch {}
            _exited = true;
        };
    }

    public void Start() {
        _proc.Start();
        _proc.BeginOutputReadLine();
        _proc.BeginErrorReadLine();
    }

    public bool IsRunning {
        get {
            try { return !_exited && !_proc.HasExited; } catch { return false; }
        }
    }

    public bool HasExited { get { return _exited; } }
    public int ExitCode { get { return _exitCode; } }

    public string[] DrainLines() {
        var list = new List<string>();
        string line;
        while (_lines.TryDequeue(out line)) {
            list.Add(line);
        }
        return list.ToArray();
    }

    public void Kill() {
        try {
            if (!_proc.HasExited) {
                _proc.Kill();
            }
        } catch {}
        _exited = true;
    }
}
"@
    }

    $ProjectDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
    $Port = 3000
    $ControlToken = [Guid]::NewGuid().ToString("N")

    $script:ServerProc = $null
    $script:NpmProc = $null
    $script:TunnelProc = $null
    $script:PublicWebUrl = $null
    $script:KeepAwakeOn = $false
    $script:ControlWindowOpened = $false
    $script:PollingServer = $false
    $script:PollTries = 0

    # ============================================================================
    # Native Dark WPF Window Layout
    # ============================================================================
    [xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="BeatLine Control Tower (Windows)"
        Width="980" Height="640" MinWidth="780" MinHeight="500"
        WindowStartupLocation="CenterScreen"
        Background="#0B0E19" Foreground="#EEF2FF">
  <Window.Resources>
    <Style TargetType="Button">
      <Setter Property="Background" Value="#1E2642"/>
      <Setter Property="Foreground" Value="#EEF2FF"/>
      <Setter Property="BorderBrush" Value="#384878"/>
      <Setter Property="BorderThickness" Value="1"/>
      <Setter Property="Padding" Value="12,7"/>
      <Setter Property="Margin" Value="0,0,8,0"/>
      <Setter Property="FontWeight" Value="SemiBold"/>
      <Setter Property="FontSize" Value="12"/>
      <Setter Property="Cursor" Value="Hand"/>
    </Style>
  </Window.Resources>
  <Grid Margin="14">
    <Grid.RowDefinitions>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="*"/>
    </Grid.RowDefinitions>

    <!-- Header Status Bar -->
    <Border Grid.Row="0" Background="#13192E" BorderBrush="#28355E" BorderThickness="1" CornerRadius="10" Padding="14,10" Margin="0,0,0,10">
      <DockPanel>
        <StackPanel Orientation="Horizontal" VerticalAlignment="Center" DockPanel.Dock="Left">
          <Ellipse x:Name="StatusDot" Width="12" Height="12" Fill="#FFD166" Margin="0,0,10,0"/>
          <TextBlock x:Name="StatusText" Text="Starting BeatLine Server..." FontSize="14" FontWeight="Bold" VerticalAlignment="Center"/>
        </StackPanel>
        <TextBlock x:Name="UrlText" Text="http://localhost:3000" Foreground="#00F5D4" FontWeight="Bold" FontSize="13" VerticalAlignment="Center" HorizontalAlignment="Right" DockPanel.Dock="Right"/>
      </DockPanel>
    </Border>

    <!-- Primary Toolbar -->
    <WrapPanel Grid.Row="1" Margin="0,0,0,10">
      <Button x:Name="BtnServerToggle" Content="Stop Server"/>
      <Button x:Name="BtnRestart" Content="Restart"/>
      <Button x:Name="BtnWebDeploy" Content="Go Live (Web)" Background="#2C1D42" BorderBrush="#FF2E93" Foreground="#FF8DC4"/>
      <Button x:Name="BtnOpenControl" Content="Open Control Tower" Background="#00C9A7" Foreground="#060914" BorderBrush="#00F5D4"/>
      <Button x:Name="BtnOpenLeaderboard" Content="Open Leaderboard" Background="#1C3A5E" BorderBrush="#38B6FF"/>
      <Button x:Name="BtnOpenPlayer" Content="Player View"/>
      <Button x:Name="BtnKeepAwake" Content="Keep Awake: OFF"/>
      <Button x:Name="BtnAssets" Content="Assets Folder"/>
    </WrapPanel>

    <!-- Quick Info Strip -->
    <Border Grid.Row="2" Background="#101526" BorderBrush="#222D52" BorderThickness="1" CornerRadius="8" Padding="10,7" Margin="0,0,0,10">
      <TextBlock Text="Tip: Click 'Open Control Tower' to edit rules, speeds, scoring, and broadcast announcements. Click 'Go Live (Web)' to expose the game over HTTPS/WSS via Cloudflare Tunnel and auto-update the QR code."
                 Foreground="#8B98BE" FontSize="12" TextWrapping="Wrap"/>
    </Border>

    <!-- Live Server & Web Tunnel Console -->
    <Border Grid.Row="3" Background="#070912" BorderBrush="#222D52" BorderThickness="1" CornerRadius="10" Padding="8">
      <TextBox x:Name="LogBox"
               Background="Transparent" Foreground="#A8F0C6" BorderThickness="0"
               FontFamily="Consolas" FontSize="12"
               IsReadOnly="True" TextWrapping="Wrap"
               VerticalScrollBarVisibility="Auto"/>
    </Border>
  </Grid>
</Window>
"@

    $reader = New-Object System.Xml.XmlNodeReader $xaml
    $Window = [Windows.Markup.XamlReader]::Load($reader)

    $StatusDot          = $Window.FindName("StatusDot")
    $StatusText         = $Window.FindName("StatusText")
    $UrlText            = $Window.FindName("UrlText")
    $BtnServerToggle    = $Window.FindName("BtnServerToggle")
    $BtnRestart         = $Window.FindName("BtnRestart")
    $BtnWebDeploy       = $Window.FindName("BtnWebDeploy")
    $BtnOpenControl     = $Window.FindName("BtnOpenControl")
    $BtnOpenLeaderboard = $Window.FindName("BtnOpenLeaderboard")
    $BtnOpenPlayer      = $Window.FindName("BtnOpenPlayer")
    $BtnKeepAwake       = $Window.FindName("BtnKeepAwake")
    $BtnAssets          = $Window.FindName("BtnAssets")
    $LogBox             = $Window.FindName("LogBox")

    function Append-Log([string]$line) {
        if (-not $line) { return }
        $LogBox.AppendText($line + "`r`n")
        if ($LogBox.Text.Length -gt 40000) {
            $LogBox.Text = $LogBox.Text.Substring($LogBox.Text.Length - 30000)
        }
        $LogBox.ScrollToEnd()
    }

    function Set-Status([string]$colorHex, [string]$text) {
        $brush = (New-Object System.Windows.Media.BrushConverter).ConvertFromString($colorHex)
        $StatusDot.Fill = $brush
        $StatusText.Text = $text
    }

    function Resolve-Exe([string]$name, [string[]]$extraPaths) {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue
        if ($cmd -and $cmd.Source) { return $cmd.Source }
        foreach ($p in $extraPaths) {
            if ($p -and (Test-Path $p)) { return $p }
        }
        return $null
    }

    function Open-DesktopAppUrl([string]$url) {
        $edgePaths = @(
            "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
            "${env:ProgramFiles}\Microsoft\Edge\Application\msedge.exe"
        )
        $edge = $edgePaths | Where-Object { Test-Path $_ } | Select-Object -First 1
        if ($edge) {
            Start-Process $edge -ArgumentList "--app=$url"
        } else {
            Start-Process $url
        }
    }

    function Notify-ServerPublicUrl([string]$publicUrl) {
        try {
            $headers = @{ "x-control-token" = $ControlToken }
            $body = @{ action = "set_public_url"; url = $publicUrl } | ConvertTo-Json -Compress
            Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/host/cmd" -Method Post -Headers $headers -ContentType "application/json" -Body $body -TimeoutSec 3 | Out-Null
        } catch {}
    }

    function Stop-WebTunnel([bool]$notifyServer) {
        if ($script:TunnelProc) {
            $script:TunnelProc.Kill()
            $script:TunnelProc = $null
        }
        $script:PublicWebUrl = $null
        $BtnWebDeploy.Content = "Go Live (Web)"
        $UrlText.Text = "http://localhost:$Port"
        if ($notifyServer) {
            Notify-ServerPublicUrl ""
            Append-Log "[Web Deploy] Public web tunnel stopped. Reverted to LAN IP."
            if ($script:ServerProc -and $script:ServerProc.IsRunning) {
                Set-Status "#38EF7D" "ONLINE - Port $Port"
            }
        }
    }

    function Stop-NodeServer {
        $script:PollingServer = $false
        if ($script:NpmProc) {
            $script:NpmProc.Kill()
            $script:NpmProc = $null
        }
        if ($script:ServerProc) {
            $script:ServerProc.Kill()
            $script:ServerProc = $null
        }
        Set-Status "#FF3B5C" "Server Stopped"
        $BtnServerToggle.Content = "Start Server"
    }

    function Start-NodeServer {
        if ($script:ServerProc -and $script:ServerProc.IsRunning) { return }
        if ($script:NpmProc -and $script:NpmProc.IsRunning) { return }

        $nodeExe = Resolve-Exe "node" @(
            "${env:ProgramFiles}\nodejs\node.exe",
            "${env:ProgramFiles(x86)}\nodejs\node.exe"
        )
        if (-not $nodeExe) {
            Set-Status "#FF3B5C" "Node.js Not Found"
            Append-Log "[Error] Node.js is not installed. Install Node.js v20+ from https://nodejs.org and click Start Server."
            $BtnServerToggle.Content = "Start Server"
            return
        }

        # Auto-install dependencies if node_modules is missing (e.g. fresh git clone)
        $expressDir = Join-Path $ProjectDir "node_modules\express"
        $wsDir = Join-Path $ProjectDir "node_modules\ws"
        if (-not ((Test-Path $expressDir) -and (Test-Path $wsDir))) {
            $nodeDir = Split-Path $nodeExe -Parent
            $npmCmd = Resolve-Exe "npm.cmd" @(
                (Join-Path $nodeDir "npm.cmd"),
                "${env:ProgramFiles}\nodejs\npm.cmd",
                "${env:ProgramFiles(x86)}\nodejs\npm.cmd"
            )
            if (-not $npmCmd) {
                Set-Status "#FF3B5C" "Dependencies Missing"
                Append-Log "[Error] node_modules not found and npm.cmd could not be located. Run 'npm install' in $ProjectDir."
                $BtnServerToggle.Content = "Start Server"
                return
            }
            try {
                Append-Log "[Control Tower] First run detected: installing dependencies (npm install)..."
                Set-Status "#FFD166" "Installing dependencies..."
                $BtnServerToggle.Content = "Stop Server"
                $script:NpmProc = New-Object ManagedChildProcess("cmd.exe", "/c `"`"$npmCmd`" install`"", $ProjectDir, "", $null)
                $script:NpmProc.Start()
            } catch {
                Append-Log "[Error] Failed to run npm install: $($_.Exception.Message)"
                Set-Status "#FF3B5C" "Install Failed"
                $BtnServerToggle.Content = "Start Server"
            }
            return
        }

        try {
            $envMap = @{
                "PORT" = "$Port"
                "CONTROL_TOKEN" = $ControlToken
            }
            Append-Log "[Control Tower] Launching $nodeExe server.js..."
            $proc = New-Object ManagedChildProcess($nodeExe, "`"$ProjectDir\server.js`"", $ProjectDir, "[stderr] ", $envMap)
            $proc.Start()
            $script:ServerProc = $proc
            $script:PollingServer = $true
            $script:PollTries = 0
            Set-Status "#FFD166" "Starting on :$Port..."
            $BtnServerToggle.Content = "Stop Server"
        } catch {
            Append-Log "[Error] Failed to launch Node server: $($_.Exception.Message)"
            Set-Status "#FF3B5C" "Launch Failed"
            $BtnServerToggle.Content = "Start Server"
        }
    }

    function Start-WebTunnel {
        if (-not $script:ServerProc -or -not $script:ServerProc.IsRunning) {
            Append-Log "[Web Deploy] Start the server first before going live."
            return
        }
        $cfExe = Resolve-Exe "cloudflared" @(
            "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe",
            "${env:ProgramFiles}\cloudflared\cloudflared.exe",
            "${env:LOCALAPPDATA}\Microsoft\WinGet\Links\cloudflared.exe"
        )
        if (-not $cfExe) {
            $msg = "Cloudflare Tunnel (cloudflared) is needed for 1-click public HTTPS + WSS hosting.`r`n`r`nRun this once in PowerShell:`r`nwinget install --id Cloudflare.cloudflared`r`n`r`nClick OK to copy the install command."
            $res = [System.Windows.MessageBox]::Show($msg, "Install cloudflared", "OKCancel", "Information")
            if ($res -eq "OK") {
                [System.Windows.Clipboard]::SetText("winget install --id Cloudflare.cloudflared")
            }
            return
        }

        try {
            Append-Log "[Web Deploy] Starting Cloudflare Quick Tunnel..."
            $proc = New-Object ManagedChildProcess($cfExe, "tunnel --url http://127.0.0.1:$Port --no-autoupdate", $ProjectDir, "", $null)
            $proc.Start()
            $script:TunnelProc = $proc
            $BtnWebDeploy.Content = "Connecting..."
        } catch {
            Append-Log "[Web Deploy] Failed to start cloudflared: $($_.Exception.Message)"
        }
    }

    # ============================================================================
    # Single UI-Thread Pump Timer (drains process output & checks readiness)
    # ============================================================================
    $uiTimer = New-Object System.Windows.Threading.DispatcherTimer
    $uiTimer.Interval = [TimeSpan]::FromMilliseconds(150)
    $script:PollTickCounter = 0

    $uiTimer.Add_Tick({
        # 1. Drain npm install output
        if ($script:NpmProc) {
            foreach ($line in $script:NpmProc.DrainLines()) {
                Append-Log "[npm] $line"
            }
            if ($script:NpmProc.HasExited) {
                $code = $script:NpmProc.ExitCode
                $script:NpmProc = $null
                if ($code -eq 0) {
                    Append-Log "[Control Tower] Dependencies installed. Starting server..."
                    Start-NodeServer
                } else {
                    Append-Log "[Error] npm install failed with exit code $code."
                    Set-Status "#FF3B5C" "npm install Failed"
                    $BtnServerToggle.Content = "Start Server"
                }
            }
        }

        # 2. Drain Node server output
        if ($script:ServerProc) {
            foreach ($line in $script:ServerProc.DrainLines()) {
                Append-Log $line
            }
            if ($script:ServerProc.HasExited) {
                $code = $script:ServerProc.ExitCode
                $script:ServerProc = $null
                $script:PollingServer = $false
                Append-Log "[Control Tower] Node server exited (code $code)."
                Set-Status "#FF3B5C" "Server Stopped"
                $BtnServerToggle.Content = "Start Server"
            }
        }

        # 3. Drain Cloudflare Tunnel output
        if ($script:TunnelProc) {
            foreach ($line in $script:TunnelProc.DrainLines()) {
                Append-Log "[web] $line"
                if (-not $script:PublicWebUrl -and $line -match "(https://[a-zA-Z0-9-]+\.trycloudflare\.com)") {
                    $found = $Matches[1]
                    $script:PublicWebUrl = $found
                    Notify-ServerPublicUrl $found
                    Append-Log "[Web Deploy] PUBLIC HTTPS URL READY: $found"
                    Set-Status "#FF2E93" "LIVE WEB - $($found.Replace('https://',''))"
                    $BtnWebDeploy.Content = "Stop Web"
                    $UrlText.Text = $found
                }
            }
            if ($script:TunnelProc.HasExited) {
                $script:TunnelProc = $null
                $script:PublicWebUrl = $null
                $BtnWebDeploy.Content = "Go Live (Web)"
                Append-Log "[Web Deploy] Cloudflare tunnel exited."
            }
        }

        # 4. Poll /api/info while starting (~every 450ms)
        if ($script:PollingServer -and $script:ServerProc -and $script:ServerProc.IsRunning) {
            $script:PollTickCounter++
            if (($script:PollTickCounter % 3) -eq 0) {
                $script:PollTries++
                if ($script:PollTries -gt 35) {
                    $script:PollingServer = $false
                    Set-Status "#FF3B5C" "Server Startup Timeout"
                } else {
                    try {
                        $info = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/info" -TimeoutSec 1
                        if ($info -and $info.joinUrl) {
                            $script:PollingServer = $false
                            Set-Status "#38EF7D" "ONLINE - Port $Port"
                            $UrlText.Text = $info.joinUrl
                            if (-not $script:ControlWindowOpened) {
                                $script:ControlWindowOpened = $true
                                Open-DesktopAppUrl "http://127.0.0.1:$Port/control?token=$ControlToken"
                                $choice = [System.Windows.MessageBox]::Show(
                                    "BeatLine Server is online!`r`n`r`nClick YES to host on the PUBLIC INTERNET (Cloudflare Tunnel HTTPS/WSS).`r`nClick NO to stay on LOCAL WI-FI (LAN only).",
                                    "Choose Hosting Mode (LAN vs Internet)",
                                    "YesNo",
                                    "Question"
                                )
                                if ($choice -eq "Yes") {
                                    Start-WebTunnel
                                }
                            }
                        }
                    } catch {}
                }
            }
        }
    })

    # ============================================================================
    # Button Bindings
    # ============================================================================
    $BtnServerToggle.Add_Click({
        if (($script:ServerProc -and $script:ServerProc.IsRunning) -or ($script:NpmProc -and $script:NpmProc.IsRunning)) {
            Stop-WebTunnel $false
            Stop-NodeServer
        } else {
            Start-NodeServer
        }
    })

    $BtnRestart.Add_Click({
        Stop-WebTunnel $false
        Stop-NodeServer
        Start-NodeServer
    })

    $BtnWebDeploy.Add_Click({
        if ($script:TunnelProc -and $script:TunnelProc.IsRunning) {
            Stop-WebTunnel $true
        } else {
            Start-WebTunnel
        }
    })

    $BtnOpenControl.Add_Click({
        Open-DesktopAppUrl "http://127.0.0.1:$Port/control?token=$ControlToken"
    })

    $BtnOpenLeaderboard.Add_Click({
        $base = if ($script:PublicWebUrl) { $script:PublicWebUrl } else { "http://localhost:$Port" }
        Start-Process "$base/leaderboard"
    })

    $BtnOpenPlayer.Add_Click({
        $base = if ($script:PublicWebUrl) { $script:PublicWebUrl } else { "http://localhost:$Port" }
        Start-Process "$base/"
    })

    $BtnKeepAwake.Add_Click({
        if ($script:KeepAwakeOn) {
            [PowerKeepAwake]::SetThreadExecutionState([PowerKeepAwake]::ES_CONTINUOUS) | Out-Null
            $script:KeepAwakeOn = $false
            $BtnKeepAwake.Content = "Keep Awake: OFF"
            Append-Log "[Control Tower] Windows sleep prevention disabled."
        } else {
            [PowerKeepAwake]::SetThreadExecutionState([PowerKeepAwake]::ES_CONTINUOUS -bor [PowerKeepAwake]::ES_SYSTEM_REQUIRED -bor [PowerKeepAwake]::ES_DISPLAY_REQUIRED) | Out-Null
            $script:KeepAwakeOn = $true
            $BtnKeepAwake.Content = "Keep Awake: ON"
            Append-Log "[Control Tower] Windows sleep prevention enabled."
        }
    })

    $BtnAssets.Add_Click({
        Start-Process "explorer.exe" "`"$ProjectDir\public\assets`""
    })

    $Window.Add_Closing({
        $uiTimer.Stop()
        Stop-WebTunnel $false
        Stop-NodeServer
        if ($script:KeepAwakeOn) {
            [PowerKeepAwake]::SetThreadExecutionState([PowerKeepAwake]::ES_CONTINUOUS) | Out-Null
        }
    })

    $Window.Add_Loaded({
        $uiTimer.Start()
        Start-NodeServer
    })

    [void]$Window.ShowDialog()
} catch {
    $errText = "BeatLine Control Tower failed to start:`r`n`r`n$($_.Exception.Message)`r`n`r`n$($_.ScriptStackTrace)"
    try {
        $logPath = Join-Path $PSScriptRoot "last-error.log"
        Set-Content -Path $logPath -Value $errText -Encoding UTF8
    } catch {}
    try {
        Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
        [System.Windows.Forms.MessageBox]::Show($errText, "BeatLine Control Tower Error", "OK", "Error") | Out-Null
    } catch {
        Write-Error $errText
    }
    exit 1
}
