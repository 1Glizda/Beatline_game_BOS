Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName System.Windows.Forms

# Native Win32 sleep-prevention (Windows equivalent of macOS caffeinate)
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class PowerKeepAwake {
    [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    public static extern uint SetThreadExecutionState(uint esFlags);
    public const uint ES_CONTINUOUS = 0x80000000;
    public const uint ES_SYSTEM_REQUIRED = 0x00000001;
    public const uint ES_DISPLAY_REQUIRED = 0x00000002;
}
"@

$ProjectDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Port = 3000
$ControlToken = [Guid]::NewGuid().ToString("N")

$script:ServerProc = $null
$script:TunnelProc = $null
$script:PublicWebUrl = $null
$script:KeepAwakeOn = $false
$script:ControlWindowOpened = $false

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
    $Window.Dispatcher.Invoke([action]{
        $LogBox.AppendText($line + "`r`n")
        if ($LogBox.Text.Length -gt 40000) {
            $LogBox.Text = $LogBox.Text.Substring($LogBox.Text.Length - 30000)
        }
        $LogBox.ScrollToEnd()
    })
}

function Set-Status([string]$colorHex, [string]$text) {
    $Window.Dispatcher.Invoke([action]{
        $brush = (New-Object System.Windows.Media.BrushConverter).ConvertFromString($colorHex)
        $StatusDot.Fill = $brush
        $StatusText.Text = $text
    })
}

function Resolve-Exe([string]$name, [string[]]$extraPaths) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($p in $extraPaths) {
        if (Test-Path $p) { return $p }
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
    if ($script:TunnelProc -and -not $script:TunnelProc.HasExited) {
        try { $script:TunnelProc.Kill() } catch {}
    }
    $script:TunnelProc = $null
    $script:PublicWebUrl = $null
    $Window.Dispatcher.Invoke([action]{
        $BtnWebDeploy.Content = "Go Live (Web)"
        $UrlText.Text = "http://localhost:$Port"
    })
    if ($notifyServer) {
        Notify-ServerPublicUrl ""
        Append-Log "[Web Deploy] Public web tunnel stopped. Reverted to LAN IP."
        if ($script:ServerProc -and -not $script:ServerProc.HasExited) {
            Set-Status "#38EF7D" "ONLINE · Port $Port"
        }
    }
}

function Stop-NodeServer {
    if ($script:ServerProc -and -not $script:ServerProc.HasExited) {
        try { $script:ServerProc.Kill() } catch {}
    }
    $script:ServerProc = $null
    Set-Status "#FF3B5C" "Server Stopped"
    $Window.Dispatcher.Invoke([action]{ $BtnServerToggle.Content = "Start Server" })
}

