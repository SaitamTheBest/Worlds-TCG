# Diagnostic HTTPS depuis un poste Windows, à lancer sur un réseau qui fonctionne puis sur le réseau fautif.
#   powershell -ExecutionPolicy Bypass -File check-https.ps1 -Domain worlds-tcg.com
# Lecture seule : ne change aucun réglage et n'envoie ni cookie ni identifiant.
param(
    [ValidatePattern('^[A-Za-z0-9.-]+$')][string]$Domain = 'worlds-tcg.com',
    [string]$ExpectedIssuer = "Let's Encrypt",
    [string]$OutFile = "diagnostic-https-$(Get-Date -Format yyyyMMdd-HHmmss).txt"
)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$report = New-Object System.Collections.Generic.List[string]
function Add-Line([string]$text) { $report.Add($text); Write-Host $text }

Add-Line "Diagnostic HTTPS de $Domain - $(Get-Date -Format o)"

# 1. Proxy appliqué par Windows (celui qu'utilisent Chrome et Edge par défaut)
$target = [Uri]"https://$Domain/"
$proxy = [Net.WebRequest]::GetSystemWebProxy().GetProxy($target)
$viaProxy = $proxy.Host -ne $Domain
Add-Line ("Proxy système : " + $(if ($viaProxy) { "$($proxy.Host):$($proxy.Port)" } else { 'aucun (accès direct)' }))

# 2. DNS du réseau comparé à un DNS public interrogé en HTTPS
$local = @(); $public = @()
try { $local = @(Resolve-DnsName $Domain -Type A | Where-Object { $_.IPAddress } | ForEach-Object { $_.IPAddress }) } catch { Add-Line "DNS du réseau : échec ($($_.Exception.Message))" }
try { $public = @((Invoke-RestMethod "https://dns.google/resolve?name=$Domain&type=A" -TimeoutSec 15).Answer | Where-Object { $_.type -eq 1 } | ForEach-Object { $_.data }) } catch { Add-Line "DNS public (HTTPS) : injoignable depuis ce réseau" }
Add-Line "DNS du réseau : $($local -join ', ')"
Add-Line "DNS public    : $($public -join ', ')"
$dnsDiffers = $public.Count -gt 0 -and (@($local | Where-Object { $public -contains $_ }).Count -eq 0)

# 3. TCP direct
function Test-Port([int]$port) {
    $client = New-Object Net.Sockets.TcpClient
    try { return $client.ConnectAsync($Domain, $port).Wait(6000) -and $client.Connected } catch { return $false } finally { $client.Close() }
}
$tcp80 = Test-Port 80; $tcp443 = Test-Port 443
Add-Line "TCP 80 direct : $tcp80 ; TCP 443 direct : $tcp443"

# 4. Certificat reçu en direct. Le rappel accepte tout UNIQUEMENT pour lire un certificat refusé :
#    aucune donnée n'est envoyée sur cette connexion, et le résultat de la validation est rapporté.
$directIssuer = $null; $directErrors = $null
if ($tcp443) {
    $client = New-Object Net.Sockets.TcpClient
    try {
        $client.ReceiveTimeout = 8000; $client.SendTimeout = 8000
        $client.Connect($Domain, 443)
        $script:seen = @{}
        $callback = [Net.Security.RemoteCertificateValidationCallback] {
            param($s, $certificate, $chain, $errors)
            $script:seen.Certificate = New-Object Security.Cryptography.X509Certificates.X509Certificate2($certificate)
            $script:seen.Chain = @($chain.ChainElements | ForEach-Object { $_.Certificate.Subject })
            $script:seen.Errors = $errors
            return $true
        }
        $ssl = New-Object Net.Security.SslStream($client.GetStream(), $false, $callback)
        $ssl.AuthenticateAsClient($Domain, $null, [Security.Authentication.SslProtocols]::Tls12, $false)
        $directIssuer = $script:seen.Certificate.Issuer
        $directErrors = [string]$script:seen.Errors
        Add-Line "Certificat : $($script:seen.Certificate.Subject)"
        Add-Line "Émetteur   : $directIssuer"
        Add-Line "Expire le  : $($script:seen.Certificate.NotAfter)"
        Add-Line "Chaîne     : $($script:seen.Chain -join ' <- ')"
        Add-Line "Validation Windows : $directErrors"
        $ssl.Dispose()
    } catch { Add-Line "TLS direct : échec ($($_.Exception.GetBaseException().Message))" } finally { $client.Close() }
}

