#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Turns a fresh copy of the starter into a product repository with its own identity: keeps only the modules the
  product chooses, writes its README.md and the head of its AGENTS.md, and renames what carried the starter's name.

.DESCRIPTION
  Run it once, in the first pull request of a new SaaS product repository (onboarding copies the starter there). It
  needs no other repository: a lone clone of the copy is enough.
  Identity, Multitenancy and Auditing are always kept: Multitenancy makes the host multi-tenant, and Identity writes
  its security events through Auditing (it does not start without it). Every other module is optional:

    framework modules   SubscriptionsUsage, Files, Notifications, Webhooks, Translations, Parties,
                        InvoiceDocuments (needs Parties; its Slovenian rule pack goes with it)
    samples             Catalog (needs Files and SubscriptionsUsage), Tickets, Chat (needs Files and Notifications)

  A module that is not kept is removed at creation, so the product never carries code it does not use:
    - the lines tagged `[module:<Name>]` and the blocks between `[module:<Name>:begin]` and `[module:<Name>:end]`
      in the demo seed, the front end and the smoke test;
    - its description (src/Host/PackageModules/<Name>.json or the module.json of its sample) and its folder in
      clients/dashboard/src/modules; then scripts/generate-modules.py writes the host's module list, the project
      references, the solution folders and the dashboard's menu, pages and texts without it;
    - a sample's folder in src/Samples, its integration tests, its pages, API calls and catalogs in clients/dashboard,
      and its coding rule;
    - when no sample is kept, src/Samples itself;
    - every `paths:` line of a coding rule that names src/Samples and no longer matches a file.
  Every tag of a module that is kept is stripped, so no tag is left in the product. A framework module's pages in the
  two front ends stay: delete them by hand, as docs/modules.md section 3 says.

  The identity: README.md and the head of AGENTS.md (its title and its "Role" block) are written from the templates in
  scripts/init/ with the product's name and description; the starter's name becomes the product's in the front ends'
  package files, the compose project, the docs and the coding rules, the sign-in tagline and the browser titles; links
  and sections about the template (its releases, this script, its manifest) are removed from the docs that stay.

  Last, it removes what only the template needs: every path of template-manifest.yaml whose ownership is
  `template-only` or `sample`, the manifest itself and this script. `.template-version` records the release of the
  template the product starts from (update-from-template reads it).

.PARAMETER Keep
  The optional modules to keep, for example -Keep Files,Notifications,Catalog. Pass -Keep none to keep none of them.

.PARAMETER Name
  The product's name, for example "Construction". Its README title, the head of AGENTS.md, the sign-in and the browser titles.

.PARAMETER Description
  One line in English that says what the product is, for example "Site diaries and snag lists for small builders".

.PARAMETER Slug
  The product's id in kebab-case, for example construction. Defaults to the name in kebab-case. Names the compose
  project, the front ends' packages and the database trislab_<slug> (docs/local-ports.md).

.PARAMETER PortBlock
  The product's local port block, from 2 to 99 (0 and 1 are the starters'), as its hand-off plan names it: the ports
  20000 + 100n to 20099 + 100n (docs/local-ports.md). Written to ports.json and every place that repeats a number.
  Without it the ports stay as they are.

.PARAMETER TemplateVersion
  The template release the copy comes from, for example v0.1.0. Writes .template-version when given with -TemplateCommit.

.PARAMETER TemplateCommit
  The full commit sha of that release's tag.

.PARAMETER DryRun
  Prints what would change, and changes nothing.

.EXAMPLE
  pwsh scripts/init-repo-setup.ps1 -Name Timesheets -Description 'Time tracking for small teams' -Keep Files,Notifications -PortBlock 2 -TemplateVersion v0.1.0 -TemplateCommit <sha>
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)] [ValidatePattern('^[^<>"\\&\r\n]{2,60}$')] [string] $Name,
  [Parameter(Mandatory = $true)] [ValidatePattern('^[^<>"\\\r\n]{3,200}$')] [string] $Description,
  [Parameter(Mandatory = $true)] [string[]] $Keep,
  [ValidatePattern('^[a-z][a-z0-9-]{1,40}$')] [string] $Slug,
  [ValidateRange(2, 99)] [int] $PortBlock,
  [string] $TemplateVersion,
  [string] $TemplateCommit,
  [switch] $DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not $Slug) { $Slug = (($Name.ToLowerInvariant() -replace '[^a-z0-9]+', '-').Trim('-')) }
