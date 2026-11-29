<#
  Envoie la dernière version COMMITÉE du projet sur le serveur et la redémarre.
  À lancer depuis votre PC, dans le dossier du projet :

    .\deploy\push.ps1 -Server ubuntu@ADRESSE_IP -Key C:\chemin\cle-aws.pem

  Le fichier deploy/.env du serveur (vos secrets) n'est jamais touché ni envoyé.
#>
param(
  [Parameter(Mandatory = $true)][string]$Server,
  [string]$Key = "",
  [string]$RemoteDir = "boutik-vinker"
)

$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)

if (git status --porcelain) {
  Write-Warning "Des modifications ne sont pas commitées : seule la dernière version commitée est envoyée."
}

$bundle = Join-Path $env:TEMP "boutik-vinker-deploy.tar.gz"
git archive --format=tar.gz -o $bundle HEAD
if ($LASTEXITCODE -ne 0) { throw "git archive a échoué." }

$sshArgs = @("-o", "StrictHostKeyChecking=accept-new")
if ($Key) { $sshArgs += @("-i", $Key) }

Write-Host "Envoi de la version $(git rev-parse --short HEAD)…"
scp @sshArgs $bundle "${Server}:/tmp/boutik-vinker-deploy.tar.gz"
if ($LASTEXITCODE -ne 0) { throw "L'envoi (scp) a échoué : vérifiez l'adresse et la clé." }

$remote = @"
set -e
mkdir -p ~/$RemoteDir
tar xzf /tmp/boutik-vinker-deploy.tar.gz -C ~/$RemoteDir
rm -f /tmp/boutik-vinker-deploy.tar.gz
cd ~/$RemoteDir/deploy
if [ ! -f .env ]; then echo 'ERREUR : deploy/.env est absent sur le serveur (copiez .env.example en .env et remplissez-le).'; exit 1; fi
docker compose up -d --build --remove-orphans
docker image prune -f >/dev/null
docker compose ps
"@

ssh @sshArgs $Server $remote
if ($LASTEXITCODE -ne 0) { throw "Le démarrage sur le serveur a échoué (voir ci-dessus)." }

Remove-Item $bundle -ErrorAction SilentlyContinue
Write-Host "Terminé."
