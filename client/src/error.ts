/**
 * `off`: nothing answers on the port. `untrusted`: the program on the port does not hold the token.
 * `not_set_up`: this computer has no EmuFleet data folder with a token. `old`: this EmuFleet has no phones yet. Other
 * kinds come from the API.
 */
export type ErrorKind = "off" | "untrusted" | "not_set_up" | "old" | (string & {});

export class EmuFleetError extends Error {
  readonly kind: ErrorKind;

  constructor(kind: ErrorKind, message: string) {
    super(message);
    this.name = "EmuFleetError";
    this.kind = kind;
  }
}