if ($Slug -notmatch '^[a-z][a-z0-9-]{1,40}$') { throw "Cannot derive an id from the name '$Name': pass -Slug (kebab-case, for example construction)." }
$Description = $Description.Trim().TrimEnd('.')
$hasBlock = $PSBoundParameters.ContainsKey('PortBlock')

# Module -> what it needs.
$modules = [ordered]@{
  SubscriptionsUsage = @{ Kind = 'framework'; Requires = @() }
  Files         = @{ Kind = 'framework'; Requires = @() }
  Notifications = @{ Kind = 'framework'; Requires = @() }
  Webhooks      = @{ Kind = 'framework'; Requires = @() }
  Translations  = @{ Kind = 'framework'; Requires = @() }
  Parties       = @{ Kind = 'framework'; Requires = @() }
  InvoiceDocuments = @{ Kind = 'framework'; Requires = @('Parties') }
  Catalog       = @{ Kind = 'sample'; Requires = @('Files', 'SubscriptionsUsage') }
  Tickets       = @{ Kind = 'sample'; Requires = @() }
  Chat          = @{ Kind = 'sample'; Requires = @('Files', 'Notifications') }
}
$alwaysKept = @('Identity', 'Multitenancy', 'Auditing')

# What a module owns outside its package (a framework module) or src/Samples/<Name> (a sample).
$sampleFiles = @{
  Translations = @('src/Tests/Integration.Tests/Tests/Translations')
  Parties = @('clients/dashboard/src/modules/parties')
  InvoiceDocuments = @(
    'clients/dashboard/src/modules/invoice-documents',
    'src/Host/App.DbMigrator/DemoSeed/InvoiceDocumentsDemoData.cs',
    'src/Tests/Integration.Tests/Tests/InvoiceDocuments',
    'clients/dashboard/src/pages/invoice-documents', 'clients/dashboard/src/api/invoice-documents.ts',
    'clients/dashboard/src/locales/en-US/invoiceDocuments.json', 'clients/dashboard/src/locales/sl-SI/invoiceDocuments.json',
    'clients/dashboard/tests/invoice-documents')
  Catalog = @(
    'clients/dashboard/src/modules/catalog',
    'src/Tests/Integration.Tests/Tests/Catalog',
    'clients/dashboard/src/pages/catalog', 'clients/dashboard/src/api/catalog.ts',
    'clients/dashboard/src/components/file/product-image-manager.tsx',
    'clients/dashboard/src/locales/en-US/catalog.json', 'clients/dashboard/src/locales/sl-SI/catalog.json',
    'clients/dashboard/tests/catalog', '.claude/rules/modules/catalog.md')
  Tickets = @(
    'clients/dashboard/src/modules/tickets',
    'src/Tests/Integration.Tests/Tests/Tickets',
    'clients/dashboard/src/pages/tickets', 'clients/dashboard/src/api/tickets.ts', 'clients/dashboard/src/lib/ticket-enums.ts',
    'clients/dashboard/src/locales/en-US/tickets.json', 'clients/dashboard/src/locales/sl-SI/tickets.json',
    'clients/dashboard/tests/tickets', '.claude/rules/modules/tickets.md')
  Chat = @(
    'clients/dashboard/src/modules/chat',
    'src/Tests/Integration.Tests/Tests/Chat',
    'clients/dashboard/src/pages/chat', 'clients/dashboard/src/api/chat.ts', 'clients/dashboard/src/realtime/use-presence.ts',
    'clients/dashboard/src/components/notifications/chat-global-notifier.tsx',
    'clients/dashboard/src/components/notifications/chat-unread-badge.tsx',
    'clients/dashboard/src/locales/en-US/chat.json', 'clients/dashboard/src/locales/sl-SI/chat.json',
    'clients/dashboard/tests/chat', '.claude/rules/modules/chat.md')
}

