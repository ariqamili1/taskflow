# Seat-limit race test: 1 free seat, 4 users accept at the same time.
# Expected: exactly one 201, the rest 409.
$base = "http://localhost:8080"
$json = "application/json"
$stamp = Get-Date -Format "HHmmss"

function Register-And-Login($email) {
    $body = @{ email = $email; password = "Password123"; name = $email.Split("@")[0] } | ConvertTo-Json
    Invoke-RestMethod -Method Post -Uri "$base/auth/register" -ContentType $json -Body $body | Out-Null
    $login = Invoke-RestMethod -Method Post -Uri "$base/auth/login" -ContentType $json -Body (@{ email = $email; password = "Password123" } | ConvertTo-Json)
    return @{ Authorization = "Bearer $($login.token)" }
}

# Owner and a fresh workspace
$ownerH = Register-And-Login "owner$stamp@race.test"
$ws = Invoke-RestMethod -Method Post -Uri "$base/workspaces" -Headers $ownerH -ContentType $json -Body '{"name":"Race test"}'

# Fill 3 more seats so that 4 of 5 are used (owner + 3 members)
foreach ($i in 1..3) {
    $email = "filler$i-$stamp@race.test"
    $h = Register-And-Login $email
    Invoke-RestMethod -Method Post -Uri "$base/workspaces/$($ws.id)/invitations" -Headers $ownerH -ContentType $json -Body (@{ email = $email } | ConvertTo-Json) | Out-Null
    $inv = Invoke-RestMethod -Uri "$base/invitations" -Headers $h
    Invoke-RestMethod -Method Post -Uri "$base/invitations/$($inv[0].id)/accept" -Headers $h | Out-Null
}

# Four racers, each with a pending invitation, but only one seat is left
$racers = @()
foreach ($i in 1..4) {
    $email = "racer$i-$stamp@race.test"
    $h = Register-And-Login $email
    Invoke-RestMethod -Method Post -Uri "$base/workspaces/$($ws.id)/invitations" -Headers $ownerH -ContentType $json -Body (@{ email = $email } | ConvertTo-Json) | Out-Null
    $inv = Invoke-RestMethod -Uri "$base/invitations" -Headers $h
    $racers += @{ Headers = $h; InvitationId = $inv[0].id }
}

Write-Host "Seats used before the race: 4 of 5. Starting 4 simultaneous accepts..."

$jobs = $racers | ForEach-Object {
    Start-Job -ArgumentList $base, $_.Headers.Authorization, $_.InvitationId -ScriptBlock {
        param($base, $auth, $id)
        try {
            Invoke-RestMethod -Method Post -Uri "$base/invitations/$id/accept" -Headers @{ Authorization = $auth } | Out-Null
            return 201
        } catch {
            return $_.Exception.Response.StatusCode.value__
        }
    }
}

$results = $jobs | Wait-Job | Receive-Job
$jobs | Remove-Job

Write-Host "Results: $($results -join ', ')"
$members = Invoke-RestMethod -Uri "$base/workspaces/$($ws.id)/members" -Headers $ownerH
Write-Host "Seats used after the race: $($members.used) of $($members.seatLimit)"
if ($members.used -eq 5 -and (($results | Where-Object { $_ -eq 201 }).Count -eq 1)) {
    Write-Host "PASS: exactly one user got the last seat." -ForegroundColor Green
} else {
    Write-Host "FAIL: the seat limit was not enforced correctly." -ForegroundColor Red
}