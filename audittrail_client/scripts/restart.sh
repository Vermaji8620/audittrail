#!/usr/bin/env bash
# Rebuild and restart the production server on port 3200.
cd "$(dirname "$0")/.."
pkill -f "next-server" ; pkill -f "next start" ; sleep 2
npx next build > /tmp/build.log 2>&1 || { tail -30 /tmp/build.log; exit 1; }
(npx next start -p 3200 > /tmp/prod.log 2>&1 &)
sleep 4
curl -s -o /dev/null -w "server %{http_code}\n" http://localhost:3200/sign-in
