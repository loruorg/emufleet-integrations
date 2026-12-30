import type { Device, EmuFleet } from "@emufleet/client";
import * as vscode from "vscode";

interface Image {
  package: string;
  display_name: string;
  api_level: number;
}

interface Profile {
  id: string;
  display_name: string;
  form_factor: string;
  width: number;
  height: number;
}

/** Asks for the Android version, the model and the name. Undefined when the user stops. */
export async function createDevice(app: EmuFleet): Promise<Device | undefined> {
  const images = await app.tool<Image[]>("list_images");
  if (images.length === 0) throw new Error("There is no Android version yet. Download one in EmuFleet, under Library.");
  const image =
    images.length === 1
      ? images[0]
      : (
          await vscode.window.showQuickPick(
            images.map((one) => ({ label: `API ${one.api_level}`, description: one.display_name, one })),
            { title: "Create a Device", placeHolder: "Android version" },
          )
        )?.one;
  if (!image) return undefined;

  const profiles = await app.tool<Profile[]>("list_device_profiles");
  const profile = (
    await vscode.window.showQuickPick(
      profiles.map((one) => ({ label: one.display_name, description: `${one.form_factor}, ${one.width} x ${one.height}`, one })),
      { title: "Create a Device", placeHolder: "Model", matchOnDescription: true },
    )
  )?.one;
  if (!profile) return undefined;

  const name = await vscode.window.showInputBox({ title: "Create a Device", prompt: "Name", value: profile.display_name });
  if (!name) return undefined;
  return app.tool<Device>("create_device", { profile_id: profile.id, image: image.package, name });
}