# ---- check the choice --------------------------------------------------------------------------------------------
# `pwsh -File` passes a list as one string ("Files,Notifications"), so split it.
$Keep = @($Keep | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ -and $_ -ne 'none' } | Select-Object -Unique)
foreach ($k in $Keep) {
  if ($alwaysKept -contains $k) { Write-Warning "$k is always kept; ignoring it in -Keep."; continue }
  if (-not $modules.Contains($k)) { throw "Unknown module '$k'. Optional modules: $($modules.Keys -join ', '). Always kept: $($alwaysKept -join ', ')." }
}
$Keep = @($Keep | Where-Object { $modules.Contains($_) })
foreach ($k in $Keep) {
  foreach ($need in $modules[$k].Requires) {
    if ($Keep -notcontains $need) { throw "${k} needs ${need}: add ${need} to -Keep, or drop ${k}." }
  }
}
$removed = @($modules.Keys | Where-Object { $Keep -notcontains $_ })
$anySample = @($Keep | Where-Object { $modules[$_].Kind -eq 'sample' }).Count -gt 0
$keptText = (@($alwaysKept) + $Keep) -join ', '
$removedText = if ($removed.Count -gt 0) { $removed -join ', ' } else { 'nothing' }
Write-Host "init-repo-setup: $Name ($Slug): keeping $keptText; removing $removedText"

# ---- the tagged lines --------------------------------------------------------------------------------------------
$tagText = '\[module:(?<name>[A-Za-z]+)(?::(?<edge>begin|end))?\]'
$trailing = '\s*(?:#|//|<!--|/\*|\{/\*)\s*' + $tagText + '\s*(?:-->|\*/\}|\*/)?\s*$'
$extensions = '.cs', '.csproj', '.slnx', '.ts', '.tsx', '.css', '.sh', '.props'
$skip = '[\\/](bin|obj|node_modules|dist|\.git)[\\/]'
$scanRoots = @('src', 'clients', 'scripts') | Where-Object { Test-Path $_ }

function Update-TaggedFile([string] $path) {
  $text = [System.IO.File]::ReadAllText($path)
  if ($text -notmatch '\[module:') { return 0 }
  $bom = $text.Length -gt 0 -and $text[0] -eq [char]0xFEFF
  $newline = if ($text.Contains("`r`n")) { "`r`n" } else { "`n" }
  $lines = $text.TrimStart([char]0xFEFF) -split '\r?\n', 0
  $out = [System.Collections.Generic.List[string]]::new()
  $skipping = $null
  $changed = 0
  foreach ($line in $lines) {
    $m = [regex]::Match($line, $tagText)
    if ($skipping) {
      $changed++
      if ($m.Success -and $m.Groups['name'].Value -eq $skipping -and $m.Groups['edge'].Value -eq 'end') { $skipping = $null }
      continue
    }
    if (-not $m.Success) { $out.Add($line); continue }
    $name = $m.Groups['name'].Value
    $edge = $m.Groups['edge'].Value
    $gone = ($removed -contains $name) -or ($name -eq 'Samples' -and -not $anySample)   # Samples tags the solution folder of src/Samples
    if ($edge -eq 'begin') {
      $changed++
      if ($gone) { $skipping = $name }
      continue
    }
    if ($edge -eq 'end') { $changed++; continue }
    $changed++
    if ($gone) { continue }
    $out.Add(([regex]::Replace($line, $trailing, '')))   # a kept module's tag is stripped
  }
  if ($skipping) { throw "${path}: [module:${skipping}:begin] has no matching end." }
  if ($changed -gt 0 -and -not $DryRun) {
    $prefix = if ($bom) { [string][char]0xFEFF } else { '' }
    [System.IO.File]::WriteAllText($path, $prefix + ($out -join $newline))
  }
  return $changed
}

