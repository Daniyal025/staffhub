#!/usr/bin/env bash
# Runs an image on the API's server and waits for the result. The server goes back to the image
# before if the new one does not answer.
#
#   scripts/release-api.sh <repository>@sha256:<digest>   run this image; an earlier one rolls back
#   scripts/release-api.sh current                        restart, to pick up changed settings
#
# Needs the AWS CLI, signed in, with its region set. AWS CloudShell has all three.
set -euo pipefail

image=${1:?"Usage: scripts/release-api.sh <image|current>"}
poll=${POLL_SECONDS:-5}

command=$(aws ssm send-command --document-name staffhub-release \
  --targets Key=tag:staffhub,Values=api --parameters "Image=$image" \
  --query Command.CommandId --output text)
echo "Sent $image as $command"

for _ in $(seq 1 "${TRIES:-130}"); do
  sleep "$poll"
  result=$(aws ssm list-command-invocations --command-id "$command" --details --output json)
  count=$(jq '.CommandInvocations | length' <<< "$result")
  if [ "$count" -gt 1 ]; then
    echo "::error::$count servers answered, and there must be one: see docs/deploy/runbook.md"
    exit 1
  fi
  status=$(jq -r '.CommandInvocations[0].Status // "None"' <<< "$result")
  case $status in
    None | Pending | InProgress | Delayed | Cancelling) continue ;;
  esac
  jq -r '.CommandInvocations[0].CommandPlugins[].Output' <<< "$result"
  [ "$status" = Success ] && exit 0
  echo "::error::The release ended as $status"
  exit 1
done
echo '::error::No answer from the server: is it running, and online in Systems Manager?'
exit 1
