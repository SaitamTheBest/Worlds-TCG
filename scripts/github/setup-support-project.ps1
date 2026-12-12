<#
.SYNOPSIS  Configure labels et GitHub Project (V2) pour le centre de support. Idempotent.
.PARAMETER DryRun   Affiche ce qui serait fait sans rien modifier.
.PARAMETER Owner/Repo  Détectés depuis le remote origin si omis.
.NOTES     Prérequis : gh installé, `gh auth login`, puis `gh auth refresh -s project`.
           Ne supprime rien. Les VUES du Project ne sont pas créables par l'API : voir docs/support/github-project.md.
#>
param([switch]$DryRun, [string]$Owner, [string]$Repo, [string]$ProjectTitle = 'TCG — Development & Support')
$ErrorActionPreference = 'Stop'
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw 'GitHub CLI (gh) introuvable. Installez-le : https://cli.github.com' }
gh auth status | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Non authentifié : exécutez gh auth login' }

if (-not $Owner -or -not $Repo) {
  $remote = git remote get-url origin
  if ($remote -notmatch 'github\.com[:/]([^/]+)/([^/.]+)') { throw "Remote GitHub non détecté : $remote" }
  $Owner = $Matches[1]; $Repo = $Matches[2]
}
$ownerType = gh api "users/$Owner" --jq .type
$private = gh api "repos/$Owner/$Repo" --jq .private
Write-Host "Dépôt $Owner/$Repo ($ownerType, privé=$private)  DryRun=$DryRun"
if ($ownerType -eq 'User') { Write-Warning "Propriétaire = compte personnel : une GitHub App ne peut pas écrire dans ce Project ; prévoyez Support__GitHub__ProjectToken (voir docs/support/github-app.md)." }

function Invoke-GraphQL($query, $variables = @{}) {
  $file = New-TemporaryFile
  try {
    [IO.File]::WriteAllText($file, (@{ query = $query; variables = $variables } | ConvertTo-Json -Depth 20), (New-Object Text.UTF8Encoding $false))
    $raw = gh api graphql --input $file
    if ($LASTEXITCODE -ne 0) { throw "gh api graphql a échoué : $raw" }
    $out = $raw | ConvertFrom-Json
    if ($out.errors) { throw ($out.errors | ConvertTo-Json -Depth 5) }
    return $out.data
  } finally { Remove-Item $file -ErrorAction SilentlyContinue }
}
$report = [ordered]@{ owner = $Owner; repo = $Repo; labels = @{ created = 0; existing = 0 }; project = $null; fields = @(); skipped = @() }

# --- Labels : création si absents, jamais de suppression ni de modification des existants ---
$existing = gh label list --repo "$Owner/$Repo" --limit 500 --json name | ConvertFrom-Json | ForEach-Object { $_.name.ToLowerInvariant() }
foreach ($l in (Get-Content "$PSScriptRoot/labels.json" -Raw -Encoding utf8 | ConvertFrom-Json)) {
  if ($existing -contains $l.name.ToLowerInvariant()) { $report.labels.existing++; continue }
  Write-Host "label + $($l.name)"
  if (-not $DryRun) { gh label create $l.name --repo "$Owner/$Repo" --color $l.color --description $l.description | Out-Null }
  $report.labels.created++
}

