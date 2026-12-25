set -e
git fetch -q --depth 1 origin 219caa8d5dabe6ceb6f8eab09aa1736d4c7740c4 41f34fbaef16002ea42eb1048c4804b2cb8996c8
git checkout -q "$([ "$1" = before ] && echo 219caa8d5dabe6ceb6f8eab09aa1736d4c7740c4 || echo 41f34fbaef16002ea42eb1048c4804b2cb8996c8)" -- ../rove-web/src
(cd ../rove-web && bun run build > /dev/null)
echo "$1"
bun e2e/speed/hundred.ts
