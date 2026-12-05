# Run in its own PowerShell terminal. The session cookie stays in this process.
$ErrorActionPreference = 'Stop'
$base = 'http://127.0.0.1:8787/api'
$web = New-Object Microsoft.PowerShell.Commands.WebRequestSession
function Call-SmsApi($Method, $Path, $Payload = $null, $ExtraHeaders = @{}) {
    $headers = @{'x-smartsms-client'='cli'}
    foreach ($key in $ExtraHeaders.Keys) { $headers[$key] = $ExtraHeaders[$key] }
    $params = @{Method=$Method;Uri="$base/$Path";WebSession=$web;Headers=$headers;ErrorAction='Stop'}
    if ($null -ne $Payload) {
        $params.ContentType = 'application/json'
        $params.Body = [Text.Encoding]::UTF8.GetBytes(($Payload | ConvertTo-Json -Compress))
    }
    Invoke-RestMethod @params
}
$mode = Read-Host 'Choose register (new account) or login (existing account)'
$email = Read-Host 'Email'
$secure = Read-Host 'Password (12 or more characters for registration)' -AsSecureString
$credential = New-Object System.Management.Automation.PSCredential($email,$secure)
$login = @{email=$email;password=$credential.GetNetworkCredential().Password}
try {
    if ($mode -eq 'register') { Call-SmsApi POST 'auth/register' $login | Out-Null }
    Call-SmsApi POST 'auth/login' $login | Out-Null
} finally { $login.Clear(); Remove-Variable credential,secure }
try {
    do {
        $choice = Read-Host 'Choose pair, devices, revoke, send, history, inbox, or exit'
        try {
            switch ($choice) {
                'pair' {
                    $pair = Call-SmsApi POST 'devices/pairing' @{label='OPPO F25 Pro 5G'}
                    Write-Host "In the Android app enter http://127.0.0.1:8787 and pairing code $($pair.code)"
                    Write-Host 'Code expires in 5 minutes.'
                }
                'devices' { (Call-SmsApi GET 'devices').items | Format-Table name,id,online,enabled,sim_ready,battery }
                'revoke' {
                    (Call-SmsApi GET 'devices').items | Format-Table name,id,revoked_at
                    $deviceId = Read-Host 'Device ID to revoke'
                    $deviceGuid = [guid]::Empty
                    if ([guid]::TryParse($deviceId,[ref]$deviceGuid) -and
                        (Read-Host "Revoke $deviceGuid? Type REVOKE") -ceq 'REVOKE') {
                        Call-SmsApi DELETE "devices/$deviceGuid" | Out-Null
                        Write-Host 'Device credential revoked.'
                    }
                }
                'send' {
                    $number = Read-Host 'Your own or consenting recipient number with country code'
                    $message = Read-Host 'SMS text'
                    if ((Read-Host "Queue a REAL carrier SMS to $number now? Type SEND") -ceq 'SEND') {
                        $idem = [guid]::NewGuid().ToString()
                        Call-SmsApi POST 'messages' @{recipient=$number;body=$message} @{'Idempotency-Key'=$idem} | Format-List id,state
                    }
                }
                'history' { (Call-SmsApi GET 'messages').items | Format-Table id,recipient,state,attempts }
                'inbox' { (Call-SmsApi GET 'inbox').items | Format-Table sender,body,received_at }
            }
        } catch { Write-Warning $_.Exception.Message }
    } until ($choice -eq 'exit')
} finally { Call-SmsApi POST 'auth/logout' | Out-Null }
