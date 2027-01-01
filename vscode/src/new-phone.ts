import type { EmuFleet, Phone } from "@emufleet/client";
import * as vscode from "vscode";

/** Asks for the model and makes the phone. Undefined when the user closes the list. */
export async function newPhone(app: EmuFleet): Promise<Phone | undefined> {
  const models = await app.phoneModels();
  const items = models.map(({ id, maker, name, year }) => ({ label: `${maker} ${name}`, description: String(year), id }));
  const chosen = await vscode.window.showQuickPick(items, { title: "New Phone", placeHolder: "Model" });
  return chosen && app.tool<Phone>("create_phone", { model_id: chosen.id });
}
