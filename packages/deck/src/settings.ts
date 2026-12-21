/** The slice of the SDK's `streamDeck.settings` used here; the real one satisfies it. */
export interface GlobalSettingsLike {
  getGlobalSettings(): Promise<unknown>;
  onDidReceiveGlobalSettings(listener: (ev: { settings: unknown }) => void): unknown;
}
