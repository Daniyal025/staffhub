#!/usr/bin/env bash
# Runs the release script from stack.yaml against real containers, with only AWS and the image
# registry faked. Needs root for /run, Docker, and port 4000 free.
set -euo pipefail
cd "$(dirname "$0")/../.."

work=$(mktemp -d)
clean() {
  docker rm -f api api-previous tunnel > /dev/null 2>&1 || true
  docker network rm staffhub > /dev/null 2>&1 || true
}
trap 'clean; rm -rf "$work"' EXIT
clean

registry=123456789012.dkr.ecr.us-east-1.amazonaws.com
node -e '
  const { parseDocument } = require("yaml");
  const doc = parseDocument(require("fs").readFileSync("deploy/aws/stack.yaml", "utf8"), { logLevel: "silent" });
  const at = ["Resources", "ReleaseDocument", "Properties", "Content", "mainSteps", 0, "inputs", "runCommand", 0];
  process.stdout.write(doc.getIn(at));
' > "$work/release.sh"
# Anything else in double braces would be taken for a parameter by Systems Manager.
[ "$(grep -c '{{' "$work/release.sh")" = 1 ]
sed -i "s#^tunnel_image=.*#tunnel_image=$registry/tunnel:test#" "$work/release.sh"

server() {
  printf 'FROM node:22-bookworm-slim\nENTRYPOINT ["node","-e",%s]\n' "$(jq -Rn --arg s "$2" '$s')" |
    docker build -q -t "$registry/staffhub-api:$1" - > /dev/null
}
answer='require("http").createServer((q,r)=>r.end(JSON.stringify([process.env.NAME,process.env.MIGRATION_DATABASE_URL,process.env.TUNNEL_TOKEN,VERSION]))).listen(4000);process.on("SIGTERM",()=>process.exit())'
server one "${answer/VERSION/1}"
server two "${answer/VERSION/2}"
server broken 'console.log("PRODUCT_NAME: is required");process.exit(1)'
printf 'FROM busybox:1.37\nENTRYPOINT ["sh","-c","sleep 9999"]\n' |
  docker build -q -t "$registry/tunnel:test" - > /dev/null

mkdir "$work/bin"
cat > "$work/bin/aws" <<'FAKE'
#!/usr/bin/env bash
case "$*" in
  'ssm get-parameters-by-path --region us-east-1 '*) cat "$SETTINGS" ;;
  'ecr get-login-password --region us-east-1') echo password ;;
  *) echo "unexpected: aws $*" >&2; exit 1 ;;
esac
FAKE
cat > "$work/bin/docker" <<FAKE
#!/usr/bin/env bash
case "\$1" in
  login) cat > /dev/null ;;
  pull | logout) ;;
  image) [ "\$2" != prune ] || exit 0; exec $(command -v docker) "\$@" ;;
  *) exec $(command -v docker) "\$@" ;;
esac
FAKE
chmod +x "$work/bin/"*

export SETTINGS=$work/settings.json
settings() {
  jq -n '{Parameters: [$ARGS.positional[] | capture("^(?<Name>[A-Z_]+)=(?<Value>.*)$"; "m") | .Name |= "/staffhub/api/" + .]}' \
    --args "$@" > "$SETTINGS"
}
release() {
  sed "s#{{ Image }}#$1#" "$work/release.sh" > "$work/run.sh"
  PATH=$work/bin:$PATH bash "$work/run.sh" > "$work/output" 2>&1
}
serves() {
  local got
  got=$(curl -fsS --max-time 5 http://127.0.0.1:4000/health)
  [ "$got" = "$1" ] || { echo "expected $1, got $got"; cat "$work/output"; exit 1; }
}
refuses() { # <text> <image>
  if release "$2"; then echo "it accepted $2"; exit 1; fi
  grep -qF "$1" "$work/output" || { echo "expected: $1"; cat "$work/output"; exit 1; }
}
no_leftovers() {
  if compgen -G '/run/staffhub.*' > /dev/null; then echo 'settings were left on disk'; exit 1; fi
}
ok() { echo "ok    $1"; }

settings 'NAME=Name <no-reply@example.com>' TUNNEL_TOKEN=t1

refuses 'start a deploy first' current
ok 'there is no "current" before the first deploy'

refuses 'PRODUCT_NAME: is required' "$registry/staffhub-api:broken"
if docker container inspect api > /dev/null 2>&1; then echo 'the broken API was left'; exit 1; fi
ok 'a first release that cannot start says why and leaves nothing behind'

release "$registry/staffhub-api:one" || { cat "$work/output"; exit 1; }
serves '["Name <no-reply@example.com>",null,null,1]'
no_leftovers
tunnel=$(docker container inspect tunnel | jq -r '.[0].Id')
ok 'the first release runs with its settings, and without the tunnel token'

release "$registry/staffhub-api:two" || { cat "$work/output"; exit 1; }
serves '["Name <no-reply@example.com>",null,null,2]'
[ "$(docker container inspect tunnel | jq -r '.[0].Id')" = "$tunnel" ]
ok 'the next release replaces it and leaves the tunnel alone'

refuses 'PRODUCT_NAME: is required' "$registry/staffhub-api:broken"
serves '["Name <no-reply@example.com>",null,null,2]'
grep -qF 'The API from before is running again' "$work/output"
no_leftovers
ok 'a release that cannot start brings the one before back'

settings NAME=New TUNNEL_TOKEN=t2
release current || { cat "$work/output"; exit 1; }
serves '["New",null,null,2]'
[ "$(docker container inspect tunnel | jq -r '.[0].Id')" != "$tunnel" ]
ok '"current" picks up changed settings and a changed tunnel token'

docker rm -f api-previous > /dev/null
docker rename api api-previous
docker stop api-previous > /dev/null
release current || { cat "$work/output"; exit 1; }
serves '["New",null,null,2]'
ok 'a release that was cut off is repaired by the next'

settings NAME=New TUNNEL_TOKEN=t2 MIGRATION_DATABASE_URL=postgres://owner
refuses "owner's database URL must not be on the server" current
settings "NAME=two
lines" TUNNEL_TOKEN=t2
refuses 'line break' current
settings NAME=New
refuses 'TUNNEL_TOKEN is missing' current
serves '["New",null,null,2]'
no_leftovers
ok 'wrong settings are refused before anything stops'
