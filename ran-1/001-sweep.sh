sudo mv /opt/homebrew $K/homebrew 2>/dev/null
mkdir -p $K/ulb; sudo mv /usr/local/bin/* $K/ulb/ 2>/dev/null
for f in .zshrc .bashrc .zprofile .profile .bash_profile .zshenv .bun .npm .local .cargo .nvm .volta .claude .claude.json; do [ -e ~/$f ] && mv ~/$f $K/home$f; done
sudo mkdir -p $K/pathsd; sudo mv /etc/paths.d/* $K/pathsd/ 2>/dev/null
/bin/zsh -lic 'echo "PATH=$PATH"; for c in node npm bun rove claude git brew python3; do echo "$c -> $(command -v $c)"; done'
ls -la ~
xcode-select -p
ls -d /Applications/*.app
screencapture -x $O/desk.png; sips -g pixelWidth -g pixelHeight $O/desk.png