# 5. Requêtes comme le navigateur (proxy système, validation normale)
function Get-Url([string]$url) {
    $request = [Net.HttpWebRequest]::Create($url)
    $request.AllowAutoRedirect = $false; $request.Timeout = 15000; $request.Method = 'GET'
    try { $response = $request.GetResponse() }
    catch [Net.WebException] {
        if (-not $_.Exception.Response) { return [pscustomobject]@{ Status = 0; Error = "$($_.Exception.Status) : $($_.Exception.GetBaseException().Message)"; Location = ''; Server = ''; Issuer = ''; Title = '' } }
        $response = $_.Exception.Response
    }
    $body = (New-Object IO.StreamReader($response.GetResponseStream())).ReadToEnd()
    $result = [pscustomobject]@{
        Status = [int]$response.StatusCode; Error = ''; Location = [string]$response.Headers['Location']
        Server = "$($response.Headers['Server']) $($response.Headers['Via'])".Trim()
        Issuer = $(if ($request.ServicePoint.Certificate -and $url.StartsWith('https')) { $request.ServicePoint.Certificate.Issuer } else { '' })
        Title = [regex]::Match($body, '(?is)<title>(.*?)</title>').Groups[1].Value.Trim()
    }
    $response.Close()
    return $result
}
$https = Get-Url "https://$Domain/health"
$http = Get-Url "http://$Domain/"
Add-Line "HTTPS /health : statut=$($https.Status) serveur='$($https.Server)' $($https.Error)"
if ($https.Issuer) { Add-Line "HTTPS émetteur vu : $($https.Issuer)" }
Add-Line "HTTP  /       : statut=$($http.Status) vers='$($http.Location -replace '\?.*','')' serveur='$($http.Server)' titre='$($http.Title)' $($http.Error)"

# 6. Conclusion
$issuer = $(if ($https.Issuer) { $https.Issuer } else { $directIssuer })
$verdict = if ($dnsDiffers -or ($local.Count -eq 0 -and -not $viaProxy)) {
    'DNS : ce réseau ne donne pas la bonne adresse (filtrage DNS probable). À signaler à l''administrateur réseau.'
} elseif ($issuer -and $issuer -notlike "*$ExpectedIssuer*") {
    "CERTIFICAT : émis par '$issuer' au lieu de $ExpectedIssuer. Le réseau intercepte la connexion (inspection TLS ou page de blocage)."
} elseif ($https.Status -eq 200) {
    'HTTPS fonctionne depuis ce poste. Si le navigateur avertit quand même, comparer avec ses réglages (proxy, extensions).'
} elseif (-not $tcp443 -and -not $viaProxy) {
    'TCP : le port 443 de ce serveur est injoignable (pare-feu ou filtrage du réseau).'
} elseif ($https.Status -eq 0) {
    'TLS : connexion TCP possible mais HTTPS échoue (filtrage par nom de domaine, proxy ou inspection). Voir le détail ci-dessus.'
} else {
    "FILTRAGE ou APPLICATION : HTTPS répond $($https.Status). Un serveur 'Caddy' désigne le site, un autre désigne le réseau."
}
Add-Line "CONCLUSION : $verdict"
$report | Set-Content -Path $OutFile -Encoding UTF8
Write-Host "Rapport enregistré : $OutFile"
