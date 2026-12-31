export PATH=$HOME/.bun/bin:$PATH
rove --version
rove api list --fields id,title,status,tabs --pretty 2>&1 | head -60
ID=$(rove api list --fields id 2>/dev/null | grep -oE '01[A-Z0-9]{24}' | head -1)
rove api get-task --task-id $ID --pretty 2>&1 | head -80
for t in tab-1 tab-2; do echo "== $t"; rove api read-output --task-id $ID --tab $t --source terminal 2>&1 | head -40; done
cat ~/Library/Logs/Rove/desktop.log | tail -5; tail -20 ~/.rove/daemon.log
