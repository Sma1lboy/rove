export DEVELOPER_DIR=$K/apps/Xcode_27.1.app/Contents/Developer
sed 's/usleep(40000)/usleep(120000)/g' $K/tools/click.swift > /tmp/click2.swift; $DEVELOPER_DIR/usr/bin/xcrun swiftc -O /tmp/click2.swift -o $K/bin/click2 2>&1 | tail -3
$K/bin/click2 move 500 600; sleep 0.3; $K/bin/click2 move 536 610; sleep 0.5; screencapture -x -C $O/hover.png
$K/bin/click2 click 536 610; sleep 2; screencapture -x -C $O/after.png
cat ~/Library/Logs/Rove/desktop.log | tail -3
