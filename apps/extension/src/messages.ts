export type Msg =
  | { type: "autofill"; url: string }
  | { type: "resume"; url: string }
  | { type: "filled"; url: string }
  | { type: "confirmation"; url: string }
  | { type: "test" };

export interface Settings {
  apiBase: string;
  token: string;
}
