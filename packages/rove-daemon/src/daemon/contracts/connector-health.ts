export type ConnectorFault = "keychain" | "signedOut" | "missing" | "network" | "refused" | "stopping" | "daemon"

export type ConnectorHealth =
  | { readonly state: "starting" }
  | { readonly state: "receiving" }
  | { readonly state: "down"; readonly fault: ConnectorFault }

export type ConnectorHealthMap = Readonly<Record<string, ConnectorHealth>>
