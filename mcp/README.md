# emufleet-mcp

An MCP server that lets an AI client use Android apps on your computer, without an emulator. The client can open an APK, tap, type,
take screenshots and read the log. It can also make the phone that the app runs on, such as a Google Pixel 8 or a Xiaomi 14,
and set its place, battery and network.

The apps run in [EmuFleet](https://emufleet.com), a free, open-source app for macOS, Windows and Linux.

## Setup

1. Install [EmuFleet](https://emufleet.com/download) and open it.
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

Then ask for something: "Open app-debug.apk on a Galaxy S24 in Germany, sign in as the test user, set the battery to 5 percent and
show me the screen."

## How it works

The server passes each message to EmuFleet on `127.0.0.1`, with the token that EmuFleet keeps in your user folder. EmuFleet must first
prove that it has the same token. While EmuFleet is closed, the client still sees the 26 tools, and a call says what to do.

If you moved the data folder of EmuFleet with `EMUFLEET_DATA_DIR`, set it for the server too.

All tools: [emufleet.com/docs/tools](https://emufleet.com/docs/tools).

Apps that need Google Play services, Google's device check or a proof from a hardware key do not run.

MIT license. EmuFleet is not affiliated with Google.
