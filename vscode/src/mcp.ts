import { EmuFleet, EmuFleetError, readSettings } from "@emufleet/client";
import * as vscode from "vscode";
import type { Fleet } from "./fleet.ts";

/** Gives the agents of VS Code the MCP server of the app. The token is read only when a server starts. */
export function provideMcpServer(fleet: Fleet): vscode.Disposable {
  const provider: vscode.McpServerDefinitionProvider<vscode.McpHttpServerDefinition> = {
    onDidChangeMcpServerDefinitions: fleet.onDidChange,
    provideMcpServerDefinitions() {
      try {
        const { port } = readSettings();
        return [new vscode.McpHttpServerDefinition("EmuFleet", vscode.Uri.parse(`http://127.0.0.1:${port}/mcp`))];
      } catch (error) {
        if (error instanceof EmuFleetError) return [];
        throw error;
      }
    },
    async resolveMcpServerDefinition(server) {
      const { settings } = await EmuFleet.connect();
      server.headers = { Authorization: `Bearer ${settings.token}` };
      return server;
    },
  };
  return vscode.lm.registerMcpServerDefinitionProvider("emufleet.mcp", provider);
}