$touched = 0
$files = Get-ChildItem -Path $scanRoots -Recurse -File | Where-Object { $extensions -contains $_.Extension -and $_.FullName -notmatch $skip }
foreach ($file in $files) {
  if ((Update-TaggedFile $file.FullName) -gt 0) { $touched++ }
}
Write-Host "init-repo-setup: tags handled in $touched files"

# ---- a removed module's own files --------------------------------------------------------------------------------
function Remove-Path([string] $path) {
  if (Test-Path $path) {
    Write-Host "  delete $path"
    if (-not $DryRun) { Remove-Item -Recurse -Force $path }
  }
}
foreach ($module in $removed) {
  if ($modules[$module].Kind -eq 'sample') {
    Remove-Path "src/Samples/$module"
  }
  if ($sampleFiles.Contains($module)) {
    foreach ($p in $sampleFiles[$module]) { Remove-Path $p }
  }
  Remove-Path "src/Host/PackageModules/$module.json"   # a framework module's description (a package, no folder)
}
if (-not $anySample) { Remove-Path 'src/Samples' }

# The host's module list, the project references, the solution folders and the dashboard's menu, pages and texts are
# generated from the descriptions that are left.
if (-not $DryRun) {
  $python = @('python3', 'python') | Where-Object { Get-Command $_ -ErrorAction SilentlyContinue } | Select-Object -First 1
  if (-not $python) { throw 'init-repo-setup: Python 3 is needed to write the generated module files (scripts/generate-modules.py).' }
  & $python scripts/generate-modules.py
  if ($LASTEXITCODE -ne 0) { throw 'init-repo-setup: scripts/generate-modules.py failed.' }
}

# ---- what a removed framework module leaves in files that carry no tags -----------------------------------------------
# JSON and Markdown take no tag, so each such file is edited by name. Parties: the dashboard's npm package and its lock
# entry, the PartiesOptions section of appsettings.json and of the settings manifest and its docs table, and the menu texts.
if ($removed -contains 'Parties') {
  Write-Host 'init-repo-setup: removing the Parties settings, package and texts'
  if (-not $DryRun) {
    $js = @'
const fs = require('fs');
const edit = (file, fn) => {
  if (!fs.existsSync(file)) return;
  const raw = fs.readFileSync(file, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const json = JSON.parse(raw);
  fn(json);
  fs.writeFileSync(file, JSON.stringify(json, null, 2).replace(/\n/g, eol) + eol);
};
const pkg = '@trislabcompany/module-parties';
edit('clients/dashboard/package.json', (j) => { delete j.dependencies?.[pkg]; });
edit('clients/dashboard/package-lock.json', (j) => {
  delete j.packages?.['node_modules/' + pkg];
  delete j.packages?.['']?.dependencies?.[pkg];
});
const settings = 'src/Host/App.Api/appsettings.json';   // edited as text: its inline arrays keep their layout
fs.writeFileSync(settings, fs.readFileSync(settings, 'utf8').replace(/[ ]*"PartiesOptions": \{[^}]*\},\r?\n/, ''));
edit('src/Host/App.Api/config-manifest.json', (j) => { j.settings = j.settings.filter((x) => !x.key.startsWith('PartiesOptions:')); });
for (const lang of ['en-US', 'sl-SI']) {
  edit(`clients/dashboard/src/locales/${lang}/common.json`, (j) => { delete j['nav.parties']; delete j['nav.section.parties']; });
}
const doc = 'docs/configuration.md';
if (fs.existsSync(doc)) {
  const raw = fs.readFileSync(doc, 'utf8');
  fs.writeFileSync(doc, raw.split(/(?<=\n)/).filter((l) => !l.startsWith('| `PartiesOptions:')).join(''));
}
'@
    node -e $js
    if ($LASTEXITCODE -ne 0) { throw 'init-repo-setup: removing the Parties settings failed.' }
  }
}

