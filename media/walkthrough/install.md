# Install izzy

The extension runs **izzy**, IzzyBlazor's command-line tool, for everything it does: listing the catalog, describing items and preparing changes.

izzy is a .NET tool. It needs the .NET 10 SDK or later.

```
dotnet tool install --global IzzyBlazor.Cli --prerelease
```

`dotnet tool install` doesn't add its folder to your PATH. If a terminal says `izzy: command not found`, add it once (zsh):

```
echo 'export PATH="$PATH:$HOME/.dotnet/tools"' >> ~/.zprofile
```

Apps that pin izzy in `.config/dotnet-tools.json` don't need this: run `dotnet izzy` in the app's folder, and the extension uses that copy.

In WSL, SSH, dev containers and Codespaces, izzy installs beside the project, not on your own machine.
