#!/usr/bin/env bash

set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEPLOY_SCRIPT="$ROOT_DIR/scripts/deploy_git.sh"

help_output="$("$DEPLOY_SCRIPT" --help)"
if [[ "$help_output" != *"DEPLOY_HOST"* ]] || [[ "$help_output" != *"DEPLOY_BRANCH"* ]] || [[ "$help_output" != *"NPM_REGISTRY"* ]]; then
  echo "deploy-git help should document DEPLOY_HOST, DEPLOY_BRANCH, and NPM_REGISTRY"
  exit 1
fi

set +e
missing_host_output="$(env -u DEPLOY_HOST "$DEPLOY_SCRIPT" --dry-run 2>&1)"
missing_host_status=$?
set -e

if [[ "$missing_host_status" -eq 0 ]]; then
  echo "deploy-git should fail when DEPLOY_HOST is missing"
  exit 1
fi

if [[ "$missing_host_output" != *"DEPLOY_HOST"* ]]; then
  echo "missing host error should mention DEPLOY_HOST"
  exit 1
fi

dry_run_output="$(DEPLOY_HOST=root@example.invalid SKIP_CHECK=1 DEPLOY_BRANCH=main NPM_REGISTRY=https://registry.npmmirror.com PNPM_FETCH_TIMEOUT=180000 PNPM_FETCH_RETRIES=8 PNPM_NETWORK_CONCURRENCY=4 "$DEPLOY_SCRIPT" --dry-run)"
if [[ "$dry_run_output" != *"push origin main"* ]]; then
  echo "dry-run should print the local git push command"
  exit 1
fi

if [[ "$dry_run_output" != *"git pull --ff-only origin main"* ]]; then
  echo "dry-run should print the remote git pull command"
  exit 1
fi

if [[ "$dry_run_output" != *"bash scripts/check_frontend_sources.sh"* ]]; then
  echo "dry-run should print the remote frontend source check"
  exit 1
fi

if [[ "$dry_run_output" != *"command -v"* ]]; then
  echo "dry-run should include the remote toolchain preflight"
  exit 1
fi

if [[ "$dry_run_output" != *"process.versions.node"* ]]; then
  echo "dry-run should include the remote node version guard"
  exit 1
fi

if [[ "$dry_run_output" != *"npm_registry=https://registry.npmmirror.com"* ]] || [[ "$dry_run_output" != *"--registry=\$npm_registry"* ]]; then
  echo "dry-run should pass NPM_REGISTRY only to the remote pnpm install"
  exit 1
fi

if [[ "$dry_run_output" != *"pnpm_fetch_timeout=180000"* ]] || [[ "$dry_run_output" != *"pnpm_fetch_retries=8"* ]] || [[ "$dry_run_output" != *"pnpm_network_concurrency=4"* ]] || [[ "$dry_run_output" != *"--fetch-timeout=\$pnpm_fetch_timeout"* ]] || [[ "$dry_run_output" != *"--fetch-retries=\$pnpm_fetch_retries"* ]] || [[ "$dry_run_output" != *"--network-concurrency=\$pnpm_network_concurrency"* ]]; then
  echo "dry-run should use resilient pnpm fetch settings"
  exit 1
fi

if [[ "$dry_run_output" != *"health_ready=0"* ]] || [[ "$dry_run_output" != *"journalctl -u \"\$service_name\""* ]] || [[ "$dry_run_output" != *"../frontend/dist.prev"* ]] || [[ "$dry_run_output" != *"restart_ok=0"* ]] || [[ "$dry_run_output" != *"precompress.mjs ../frontend/dist.new"* ]]; then
  echo "dry-run should precompress dist.new, retry health checks, guard restart failures, print diagnostics, and roll back frontend/dist on failure"
  exit 1
fi

set +e
SERVICE_NAME='charge-api; echo INJECTED' HEALTH_URL='http://127.0.0.1:8080/healthz; echo INJECTED_URL' DEPLOY_HOST=root@example.invalid SKIP_CHECK=1 DEPLOY_BRANCH=main "$DEPLOY_SCRIPT" --dry-run >/dev/null 2>&1
malicious_status=$?
set -e
if [[ "$malicious_status" -eq 0 ]]; then
  echo "deploy-git should reject shell syntax in service settings"
  exit 1
fi

for bad_path in "/" "//" "/." "/.." "/opt/.." "relative/path" "/opt/has space"; do
  set +e
  bad_path_output="$(DEPLOY_PATH="$bad_path" DEPLOY_HOST=root@example.invalid SKIP_CHECK=1 DEPLOY_BRANCH=main "$DEPLOY_SCRIPT" --dry-run 2>&1)"
  bad_path_status=$?
  set -e
  if [[ "$bad_path_status" -eq 0 ]]; then
    echo "deploy-git should reject unsafe DEPLOY_PATH: $bad_path"
    exit 1
  fi
  if [[ "$bad_path_output" == *"git"* && "$bad_path_output" == *"push"* ]]; then
    echo "deploy-git should validate DEPLOY_PATH before git push: $bad_path"
    exit 1
  fi
done