# InvoiceDocuments: the menu and count texts of its page (JSON takes no tag); its packages, pages, demo data and tests are tagged or listed above.
if ($removed -contains 'InvoiceDocuments') {
  Write-Host 'init-repo-setup: removing the InvoiceDocuments texts'
  if (-not $DryRun) {
    $js = @'
const fs = require('fs');
for (const lang of ['en-US', 'sl-SI']) {
  const file = `clients/dashboard/src/locales/${lang}/common.json`;
  if (!fs.existsSync(file)) continue;
  const raw = fs.readFileSync(file, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const json = JSON.parse(raw);
  delete json['nav.invoicing']; delete json['nav.section.invoicing'];
  for (const key of Object.keys(json)) if (key.startsWith('unit.document_')) delete json[key];
  fs.writeFileSync(file, JSON.stringify(json, null, 2).replace(/\n/g, eol) + eol);
}
'@
    node -e $js
    if ($LASTEXITCODE -ne 0) { throw 'init-repo-setup: removing the InvoiceDocuments texts failed.' }
  }
}

# ---- the product's identity ----------------------------------------------------------------------------------------
$db = 'trislab_' + $Slug.Replace('-', '_')
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Read-Text([string] $path) { [System.IO.File]::ReadAllText((Join-Path $root $path)) }
function Write-Text([string] $path, [string] $text) { if (-not $DryRun) { [System.IO.File]::WriteAllText((Join-Path $root $path), $text, $utf8) } }

# Replaces every match of a regex in a file. A pattern that matches nothing is an error (the docs changed and this
# script did not), unless -Optional (the file or the text may be gone with a removed module).
function Edit-Text([string] $path, [string] $pattern, [string] $with, [switch] $Optional, [switch] $Single) {
  if (-not (Test-Path (Join-Path $root $path))) {
    if ($Optional) { return }
    throw "init-repo-setup: $path does not exist."
  }
  $options = if ($Single) { [System.Text.RegularExpressions.RegexOptions]::Singleline } else { [System.Text.RegularExpressions.RegexOptions]::None }
  $text = Read-Text $path
  if (-not [regex]::IsMatch($text, $pattern, $options)) {
    if ($Optional) { return }
    throw "init-repo-setup: nothing in $path matches '$pattern'; update this script with the document."
  }
  $evaluator = [System.Text.RegularExpressions.MatchEvaluator] { param($m) $with }
  Write-Text $path ([regex]::Replace($text, $pattern, $evaluator, $options))
}

function Expand-Template([string] $file, [hashtable] $values) {
  $text = Read-Text "scripts/init/$file"
  foreach ($k in $values.Keys) { $text = $text.Replace("{{$k}}", [string]$values[$k]) }
  if ($text -match '\{\{[A-Za-z]+\}\}') { throw "init-repo-setup: scripts/init/$file has an unfilled placeholder: $($Matches[0])." }
  return $text
}

$dashboardPort = if ($hasBlock) { 20000 + 100 * $PortBlock } else { (Read-Text 'ports.json' | ConvertFrom-Json).ports.app }
$adminPort = if ($hasBlock) { 20001 + 100 * $PortBlock } else { (Read-Text 'ports.json' | ConvertFrom-Json).ports.admin }
$values = @{ Name = $Name; Description = $Description; Slug = $Slug; DashboardPort = $dashboardPort; AdminPort = $adminPort }

Write-Host "init-repo-setup: writing README.md and the head of AGENTS.md for $Name"
Write-Text 'README.md' (Expand-Template 'readme.template' $values)
$agents = Read-Text 'AGENTS.md'
$roleAt = $agents.IndexOf("`n## Role")
if ($roleAt -lt 0) { throw 'init-repo-setup: AGENTS.md has no "## Role" section.' }
$after = [regex]::Match($agents.Substring($roleAt + 4), '(?m)^## ')
if (-not $after.Success) { throw 'init-repo-setup: AGENTS.md has nothing after its Role block.' }
Write-Text 'AGENTS.md' ((Expand-Template 'agents-header.template' $values).TrimEnd() + "`n`n" + $agents.Substring($roleAt + 4 + $after.Index))

# The template's own sections and links in AGENTS.md and the docs that stay.
Edit-Text 'AGENTS.md' '(?m)^\| `template-manifest\.yaml` \|.*\r?\n' ''
Edit-Text 'AGENTS.md' '`init-repo-setup\.ps1`, ' ''
Edit-Text 'AGENTS.md' 'packages, template releases\.' 'packages, theme and local ports.'
Edit-Text 'AGENTS.md' '(?m)^12\. \*\*Tags `\[module:<Name>\]`\*\*.*$' '12. **No `[module:<Name>]` tags.** Setup removed them: a module the product no longer wants is taken out by hand, as [docs/modules.md](docs/modules.md) says.'
Edit-Text 'AGENTS.md' ' The starter itself never takes a `v\*` tag: it is released by release-please, which a product does not have\.' ''
Edit-Text 'AGENTS.md' '### Template-only skills\r?\n\r?\n.*?\r?\n\r?\n(?=### Project skills)' '' -Single
Edit-Text 'scripts/README.md' '(?m)^\| `pwsh scripts/init-repo-setup\.ps1.*\r?\n' ''
Edit-Text 'scripts/README.md' ' \(`init-repo-setup` runs it\)' ''
Edit-Text 'scripts/README.md' '\r?\n## The tags `init-repo-setup` reads\r?\n.*$' '' -Single
Edit-Text 'docs/modules.md' ' `init-repo-setup` removes the module with its pack, page, demo data and tests together' ''
Edit-Text 'docs/modules.md' ' `init-repo-setup` keeps the modules a new product chooses \(\[section 3\]\(#3-delete-a-module\)\)\.' ''
Edit-Text 'docs/modules.md' 'A new product keeps only the modules it chooses:.*?By hand, for' 'By hand, for' -Single
Edit-Text 'docs/local-ports.md' '\| The starter''s value \|' '| This product''s value |'
Edit-Text 'docs/local-ports.md' '\| `tl-product-saas` \|' "| ``$Slug`` |"
Edit-Text 'docs/local-ports.md' '\| `trislab_saas` \|' "| ``$db`` |"
Edit-Text 'docs/local-ports.md' '\| The starter''s block \|' $(if ($hasBlock) { "| Block $PortBlock |" } else { '| See `ports.json` |' })
Edit-Text 'docs/local-ports.md' '`init-repo-setup` writes all of them from the product''s id and port block \(`-Name`, `-Slug`, `-PortBlock`\)\.' 'They were written from the product''s id and port block when the repository was set up.'

# Mentions of this script in comments and rules that stay.
Edit-Text '.env.example' 'and init-repo-setup writes(?=\r?\n# both from)' 'and `node scripts/ports.mjs --block <n>` writes'
Edit-Text 'scripts/ports.mjs' ' \(scripts/init-repo-setup\.ps1\)' ''
Edit-Text 'scripts/smoke-test.sh' 'removed by init-repo-setup\.' 'removed.'
Edit-Text 'src/Host/App.AppHost/AppHost.cs' ', which init-repo-setup writes \(scripts/ports\.mjs\)' ' (scripts/ports.mjs)'
# The starter's name in the files that stay: the sample rules, the docs, the READMEs and the coding rules.
Edit-Text '.claude/rules/modules/catalog.md' ': it moves to `tl-product-saas`' '' -Optional
Edit-Text '.claude/rules/modules/tickets.md' ': it moves to `tl-product-saas`' '' -Optional
Edit-Text '.claude/rules/modules/chat.md' ': it moves to `tl-product-saas`' '' -Optional
Edit-Text 'src/Samples/Directory.Build.props' '\r?\n\s*tl-product-saas takes them over \(factory step 8\)\.' '' -Optional
$renamed = @(Get-ChildItem -Path @('docs', '.claude/rules', 'src', 'clients') -Recurse -File -Include '*.md' -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -notmatch $skip -and $_.FullName -notmatch '[\\/]docs[\\/]upgrading[\\/]' } |
  ForEach-Object { [System.IO.Path]::GetRelativePath($root, $_.FullName).Replace('\', '/') })
foreach ($f in $renamed) {
  Edit-Text $f 'tl-product-saas' $Slug -Optional
  Edit-Text $f 'trislab_saas' $db -Optional
}
Edit-Text 'clients/admin/README.md' '^# Trislab — Admin' "# $Name — Admin"
Edit-Text 'clients/dashboard/README.md' '^# Trislab — Dashboard' "# $Name — Dashboard"
foreach ($f in 'clients/admin/package.json', 'clients/admin/package-lock.json', 'clients/dashboard/package.json', 'clients/dashboard/package-lock.json') {
  Edit-Text $f '(?<="name": ")tl-product-saas(?=-(admin|dashboard)")' $Slug
}
Edit-Text 'clients/admin/index.html' '<title>Trislab - Admin</title>' "<title>$Name - Admin</title>"
Edit-Text 'clients/dashboard/index.html' '<title>Trislab - Dashboard</title>' "<title>$Name - Dashboard</title>"

# The sign-in tagline (both languages: translate the Slovenian one when the product ships in it).
if (-not $DryRun) {
  $env:INIT_TAGLINE = $Description
  $js = @'
const fs = require('fs');
const tagline = process.env.INIT_TAGLINE;
const edit = (file, key) => {
  const raw = fs.readFileSync(file, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const json = JSON.parse(raw);
  if (!(key in json)) throw new Error(file + ' has no ' + key);
  json[key] = tagline;
  fs.writeFileSync(file, JSON.stringify(json, null, 2).replace(/\n/g, eol) + eol);
};
for (const lang of ['en-US', 'sl-SI']) {
  edit(`clients/admin/src/locales/${lang}/auth.json`, 'tagline.product');
  edit(`clients/dashboard/src/locales/${lang}/auth.json`, 'shell.tagline');
}
'@
  node -e $js
  if ($LASTEXITCODE -ne 0) { throw 'init-repo-setup: writing the sign-in tagline failed.' }
  Remove-Item Env:INIT_TAGLINE
}
Edit-Text 'clients/dashboard/tests/auth/login.spec.ts' 'with the multi-tenant starter caption' 'with the product caption'
Edit-Text 'clients/dashboard/tests/auth/login.spec.ts' 'page\.getByText\(/Multi-tenant SaaS starter/i\)' "page.getByText(`"$Description`")"
Edit-Text 'clients/dashboard/tests/auth/login.spec.ts' '"Multi-tenant SaaS starter" caption' "`"$Description`" caption"

# ---- the rule paths of the samples that are gone -------------------------------------------------------------------
if (-not $DryRun) {
  $samples = @(if (Test-Path 'src/Samples') {
      Get-ChildItem 'src/Samples' -Recurse -File | Where-Object { $_.FullName -notmatch $skip } |
        ForEach-Object { [System.IO.Path]::GetRelativePath($root, $_.FullName).Replace('\', '/') }
    })
  foreach ($rule in Get-ChildItem '.claude/rules' -Recurse -File -Filter '*.md') {
    $text = [System.IO.File]::ReadAllText($rule.FullName)
    $new = [regex]::Replace($text, '(?m)^[ \t]*- "(?<glob>src/Samples/[^"]*)"\r?\n', {
        param($m)
        $re = '^' + [regex]::Escape($m.Groups['glob'].Value).Replace('\*\*/', '(?:.*/)?').Replace('\*\*', '.*').Replace('\*', '[^/]*') + '$'
        if ($samples | Where-Object { $_ -cmatch $re }) { $m.Value } else { '' }
      })
    if ($new -cne $text) { [System.IO.File]::WriteAllText($rule.FullName, $new, $utf8) }
  }
}

# ---- what only the template needs ---------------------------------------------------------------------------------
if (Test-Path 'template-manifest.yaml') {
  $manifest = Get-Content 'template-manifest.yaml' -Raw
  $rules = [regex]::Matches($manifest, '-\s*\{\s*path:\s*(?<path>\S+),\s*ownership:\s*(?<own>[a-z-]+)\s*\}')
  $all = @(git ls-files 2>$null)
  if ($all.Count -eq 0) {
    $all = @(Get-ChildItem -Recurse -File -Force | Where-Object { $_.FullName -notmatch $skip } | ForEach-Object { [System.IO.Path]::GetRelativePath($root, $_.FullName).Replace('\', '/') })
  }
  foreach ($rule in $rules) {
    if ($rule.Groups['own'].Value -notin 'template-only', 'sample') { continue }
    $glob = $rule.Groups['path'].Value
    $re = '^' + ([regex]::Escape($glob).Replace('\*\*', '.*').Replace('\*', '[^/]*')) + '$'
    foreach ($f in ($all | Where-Object { $_ -match $re })) {
      Remove-Path $f
      # A folder the deletion leaves empty goes too (git does not keep one).
      $dir = Split-Path -Parent $f
      while (-not $DryRun -and $dir -and (Test-Path $dir) -and -not (Get-ChildItem $dir -Force)) { Remove-Item $dir; $dir = Split-Path -Parent $dir }
    }
  }
  Remove-Path 'template-manifest.yaml'
}
Remove-Path 'scripts/init-repo-setup.ps1'
Remove-Path 'scripts/init'

# ---- the local ports, database and compose project (docs/local-ports.md) ------------------------------------------
$envText = Get-Content '.env.example' -Raw
$envText = $envText -replace '(?m)^POSTGRES_DB=[^\r\n]*', "POSTGRES_DB=$db"
$envText = $envText -replace '(postgresql://[^\s/]+/)trislab_[a-z0-9_]+', "`${1}$db"
$compose = (Get-Content 'docker-compose.yml' -Raw) -replace '(?m)^name: [^\r\n]*', "name: $Slug"
if (-not $DryRun) {
  [System.IO.File]::WriteAllText((Join-Path $root '.env.example'), $envText)
  [System.IO.File]::WriteAllText((Join-Path $root 'docker-compose.yml'), $compose)
  if ($hasBlock) {
    node scripts/ports.mjs --block $PortBlock
    if ($LASTEXITCODE -ne 0) { throw 'init-repo-setup: writing the local ports failed.' }
  }
}
Write-Host "init-repo-setup: local ports of block $(if ($hasBlock) { $PortBlock } else { '(unchanged)' }) (dashboard $dashboardPort, admin $adminPort), database $db, compose project $Slug"

if ($TemplateVersion -and $TemplateCommit) {
  if (-not $DryRun) {
    Set-Content -Path '.template-version' -Value @('template: template-saas', "version: $TemplateVersion", "commit: $TemplateCommit") -Encoding utf8
  }
  Write-Host "init-repo-setup: wrote .template-version ($TemplateVersion)"
} else {
  Write-Host 'init-repo-setup: no -TemplateVersion and -TemplateCommit given; write .template-version by hand (docs/upgrading/README.md).'
}

Write-Host ''
Write-Host 'init-repo-setup: done; README.md and the head of AGENTS.md are the product''s. Next:'
Write-Host '  1. dotnet build src/App.slnx && dotnet test src/App.slnx'
Write-Host '  2. npm --prefix clients/dashboard ci && npm --prefix clients/dashboard run build   (same for clients/admin)'
Write-Host '  3. Delete the pages of a removed framework module in both front ends (docs/modules.md, section 3).'
Write-Host '  4. node scripts/api-contract.mjs   (the OpenAPI document and the apps'' types, without the removed modules)'
Write-Host '  5. bash scripts/smoke-test.sh'
Write-Host '  6. Check the Slovenian sign-in tagline (it holds the English description), read README.md, and commit.'
if (-not ($TemplateVersion -and $TemplateCommit)) {
  Write-Host ''
  Write-Host 'init-repo-setup: WARNING: no .template-version was written, so this product cannot take template updates. Find the release with: git ls-remote https://github.com/TrislabCompany/tl-product-saas ''refs/tags/template-saas/v*'' (the sha of the ^{} line for an annotated tag), then write .template-version (docs/upgrading/README.md).'
}
