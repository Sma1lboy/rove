K=/private/var/keep; export GIT_EXEC_PATH=$K/dev/usr/libexec/git-core
G=$K/dev/usr/bin/git
URL=https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git
rm -rf $K/in $K/io; mkdir -p $K/done
until $G clone -q --depth 1 -b probe/first-run-film-in "$URL" $K/in; do sleep 5; done
$G init -q -b out $K/io; cd $K/io; $G config user.name probe; $G config user.email probe@users.noreply.github.com; $G remote add origin "$URL"
unset GH_TOKEN
end=$((SECONDS+16800))
while [ $SECONDS -lt $end ]; do
  cd $K/in; $G fetch -q --depth 1 origin probe/first-run-film-in && $G reset -q --hard FETCH_HEAD
  [ -f stop ] && exit 0
  for f in $(ls | grep -E '^[0-9]{3}.*\.sh$'); do
    [ -e $K/done/$f ] && continue; touch $K/done/$f
    echo "== $f"
    mkdir -p $K/io/$f; ( cd $K/in; env -i HOME="$HOME" USER="$USER" LOGNAME="$USER" SHELL=/bin/zsh TMPDIR="$TMPDIR" LANG=en_US.UTF-8 TERM=xterm-256color PATH=/usr/bin:/bin:/usr/sbin:/sbin K=$K O=$K/io/$f /bin/bash $f ) > $K/io/$f/log.txt 2>&1 &
    p=$!; for i in $(seq 900); do kill -0 $p 2>/dev/null || break; sleep 1; done; kill $p 2>/dev/null; echo "exit after ${i}s" >> $K/io/$f/log.txt
    tail -c 3000 $K/io/$f/log.txt
    cd $K/io; $G add -A; $G commit -qm "$f"; $G push -q -f origin out:probe/first-run-film-out
  done
  sleep 3
done