# --- Project V2 ---
$ownerQuery = if ($ownerType -eq 'Organization') { 'organization' } else { 'user' }
$data = Invoke-GraphQL "query(`$l:String!){ $ownerQuery(login:`$l){ id projectsV2(first:50){ nodes{ id title number url } } } }" @{ l = $Owner }
$ownerId = $data.$ownerQuery.id
$project = $data.$ownerQuery.projectsV2.nodes | Where-Object { $_.title -eq $ProjectTitle } | Select-Object -First 1
$fresh = $false
if (-not $project) {
  Write-Host "project + $ProjectTitle (privé par défaut)"
  if ($DryRun) { $report.project = @{ title = $ProjectTitle; action = 'would-create' } }
  else {
    $project = (Invoke-GraphQL 'mutation($o:ID!,$t:String!){ createProjectV2(input:{ownerId:$o,title:$t}){ projectV2{ id title number url } } }' @{ o = $ownerId; t = $ProjectTitle }).createProjectV2.projectV2
    $fresh = $true
  }
}
if ($project) {
  $report.project = $project
  $repoId = (Invoke-GraphQL 'query($o:String!,$n:String!){ repository(owner:$o,name:$n){ id } }' @{ o = $Owner; n = $Repo }).repository.id
  try { Invoke-GraphQL 'mutation($p:ID!,$r:ID!){ linkProjectV2ToRepository(input:{projectId:$p,repositoryId:$r}){ repository{ id } } }' @{ p = $project.id; r = $repoId } | Out-Null }
  catch { $report.skipped += "Rattachement au dépôt : $($_.Exception.Message)" }

  $fields = (Invoke-GraphQL 'query($p:ID!){ node(id:$p){ ... on ProjectV2 { fields(first:60){ nodes{ ... on ProjectV2FieldCommon { id name } } } items(first:1){ totalCount } } } }' @{ p = $project.id }).node
  $have = $fields.fields.nodes | ForEach-Object { $_.name }
  $palette = 'GRAY','BLUE','GREEN','YELLOW','ORANGE','RED','PINK','PURPLE'
  function Opts($names) { $i = 0; @($names | ForEach-Object { @{ name = $_; color = $palette[$i++ % 8]; description = '' } }) }
  $single = [ordered]@{
    'Priority' = 'P0 — Critical','P1 — High','P2 — Medium','P3 — Low'
    'Ticket Type' = 'Bug','Feature','Enhancement','Support','Security','Performance','Documentation','Gameplay','UI/UX'
    'Module'   = 'PvP','Boosters','Cards','Deck Builder','Inventory','Marketplace','Auctions','Friends','Profile','Authentication','Infrastructure','Notifications'
    'Source'   = 'Joueur','Développeur','Supervision'
    'Sévérité' = 'Bloquante','Majeure','Mineure','Cosmétique'
  }
  $mk = 'mutation($p:ID!,$n:String!,$t:ProjectV2CustomFieldType!,$o:[ProjectV2SingleSelectFieldOptionInput!]){ createProjectV2Field(input:{projectId:$p,name:$n,dataType:$t,singleSelectOptions:$o}){ projectV2Field{ ... on ProjectV2FieldCommon{ id name } } } }'
  foreach ($name in $single.Keys) {
    if ($have -contains $name) { $report.fields += "$name (existant)"; continue }
    Write-Host "field + $name"; if (-not $DryRun) { Invoke-GraphQL $mk @{ p = $project.id; n = $name; t = 'SINGLE_SELECT'; o = (Opts $single[$name]) } | Out-Null }
    $report.fields += "$name (créé)"
  }
  $mkPlain = 'mutation($p:ID!,$n:String!,$t:ProjectV2CustomFieldType!){ createProjectV2Field(input:{projectId:$p,name:$n,dataType:$t}){ projectV2Field{ ... on ProjectV2FieldCommon{ id name } } } }'
  foreach ($pair in @(@('Start Date','DATE'),@('Target Date','DATE'),@('Estimate','NUMBER'),@('Release','TEXT'))) {
    if ($have -contains $pair[0]) { $report.fields += "$($pair[0]) (existant)"; continue }
    Write-Host "field + $($pair[0])"; if (-not $DryRun) { Invoke-GraphQL $mkPlain @{ p = $project.id; n = $pair[0]; t = $pair[1] } | Out-Null }
    $report.fields += "$($pair[0]) (créé)"
  }
  if ($have -notcontains 'Iteration') {
    Write-Host 'field + Iteration (2 semaines, départ aujourd''hui : à ajuster dans le Project)'
    if (-not $DryRun) {
      Invoke-GraphQL 'mutation($p:ID!,$s:Date!){ createProjectV2Field(input:{projectId:$p,name:"Iteration",dataType:ITERATION,iterationConfiguration:{startDate:$s,duration:14,iterations:[]}}){ projectV2Field{ ... on ProjectV2FieldCommon{ id } } } }' @{ p = $project.id; s = (Get-Date -Format 'yyyy-MM-dd') } | Out-Null
    }
    $report.fields += 'Iteration (créé)'
  }
  # Le champ Status natif remplace ses options seulement sur un Project vide : jamais de perte de données.
  $status = $fields.fields.nodes | Where-Object { $_.name -eq 'Status' } | Select-Object -First 1
  $statusNames = 'Nouveau','À qualifier','En attente d''informations','Backlog','Planifié','À faire','En cours','Code Review','En test','Prêt pour déploiement','Terminé','Rejeté'
  if ($status -and $fields.items.totalCount -eq 0) {
    Write-Host 'Status : options du workflow'
    if (-not $DryRun) { Invoke-GraphQL 'mutation($f:ID!,$o:[ProjectV2SingleSelectFieldOptionInput!]!){ updateProjectV2Field(input:{fieldId:$f,singleSelectOptions:$o}){ projectV2Field{ ... on ProjectV2FieldCommon{ id } } } }' @{ f = $status.id; o = (Opts $statusNames) } | Out-Null }
    $report.fields += 'Status (options définies)'
  } else { $report.skipped += 'Status : Project non vide, options inchangées (vérifiez-les à la main).' }
  $report.skipped += 'Vues (Board, Roadmap, tables) et workflows natifs : non disponibles via l''API, voir docs/support/github-project.md.'
}
$report | ConvertTo-Json -Depth 6