function Start-NodeServer {
    if ($script:ServerProc -and -not $script:ServerProc.HasExited) { return }

    $nodeExe = Resolve-Exe "node" @(
        "${env:ProgramFiles}\nodejs\node.exe",
        "${env:ProgramFiles(x86)}\nodejs\node.exe"
    )
    if (-not $nodeExe) {
        Set-Status "#FF3B5C" "Node.js Not Found"
        Append-Log "[Error] Node.js is not installed. Install Node.js v20+ from nodejs.org and restart."
        return
    }

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $nodeExe
    $psi.Arguments = "`"$ProjectDir\server.js`""
    $psi.WorkingDirectory = $ProjectDir
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    $psi.EnvironmentVariables["PORT"] = "$Port"
    $psi.EnvironmentVariables["CONTROL_TOKEN"] = $ControlToken

    $proc = New-Object System.Diagnostics.Process
    $proc.StartInfo = $psi
    $proc.EnableRaisingEvents = $true

    $proc.add_OutputDataReceived({ param($s, $e) if ($e.Data) { Append-Log $e.Data } })
    $proc.add_ErrorDataReceived({ param($s, $e) if ($e.Data) { Append-Log "[stderr] $($e.Data)" } })
    $proc.add_Exited({
        Append-Log "[Control Tower] Node server exited."
        Set-Status "#FF3B5C" "Server Stopped"
        $Window.Dispatcher.Invoke([action]{ $BtnServerToggle.Content = "Start Server" })
    })

    try {
        Append-Log "[Control Tower] Launching $nodeExe server.js..."
        [void]$proc.Start()
        $proc.BeginOutputReadLine()
        $proc.BeginErrorReadLine()
        $script:ServerProc = $proc
        Set-Status "#FFD166" "Starting on :$Port..."
        $BtnServerToggle.Content = "Stop Server"

        # Poll /api/info in background until ready
        $timer = New-Object System.Windows.Threading.DispatcherTimer
        $timer.Interval = [TimeSpan]::FromMilliseconds(350)
        $script:PollTries = 0
        $timer.Add_Tick({
            $script:PollTries++
            if ($script:PollTries -gt 35) {
                $this.Stop()
                Set-Status "#FF3B5C" "Server Startup Timeout"
                return
            }
            try {
                $info = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/info" -TimeoutSec 1
                if ($info -and $info.joinUrl) {
                    $this.Stop()
                    Set-Status "#38EF7D" "ONLINE · Port $Port"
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
        })
        $timer.Start()
    } catch {
        Append-Log "[Error] Failed to launch Node server: $($_.Exception.Message)"
        Set-Status "#FF3B5C" "Launch Failed"
    }
}

function Start-WebTunnel {
    if (-not $script:ServerProc -or $script:ServerProc.HasExited) {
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

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $cfExe
    $psi.Arguments = "tunnel --url http://127.0.0.1:$Port --no-autoupdate"
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true

    $proc = New-Object System.Diagnostics.Process
    $proc.StartInfo = $psi
    $proc.EnableRaisingEvents = $true

    $handleLine = {
        param($s, $e)
        if (-not $e.Data) { return }
        Append-Log "[web] $($e.Data)"
        if (-not $script:PublicWebUrl -and $e.Data -match "(https://[a-zA-Z0-9-]+\.trycloudflare\.com)") {
            $found = $Matches[1]
            $script:PublicWebUrl = $found
            Notify-ServerPublicUrl $found
            Append-Log "[Web Deploy] PUBLIC HTTPS URL READY: $found"
            Set-Status "#FF2E93" "LIVE WEB · $($found.Replace('https://',''))"
            $Window.Dispatcher.Invoke([action]{
                $BtnWebDeploy.Content = "Stop Web"
                $UrlText.Text = $found
            })
        }
    }

    $proc.add_OutputDataReceived($handleLine)
    $proc.add_ErrorDataReceived($handleLine)
    $proc.add_Exited({
        $script:TunnelProc = $null
        $script:PublicWebUrl = $null
        $Window.Dispatcher.Invoke([action]{ $BtnWebDeploy.Content = "Go Live (Web)" })
    })

    try {
        Append-Log "[Web Deploy] Starting Cloudflare Quick Tunnel..."
        [void]$proc.Start()
        $proc.BeginOutputReadLine()
        $proc.BeginErrorReadLine()
        $script:TunnelProc = $proc
        $BtnWebDeploy.Content = "Connecting..."
    } catch {
        Append-Log "[Web Deploy] Failed to start cloudflared: $($_.Exception.Message)"
    }
}

# ============================================================================
# Button Bindings
# ============================================================================
$BtnServerToggle.Add_Click({
    if ($script:ServerProc -and -not $script:ServerProc.HasExited) {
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
    if ($script:TunnelProc -and -not $script:TunnelProc.HasExited) {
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
    Stop-WebTunnel $false
    Stop-NodeServer
    if ($script:KeepAwakeOn) {
        [PowerKeepAwake]::SetThreadExecutionState([PowerKeepAwake]::ES_CONTINUOUS) | Out-Null
    }
})

$Window.Add_Loaded({
    Start-NodeServer
})

[void]$Window.ShowDialog()
