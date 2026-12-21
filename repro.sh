#!/usr/bin/env bash
set -u
cd ~/projects/markethub
export PATH=$HOME/.nvm/versions/node/v24.24.0/bin:$PATH
env NODE_ENV=test DATABASE_URL=postgresql://markethub_app:markethub_app_dev@localhost:5432/markethub REDIS_URL=redis://localhost:6379 APP_ORIGIN=http://localhost:18080 ACCESS_TOKEN_SECRET=markethub-dev-only-access-secret-do-not-use-in-production REFRESH_TOKEN_SECRET=markethub-dev-only-refresh-secret-do-not-use-in-production node apps/api/dist/main.js > /tmp/api-boot4.log 2>&1 &
API_PID=$!
sleep 8
E="repro3-$(date +%s)@example.com"
echo "EMAIL=$E"
curl -s -H 'Origin: http://localhost:18080' -H 'Content-Type: application/json' \
  -d "{\"email\":\"$E\",\"password\":\"Passw0rd!234\",\"fullName\":\"Repro\"}" \
  http://localhost:3001/api/v1/auth/register | head -c 200; echo " <- register"
curl -s -c /tmp/cj.txt -H 'Origin: http://localhost:18080' -H 'Content-Type: application/json' \
  -d "{\"email\":\"$E\",\"password\":\"Passw0rd!234\"}" \
  http://localhost:3001/api/v1/auth/login | head -c 200; echo " <- login"
curl -s -b /tmp/cj.txt -H 'Origin: http://localhost:18080' -H 'Content-Type: application/json' \
  -d "{\"slug\":\"repro3-$(date +%s)\",\"name\":\"Repro Shop\",\"contactEmail\":\"$E\",\"contactPhone\":\"+923000000000\"}" \
  http://localhost:3001/api/v1/merchants | head -c 700; echo " <- create merchant"
kill $API_PID 2>/dev/null
wait $API_PID 2>/dev/null
true
