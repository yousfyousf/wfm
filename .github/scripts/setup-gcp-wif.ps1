<# 
.SYNOPSIS
    Sets up GCP Workload Identity Federation for GitHub Actions deployment to Cloud Run.
    Run once from a machine with gcloud CLI authenticated to your project.
#>

param(
    [string]$ProjectId = "utilitarian-dolphin-7xjsq",
    [string]$ServiceAccountName = "github-deployer",
    [string]$PoolName = "github-pool",
    [string]$ProviderName = "github-provider",
    [string]$Repo = "yousfyousf/wfm"
)

$ErrorActionPreference = "Stop"

Write-Host "=== GCP WIF Setup for GitHub Actions ===" -ForegroundColor Cyan
Write-Host "Project: $ProjectId"
Write-Host "Repo:    $Repo"
Write-Host ""

# Ensure gcloud is available
if (-not (Get-Command gcloud -ErrorAction SilentlyContinue)) {
    Write-Error "gcloud CLI not found. Install from https://cloud.google.com/sdk/docs/install"
    exit 1
}

# Set project
gcloud config set project $ProjectId | Out-Null

# 1. Service Account
$saEmail = "$ServiceAccountName@$ProjectId.iam.gserviceaccount.com"
Write-Host "1. Creating Service Account: $saEmail" -ForegroundColor Yellow
if (-not (gcloud iam service-accounts describe $saEmail --project=$ProjectId 2>$null)) {
    gcloud iam service-accounts create $ServiceAccountName --display-name="GitHub Actions Deployer" --project=$ProjectId
    Write-Host "   Created." -ForegroundColor Green
} else {
    Write-Host "   Already exists." -ForegroundColor Gray
}

# 2. IAM Roles
Write-Host "2. Granting IAM roles..." -ForegroundColor Yellow
@("roles/run.admin", "roles/iam.serviceAccountUser") | ForEach-Object {
    gcloud projects add-iam-policy-binding $ProjectId `
        --member="serviceAccount:$saEmail" --role=$_ --condition=None | Out-Null
    Write-Host "   Granted $_" -ForegroundColor Green
}

# 3. Workload Identity Pool
Write-Host "3. Creating Workload Identity Pool: $PoolName" -ForegroundColor Yellow
if (-not (gcloud iam workload-identity-pools describe $PoolName --location=global --project=$ProjectId 2>$null)) {
    gcloud iam workload-identity-pools create $PoolName --location=global --display-name="GitHub Actions Pool" --project=$ProjectId
    Write-Host "   Created." -ForegroundColor Green
} else {
    Write-Host "   Already exists." -ForegroundColor Gray
}

# 4. OIDC Provider
Write-Host "4. Creating OIDC Provider: $ProviderName" -ForegroundColor Yellow
if (-not (gcloud iam workload-identity-pools providers describe $ProviderName --location=global --workload-identity-pool=$PoolName --project=$ProjectId 2>$null)) {
    gcloud iam workload-identity-pools providers create-oidc $ProviderName `
        --location=global --workload-identity-pool=$PoolName `
        --display-name="GitHub Provider" `
        --attribute-mapping="google.subject=assertion.sub,attribute.actor=assertion.actor,attribute.repository=assertion.repository" `
        --issuer-uri="https://token.actions.githubusercontent.com" `
        --project=$ProjectId
    Write-Host "   Created." -ForegroundColor Green
} else {
    Write-Host "   Already exists." -ForegroundColor Gray
}

# 5. Bind SA to Pool (repo-scoped)
Write-Host "5. Binding Service Account to Pool (repo-scoped)..." -ForegroundColor Yellow
$projNum = (gcloud projects describe $ProjectId --format="value(projectNumber)").Trim()
$member = "principalSet://iam.googleapis.com/projects/$projNum/locations/global/workloadIdentityPools/$PoolName/attribute.repository/$Repo"
gcloud iam service-accounts add-iam-policy-binding $saEmail `
    --project=$ProjectId --role="roles/iam.workloadIdentityUser" --member=$member | Out-Null
Write-Host "   Bound." -ForegroundColor Green

# 6. Output secrets
Write-Host "" 
Write-Host "=== COPY THESE TO GITHUB SECRETS (Settings → Secrets → Actions) ===" -ForegroundColor Cyan
$wif = (gcloud iam workload-identity-pools providers describe $ProviderName --location=global --workload-identity-pool=$PoolName --project=$ProjectId --format="value(name)").Trim()
Write-Host ""
Write-Host "Name: WIF_PROVIDER" -ForegroundColor White
Write-Host "Value: $wif" -ForegroundColor Green
Write-Host ""
Write-Host "Name: GCP_SERVICE_ACCOUNT" -ForegroundColor White
Write-Host "Value: $saEmail" -ForegroundColor Green
Write-Host ""
Write-Host "Done! Push to main will now auto-deploy to Cloud Run." -ForegroundColor Cyan
