# emufleet-mcp

An MCP server that gives an AI client Android emulators. The client can start a device, install an app, tap, type, take
a screenshot, read logcat and set the location or the battery, with 60 tools in all.

The emulators run in [EmuFleet](https://emufleet.com), a free, open-source app for macOS, Windows and Linux. It needs no
Android Studio.

## Setup

1. Install [EmuFleet](https://emufleet.com/download) and open it. The first start downloads the emulator from Google and
   makes a device.
2. Turn on the local API in Connect, or run `emufleet api on` in a terminal.
3. Add the server to your client:

```json
{
  "mcpServers": {
    "emufleet": {
      "command": "npx",
      "args": ["-y", "emufleet-mcp"]
    }
  }
}
```

Claude Code: `claude mcp add emufleet -- npx -y emufleet-mcp`

EmuFleet can also write this entry for you: Connect, then Add to AI clients. It knows 31 clients.

Then ask for something: "Start the Pixel 10, install app-debug.apk, sign in as the test user and show me the screen."

## How it works

The server passes each message to the app on `127.0.0.1`, with the token that the app keeps in your user folder. The app
must first prove that it has the same token. When the app is closed, the client still sees the tools, and a call says
what to do.

If you moved the data folder of EmuFleet with `EMUFLEET_DATA_DIR`, set it for the server too.

All tools and their limits: [docs/api.md](https://github.com/loruorg/emufleet/blob/main/docs/api.md).

MIT license. EmuFleet is not affiliated with Google.
